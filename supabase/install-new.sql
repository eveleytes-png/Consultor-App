-- New empty Supabase project only. Replace the three installation placeholders below.
-- Supabase Dashboard must have pg_cron, pg_net and Vault enabled.
begin;
do $$ begin
 if to_regclass('public.consultor_shared_state') is not null
 or to_regclass('public.consultor_notifications') is not null
 or to_regclass('public.consultor_sheet_lock') is not null
 or to_regclass('public.consultor_installation') is not null
 or to_regclass('public.consultor_sheet_binding') is not null
 or to_regclass('public.consultor_sheet_binding_history') is not null
 or to_regclass('public.consultor_portfolio_snapshots') is not null then
  raise exception 'This script only installs in an empty project';
 end if;
 if to_regclass('cron.job') is null or to_regclass('vault.decrypted_secrets') is null
 or not exists(select 1 from pg_extension where extname='pg_net') then
  raise exception 'Enable Cron, pg_net and Vault before installation';
 end if;
end $$;

create table public.consultor_installation (
 id boolean primary key default true check (id),
 app_origin text not null check (app_origin ~ '^https://[A-Za-z0-9.-]+$'),
 vercel_project_id text not null check (vercel_project_id ~ '^prj_[A-Za-z0-9]+$'),
 google_service_account_email text not null check (google_service_account_email ~ '^[^ @]+@[^ @]+[.]gserviceaccount[.]com$'),
 installation_id uuid not null unique default gen_random_uuid()
);
alter table public.consultor_installation enable row level security;
revoke all on public.consultor_installation from public,anon,authenticated,service_role;
grant select on public.consultor_installation to service_role;
insert into public.consultor_installation(app_origin,vercel_project_id,google_service_account_email)
values ('__APP_ORIGIN__','__VERCEL_PROJECT_ID__','__GOOGLE_SERVICE_ACCOUNT_EMAIL__');

-- Run in Supabase SQL Editor. Re-running preserves the existing row.

create table if not exists public.consultor_shared_state (
 id text primary key check (id = 'demo'),
 revision integer not null default 0 check (revision >= 0),
 sellers jsonb not null check (jsonb_typeof(sellers) = 'array'),
 data jsonb not null,
 updated_at timestamptz not null default now()
);
alter table public.consultor_shared_state enable row level security;
revoke all on public.consultor_shared_state from anon, authenticated;
drop policy if exists consultor_demo_read on public.consultor_shared_state;

create or replace function public.consultor_save_demo(expected_revision integer, new_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_row public.consultor_shared_state; section text;
begin
 if new_data is null or jsonb_typeof(new_data) <> 'object' or octet_length(new_data::text) > 2000000 then
  raise exception 'Invalid payload' using errcode = '22023';
 end if;
 if (select count(*) from jsonb_object_keys(new_data)) <> 5 then
  raise exception 'Unexpected sections' using errcode = '22023';
 end if;
 foreach section in array array['activities','links','actions','assignments','equipment'] loop
  if jsonb_typeof(new_data->section) is distinct from 'array' then
   raise exception 'Invalid section %', section using errcode = '22023';
  end if;
  if jsonb_array_length(new_data->section)>10000 or exists(select 1 from jsonb_array_elements(new_data->section) e where jsonb_typeof(e)<>'object') then
   raise exception 'Invalid records' using errcode = '22023';
  end if;
 end loop;
 if (select count(*) from jsonb_array_elements(new_data->'links') e where e->>'favorite' = 'true')>3 then
  raise exception 'Maximum three favorites' using errcode = '22023';
 end if;
 if exists(select 1 from jsonb_array_elements(new_data->'links') e where coalesce(e->>'url','') !~ '^https?://') then
  raise exception 'Invalid link protocol' using errcode = '22023';
 end if;
 if exists(select 1 from jsonb_array_elements(new_data->'equipment') e where coalesce(e->>'serial','')='' or coalesce(e->>'type','') not in ('Propio','Recambio') or coalesce(e->>'status','') not in ('Disponible','Entregado','Enviado a Mercado Pago')) then
  raise exception 'Invalid equipment' using errcode = '22023';
 end if;
 if exists(select 1 from jsonb_array_elements(new_data->'equipment') e group by lower(e->>'serial') having count(*)>1) then
  raise exception 'Duplicate serial' using errcode = '22023';
 end if;
 select * into current_row from public.consultor_shared_state where id='demo' for update;
 if not found then raise exception 'Demo not initialized' using errcode = '22023'; end if;
 if expected_revision is distinct from current_row.revision then
  raise exception 'Changed on another device' using errcode = '40001';
 end if;
 update public.consultor_shared_state set data=new_data,revision=revision+1,updated_at=now() where id='demo'
 returning * into current_row;
 return jsonb_build_object('revision',current_row.revision,'sellers',current_row.sellers,'data',current_row.data);
end;
$$;
revoke all on function public.consultor_save_demo(integer,jsonb) from public,anon,authenticated;

-- Additive migration: keeps all existing portfolio and operational data.

create or replace function public.consultor_update_details(expected_revision integer, change jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.consultor_shared_state; idx integer; col integer; value text; alias text; settings jsonb; item jsonb;
begin
 if change is null or jsonb_typeof(change)<>'object' or octet_length(change::text)>100000 then
  raise exception 'Invalid change' using errcode='22023';
 end if;
 select * into r from public.consultor_shared_state where id='demo' for update;
 if not found then raise exception 'Demo not initialized' using errcode='22023'; end if;
 if expected_revision is distinct from r.revision then raise exception 'Changed on another device' using errcode='40001'; end if;
 settings:=coalesce(r.data->'settings','{}'::jsonb);
 case change->>'kind'
 when 'profile' then
  if jsonb_typeof(change->'name') is distinct from 'string' or jsonb_typeof(change->'email') is distinct from 'string' or length(change->>'name')>200 or length(change->>'email')>320 then raise exception 'Invalid profile' using errcode='22023'; end if;
  settings:=settings||jsonb_build_object('profile',jsonb_build_object('name',change->>'name','email',change->>'email'));
 when 'card' then
  if coalesce(change->>'title','') !~ '^c([0-9]|[1-6][0-9]|70)$' or (coalesce(change->>'additional','')<>'' and change->>'additional' !~ '^c([0-9]|[1-6][0-9]|70)$') then raise exception 'Invalid column' using errcode='22023'; end if;
  settings:=settings||jsonb_build_object('card',jsonb_build_object('title',change->>'title','additional',change->>'additional'));
 when 'detailColumns','actionColumns' then
  if jsonb_typeof(change->'columns') is distinct from 'array' or jsonb_array_length(change->'columns')>71 then raise exception 'Invalid columns' using errcode='22023'; end if;
  for item in select * from jsonb_array_elements(change->'columns') loop
   if jsonb_typeof(item)<>'string' or item#>>'{}' !~ '^c([0-9]|[1-6][0-9]|70)$' then raise exception 'Invalid column' using errcode='22023'; end if;
  end loop;
  if (select count(distinct e) from jsonb_array_elements(change->'columns') e)<>jsonb_array_length(change->'columns') then raise exception 'Duplicate columns' using errcode='22023'; end if;
  settings:=settings||jsonb_build_object(change->>'kind',change->'columns');
 when 'sellerField' then
  if coalesce(change->>'column','') !~ '^([1-9]|1[0-4])$' or jsonb_typeof(change->'value') is distinct from 'string' or length(change->>'value')>10000 then raise exception 'Only columns B to O are editable' using errcode='22023'; end if;
  col:=(change->>'column')::integer;value:=change->>'value';
  select (e.ordinality-1)::integer into idx from jsonb_array_elements(r.sellers) with ordinality as e(record,ordinality) where e.record->>'id'=change->>'sellerId';
  if idx is null then raise exception 'Seller not found' using errcode='22023'; end if;
  r.sellers:=jsonb_set(r.sellers,array[idx::text,'sourceValues',col::text],to_jsonb(value));
  alias:=case col when 1 then 'n' when 2 then 'z' when 3 then 's' when 4 then 'latlog' when 6 then 'whatsapp' else null end;
  if alias is not null then r.sellers:=jsonb_set(r.sellers,array[idx::text,alias],to_jsonb(value)); end if;
 else raise exception 'Unsupported change' using errcode='22023';
 end case;
 update public.consultor_shared_state set sellers=r.sellers,data=jsonb_set(r.data,'{settings}',settings),revision=revision+1,updated_at=now() where id='demo' returning * into r;
 return jsonb_build_object('revision',r.revision,'sellers',r.sellers,'data',r.data);
end;
$$;
revoke all on function public.consultor_update_details(integer,jsonb) from public,anon,authenticated;
-- Existing clients still send the same five operational arrays. Preserve settings.
do $$ declare definition text; begin
 definition:=pg_get_functiondef('public.consultor_save_demo(integer,jsonb)'::regprocedure);
 if position('set data=new_data,' in definition)>0 then
  execute replace(definition,'set data=new_data,','set data=current_row.data || new_data,');
 elsif position('set data=current_row.data || new_data,' in definition)=0 then
  raise exception 'Unexpected save function; migration stopped without changes';
 end if;
end $$;

-- Only synchronization locks; no sellers or Google credentials are stored here.
create table if not exists public.consultor_sheet_lock (
 resource text primary key check (resource='BaseApp'),
 owner uuid not null,
 writing boolean not null default false,
 expires_at timestamptz not null
);
alter table public.consultor_sheet_lock enable row level security;
revoke all on public.consultor_sheet_lock from anon, authenticated;
create or replace function public.consultor_acquire_sheet_lock(lock_owner uuid)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 insert into consultor_sheet_lock(resource,owner,expires_at) values ('BaseApp',lock_owner,now()+interval '60 seconds')
 on conflict(resource) do update set owner=excluded.owner,writing=false,expires_at=excluded.expires_at
 where not consultor_sheet_lock.writing and consultor_sheet_lock.expires_at<now();
 return found;
end; $$;
create or replace function public.consultor_mark_sheet_write(lock_owner uuid)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 update consultor_sheet_lock set writing=true where resource='BaseApp' and owner=lock_owner and expires_at>now() and not writing;
 return found;
end; $$;
create or replace function public.consultor_release_sheet_lock(lock_owner uuid)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 delete from consultor_sheet_lock where resource='BaseApp' and owner=lock_owner;
 return found;
end; $$;
revoke all on function public.consultor_acquire_sheet_lock(uuid),public.consultor_mark_sheet_write(uuid),public.consultor_release_sheet_lock(uuid) from public,anon,authenticated;
grant execute on function public.consultor_acquire_sheet_lock(uuid),public.consultor_mark_sheet_write(uuid),public.consultor_release_sheet_lock(uuid) to service_role;
-- A writing lock has no automatic expiry: an ambiguous Google timeout must not
-- allow a delayed write to overwrite a newer save. Reconcile in Sheets before
-- an administrator clears that lock. Normal confirmed saves release it.

-- Run AFTER deploying /api/state and configuring its service-role credentials.
-- Back up the shared row first. No records or existing functions are deleted.

create table if not exists public.consultor_notifications (
 owner text primary key,
 revision bigint not null default 0,
 state jsonb not null default '{"enabled":false,"time":"09:00","jobs":{},"challenges":{}}'::jsonb,
 check (jsonb_typeof(state)='object'),
 check (octet_length(state::text)<8000000)
);
alter table public.consultor_notifications enable row level security;
revoke all on public.consultor_notifications from public,anon,authenticated;
grant all on public.consultor_notifications to service_role;
-- The Google session is checked by /api/state; it is not a Supabase Auth JWT.
revoke all on public.consultor_shared_state from anon,authenticated;
revoke execute on function public.consultor_save_demo(integer,jsonb) from public,anon,authenticated;
revoke execute on function public.consultor_update_details(integer,jsonb) from public,anon,authenticated;
grant select,update on public.consultor_shared_state to service_role;
grant execute on function public.consultor_save_demo(integer,jsonb) to service_role;
grant execute on function public.consultor_update_details(integer,jsonb) to service_role;

-- Apply in coordination with the new worker. This migration does not write Google Sheets.
-- The existing NOTIFICATION_WORKER_URL and NOTIFICATION_WORKER_AUTH Vault values are reused.



create table if not exists public.consultor_portfolio_snapshots (
 owner text not null,
 merchant_key text not null,
 email text,
 snapshot jsonb not null,
 primary key (owner, merchant_key)
);
alter table public.consultor_portfolio_snapshots add column if not exists email text;
alter table public.consultor_portfolio_snapshots enable row level security;
revoke all on public.consultor_portfolio_snapshots from public,anon,authenticated;
grant select,insert,update on public.consultor_portfolio_snapshots to service_role;
create index if not exists consultor_snapshot_owner_email on public.consultor_portfolio_snapshots(owner,email) where email is not null;

create or replace function public.consultor_save_notification_snapshots(target_owner text, records jsonb)
returns void language sql set search_path='' as $$
 insert into public.consultor_portfolio_snapshots as saved(owner,merchant_key,email,snapshot)
 select target_owner,incoming.merchant_key,nullif(incoming.email,''),incoming.snapshot
 from jsonb_to_recordset(records) as incoming(merchant_key text,email text,snapshot jsonb)
 on conflict(owner,merchant_key) do update set email=excluded.email,snapshot=excluded.snapshot
 where saved.snapshot->'headers' is distinct from excluded.snapshot->'headers'
 or not exists (
  select 1 from jsonb_array_elements(saved.snapshot->'values') with ordinality as old(value,position)
  where saved.snapshot->'linked'->((old.position-1)::int)='true'::jsonb
  and old.value not in ('null'::jsonb,'{"stringValue":""}'::jsonb)
  and coalesce(excluded.snapshot->'values'->((old.position-1)::int),'null'::jsonb)
      in ('null'::jsonb,'{"stringValue":""}'::jsonb)
 );
$$;
revoke all on function public.consultor_save_notification_snapshots(text,jsonb) from public,anon,authenticated;
grant execute on function public.consultor_save_notification_snapshots(text,jsonb) to service_role;

create or replace function public.consultor_sync_daily_schedule()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 job_name text:='consultor-notify-'||md5(new.owner);
 version text:=new.state->>'scheduleVersion';
 configured_time text:=coalesce(new.state->>'time','09:00');
 local_zone text:='America/Argentina/Buenos_Aires';
 cron_zone text:=coalesce(nullif(current_setting('cron.timezone',true),''),'GMT');
 time_in_cron_zone timestamp;
 command text;
 worker_url text;
begin
 if tg_op='UPDATE' and old.state->'scheduleVersion' is not distinct from new.state->'scheduleVersion'
    and old.state->'enabled' is not distinct from new.state->'enabled'
    and old.state->'time' is not distinct from new.state->'time' then
  return new;
 end if;
 if new.state->'enabled' is distinct from 'true'::jsonb then
  if exists(select 1 from cron.job where jobname=job_name) then perform cron.unschedule(job_name); end if;
  return new;
 end if;
 if version is null or version !~ '^[a-f0-9]{32}$' or configured_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
  raise exception 'Invalid notification schedule';
 end if;
 select app_origin||'/api/notifications?run=daily' into strict worker_url from public.consultor_installation where id;
 if not exists(select 1 from vault.decrypted_secrets where name='NOTIFICATION_WORKER_URL' and decrypted_secret=worker_url)
 or not exists(select 1 from vault.decrypted_secrets where name='NOTIFICATION_WORKER_AUTH' and left(decrypted_secret,7)='Bearer ') then
  raise exception 'Configure this installation worker in Vault before enabling notifications';
 end if;
 time_in_cron_zone:=(((now() at time zone local_zone)::date+configured_time::time) at time zone local_zone) at time zone cron_zone;
 command:=format(
  'select net.http_post(url := (select decrypted_secret from vault.decrypted_secrets where name=''NOTIFICATION_WORKER_URL'' and decrypted_secret=%L), headers := jsonb_build_object(''Content-Type'',''application/json'',''Authorization'',(select decrypted_secret from vault.decrypted_secrets where name=''NOTIFICATION_WORKER_AUTH'')), body := jsonb_build_object(''scheduleVersion'',%L), timeout_milliseconds := 90000)',
  worker_url,version
 );
 perform cron.schedule(job_name,format('%s %s * * *',extract(minute from time_in_cron_zone)::int,extract(hour from time_in_cron_zone)::int),command);
 return new;
end;
$$;
revoke all on function public.consultor_sync_daily_schedule() from public,anon,authenticated;
drop trigger if exists consultor_sync_daily_schedule on public.consultor_notifications;
create trigger consultor_sync_daily_schedule after insert or update of state on public.consultor_notifications
for each row execute function public.consultor_sync_daily_schedule();


insert into public.consultor_shared_state(id,sellers,data)
values ('demo','[]','{"activities":[],"links":[],"actions":[],"assignments":[],"equipment":[],"settings":{}}');

create table public.consultor_sheet_binding (
 id boolean primary key default true check (id),
 spreadsheet_id text not null check (spreadsheet_id ~ '^[A-Za-z0-9_-]+$'),
 title text not null,
 tabs jsonb not null default '{}'::jsonb,
 version uuid not null default gen_random_uuid()
);
alter table public.consultor_sheet_binding enable row level security;
revoke all on public.consultor_sheet_binding from public,anon,authenticated,service_role;
grant select on public.consultor_sheet_binding to service_role;

create table public.consultor_sheet_binding_history (
 version uuid primary key, spreadsheet_id text not null, title text not null,
 archived_at timestamptz not null default now(), pending_changes jsonb not null, assignments jsonb not null
);
alter table public.consultor_sheet_binding_history enable row level security;
revoke all on public.consultor_sheet_binding_history from public,anon,authenticated,service_role;
grant select on public.consultor_sheet_binding_history to service_role;

create function public.consultor_bind_sheet(new_sheet text,new_title text,expected_version uuid,
 lock_owner uuid,consultant text,new_tabs jsonb default '{}'::jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare previous public.consultor_sheet_binding%rowtype;
 next_version uuid;
begin
 perform 1 from public.consultor_sheet_lock where resource='BaseApp' and owner=lock_owner
  and not writing and expires_at>now() for update;
 if not found then raise exception 'Sheet lock expired' using errcode='40001'; end if;
 select * into previous from public.consultor_sheet_binding where id for update;
 if previous.version is distinct from expected_version then
  raise exception 'Sheet binding changed' using errcode='40001';
 end if;
 if previous.spreadsheet_id=new_sheet and previous.tabs=new_tabs then return previous.version; end if;
 if previous.version is not null then
  insert into public.consultor_sheet_binding_history(version,spreadsheet_id,title,pending_changes,assignments)
  values(previous.version,previous.spreadsheet_id,previous.title,
   coalesce((select state->'pendingChanges' from public.consultor_notifications where owner=consultant),'[]'::jsonb),
   coalesce((select data->'assignments' from public.consultor_shared_state where id='demo'),'[]'::jsonb));
 end if;
 insert into public.consultor_sheet_binding(id,spreadsheet_id,title,tabs)
 values (true,new_sheet,new_title,new_tabs) on conflict (id) do update
 set spreadsheet_id=excluded.spreadsheet_id,title=excluded.title,tabs=excluded.tabs,version=excluded.version
 returning version into next_version;
 update public.consultor_notifications
 set revision=revision+1,state=(state - array['sourceRows','sourceVersion','sourceAt','pendingChanges','portfolioLegacyPending',
  'portfolioReview','reviewBindingVersion','portfolioReviewError','portfolioCheckedAt','portfolioBackupError','portfolioWrite','lastError','testDelivery'])
  || '{"jobs":{}}'::jsonb
 where owner=consultant;
 if previous.version is not null then
  update public.consultor_shared_state set revision=revision+1,
   data=data || '{"assignments":[]}'::jsonb where id='demo';
 end if;
 return next_version;
end $$;
revoke all on function public.consultor_bind_sheet(text,text,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.consultor_bind_sheet(text,text,uuid,uuid,text,jsonb) to service_role;

commit;
