import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createHandler,sheetMetadataPath,sheetTitles} from '../api/sheets.mjs';
import {NotificationService} from '../lib/notification-service.mjs';
import {createNotificationHandler} from '../api/notifications.mjs';
import {fixtureEnv,supabaseFixture} from './installation-fixtures.mjs';
import template from '../lib/sheet-template.json' with {type:'json'};

const scheduleVersion='a'.repeat(32);
function installation(name){
 const id=randomUUID(),marker='CONSULTOR_APP_'+id.replaceAll('-','').toUpperCase();
 const env={...fixtureEnv,...supabaseFixture(name),GOOGLE_SPREADSHEET_ID:undefined,
  APP_ORIGIN:'https://'+name+'.example.invalid',AUTH_ALLOWED_EMAILS:'owner@example.invalid',
  AUTH_GOOGLE_ID:name,PORTFOLIO_WRITES_ENABLED:'true'};
 let active=null,held=null,links=0,reads=0;
 const provisions=[];
 let state={enabled:true,time:'09:00',scheduleVersion};
 const files={};
 const stockTitle=sheetTitles.stock;
 const titles=Object.values(sheetTitles);
 const sheets=titles.map((title,sheetId)=>({properties:{title,sheetId,gridProperties:{rowCount:100,columnCount:100}}}));
 const lock=async(method,owner)=>{
  if(method==='acquire'){if(held)return false;held=owner;return true;}
  if(method==='release'&&held===owner){held=null;return true;}
  return false;
 };
 const store={
  async request(url){
   assert.equal(new URL(url).origin,env.SUPABASE_URL);
   return {ok:true,json:async()=>[{installation_id:id,app_origin:env.APP_ORIGIN,vercel_project_id:env.VERCEL_PROJECT_ID,google_service_account_email:env.GOOGLE_SERVICE_ACCOUNT_EMAIL}]};
  },
  async call(path,options){
   if(path.startsWith('consultor_sheet_binding?'))return active?[active]:[];
   assert.equal(path,'rpc/consultor_bind_sheet');links++;
   const b=JSON.parse(options.body);
   assert.equal(b.expected_version,active?.version??null);assert.equal(b.lock_owner,held);
   active={spreadsheet_id:b.new_sheet,title:b.new_title,tabs:b.new_tabs,version:randomUUID()};
   delete state.pendingChanges;
   delete state.reviewBindingVersion;
   return active.version;
  },
  async read(){return {state:structuredClone(state)};},
  async update(_,mutate){return mutate(state);}
 };
 const google=async(c,path,body,mode)=>{
  const file=files[c.fileId];
  if(!file)throw Object.assign(Error(),{response:{status:403}});
  if(mode==='provision'){
   assert.equal(path,':batchUpdate');assert.equal(body.requests.length,2);
   const [create,seed]=body.requests,tab=create.addSheet.properties;
   assert.equal(seed.updateCells.start.sheetId,tab.sheetId);assert.equal(seed.updateCells.start.rowIndex,0);
   provisions.push(body.requests);file.created=tab;return {};
  }
  assert.equal(mode,'read');reads++;
  const tabs=sheets.filter(({properties})=>properties.title!==file.missing).map(({properties})=>({
   properties:{...properties,title:file.aliases?.[properties.title]||properties.title},standard:properties.title
  }));
  if(file.created)tabs.push({properties:file.created,standard:file.created.title});
  const meta={spreadsheetId:c.fileId,properties:{title:c.fileId},sheets:tabs};
  if(path.startsWith(sheetMetadataPath)){
   const namedRanges=file.marker?[{name:file.marker,range:{sheetId:0,endRowIndex:1,endColumnIndex:1}}]:[];
   return {...meta,namedRanges};
  }
  assert.match(path,/rowData/);
  return {spreadsheetId:c.fileId,sheets:tabs.map(({properties,standard})=>{
   const entry=template[standard];
   const headers=entry.headers.map(formattedValue=>({formattedValue}));
   if(file.badHeader&&properties.title===stockTitle)headers[0]={formattedValue:'wrong'};
   const formulas=Array.from({length:entry.headers.length},(_,i)=>
    entry.formulas.includes(i)&&!file.missingFormula?{userEnteredValue:{formulaValue:'=IF($A2=0,0,'+JSON.stringify(file.aliases?.[sheetTitles.source]||sheetTitles.source).replaceAll("\"","'")+'!B2)'}}:{});
   return {properties,data:[{rowData:[{values:headers},{values:formulas}]}]};
  })};
 };
 const handler=createHandler({env,store,lock,verifyIdentity:async()=>({email:env.AUTH_ALLOWED_EMAILS,email_verified:true}),googleRequest:google});
 const service=new NotificationService({env,store,google,portfolioLock:lock,providers:{},clock:()=>new Date('2026-11-29T12:00:00Z')});
 async function invoke(fn,{body,cookie,query}={}){
  const res={headers:{},setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(value){this.body=value;}};
  await fn({method:body?'POST':'GET',headers:{origin:env.APP_ORIGIN,cookie},body,query},res);
  return res;
 }
 const call=(body,cookie)=>invoke(handler,{body,cookie});
 const login=async()=>(await call({operation:'login',credential:'fixture'})).headers['Set-Cookie'];
 return {files,marker,env,call,login,invoke,service,state,provisions,reads:()=>reads,links:()=>links};
}
const bind=(file,confirmation={})=>({operation:'bindSheet',link:'https://docs.google.com/spreadsheets/d/'+file+'/edit',...confirmation});

test('Instalación vacía: login, estado sin planilla y vinculación privada con validación de acceso, marca y estructura',async()=>{
 const a=installation('first'),b=installation('second');
 const cookie=await a.login();
 assert.ok(cookie);
 const initial=(await a.call(undefined,cookie)).body;
 assert.equal(initial.authenticated,true);assert.equal(initial.sheetLinked,false);
 assert.equal(initial.bindingMarker,a.marker);assert.equal(initial.sellerWritesEnabled,false);
 assert.equal((await a.call({operation:'snapshot'},cookie)).code,409);
 assert.equal(a.reads(),0);
 assert.equal((await a.call(bind('unauthorized_sheet'),cookie)).code,403);
 a.files.foreign={marker:b.marker};
 a.files.bad={marker:a.marker,badHeader:true};
 a.files.noformula={marker:a.marker,missingFormula:true};
 for(const [file,msg] of [['foreign',/otra instalación/],['bad',/encabezado/],['noformula',/fórmulas/]]){
  const result=await a.call(bind(file),cookie);
  assert.equal(result.code,409);assert.match(result.body.error,msg);
 }
 assert.equal(a.links(),0);
 a.files.own={marker:a.marker};
 assert.equal((await a.call(bind('own'))).code,401);
 const linked=await a.call(bind('own'),cookie);
 assert.equal(linked.code,200);assert.ok(linked.body.bindingVersion);
 assert.equal((await a.call(undefined,cookie)).body.bindingVersion,linked.body.bindingVersion);
 assert.equal((await b.call(undefined,cookie)).body.authenticated,false);
 assert.equal((await b.call(undefined,await b.login())).body.sheetLinked,false);
});

test('Reemplazo confirmado: falla segura y rechazo de una revisión y un enlace de la versión anterior',async()=>{
 const a=installation('replace'),cookie=await a.login();
 a.files.own={marker:a.marker};a.files.other={marker:a.marker};
 const {body:{bindingVersion}}=await a.call(bind('own'),cookie);
 assert.equal((await a.call(bind('other',{bindingVersion}),cookie)).code,409);
 assert.equal((await a.call(bind('invalid',{bindingVersion,confirmReplace:true}),cookie)).code,403);
 assert.equal((await a.call(undefined,cookie)).body.sheetTitle,'own');
 const result=await a.call(bind('other',{bindingVersion,confirmReplace:true}),cookie);
 assert.equal(result.code,200);assert.notEqual(result.body.bindingVersion,bindingVersion);
 assert.equal((await a.call({operation:'snapshot',bindingVersion},cookie)).code,409);
 const handler=createNotificationHandler({env:a.env,service:a.service});
 assert.equal((await a.invoke(handler,{cookie,query:{reviewLink:'true',bindingVersion}})).code,409);
 const results=await a.service.workflow.apply(a.env.AUTH_ALLOWED_EMAILS,'add',['id:123'],undefined,bindingVersion);
 assert.match(results[0].error,/cambió/);
});

test('Cron sin planilla registra la omisión y evita lecturas y envíos',async()=>{
 const a=installation('cron'),handler=createNotificationHandler({env:a.env,service:a.service});
 await a.service.run(scheduleVersion);
 assert.equal(a.state.dailyRun.status,'skipped');
 assert.equal(a.state.dailyRun.reason,'sheet_not_linked');
 await a.service.run(scheduleVersion);
 assert.equal(a.reads(),0);
 const response=await a.invoke(handler,{cookie:await a.login()});
 assert.equal(response.body.canReview,false);assert.equal(response.body.automaticStatus,'skipped');
});

test('Escaneo y asignación manual conservan el nombre real y usan el ID guardado',async()=>{
 const a=installation('aliases'),cookie=await a.login();
 a.files.own={marker:a.marker,aliases:{[sheetTitles.portfolio]:'Mi cartera',[sheetTitles.source]:'Datos MP'}};
 const payload=bind('own');
 const preview=await a.call({...payload,operation:'scanSheet'},cookie);
 assert.equal(preview.code,200);assert.deepEqual(preview.body.missing.sort(),['portfolio','source']);
 assert.equal((await a.call(payload,cookie)).code,409);
 const ids=Object.fromEntries(preview.body.available.map(tab=>[tab.title,tab.sheetId]));
 const linked=await a.call({...payload,tabs:{portfolio:ids['Mi cartera'],source:ids['Datos MP']}},cookie);
 assert.equal(linked.code,200);
 const metadata=await a.call({path:sheetMetadataPath,bindingVersion:linked.body.bindingVersion},cookie);
 assert.equal(metadata.code,200);
 const portfolio=metadata.body.sheets.find(tab=>tab.properties.title===sheetTitles.portfolio).properties;
 assert.equal(portfolio.sheetId,ids['Mi cartera']);assert.equal(portfolio.realTitle,'Mi cartera');
});

test('Crear una pestaña faltante exige confirmación, escribe solo la nueva y no vincula el archivo',async()=>{
 const a=installation('missing'),cookie=await a.login();
 a.files.own={marker:a.marker,missing:sheetTitles.stock};
 const payload={...bind('own'),operation:'createMissingTab',role:'stock'};
 assert.equal((await a.call(payload,cookie)).code,409);
 assert.equal(a.provisions.length,0);
 assert.equal((await a.call({...payload,confirmCreate:true},cookie)).code,200);
 assert.equal(a.provisions[0][0].addSheet.properties.title,sheetTitles.stock);
 assert.deepEqual(a.provisions[0][1].updateCells.rows[0].values.map(cell=>cell.userEnteredValue.stringValue),template[sheetTitles.stock].headers);
 assert.equal((await a.call(undefined,cookie)).body.sheetLinked,false);
 assert.equal((await a.call({...payload,confirmCreate:true},cookie)).code,409);
 assert.equal((await a.call(bind('own'),cookie)).code,200);
});
