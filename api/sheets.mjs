import {markSheetsChanged} from '../lib/notification-store.mjs';
/* Shared server connection, like MisionesMP. Never expose service credentials. */
import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {createGeocoder,coordinates,addressColumn} from '../lib/geolocation.mjs';
import {sheetLock} from './sheets-lock.mjs';
import portfolio from '../home.js';
export const FILE='1yKyxi4zM3XBVc7-XY3gDZ9TiWrdpbnTdoOUq5p9n73E';
const TABS={192864634:'Base Consultor App',500157585:'Points_ConsultoresApp',1266882678:'Links_ConsultoresApp'};
const CLIENT='503544568734-pb0dmd3mud6in8eeiigvpps8v26u6s5v.apps.googleusercontent.com';
const COOKIE='__Host-consultor-session';
const META='?fields=spreadsheetId,properties(title),sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))';
const googleClients=new Map();
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
function sellerMatches(rows,sellerId){
 const {id,e}=portfolio.mapPortfolioHeaders(rows[0]||[]);
 if(id<0||e<0)return [];
 const matches=[];
 for(let index=1;index<rows.length;index++){
  const row=rows[index],stableId=String(row[id]??'');
  const email=portfolio.normalizeAnswer(row[e]);
  const key=stableId.trim()?stableId:email?'sheet-mail:'+email:'';
  if(key!==sellerId)continue;
  if(!stableId.trim()&&rows.slice(1).filter(candidate=>portfolio.normalizeAnswer(candidate[e])===email).length!==1)return [];
  matches.push({row,index});
 }
 return matches;
}
const b64=value=>Buffer.from(value).toString('base64url');
function columnLetter(column){
 let label='';
 for(let index=column+1;index>0;index=Math.floor((index-1)/26))label=String.fromCharCode(65+(index-1)%26)+label;
 return label;
}
const visitCalendar = new Intl.DateTimeFormat('en-GB',{
 timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'
});
export function visitDateSerial(timestamp){
 const [day,month,year]=visitCalendar.format(timestamp).split('/').map(Number);
 return (Date.UTC(year,month-1,day)-Date.UTC(1899,11,30))/86400000;
}
export function sellerCellValue(column,value){return column>=7&&value.startsWith('=')?{formulaValue:value}:{stringValue:value};}
function config(env){return {source:alternateSource(env),email:env.GOOGLE_SERVICE_ACCOUNT_EMAIL,key:env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g,'\n'),secret:env.AUTH_SECRET,client:env.AUTH_GOOGLE_ID||CLIENT,origin:env.APP_ORIGIN||'https://consultor-app.vercel.app',allowed:(env.AUTH_ALLOWED_EMAILS||'eveleytes@gmail.com').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean)};}
function alternateSource(env){
 if(!env.CONSULTOR_SHEET_SOURCE)return null;
 try{
  const {fileId,portfolioId,stockId,linksId}=JSON.parse(env.CONSULTOR_SHEET_SOURCE);
  const ids=[portfolioId,stockId,linksId];
  if(!/^[\w-]+$/.test(fileId||'')||fileId===FILE||ids.some(id=>!Number.isInteger(id)||id<0)||new Set(ids).size!==3)return false;
  return {fileId,portfolioId,stockId,linksId,tabs:{[portfolioId]:'Base Consultor App',[stockId]:'Points_ConsultoresApp',[linksId]:'Links_ConsultoresApp'}};
 }catch{return false;}
}
const loginRequired=(env,c)=>env.CONSULTOR_REQUIRE_LOGIN==='true'||!!env.CONSULTOR_SHEET_SOURCE||c.allowed.length>1;
const sellerWritesAllowed=env=>env.GOOGLE_SELLER_WRITES_ENABLED!=='false';
function configured(c,requireLogin=false){return c.source!==false&&!!(c.email&&c.key&&c.allowed.length&&(!requireLogin||c.secret?.length>=32));}
function session(cookie,c){try{const raw=(cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);if(!raw)return null;const parts=raw.split('.');if(parts.length!==2)return null;const signature=createHmac('sha256',c.secret).update(parts[0]).digest(),supplied=Buffer.from(parts[1],'base64url');if(signature.length!==supplied.length||!timingSafeEqual(signature,supplied))return null;const value=JSON.parse(Buffer.from(parts[0],'base64url'));return value.exp>Date.now()/1000&&c.allowed.includes(value.email)?value:null;}catch{return null;}}
function cookieFor(email,c){const payload=b64(JSON.stringify({email,exp:Math.floor(Date.now()/1000)+7*86400}));return `${COOKIE}=${payload}.${createHmac('sha256',c.secret).update(payload).digest('base64url')}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`;}
function authorizeOperation(path,body,source){
 const tabs=source?.tabs||TABS;
 if(path===META){if(body!==undefined&&body!==null)throw fail('Metadatos inválidos.');return 'read';}
 if(path==='/values:batchGetByDataFilter'){
  if(body?.majorDimension!=='ROWS'||body?.valueRenderOption!=='FORMATTED_VALUE'||Object.keys(body).some(k=>!['dataFilters','majorDimension','valueRenderOption'].includes(k))||!Array.isArray(body.dataFilters)||body.dataFilters.length!==1)throw fail('Lectura no permitida.');
  const filter=body.dataFilters[0],r=filter.gridRange;
  if(Object.keys(filter).length!==1||!r||!Object.hasOwn(tabs,r.sheetId)||!Number.isInteger(r.sheetId)||r.startRowIndex!==0||Object.keys(r).some(k=>!['sheetId','startRowIndex','endRowIndex'].includes(k))||(r.endRowIndex!==undefined&&r.endRowIndex!==1))throw fail('Pestaña o intervalo no permitido.');
  return 'read';
 }
 const stockId=source?.stockId??500157585;
 const linksId=source?.linksId??1266882678;
 if(path!==':batchUpdate'||!Array.isArray(body?.requests)||!body.requests.length||body.requests.length>10000)throw fail('Operación no permitida.');
 for(const request of body.requests){
  if(Object.keys(request).length!==1)throw fail('Operación no permitida.');
  if(request.updateCells){const u=request.updateCells,r=u.range;
   if(!r||![stockId,linksId].includes(r.sheetId)||u.fields!=='userEnteredValue'||Object.keys(u).some(k=>!['range','rows','fields'].includes(k))||Object.keys(r).some(k=>!['sheetId','startRowIndex','endRowIndex','startColumnIndex','endColumnIndex'].includes(k)))throw fail('La cartera es de solo lectura.');
   const width=r.sheetId===stockId?9:5;
   if(![r.startRowIndex,r.endRowIndex,r.startColumnIndex,r.endColumnIndex].every(Number.isInteger)||r.startRowIndex<0||r.endRowIndex<=r.startRowIndex||r.endRowIndex>100000||r.startColumnIndex<0||r.endColumnIndex>width||r.endColumnIndex<=r.startColumnIndex||!Array.isArray(u.rows)||u.rows.length!==r.endRowIndex-r.startRowIndex)throw fail('Celdas no permitidas.');
   for(const row of u.rows){if(Object.keys(row).length!==1||!Array.isArray(row.values)||row.values.length!==r.endColumnIndex-r.startColumnIndex)throw fail('Formato de celdas no permitido.');for(const v of row.values)if(Object.keys(v).length!==1||!v.userEnteredValue||Object.keys(v.userEnteredValue).length!==1||typeof v.userEnteredValue.stringValue!=='string'||v.userEnteredValue.stringValue.length>50000)throw fail('Solo se guardan valores de texto.');}
  }else if(request.updateSheetProperties){const u=request.updateSheetProperties,p=u.properties;if(u.fields!=='gridProperties.rowCount'||![stockId,linksId].includes(p?.sheetId)||Object.keys(u).length!==2||Object.keys(p).length!==2||Object.keys(p.gridProperties||{}).length!==1||!Number.isInteger(p.gridProperties.rowCount)||p.gridProperties.rowCount<1||p.gridProperties.rowCount>100000)throw fail('Propiedades no permitidas.');}
  else throw fail('No se crean, renombran ni eliminan pestañas.');
 }
 return 'write';
}
async function defaultIdentity(credential,client){const {OAuth2Client}=await import('google-auth-library');const ticket=await new OAuth2Client(client).verifyIdToken({idToken:credential,audience:client});return ticket.getPayload();}
export async function readOnlyValues(tabs,body,request){
 const params=new URLSearchParams({majorDimension:body.majorDimension,valueRenderOption:body.valueRenderOption});
 for(const {gridRange:r} of body.dataFilters){
  if(!Object.hasOwn(tabs,r.sheetId))throw fail('Pestaña no permitida.');
  const title="'"+tabs[r.sheetId].replaceAll("'","''")+"'";
  let range=title;
  if(r.startColumnIndex!==undefined){
   let column='',index=r.startColumnIndex+1;
   while(index>0){index--;column=String.fromCharCode(65+index%26)+column;index=Math.floor(index/26);}
   range+='!'+column+(r.startRowIndex+1);
  }else if(r.endRowIndex!==undefined){range+='!'+(r.startRowIndex+1)+':'+r.endRowIndex;}
  params.append('ranges',range);
 }
 const result=await request('/values:batchGet?'+params);
 if(result.valueRanges?.length!==body.dataFilters.length)throw fail('Google no devolvió todas las pestañas solicitadas.',502);
 return {valueRanges:result.valueRanges.map((valueRange,index)=>({valueRange,dataFilters:[body.dataFilters[index]]}))};
}
async function defaultGoogle(c,path,body,mode){
 const {JWT}=await import('google-auth-library');
 const key=c.email+':'+mode+':'+Boolean(c.source);
 let auth=googleClients.get(key);
 if(!auth){auth=new JWT({email:c.email,key:c.key,scopes:[c.source&&mode!=='write'?'https://www.googleapis.com/auth/spreadsheets.readonly':'https://www.googleapis.com/auth/spreadsheets']});googleClients.set(key,auth);}
 const request=async(route,data)=>(await auth.request({url:'https://sheets.googleapis.com/v4/spreadsheets/'+(c.source?.fileId||FILE)+route,...(data==null?{method:'GET'}:{method:'POST',data}),timeout:15000})).data;
 if(c.source&&path==='/values:batchGetByDataFilter')return readOnlyValues(c.source.tabs,body,request);
 return request(path,body);
}
export function createHandler({env=process.env,verifyIdentity=defaultIdentity,googleRequest=defaultGoogle,lock=sheetLock,geocode=createGeocoder({env}),markChanged=markSheetsChanged}={}){let snapshot=null,snapshotAt=0,snapshotPending=null,generation=0;
const readValues=async(c,range,render='FORMATTED_VALUE')=>{const data=await googleRequest(c,'/values:batchGetByDataFilter',{dataFilters:[{gridRange:range}],majorDimension:'ROWS',valueRenderOption:render},'read');return data.valueRanges?.[0]?.valueRange?.values||[];};
const rawCell=async(c,row,column)=>String((await readValues(c,{sheetId:c.source?.portfolioId??192864634,startRowIndex:row,endRowIndex:row+1,startColumnIndex:column,endColumnIndex:column+1},'FORMULA'))[0]?.[0]??'');
const cellDetails=async(c,row,column)=>{
 const path='?ranges='+encodeURIComponent("'Base Consultor App'!"+columnLetter(column)+(row+1))+'&includeGridData=true&fields=sheets(data(rowData(values(userEnteredValue,userEnteredFormat(numberFormat)))))';
 const data=await googleRequest(c,path,null,'read');
 const cell=data.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0];
 const entered=cell?.userEnteredValue;
 if(!data.sheets)throw fail('No se pudo comprobar si la celda contiene una fórmula. No se modificó la planilla.',502);
 return {value:String(entered?.formulaValue??entered?.stringValue??entered?.numberValue??entered?.boolValue??''),hasFormula:typeof entered?.formulaValue==='string',...(typeof entered?.numberValue==='number'&&{dateFormat:cell.userEnteredFormat?.numberFormat?.type==='DATE'})};
};
const proof=(c,payload)=>{const data=b64(JSON.stringify(payload));return data+'.'+createHmac('sha256',c.secret||c.key).update(data).digest('base64url');};
const checkProof=(c,token,payload)=>{try{const [data,signature]=String(token||'').split('.'),decoded=JSON.parse(Buffer.from(data,'base64url'));return decoded.exp>Date.now()&&proof(c,decoded)===data+'.'+signature&&Object.entries(payload).every(([k,v])=>decoded[k]===v);}catch{return false;}};
return async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const send=(status,value)=>res.status(status).json(value),c=config(env);
 const tabs=c.source?.tabs||TABS;
 try{
  if(req.method==='GET'){const required=loginRequired(env,c),ready=configured(c,required),authenticated=ready&&!!session(req.headers.cookie,c);return send(200,{configured:ready,authenticated,loginRequired:required,connectionReady:ready&&!required,privateStateEnabled:!!(env.SUPABASE_URL&&env.SUPABASE_SERVICE_ROLE_KEY),clientId:c.client,sellerWritesEnabled:authenticated&&sellerWritesAllowed(env),readOnlySource:!!c.source});}
  if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return send(405,{error:'Método no permitido.'});}
  if(!configured(c,loginRequired(env,c)))return send(503,{error:'Falta configurar la conexión compartida en Vercel.'});
  if(req.headers.origin!==c.origin)throw fail('Origen no autorizado.',403);
  const body=typeof req.body==='string'?JSON.parse(req.body):req.body;if(!body||Buffer.byteLength(JSON.stringify(body))>2000000)throw fail('Solicitud inválida.');
  if(body.operation==='login'){
   if(!c.secret||c.secret.length<32)throw fail('El ingreso individual todavía no está habilitado.',503);
   if(typeof body.credential!=='string'||body.credential.length>10000)throw fail('Credencial inválida.',401);
   let user;try{user=await verifyIdentity(body.credential,c.client);}catch{throw fail('No se pudo verificar la cuenta de Google.',401);}
   const email=user?.email?.trim().toLowerCase();if(!user?.email_verified||!c.allowed.includes(email))throw fail('Esta cuenta no está autorizada para Consultor App.',403);
   res.setHeader('Set-Cookie',cookieFor(email,c));return send(200,{authenticated:true});
  }
  if(loginRequired(env,c)&&!session(req.headers.cookie,c))throw fail('Ingresá con tu cuenta de Google para consultar la planilla.',401);
  if(body.operation==='logout'){res.setHeader('Set-Cookie',`${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);return send(200,{authenticated:false});}
  if(body.operation==='geolocateSellers'){
   const targets=body.targets,sheetId=c.source?.portfolioId??192864634;
   if(Object.keys(body).some(k=>!['operation','targets'].includes(k))||!Array.isArray(targets)||!targets.length||targets.length>5||
      targets.some(t=>!t||typeof t.id!=='string'||!t.id||t.id.length>200||!Number.isInteger(t.row)||t.row<1||t.row>100000))throw fail('Solicitud de ubicación inválida.');
   const dataFilters=[0,...targets.map(t=>t.row)].map(row=>({gridRange:{sheetId,startRowIndex:row,endRowIndex:row+1}}));
   const data=await googleRequest(c,'/values:batchGetByDataFilter',{dataFilters,majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'},'read');
   const values=data.valueRanges?.map(r=>r.valueRange?.values?.[0]||[])||[];
   const headers=values[0]||[],addressIndex=addressColumn(headers),latIndex=headers.findIndex(h=>/^lat(?:log|long)$/i.test(String(h).trim()));
   const results=await Promise.all(targets.map(async({id,row},i)=>{
    const candidate=values[i+1]||[];
    if(sellerMatches([headers,candidate],id).length!==1)return {sellerId:id,address:'',status:'unavailable',coordinates:null};
    const address=String(candidate[addressIndex]??''),lat=String(candidate[latIndex]??'').trim();
    const location=latIndex<0||lat?{status:coordinates(lat)?'primary':'unresolved',coordinates:null}:await geocode(address);
    return {sellerId:id,address,...location};
   }));
   return send(200,{results});
  }
  if(body.operation==='formulaConsent'){
   const {sellerId,column,expected,value,header,step,token}=body;
   if(Object.keys(body).some(k=>!['operation','sellerId','column','expected','value','header','step','token'].includes(k))||typeof sellerId!=='string'||!sellerId||sellerId.length>200||!Number.isInteger(column)||column<0||column>14||typeof expected!=='string'||typeof value!=='string'||value.length>10000||typeof header!=='string'||![1,2].includes(step))throw fail('Confirmación inválida.');
   const rows=await readValues(c,{sheetId:c.source?.portfolioId??192864634,startRowIndex:0}),matches=sellerMatches(rows,sellerId);
   if(matches.length!==1||rows[0]?.[column]!==header)throw fail('Cambió el comercio o el campo. Actualizá antes de guardar.',409);
   const cell=await cellDetails(c,matches[0].index,column);if(!cell.hasFormula||cell.value!==expected)throw fail('La fórmula cambió. Cerrá la edición y revisá el dato.',409);
   const binding={sellerId,column,expected,value,header};
   if(step===2&&!checkProof(c,token,{...binding,step:1}))throw fail('Falta la primera confirmación de la fórmula.',409);
   return send(200,{token:proof(c,{...binding,step,exp:Date.now()+300000})});
  }
  if(body.operation==='sellerCell'){

   if(Object.keys(body).some(k=>!['operation','sellerId','column'].includes(k))||typeof body.sellerId!=='string'||!body.sellerId||body.sellerId.length>200||!Number.isInteger(body.column)||body.column<0||body.column>14)throw fail('Solo se editan celdas de A a O.');
   const rows=await readValues(c,{sheetId:c.source?.portfolioId??192864634,startRowIndex:0});const matches=sellerMatches(rows,body.sellerId);
   if(matches.length!==1)throw fail('No se encuentra un comercio único con ese ID.',409);
   return send(200,{...await cellDetails(c,matches[0].index,body.column),header:String(rows[0]?.[body.column]??'')});
  }
  if(body.operation==='sellerCells'){
   const {sellerId,columns}=body;
   if(typeof sellerId!=='string'||!sellerId||sellerId.length>200||!Array.isArray(columns)||!columns.length||columns.length>15||new Set(columns).size!==columns.length||columns.some(c=>!Number.isInteger(c)||c<0||c>14))throw fail('Solo se consultan celdas de A a O.');
   const rows=await readValues(c,{sheetId:c.source?.portfolioId??192864634,startRowIndex:0});
   const matches=sellerMatches(rows,sellerId);
   if(matches.length!==1)throw fail('No se encuentra un comercio único con ese ID.',409);
   const row=matches[0].index+1;
   const range=encodeURIComponent("'Base Consultor App'!A"+row+":O"+row);
   const data=await googleRequest(c,'?ranges='+range+'&includeGridData=true&fields=sheets(data(rowData(values(userEnteredValue))))',undefined,'read');
   const cells=data.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values;
   if(!Array.isArray(cells))throw fail('No se pudieron leer los datos de la ficha.',502);
   return send(200,{cells:columns.map(column=>{
    const value=cells[column]?.userEnteredValue;
    return {column,header:String(rows[0]?.[column]??''),value:String(value?.formulaValue??value?.stringValue??value?.numberValue??value?.boolValue??''),hasFormula:typeof value?.formulaValue==='string'};
   })});
  }
  if(body.operation==='editSeller'||body.operation==='recordSurveyVisit'){
   if(!session(req.headers.cookie,c))throw fail('Ingresá con Google para editar Base Consultor App.',401);
   if(!sellerWritesAllowed(env))throw fail('La edición de Base Consultor App está deshabilitada.',503);
   const visit=body.operation==='recordSurveyVisit',{sellerId,expected,header}=body;
   let {column,value}=body;
   if(typeof sellerId!=='string'||!sellerId||sellerId.length>200)throw fail('Comercio inválido.');
   if(visit){
    if(Object.keys(body).some(k=>!['operation','sellerId','clickedAt'].includes(k))||!Number.isSafeInteger(body.clickedAt)||Math.abs(Date.now()-body.clickedAt)>300000)throw fail('La fecha de la visita no es válida.');
    value=String(visitDateSerial(body.clickedAt));
   }else if(Object.keys(body).some(k=>!['operation','sellerId','column','value','expected','header','formulaApproval'].includes(k))||!Number.isInteger(column)||column<0||column>14||typeof value!=='string'||value.length>10000||typeof expected!=='string'||typeof header!=='string')throw fail('Solo se editan celdas de A a O.');
   if(c.source){
    const meta=await googleRequest(c,META,undefined,'read');
    if(meta.spreadsheetId!==c.source.fileId||!meta.sheets?.some(tab=>tab.properties?.sheetId===c.source.portfolioId&&tab.properties?.title==='Base Consultor App'))throw fail('No se pudo verificar la pestaña de destino.',409);
   }
   const owner=randomUUID();if(!await lock('acquire',owner))throw fail('Otro guardado está en curso o pendiente de confirmar. Actualizá antes de reintentar.',409);
   let writing=false,confirmed=false;
   try{
    const read=()=>readValues(c,{sheetId:c.source?.portfolioId??192864634,startRowIndex:0});
    const rows=await read();const {id:idColumn,e:emailColumn}=portfolio.mapPortfolioHeaders(rows[0]||[]);
    if(visit){
     const columns=(rows[0]||[]).flatMap((title,i)=>portfolio.normalizeAnswer(title).replace(/\s+/g,' ')==='visita presencial'?[i]:[]);
     if(columns.length!==1)throw fail('Debe haber una única columna «Visita presencial» en Base Consultor App.',409);
     column=columns[0];
    }else if(idColumn<15||emailColumn!==0||String(rows[0]?.[column]??'')!==header)throw fail('Cambió la estructura de BaseApp. Actualizá antes de guardar.',409);
    const matches=sellerMatches(rows,sellerId);
    if(matches.length!==1)throw fail('No se encuentra un comercio único con ese ID.',409);
    const {index}=matches[0],original=await cellDetails(c,index,column);
    if(!visit&&original.value!==expected)throw fail('Este dato cambió en Sheets u otro dispositivo. Cerrá la edición y revisá el valor actualizado.',409);
    if(column===0&&(!value.trim()||rows.some((r,i)=>i>0&&i!==index&&String(r[0]??'').trim().toLowerCase()===value.trim().toLowerCase())))throw fail('El mail es obligatorio y no puede repetirse.');
    if(value===original.value&&(!visit||original.dateFormat)){confirmed=true;return send(200,{saved:true,row:matches[0].row});}
    if(!visit&&original.hasFormula&&!checkProof(c,body.formulaApproval,{sellerId,column,expected,value,header,step:2}))throw fail('El campo contiene una fórmula. Se requieren ambas confirmaciones antes de reemplazarla o eliminarla.',409);
    if(!await lock('mark',owner))throw fail('Venció la protección del guardado. No se modificó la planilla.',409);writing=true;
    generation++;snapshot=null;snapshotAt=0;snapshotPending=null;
    const cell=visit?{
    userEnteredValue:{numberValue:Number(value)},
    userEnteredFormat:{numberFormat:{type:'DATE',pattern:'dd/mm/yyyy'}}
   }:{userEnteredValue:sellerCellValue(column,value)};
   const fields=visit?'userEnteredValue,userEnteredFormat.numberFormat':'userEnteredValue';
   try{await googleRequest(c,':batchUpdate',{requests:[{updateCells:{range:{sheetId:c.source?.portfolioId??192864634,startRowIndex:index,endRowIndex:index+1,startColumnIndex:column,endColumnIndex:column+1},rows:[{values:[cell]}],fields}}]},'write');}
    catch(error){if([400,401,403,404].includes(error.response?.status))confirmed=true;throw fail('No se pudo confirmar el guardado en Google. Revisá BaseApp antes de volver a guardar.',502);}
    const [[row],savedValue]=await Promise.all([
     readValues(c,{sheetId:c.source?.portfolioId??192864634,startRowIndex:index,endRowIndex:index+1}),
     rawCell(c,index,column)
    ]);
    const verified=row&&(column===0?String(row[0]??'').trim().toLowerCase()===value.trim().toLowerCase():sellerMatches([rows[0],row],sellerId).length===1);
    if(!verified||savedValue!==value)throw fail('Google recibió el cambio, pero el dato volvió a cambiar. Revisá BaseApp antes de reintentar.',409);
    confirmed=true;
    const sheetRevision=c.source?await markChanged(env,singleConsultant(env),c.source.fileId):null;
    return send(200,{saved:true,row,sheetRevision});
   }finally{if(!writing||confirmed){if(!await lock('release',owner))throw fail('El dato se guardó, pero no se pudo cerrar la protección. Revisá antes de reintentar.',503);}}
  }
  if(body.operation==='snapshot'){
   if(Object.keys(body).some(k=>!['operation','fresh'].includes(k))||(body.fresh!==undefined&&typeof body.fresh!=='boolean'))throw fail('Solicitud inválida.');
   if(!body.fresh&&snapshot&&Date.now()-snapshotAt<30000)return send(200,snapshot);
   if(!snapshotPending){const version=generation;const pending=googleRequest(c,'/values:batchGetByDataFilter',{dataFilters:Object.keys(tabs).map(id=>({gridRange:{sheetId:Number(id),startRowIndex:0}})),majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'},'read').then(data=>{
    const result={};for(const [id,key] of [[c.source?.portfolioId??192864634,'portfolio'],[c.source?.stockId??500157585,'stock'],[c.source?.linksId??1266882678,'links']]){const range=data.valueRanges?.find(r=>r.dataFilters?.some(f=>f.gridRange&&(f.gridRange.sheetId??0)===id));if(!range)throw fail('Google no devolvió todas las pestañas configuradas.',502);result[key]=range.valueRange?.values||[];}
    if(version===generation){snapshot=result;snapshotAt=Date.now();}return result;
   });snapshotPending=pending;pending.finally(()=>{if(snapshotPending===pending)snapshotPending=null;}).catch(()=>{});}
   return send(200,await snapshotPending);
  }
  const mode=authorizeOperation(body.path,body.body,c.source);
  if(mode==='write'){generation++;snapshot=null;snapshotAt=0;snapshotPending=null;}
  if(mode==='write'&&c.source){
   const meta=await googleRequest(c,META,undefined,'read');
   const ids=new Set(body.body.requests.map(request=>request.updateCells?.range.sheetId??request.updateSheetProperties.properties.sheetId));
   if(meta.spreadsheetId!==c.source.fileId||[...ids].some(id=>!meta.sheets?.some(tab=>tab.properties?.sheetId===id&&tab.properties.title===tabs[id])))throw fail('No se pudieron verificar las pestañas de destino.',409);
  }
  let data;try{data=await googleRequest(c,body.path,body.body,mode);}catch(error){
   const status=error.response?.status;
   if(c.source&&body.path===META){
    const googleError=error.response?.data?.error;
    const reasons=[...(Array.isArray(googleError?.details)?googleError.details:[]),...(Array.isArray(googleError?.errors)?googleError.errors:[])].map(item=>item?.reason);
    const reason=['ACCESS_TOKEN_SCOPE_INSUFFICIENT','SERVICE_DISABLED','API_DISABLED','insufficientPermissions','forbidden','accessNotConfigured','rateLimitExceeded','userRateLimitExceeded'].find(value=>reasons.includes(value))||'SIN_DETALLE';
    const code=[400,401,403,404,429,500,502,503].includes(status)?status:'sin respuesta';
    throw fail(`Google rechazó la lectura (${code}, ${reason}).`,502);
   }
   throw fail(status===403?'La cuenta de servicio no tiene acceso a la planilla. Revisá Compartir.':status===404?'No se encuentra la planilla configurada.':'Google no pudo completar la operación. Actualizá antes de reintentar.',502);
  }
  if(body.path===META&&c.source&&data.spreadsheetId!==c.source.fileId)throw fail('No se pudo verificar la planilla nueva.',502);
  if(body.path===META){data={...data,sheets:(data.sheets||[]).filter(s=>Object.hasOwn(tabs,s.properties?.sheetId))};for(const [id,title] of Object.entries(tabs))if(!data.sheets.some(s=>s.properties.sheetId===Number(id)&&s.properties.title===title))throw fail('Cambió el nombre o ID de una pestaña configurada.',409);}
  if(mode==='write'&&c.source)data={...data,sheetRevision:await markChanged(env,singleConsultant(env),c.source.fileId)};
  return send(200,data);
 }catch(error){
  if(error.response?.status===429){res.setHeader('Retry-After','60');return send(429,{error:'Google Sheets alcanzó el límite temporal de lecturas. Esperá un minuto antes de volver a intentar.'});}
  if(Number.isInteger(error.response?.status))return send(502,{error:'Google Sheets rechazó la operación (HTTP '+error.response.status+').'});
  return send(error.status||400,{error:error.status?error.message:'Solicitud inválida.'});
 }
};}
// Reused by server-only APIs; never accept an owner supplied by the browser.
export {config as serverConfig,session as readSession,defaultGoogle as googleRequest};
export function singleConsultant(env=process.env){
 const c=config(env);
 const owner=env.AUTH_PRIMARY_EMAIL?.trim().toLowerCase();
 if(owner&&c.allowed.includes(owner))return owner;
 if(c.allowed.length!==1)throw fail('Las funciones de un solo consultor requieren exactamente una cuenta autorizada.',503);
 return c.allowed[0];
}
export function requireConsultant(req,env=process.env,{shared=false}={}){
 const c=config(env),owner=singleConsultant(env),identity=session(req.headers.cookie,c);
 if(loginRequired(env,c)){
  if(!identity)throw fail('Ingresá con la cuenta autorizada.',401);
  if(!shared&&identity.email!==owner)throw fail('Esta función está disponible para la cuenta principal.',403);
 }
 else if(!configured(c))throw fail('Falta configurar la conexión compartida en Vercel.',503);
 if(req.method!=='GET'&&req.headers.origin!==c.origin)throw fail('Origen no autorizado.',403);
 return owner;
}
export default createHandler();
