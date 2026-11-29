import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHandler,googleRequest,serverConfig,sheetMetadataPath,sheetTitles} from '../api/sheets.mjs';
import {NotificationStore} from '../lib/notification-store.mjs';
import gateway from '../sheets-gateway.js';
import {fixtureEnv,supabaseFixture,installationBinding} from './installation-fixtures.mjs';

function installation(name,ids){
 const env={...fixtureEnv,AUTH_ALLOWED_EMAILS:'shared-owner@example.invalid',
  APP_ORIGIN:'https://'+name+'.example.invalid',GOOGLE_SPREADSHEET_ID:'spreadsheet_'+name,
  AUTH_GOOGLE_ID:'oauth-'+name,GOOGLE_SERVICE_ACCOUNT_EMAIL:name+'@example.invalid',
  ...supabaseFixture(name)};
 const [portfolio,stock,links,source]=ids;
 const sheets=Object.entries({portfolio,stock,links,source}).map(([role,sheetId])=>({properties:{sheetId,title:sheetTitles[role]}}));
 const writes=[];
 let responseId=env.GOOGLE_SPREADSHEET_ID;
 const handler=createHandler({env,
  verifyIdentity:async(token,clientId)=>{
   assert.equal(clientId,env.AUTH_GOOGLE_ID);
   if(token!==clientId)throw Error('Wrong audience');
   return {email:env.AUTH_ALLOWED_EMAILS,email_verified:true};
  },
  googleRequest:async(config,path,body,mode)=>{
   assert.equal(config.fileId,env.GOOGLE_SPREADSHEET_ID);
   assert.equal(config.email,env.GOOGLE_SERVICE_ACCOUNT_EMAIL);
   if(path===sheetMetadataPath)return {spreadsheetId:responseId,sheets};
   if(mode==='write'){writes.push(body);return {};}
   return {valueRanges:body.dataFilters.map(({gridRange})=>({dataFilters:[{gridRange}],valueRange:{values:[
    gridRange.sheetId===stock?gateway.STOCK_HEADERS:gridRange.sheetId===links?gateway.LINK_HEADERS:['Mail','Cust_id comercio']
   ]}}))};
  }
 });
 async function call(body,cookie=''){
  const res={headers:{},setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},json(data){this.data=data;}};
  await handler({method:'POST',headers:{origin:env.APP_ORIGIN,cookie},body},res);return res;
 }
 return {env,ids,writes,call,simulateWrongSheet:id=>{responseId=id;}};
}

const edit=sheetId=>({path:':batchUpdate',body:{requests:[{
 updateCells:{range:{sheetId,startRowIndex:1,endRowIndex:2,startColumnIndex:0,endColumnIndex:1},
  fields:'userEnteredValue',rows:[{values:[{userEnteredValue:{stringValue:'synthetic'}}]}]}
}]}});

test('Dos instalaciones resuelven sus propios IDs y el servidor rechaza anónimos, sesiones y recursos cruzados',async()=>{
 const a=installation('a',[41,42,43,44]),b=installation('b',[91,92,93,94]);
 assert.equal((await a.call({operation:'snapshot'})).code,401);
 assert.equal((await b.call({operation:'login',credential:a.env.AUTH_GOOGLE_ID})).code,401);
 const login=async f=>(await f.call({operation:'login',credential:f.env.AUTH_GOOGLE_ID})).headers['Set-Cookie'];
 const ca=await login(a),cb=await login(b);
 assert.equal((await b.call({operation:'snapshot'},ca)).code,401);
 assert.equal((await a.call(edit(b.ids[1]),ca)).code,400);
 assert.equal((await b.call(edit(b.ids[3]),cb)).code,400);
 assert.equal((await a.call({operation:'snapshot',spreadsheetId:b.env.GOOGLE_SPREADSHEET_ID},ca)).code,400);
 assert.equal((await a.call(edit(a.ids[1]),ca)).code,200);
 assert.equal((await b.call(edit(b.ids[1]),cb)).code,200);
 a.simulateWrongSheet(b.env.GOOGLE_SPREADSHEET_ID);
 assert.equal((await a.call(edit(a.ids[1]),ca)).code,409);
 assert.equal(a.writes.length,1);assert.equal(b.writes.length,1);
});

test('Una URL y credencial de Supabase de otra instalación no permiten leer ni escribir su estado',async()=>{
 const a=installation('a',[1,2,3,4]),b=installation('b',[5,6,7,8]);
 const traffic=[];
 const request=async(url,options)=>{
  const u=new URL(url),env=u.origin===a.env.SUPABASE_URL?a.env:b.env;
  traffic.push({origin:u.origin,path:u.pathname,method:options.method||'GET'});
  if(u.pathname.endsWith('/consultor_installation')){
   assert.equal(options.headers.apikey,env.SUPABASE_SERVICE_ROLE_KEY);
   return {ok:true,json:async()=>[{...installationBinding(env)}]};
  }
  return {ok:true,json:async()=>[{revision:1,state:{fixture:env.GOOGLE_SPREADSHEET_ID}}]};
 };
 const owner=a.env.AUTH_ALLOWED_EMAILS;
 assert.equal((await new NotificationStore(a.env,request).read(owner)).state.fixture,a.env.GOOGLE_SPREADSHEET_ID);
 assert.equal((await new NotificationStore(b.env,request).read(owner)).state.fixture,b.env.GOOGLE_SPREADSHEET_ID);
 const wrong={...a.env,SUPABASE_URL:b.env.SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY:b.env.SUPABASE_SERVICE_ROLE_KEY};
 traffic.length=0;
 const crossed=new NotificationStore(wrong,request);
 await assert.rejects(crossed.read(owner),/no corresponde/);
 await assert.rejects(crossed.update(owner,()=>assert.fail('No debe modificar estado')),/no corresponde/);
 await assert.rejects(new NotificationStore({...a.env,GOOGLE_SERVICE_ACCOUNT_EMAIL:b.env.GOOGLE_SERVICE_ACCOUNT_EMAIL},request).read(owner),/no corresponde/);
 assert.equal(traffic.length,3);
 assert.ok(traffic.every(call=>call.path.endsWith('/consultor_installation')&&call.method==='GET'));
 const saved=globalThis.fetch;
 try{
  globalThis.fetch=request;
  await assert.rejects(googleRequest(serverConfig(wrong),sheetMetadataPath,undefined,'read'),/no corresponde/);
  await assert.rejects(googleRequest(serverConfig({...a.env,GOOGLE_SPREADSHEET_ID:b.env.GOOGLE_SPREADSHEET_ID}),':batchUpdate',{},'write'),/no corresponde/);
 }finally{globalThis.fetch=saved;}
});

test('Rechaza host ajeno, clave cruzada y variables copiadas a otro Vercel antes de toda solicitud',async()=>{
 const a=installation('a',[1,2,3,4]),b=installation('b',[5,6,7,8]);
 const request=async()=>assert.fail('No se debe enviar la credencial');
 for(const override of [
  {SUPABASE_URL:'https://unexpected.example.invalid'},
  {SUPABASE_URL:b.env.SUPABASE_URL},
  {VERCEL:'1',VERCEL_PROJECT_ID:'prj_b',INSTALLATION_VERCEL_PROJECT_ID:'prj_a'},
  {VERCEL:'1',VERCEL_PROJECT_ID:undefined}
 ])await assert.rejects(new NotificationStore({...a.env,...override},request).read(a.env.AUTH_ALLOWED_EMAILS));
});
