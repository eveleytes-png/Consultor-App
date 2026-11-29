const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {test}=require('node:test');
const {createHash}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');

const install=readFileSync('supabase/install-new.sql','utf8');
const bind=readFileSync('supabase/bind-existing-installation.sql','utf8');
const upgrade=readFileSync('supabase/upgrade-existing-sheet-binding.sql','utf8');
const pgNetCheck="or not exists(select 1 from pg_extension where extname='pg_net')";
const populate=(sql,suffix)=>sql.replaceAll('__APP_ORIGIN__','https://'+suffix+'.example.invalid')
 .replaceAll('__VERCEL_PROJECT_ID__','prj_'+suffix)
 .replaceAll('__GOOGLE_SERVICE_ACCOUNT_EMAIL__',suffix+'@test.iam.gserviceaccount.com').replaceAll('__SPREADSHEET_SHA256__',suffix.repeat(64));

async function fixture(t){
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`
 create role anon; create role authenticated; create role service_role bypassrls;
 alter default privileges in schema public grant select,insert,update,delete on tables to anon,authenticated;
 alter default privileges in schema public grant execute on functions to anon,authenticated;
 create schema vault; create table vault.decrypted_secrets(name text,decrypted_secret text);
 create schema cron; create table cron.job(jobname text primary key,schedule text,command text);
 create function cron.schedule(text,text,text) returns bigint language sql as
 $$ insert into cron.job values ($1,$2,$3) on conflict (jobname) do update set schedule=$2,command=$3 returning 1 $$;
 create function cron.unschedule(text) returns boolean language sql as
 $$ delete from cron.job where jobname=$1 returning true $$;`);
 return db;
}

test('SQL local: instalaciones vacías independientes, RLS, bloqueo privado y una sola tarea por horario',async t=>{
 const first=await fixture(t),second=await fixture(t);
 assert.ok(install.includes(pgNetCheck));
 await assert.rejects(first.exec(populate(install,'a')),/Enable Cron, pg_net and Vault/);
 await first.exec('rollback');
 await first.exec(populate(install.replace(pgNetCheck,''),'a'));
 await second.exec(populate(install.replace(pgNetCheck,''),'b'));
 for(const [db,suffix] of [[first,'a'],[second,'b']]){
  const grants=await db.query(`
   select relname from pg_class where relname like 'consultor_%' and relkind='r'
   and (not relrowsecurity or has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE')
   or has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE'))
   union all
   select proname from pg_proc where proname like 'consultor_%'
   and (has_function_privilege('anon',oid,'EXECUTE') or has_function_privilege('authenticated',oid,'EXECUTE'))`);
  assert.deepEqual(grants.rows,[]);
  const {rows}=await db.query(`select app_origin,vercel_project_id,google_service_account_email,installation_id,
   (select count(*)::int from consultor_sheet_binding) as bindings,
   (select count(*)::int from consultor_notifications) as notifications,
   (select count(*)::int from consultor_portfolio_snapshots) as snapshots,
   (select sellers from consultor_shared_state where id='demo') as sellers,
   has_table_privilege('anon','consultor_installation','SELECT') as public_read,
   has_function_privilege('anon','consultor_acquire_sheet_lock(uuid)','EXECUTE') as public_lock,
   has_function_privilege('service_role','consultor_acquire_sheet_lock(uuid)','EXECUTE') as private_lock
   from consultor_installation`);
  const [{installation_id,...actual}]=rows;
  assert.match(installation_id,/^[a-f0-9-]{36}$/);
  assert.deepEqual([actual],[{app_origin:'https://'+suffix+'.example.invalid',vercel_project_id:'prj_'+suffix,google_service_account_email:suffix+'@test.iam.gserviceaccount.com',
   bindings:0,notifications:0,snapshots:0,sellers:[],public_read:false,public_lock:false,private_lock:true}]);
 }
 await first.exec(`set cron.timezone='GMT'; insert into vault.decrypted_secrets values
 ('NOTIFICATION_WORKER_URL','https://b.example.invalid/api/notifications?run=daily'),
 ('NOTIFICATION_WORKER_AUTH','Bearer fixture');`);
 const state={enabled:true,time:'09:00',scheduleVersion:'a'.repeat(32)};
 const owner='fixture@example.invalid';
 await assert.rejects(first.query('insert into consultor_notifications(owner,state) values ($1,$2)',[owner,state]),/Vault/);
 await first.exec("update vault.decrypted_secrets set decrypted_secret=replace(decrypted_secret,'https://b.','https://a.') where name='NOTIFICATION_WORKER_URL'");
 await first.query('insert into consultor_notifications(owner,state) values ($1,$2)',[owner,state]);
 assert.equal((await first.query('select schedule from cron.job')).rows[0].schedule,'0 12 * * *');
 await first.query('update consultor_notifications set state=$1 where owner=$2',[{...state,time:'10:20',scheduleVersion:'b'.repeat(32)},owner]);
 assert.deepEqual((await first.query('select schedule from cron.job')).rows,[{schedule:'20 13 * * *'}]);
 assert.equal((await second.query('select count(*)::int as total from cron.job')).rows[0].total,0);
 const lock='11111111-1111-4111-8111-111111111111';
 assert.equal((await first.query('select consultor_acquire_sheet_lock($1) as ok',[lock])).rows[0].ok,true);
 const mapping={portfolio:12,source:13,archive:14,stock:15,links:16};
 const link=(id,version)=>first.query('select consultor_bind_sheet($1,$2,$3,$4,$5,$6) as version',[id,id,version,lock,owner,mapping]);
 const initial=(await link('file_a',null)).rows[0].version;
 await first.query('update consultor_notifications set state=state||$2::jsonb where owner=$1',[owner,{pendingChanges:[1],portfolioReview:true}]);
 await assert.rejects(link('file_b',null),/Sheet binding changed/);
 const replacement=(await link('file_b',initial)).rows[0].version;
 assert.notEqual(initial,replacement);
 assert.deepEqual((await first.query('select spreadsheet_id,version,tabs from consultor_sheet_binding')).rows,[{spreadsheet_id:'file_b',version:replacement,tabs:mapping}]);
 assert.equal((await first.query('select state from consultor_notifications where owner=$1',[owner])).rows[0].state.pendingChanges,undefined);
 assert.deepEqual((await first.query('select pending_changes from consultor_sheet_binding_history where version=$1',[initial])).rows,[{pending_changes:[1]}]);
 assert.deepEqual((await first.query('select schedule from cron.job')).rows,[{schedule:'20 13 * * *'}]);
 assert.equal((await second.query('select count(*)::int as total from consultor_sheet_binding')).rows[0].total,0);
 await assert.rejects(first.exec(populate(install,'a')),/only installs in an empty project/);
 await first.exec('rollback');
 await first.exec('drop table consultor_sheet_binding,consultor_sheet_binding_history,consultor_installation; drop function consultor_bind_sheet(text,text,uuid,uuid,text,jsonb)');
 await first.query('select consultor_release_sheet_lock($1)',[lock]);
 const legacy='legacy_file';
 const digest=createHash('sha256').update(legacy).digest('hex');
 await first.exec(populate(bind.replaceAll('__SPREADSHEET_SHA256__',digest),'a'));
 await first.query('update consultor_notifications set state=state||$2::jsonb where owner=$1',[owner,{pendingChanges:[2],portfolioReview:true}]);
 await assert.rejects(first.exec(upgrade.replaceAll('__LEGACY_SHEET_ID__','wrong_file')),/does not match/);
 await first.exec('rollback');
 await first.exec(upgrade.replaceAll('__LEGACY_SHEET_ID__',legacy));
 const migrated=(await first.query('select spreadsheet_id,version from consultor_sheet_binding')).rows[0];
 assert.equal(migrated.spreadsheet_id,legacy);
 const migratedState=(await first.query('select state from consultor_notifications where owner=$1',[owner])).rows[0].state;
 assert.equal(migratedState.reviewBindingVersion,migrated.version);
 assert.deepEqual(migratedState.pendingChanges,[2]);
 assert.equal((await first.query('select state from consultor_notifications where owner=$1',[owner])).rows[0].state.time,'10:20');
});
