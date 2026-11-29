/* Shared server connection. Never expose service credentials. */
import {createHash,createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {createGeocoder,coordinates,addressColumn} from '../lib/geolocation.mjs';
import {sheetLock} from './sheets-lock.mjs';
import {privateSupabase,assertSupabaseBinding} from '../lib/private-supabase.mjs';
import {readBinding,bindingStore,spreadsheetFromLink} from '../lib/sheet-binding.mjs';
import template from '../lib/sheet-template.json' with {type:'json'};
import {indexMerchants} from '../lib/portfolio-changes.mjs';
import sheetGateway from '../sheets-gateway.js';
export const sheetTitles=Object.freeze({portfolio:'Base Consultor App',stock:'Points_ConsultoresApp',links:'Links_ConsultoresApp',source:'Base importada',archive:'ComerciosEliminados'});
const COOKIE='__Host-consultor-session';
export const sheetMetadataPath='?fields=spreadsheetId,properties(title),sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))';
const googleClients=new Map();
const writableHeaders={stock:sheetGateway.STOCK_HEADERS,links:sheetGateway.LINK_HEADERS};
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const b64=value=>Buffer.from(value).toString('base64url');
export function sellerCellValue(column,value){return column>=7&&value.startsWith('=')?{formulaValue:value}:{stringValue:value};}
function config(env){
 return {fileId:env.GOOGLE_SPREADSHEET_ID,installationProject:env.GOOGLE_SPREADSHEET_ID?null:env.INSTALLATION_VERCEL_PROJECT_ID,supabase:privateSupabase(env),test:env.CONSULTOR_ENV==='test',
  email:env.GOOGLE_SERVICE_ACCOUNT_EMAIL,key:env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g,'\n'),
  secret:env.AUTH_SECRET,client:env.AUTH_GOOGLE_ID,origin:env.APP_ORIGIN,
  allowed:(env.AUTH_ALLOWED_EMAILS||'').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean)};
}
const installationAudience=c=>JSON.stringify([c.origin,c.installationProject||c.fileId,c.client]);
const sellerWritesAllowed=env=>env.CONSULTOR_ENV!=='test'&&env.GOOGLE_SELLER_WRITES_ENABLED==='true';
function configured(c){
 try{return (c.fileId?/^[\w-]+$/.test(c.fileId):!!c.supabase)&&!!c.email&&!!c.key&&!!c.client&&c.allowed.length===1&&c.secret?.length>=32&&new URL(c.origin).protocol==='https:'&&new URL(c.origin).origin===c.origin;}
 catch{return false;}
}
export async function readSheetLayout(c,google,required){
 if(!/^[\w-]+$/.test(c.fileId||''))throw fail('Falta configurar GOOGLE_SPREADSHEET_ID.',503);
 const meta=await google(c,sheetMetadataPath+(c.marker?','+markerFields:''),undefined,'read');
 if(meta?.spreadsheetId!==c.fileId)throw fail('Google no confirmó la identidad de la planilla configurada.',409);
 const sheets=meta.sheets||[],tabs={};
 for(const role of required){
  const expected=c.tabs?.[role];
  const selected=sheets.filter(({properties:p})=>Number.isInteger(p?.sheetId)&&(expected===undefined?p.title===sheetTitles[role]:p.sheetId===expected));
  if(selected.length!==1)throw fail('No se pudo identificar la pestaña '+sheetTitles[role]+'.',409);
  const tab=selected[0].properties;
  tabs[role]={...tab,realTitle:tab.title,title:sheetTitles[role]};
 }
 if(new Set(Object.values(tabs).map(tab=>tab.sheetId)).size!==required.length)throw fail('La estructura de pestañas no es válida.',409);
 if(c.marker)checkMarker(meta,c.marker);
 return {meta,tabs};
}
function session(cookie,c){try{const raw=(cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);if(!raw)return null;const parts=raw.split('.');if(parts.length!==2)return null;const signature=createHmac('sha256',c.secret).update(parts[0]).digest(),supplied=Buffer.from(parts[1],'base64url');if(signature.length!==supplied.length||!timingSafeEqual(signature,supplied))return null;const value=JSON.parse(Buffer.from(parts[0],'base64url'));return value.aud===installationAudience(c)&&value.exp>Date.now()/1000&&c.allowed.includes(value.email)?value:null;}catch{return null;}}
function cookieFor(email,c){const payload=b64(JSON.stringify({email,aud:installationAudience(c),exp:Math.floor(Date.now()/1000)+7*86400}));return `${COOKIE}=${payload}.${createHmac('sha256',c.secret).update(payload).digest('base64url')}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800`;}
function authorizeOperation(path,body,tabs){
 if(path===sheetMetadataPath){if(body!==undefined&&body!==null)throw fail('Metadatos inválidos.');return 'read';}
 if(path==='/values:batchGetByDataFilter'){
  if(body?.majorDimension!=='ROWS'||body?.valueRenderOption!=='FORMATTED_VALUE'||Object.keys(body).some(k=>!['dataFilters','majorDimension','valueRenderOption'].includes(k))||!Array.isArray(body.dataFilters)||body.dataFilters.length!==1)throw fail('Lectura no permitida.');
  const filter=body.dataFilters[0],r=filter.gridRange;
  if(Object.keys(filter).length!==1||!r||!Object.values(tabs).some(tab=>tab.sheetId===r.sheetId)||!Number.isInteger(r.sheetId)||r.startRowIndex!==0||Object.keys(r).some(k=>!['sheetId','startRowIndex','endRowIndex'].includes(k))||(r.endRowIndex!==undefined&&r.endRowIndex!==1))throw fail('Pestaña o intervalo no permitido.');
  return 'read';
 }
 if(path!==':batchUpdate'||!Array.isArray(body?.requests)||!body.requests.length||body.requests.length>10000)throw fail('Operación no permitida.');
 for(const request of body.requests){
  if(Object.keys(request).length!==1)throw fail('Operación no permitida.');
  if(request.updateCells){const u=request.updateCells,r=u.range;
   if(!r||![tabs.stock.sheetId,tabs.links.sheetId].includes(r.sheetId)||u.fields!=='userEnteredValue'||Object.keys(u).some(k=>!['range','rows','fields'].includes(k))||Object.keys(r).some(k=>!['sheetId','startRowIndex','endRowIndex','startColumnIndex','endColumnIndex'].includes(k)))throw fail('La cartera es de solo lectura.');
   const width=r.sheetId===tabs.stock.sheetId?9:5;
   if(![r.startRowIndex,r.endRowIndex,r.startColumnIndex,r.endColumnIndex].every(Number.isInteger)||r.startRowIndex<0||r.endRowIndex<=r.startRowIndex||r.endRowIndex>100000||r.startColumnIndex<0||r.endColumnIndex>width||r.endColumnIndex<=r.startColumnIndex||!Array.isArray(u.rows)||u.rows.length!==r.endRowIndex-r.startRowIndex)throw fail('Celdas no permitidas.');
   for(const row of u.rows){if(Object.keys(row).length!==1||!Array.isArray(row.values)||row.values.length!==r.endColumnIndex-r.startColumnIndex)throw fail('Formato de celdas no permitido.');for(const v of row.values)if(Object.keys(v).length!==1||!v.userEnteredValue||Object.keys(v.userEnteredValue).length!==1||typeof v.userEnteredValue.stringValue!=='string'||v.userEnteredValue.stringValue.length>50000)throw fail('Solo se guardan valores de texto.');}
  }else if(request.updateSheetProperties){const u=request.updateSheetProperties,p=u.properties;if(u.fields!=='gridProperties.rowCount'||![tabs.stock.sheetId,tabs.links.sheetId].includes(p?.sheetId)||Object.keys(u).length!==2||Object.keys(p).length!==2||Object.keys(p.gridProperties||{}).length!==1||!Number.isInteger(p.gridProperties.rowCount)||p.gridProperties.rowCount<1||p.gridProperties.rowCount>100000)throw fail('Propiedades no permitidas.');}
  else throw fail('No se crean, renombran ni eliminan pestañas.');
 }
 return 'write';
}

async function layoutRows(c,google){
 const roles=['portfolio','source','archive','stock','links'];
 const {tabs,meta}=await readSheetLayout(c,google,roles);
 const query=new URLSearchParams({fields:'spreadsheetId,sheets(properties(sheetId),data(rowData(values(formattedValue,userEnteredValue))))'});
 for(const role of roles)query.append('ranges',quotedTab(tabs[role].realTitle)+'!1:2');
 const result=await google(c,'?'+query,undefined,'read');
 if(result?.spreadsheetId!==c.fileId||result.sheets?.length!==roles.length)
  throw fail('Google no confirmó la estructura de la planilla configurada.',409);
 const [portfolio,source,archive,stock,links]=roles.map(role=>
  result.sheets.find(sheet=>(sheet.properties?.sheetId??0)===tabs[role].sheetId)?.data?.[0]?.rowData||[]);
 const headersOf=rows=>(rows[0]?.values||[]).map(cell=>cell.formattedValue??'');
 const headers=headersOf(portfolio);
 return {tabs,meta,rows:[portfolio,source,archive,stock,links],roles,headersOf,headers};
}
const markerFields='namedRanges(name,range(sheetId,startRowIndex,endRowIndex,startColumnIndex,endColumnIndex))';
const quotedTab=title=>"'"+title.replaceAll("'","''")+"'";
function checkMarker(identity,marker,optional=false){
 const markers=(identity.namedRanges||[]).filter(range=>/^CONSULTOR_APP_/i.test(range.name||''));
 if(markers.some(range=>range.name!==marker)||markers.length>1)
  throw fail('La planilla tiene una marca de otra instalación. Usá una copia limpia de la plantilla.',409);
 if(markers.length!==1&&optional)return;
 if(markers.length!==1)throw fail('Falta la marca '+marker+'. En Sheets, abrí Datos → Rangos con nombre y agregala en A1 de una pestaña existente.',409);
 const range=markers[0].range;
 if(!range||!(identity.sheets||[]).some(({properties})=>properties?.sheetId===(range.sheetId??0))||(range.startRowIndex??0)!==0||range.endRowIndex!==1||
    (range.startColumnIndex??0)!==0||range.endColumnIndex!==1)
  throw fail('Creá el rango con nombre en Base Consultor App!A1.',409);
}
function validateTemplateRows({rows,roles,headersOf,tabs}){
 roles.forEach((role,i)=>{
  const title=sheetTitles[role],expected=template[title],actual=headersOf(rows[i]);
  const width=Math.max(actual.length,expected.headers.length);
  for(let col=0;col<width;col++){
   if((actual[col]??'')!==(expected.headers[col]??''))
    throw fail('El encabezado de la columna '+(col+1)+' de '+title+' no coincide con la plantilla.',409);
  }
  if(expected.formulas.some(col=>{
   const formula=rows[i][1]?.values?.[col]?.userEnteredValue?.formulaValue;
   const source=tabs.source?.realTitle.toLowerCase();
   const text=formula?.toLowerCase()||'';
   const refersToSource=text.includes(quotedTab(source)+'!')||(/^[a-z_][a-z_0-9]*$/.test(source)&&text.split(/[^a-z0-9_!]/).includes(source+'!'));
   return !formula||!refersToSource||!/(^|[^\w])\$?A\$?2\b/i.test(formula);
  }))throw fail('Faltan fórmulas compatibles en la fila 2 de '+title+'. Restaurá la fila desde la plantilla.',409);
 });
}
function proposedTabs(meta,selection={}){
 if(!selection||typeof selection!=='object'||Array.isArray(selection)||Object.keys(selection).some(role=>!Object.hasOwn(sheetTitles,role)))
  throw fail('Selección de pestañas inválida.',400);
 const available=(meta.sheets||[]).map(s=>s.properties).filter(t=>Number.isInteger(t?.sheetId));
 const assigned={},missing=[];
 for(const [role,title] of Object.entries(sheetTitles)){
  const standard=available.find(t=>t.title===title);
  const tab=standard||available.find(t=>t.sheetId===selection[role]);
  if(selection[role]!==undefined&&(!tab||tab.sheetId!==selection[role]))throw fail('La pestaña elegida ya no está disponible para '+title+'.',409);
  if(!tab){missing.push(role);continue;}
  if(Object.values(assigned).includes(tab.sheetId))throw fail('Elegí una pestaña diferente para cada función.',409);
  assigned[role]=tab.sheetId;
 }
 return {available,assigned,missing};
}
function createTabRequests(role,id,sourceTitle){
 const schema=template[sheetTitles[role]], cell=value=>value?{userEnteredValue:{stringValue:value}}:{};
 const rows=[{values:schema.headers.map(cell)}];
 if(schema.formulas.length){
  if(!sourceTitle)throw fail('Primero identificá la pestaña Base importada.',409);
  const formulaColumns=new Set(schema.formulas),sourceHeaders=template[sheetTitles.source].headers;
  const column=n=>n<0?'':column(Math.floor(n/26)-1)+String.fromCharCode(65+n%26);
  rows.push({values:schema.headers.map((header,index)=>{
   if(!formulaColumns.has(index))return {};
   const source=sourceHeaders.indexOf(header);
   if(source<0)throw fail('Falta documentar la fórmula estándar de '+header+'.',409);
   const formulaValue='=IF($A2="","",IFERROR(VLOOKUP(TRIM($A2),'+quotedTab(sourceTitle)+'!$A:$'+column(source)+','+(source+1)+',FALSE)&"",""))';
   return {userEnteredValue:{formulaValue}};
  })});
 }
 return [{addSheet:{properties:{sheetId:id,title:sheetTitles[role],gridProperties:{columnCount:Math.max(26,schema.headers.length),rowCount:1000,frozenRowCount:1}}}},
  {updateCells:{start:{sheetId:id,rowIndex:0,columnIndex:0},rows,fields:'userEnteredValue'}}];
}
export async function validateSheetTemplate(c,google,marker){
 const layout=await layoutRows({...c,marker},google);
 validateTemplateRows(layout);
 const {meta}=layout;
 return meta.properties?.title||'Google Sheets';
}
export async function validateWriteLayout(c,google,body){
 const layout=await layoutRows(c,google);
 if(c.marker)validateTemplateRows(layout);
 const {tabs,roles,rows,headersOf,headers}=layout;
 const [portfolio,source,archive,stock,links]=rows;
 const identity=indexMerchants([headers],sheetTitles.portfolio,{allowEmpty:true});
 const sourceIdentity=indexMerchants([headersOf(source)],sheetTitles.source,{allowEmpty:true});
 if(identity.idCol!==15||identity.mailCol<0||headers[15]!=='Cust_id comercio'||sourceIdentity.mailCol<0)
  throw fail('Revisá los encabezados Mail y Cust_id comercio (columna P) de la cartera y el correo de Base importada.',409);
 if(!portfolio[1]?.values?.[15]?.userEnteredValue?.formulaValue)
  throw fail('Falta una fórmula de identificación en P2 de Base Consultor App.',409);
 const matches=(actual,expected)=>expected.every((header,i)=>(actual?.[i]??'')===(header??''));
 if(!matches(headersOf(archive),['Fecha de eliminación',...headers])||
    !matches(headersOf(stock),writableHeaders.stock)||!matches(headersOf(links),writableHeaders.links))
  throw fail('Revisá los encabezados de ComerciosEliminados, Points_ConsultoresApp y Links_ConsultoresApp.',409);
 const allowed=new Set(roles.filter(role=>role!=='source').map(role=>tabs[role].sheetId));
 const targetReaders={
  updateCells:r=>[r.range?.sheetId],updateSheetProperties:r=>[r.properties?.sheetId],
  appendDimension:r=>[r.sheetId],deleteDimension:r=>[r.range?.sheetId],
  copyPaste:r=>[r.source?.sheetId,r.destination?.sheetId],insertDimension:r=>[r.range?.sheetId],
  createDeveloperMetadata:r=>[r.developerMetadata?.location?.dimensionRange?.sheetId]
 };
 if(!body?.requests?.length||body.requests.some(request=>{
  const [kind,...extra]=Object.keys(request);
  return extra.length||!Object.hasOwn(targetReaders,kind)||!targetReaders[kind](request[kind]).every(id=>allowed.has(id));
 }))throw fail('La escritura apunta a una pestaña u operación no permitida.',409);
}

async function defaultIdentity(credential,client){const {OAuth2Client}=await import('google-auth-library');const ticket=await new OAuth2Client(client).verifyIdToken({idToken:credential,audience:client});return ticket.getPayload();}
async function defaultGoogle(c,path,body,mode){
 if(!/^[\w-]+$/.test(c.fileId||''))throw fail('Falta configurar GOOGLE_SPREADSHEET_ID.',503);
 const method=body?'POST':'GET';
 const readPath=method==='GET'?path.startsWith('?'):path==='/values:batchGetByDataFilter';
 if(c.test&&(mode!=='read'||!readPath))throw fail('El modo de pruebas solo permite leer la planilla vinculada.',503);
 if(!c.supabase)throw fail('Falta configurar el almacenamiento privado de esta instalación.',503);
 await assertSupabaseBinding(c.supabase);
 if(path===':batchUpdate'&&!['write','provision'].includes(mode))throw fail('Escritura no permitida.',409);
 if(mode==='write'){
  try{
   await c.assertCurrent?.();
   if(path!==':batchUpdate')throw fail('Escritura no permitida.',409);
   await validateWriteLayout(c,defaultGoogle,body);
  }catch(error){error.sheetWriteRejected=true;throw error;}
 }
 const {JWT}=await import('google-auth-library');
 const scope=mode==='write'||mode==='provision'?'spreadsheets':'spreadsheets.readonly';
 const key=createHash('sha256').update(JSON.stringify([c.fileId,c.email,c.key,scope,mode])).digest('hex');
 let auth=googleClients.get(key);
 if(!auth){auth=new JWT({email:c.email,key:c.key,scopes:['https://www.googleapis.com/auth/'+scope]});googleClients.set(key,auth);}
 const base='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(c.fileId);
 if(c.test&&body){
  const metadata=(await auth.request({url:base+sheetMetadataPath,timeout:15000})).data;
  if(metadata.spreadsheetId!==c.fileId)throw fail('Google no confirmó la identidad de la planilla configurada.',409);
  const params=new URLSearchParams({majorDimension:'ROWS',valueRenderOption:body.valueRenderOption});
  const letters=index=>{let name='';for(let n=index+1;n>0;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;return name;};
  for(const {gridRange:r} of body.dataFilters){
   const name=metadata.sheets.find(sheet=>sheet.properties.sheetId===r.sheetId)?.properties.title;
   if(!name)throw fail('Pestaña desconocida.',409);
   const title="'"+name.replaceAll("'","''")+"'";
   const from=(r.startColumnIndex===undefined?'':letters(r.startColumnIndex))+(r.startRowIndex+1);
   const to=(r.endColumnIndex===undefined?'':letters(r.endColumnIndex-1))+(r.endRowIndex??'');
   params.append('ranges',from==='1'&&!to?title:title+'!'+from+':'+to);
  }
  const values=(await auth.request({url:base+'/values:batchGet?'+params,timeout:15000})).data.valueRanges;
  return {valueRanges:values.map((valueRange,i)=>({valueRange,dataFilters:[body.dataFilters[i]]}))};
 }
 const result=await auth.request({url:base+path,method,data:body,timeout:15000});
 return result.data;
}
export function createHandler({env=process.env,verifyIdentity=defaultIdentity,googleRequest=defaultGoogle,lock=(method,owner)=>sheetLock(method,owner,env),geocode=createGeocoder({env}),store=bindingStore(env),resolveBinding=c=>readBinding(c,store)}={}){let snapshot=null,snapshotAt=0,snapshotPending=null,generation=0,layout=null,layoutAt=0,layoutKey,snapshotKey,pendingKey;
const loadLayout=async(c,fresh=false)=>{
 if(layoutKey===c.bindingVersion&&!fresh&&layout&&Date.now()-layoutAt<30000)return layout;
 const current=await readSheetLayout(c,googleRequest,['portfolio','stock','links']);
 layout=current;layoutKey=c.bindingVersion;layoutAt=Date.now();return current;
};
const readValues=async(c,range,render='FORMATTED_VALUE')=>{const data=await googleRequest(c,'/values:batchGetByDataFilter',{dataFilters:[{gridRange:range}],majorDimension:'ROWS',valueRenderOption:render},'read');return data.valueRanges?.[0]?.valueRange?.values||[];};
const rawCell=async(c,portfolioId,row,column)=>String((await readValues(c,{sheetId:portfolioId,startRowIndex:row,endRowIndex:row+1,startColumnIndex:column,endColumnIndex:column+1},'FORMULA'))[0]?.[0]??'');
const cellDetails=async(c,row,column)=>{
 const path='?ranges='+encodeURIComponent(quotedTab(c.portfolioTitle||sheetTitles.portfolio)+'!'+String.fromCharCode(65+column)+(row+1))+'&includeGridData=true&fields=sheets(data(rowData(values(userEnteredValue))))';
 const data=await googleRequest(c,path,null,'read');
 const entered=data.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0]?.userEnteredValue;
 if(!data.sheets)throw fail('No se pudo comprobar si la celda contiene una fórmula. No se modificó la planilla.',502);
 return {value:String(entered?.formulaValue??entered?.stringValue??entered?.numberValue??entered?.boolValue??''),hasFormula:typeof entered?.formulaValue==='string'};
};
const proof=(c,payload)=>{const data=b64(JSON.stringify(payload));return data+'.'+createHmac('sha256',c.secret||c.key).update(data).digest('base64url');};
const checkProof=(c,token,payload)=>{try{const [data,signature]=String(token||'').split('.'),decoded=JSON.parse(Buffer.from(data,'base64url'));return decoded.exp>Date.now()&&proof(c,decoded)===data+'.'+signature&&Object.entries(payload).every(([k,v])=>decoded[k]===v);}catch{return false;}};
return async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const send=(status,value)=>res.status(status).json(value);
 let c=config(env);
 try{
  if(req.method==='GET'){
   const ready=configured(c),authenticated=ready&&!!session(req.headers.cookie,c);
   const active=authenticated&&!c.fileId?await resolveBinding(c):null;
   return send(200,{configured:ready,authenticated,loginRequired:true,connectionReady:false,dynamicBinding:!c.fileId,sheetLinked:!!(c.fileId||active?.fileId),bindingVersion:active?.version||null,bindingMarker:active?.marker||null,sheetTitle:active?.title||null,privateStateEnabled:!!(env.SUPABASE_URL&&env.SUPABASE_SERVICE_ROLE_KEY),clientId:c.client,sellerWritesEnabled:authenticated&&!!(c.fileId||active?.fileId)&&sellerWritesAllowed(env)});}
  if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return send(405,{error:'Método no permitido.'});}
  if(!configured(c))return send(503,{error:'Falta configurar la conexión compartida en Vercel.'});
  if(req.headers.origin!==c.origin)throw fail('Origen no autorizado.',403);
  const body=typeof req.body==='string'?JSON.parse(req.body):req.body;if(!body||Buffer.byteLength(JSON.stringify(body))>2000000)throw fail('Solicitud inválida.');
  if(body.operation==='login'){
   if(!c.secret||c.secret.length<32)throw fail('El ingreso individual todavía no está habilitado.',503);
   if(typeof body.credential!=='string'||body.credential.length>10000)throw fail('Credencial inválida.',401);
   let user;try{user=await verifyIdentity(body.credential,c.client);}catch{throw fail('No se pudo verificar la cuenta de Google.',401);}
   const email=user?.email?.trim().toLowerCase();if(!user?.email_verified||!c.allowed.includes(email))throw fail('Esta cuenta no está autorizada para Consultor App.',403);
   if(!c.fileId)await resolveBinding(c);
   res.setHeader('Set-Cookie',cookieFor(email,c));return send(200,{authenticated:true});
  }
  if(!session(req.headers.cookie,c))throw fail('Ingresá con tu cuenta de Google para consultar la planilla.',401);
  if(body.operation==='logout'){res.setHeader('Set-Cookie',`${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);return send(200,{authenticated:false});}
  if(!c.fileId){
   const active=await resolveBinding(c);
   if(['scanSheet','createMissingTab','bindSheet'].includes(body.operation)){
    if(c.test&&body.operation!=='scanSheet')throw fail('La vinculación está deshabilitada en modo de solo lectura.',403);
    const candidate={...c,fileId:spreadsheetFromLink(body.link)};
    const inspect=async()=>{
     const meta=await googleRequest(candidate,sheetMetadataPath+','+markerFields,undefined,'read');
     if(meta?.spreadsheetId!==candidate.fileId)throw fail('Google no confirmó el archivo elegido.',409);
     checkMarker(meta,active.marker,body.operation==='scanSheet');
     return {meta,...proposedTabs(meta,body.tabs)};
    };
    try{
     if(body.operation==='scanSheet'){
      const {available,assigned,missing}=await inspect();
      return send(200,{available:available.map(({sheetId,title})=>({sheetId,title})),assigned,missing});
     }
     if((body.bindingVersion??null)!==active.version||(active.fileId&&body.confirmReplace!==true))
      throw fail('Confirmá el reemplazo de la planilla vigente y volvé a intentar.',409);
     const owner=randomUUID();
     if(!await lock('acquire',owner))throw fail('Hay una operación en curso. Volvé a intentar.',409);
     try{
      const {available,assigned,missing}=await inspect();
      if(body.operation==='createMissingTab'){
       if(body.confirmCreate!==true||!missing.includes(body.role))
        throw fail('Confirmá la creación de una única pestaña faltante.',409);
       const id=available.reduce((max,tab)=>Math.max(max,tab.sheetId),0)+1;
       if(id>2147483647)throw fail('No hay un identificador disponible para crear la pestaña.',409);
       const requests=createTabRequests(body.role,id,available.find(tab=>tab.sheetId===assigned.source)?.title);
       await googleRequest(candidate,':batchUpdate',{requests},'provision');
       return send(200,{created:true});
      }
      if(missing.length)throw fail('Falta identificar '+missing.map(role=>sheetTitles[role]).join(', ')+'.',409);
      const title=await validateSheetTemplate({...candidate,tabs:assigned},googleRequest,active.marker);
      const version=await store.call('rpc/consultor_bind_sheet',{method:'POST',body:JSON.stringify({
       new_sheet:candidate.fileId,new_title:title,expected_version:active.version,lock_owner:owner,consultant:singleConsultant(env),new_tabs:assigned
      })});
      return send(200,{sheetLinked:true,bindingVersion:version,sheetTitle:title});
     }finally{await lock('release',owner);}
    }catch(error){
     if([403,404].includes(error.response?.status))
      throw fail('La cuenta de servicio no tiene el permiso necesario sobre esta planilla. Revisá el enlace y Compartir.',403);
     throw error;
    }
   }
   if(!active.fileId)throw fail('Conectá tu planilla para mostrar los datos.',409);
   if(body.bindingVersion!==active.version)throw fail('La planilla vinculada cambió. Actualizá la aplicación antes de continuar.',409);
   delete body.bindingVersion;
   c={...c,fileId:active.fileId,tabs:active.tabs,marker:active.marker,bindingVersion:active.version,assertCurrent:async()=>{
    if((await resolveBinding(config(env))).version!==active.version)throw fail('La planilla vinculada cambió.',409);
   }};
  }
  const needsFresh=body.operation==='editSeller'||body.path===':batchUpdate'||body.path===sheetMetadataPath;
  const {tabs,meta}=await loadLayout(c,needsFresh);
  const portfolioId=tabs.portfolio.sheetId;
  c.portfolioTitle=tabs.portfolio.realTitle;
  if(body.operation==='geolocateSellers'){
   if(Object.keys(body).some(k=>!['operation','sellerIds'].includes(k))||!Array.isArray(body.sellerIds)||body.sellerIds.length>5||body.sellerIds.some(id=>typeof id!=='string'||!id||id.length>200))throw fail('Solicitud de ubicación inválida.');
   const rows=await readValues(c,{sheetId:portfolioId,startRowIndex:0}),headers=rows[0]||[],col=addressColumn(headers),latcol=headers.findIndex(h=>/^lat(?:log|long)$/i.test(String(h).trim()));
   const results=[];
   for(const id of body.sellerIds){const matches=rows.slice(1).filter(r=>String(r[15]??'')===id);if(matches.length!==1){results.push({sellerId:id,address:'',status:'unresolved',coordinates:null});continue;}
    const row=matches[0],address=String(row[col]??'');
    results.push({sellerId:id,address,...(coordinates(String(row[latcol]??''))?{status:'primary',coordinates:null}:await geocode(address))});
   }
   return send(200,{results});
  }
  if(body.operation==='formulaConsent'){
   const {sellerId,column,expected,value,header,step,token}=body;
   if(Object.keys(body).some(k=>!['operation','sellerId','column','expected','value','header','step','token'].includes(k))||typeof sellerId!=='string'||!sellerId||sellerId.length>200||!Number.isInteger(column)||column<0||column>14||typeof expected!=='string'||typeof value!=='string'||value.length>10000||typeof header!=='string'||![1,2].includes(step))throw fail('Confirmación inválida.');
   const rows=await readValues(c,{sheetId:portfolioId,startRowIndex:0}),matches=rows.map((row,index)=>({row,index})).filter(r=>r.index>0&&String(r.row[15]??'')===sellerId);
   if(matches.length!==1||rows[0]?.[column]!==header)throw fail('Cambió el comercio o el campo. Actualizá antes de guardar.',409);
   const cell=await cellDetails(c,matches[0].index,column);if(!cell.hasFormula||cell.value!==expected)throw fail('La fórmula cambió. Cerrá la edición y revisá el dato.',409);
   const binding={sellerId,column,expected,value,header,...(c.bindingVersion?{bindingVersion:c.bindingVersion}:{}),aud:installationAudience(c)};
   if(step===2&&!checkProof(c,token,{...binding,step:1}))throw fail('Falta la primera confirmación de la fórmula.',409);
   return send(200,{token:proof(c,{...binding,step,exp:Date.now()+300000})});
  }
  if(body.operation==='sellerCell'){

   if(Object.keys(body).some(k=>!['operation','sellerId','column'].includes(k))||typeof body.sellerId!=='string'||!body.sellerId||body.sellerId.length>200||!Number.isInteger(body.column)||body.column<0||body.column>14)throw fail('Solo se editan celdas de A a O.');
   const rows=await readValues(c,{sheetId:portfolioId,startRowIndex:0});const matches=rows.map((row,index)=>({row,index})).filter(r=>r.index>0&&String(r.row[15]??'')===body.sellerId);
   if(matches.length!==1)throw fail('No se encuentra un comercio único con ese ID.',409);
   return send(200,{...await cellDetails(c,matches[0].index,body.column),header:String(rows[0]?.[body.column]??'')});
  }
  if(body.operation==='editSeller'){
   if(!session(req.headers.cookie,c))throw fail('Ingresá con Google para editar Base Consultor App.',401);
   if(!sellerWritesAllowed(env))throw fail('La edición de Base Consultor App está deshabilitada.',503);
   const {sellerId,column,value,expected,header}=body;
   if(Object.keys(body).some(k=>!['operation','sellerId','column','value','expected','header','formulaApproval'].includes(k))||typeof sellerId!=='string'||!sellerId||sellerId.length>200||!Number.isInteger(column)||column<0||column>14||typeof value!=='string'||value.length>10000||typeof expected!=='string'||typeof header!=='string')throw fail('Solo se editan celdas de A a O.');
   const owner=randomUUID();if(!await lock('acquire',owner))throw fail('Otro guardado está en curso o pendiente de confirmar. Actualizá antes de reintentar.',409);
   let writing=false,confirmed=false;
   try{
    await c.assertCurrent?.();
    const read=()=>readValues(c,{sheetId:portfolioId,startRowIndex:0});
    const rows=await read();const idColumn=rows[0]?.findIndex(h=>String(h).trim().toLowerCase()==='cust_id comercio');
    if(idColumn!==15||String(rows[0]?.[column]??'')!==header)throw fail('Cambió la estructura de BaseApp. Actualizá antes de guardar.',409);
    const matches=rows.map((row,index)=>({row,index})).filter(r=>r.index>0&&String(r.row[idColumn]??'')===sellerId);
    if(matches.length!==1)throw fail('No se encuentra un comercio único con ese ID.',409);
    const {row,index}=matches[0],original=await cellDetails(c,index,column);if(original.value!==expected)throw fail('Este dato cambió en Sheets u otro dispositivo. Cerrá la edición y revisá el valor actualizado.',409);
    if(column===0&&(!value.trim()||rows.some((r,i)=>i>0&&i!==index&&String(r[0]??'').trim().toLowerCase()===value.trim().toLowerCase())))throw fail('El mail es obligatorio y no puede repetirse.');
    if(value===expected){confirmed=true;return send(200,{saved:true});}
    if(original.hasFormula&&!checkProof(c,body.formulaApproval,{sellerId,column,expected,value,header,...(c.bindingVersion?{bindingVersion:c.bindingVersion}:{}),aud:installationAudience(c),step:2}))throw fail('El campo contiene una fórmula. Se requieren ambas confirmaciones antes de reemplazarla o eliminarla.',409);
    if(!await lock('mark',owner))throw fail('Venció la protección del guardado. No se modificó la planilla.',409);writing=true;
    generation++;snapshot=null;snapshotAt=0;snapshotPending=null;
    try{await googleRequest(c,':batchUpdate',{requests:[{updateCells:{range:{sheetId:portfolioId,startRowIndex:index,endRowIndex:index+1,startColumnIndex:column,endColumnIndex:column+1},rows:[{values:[{userEnteredValue:sellerCellValue(column,value)}]}],fields:'userEnteredValue'}}]},'write');}
    catch(error){if(error.sheetWriteRejected||[400,401,403,404].includes(error.response?.status))confirmed=true;throw fail('No se pudo confirmar el guardado en Google. Revisá BaseApp antes de volver a guardar.',502);}
    const after=await read();if((column!==0&&String(after[index]?.[15]??'')!==sellerId)||await rawCell(c,portfolioId,index,column)!==value)throw fail('Google recibió el cambio, pero el dato volvió a cambiar. Revisá BaseApp antes de reintentar.',409);
    confirmed=true;return send(200,{saved:true});
   }finally{if(!writing||confirmed){if(!await lock('release',owner))throw fail('El dato se guardó, pero no se pudo cerrar la protección. Revisá antes de reintentar.',503);}}
  }
  if(body.operation==='snapshot'){
   if(Object.keys(body).some(k=>!['operation','fresh'].includes(k))||(body.fresh!==undefined&&typeof body.fresh!=='boolean'))throw fail('Solicitud inválida.');
   if(snapshotKey===c.bindingVersion&&!body.fresh&&snapshot&&Date.now()-snapshotAt<4000)return send(200,snapshot);
   if(pendingKey!==c.bindingVersion||body.fresh||!snapshotPending){const version=generation;const pending=googleRequest(c,'/values:batchGetByDataFilter',{dataFilters:Object.values(tabs).map(tab=>({gridRange:{sheetId:tab.sheetId,startRowIndex:0}})),majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'},'read').then(data=>{
    const result={};for(const [key,{sheetId:id}] of Object.entries(tabs)){const range=data.valueRanges?.find(r=>r.dataFilters?.some(f=>f.gridRange&&(f.gridRange.sheetId??0)===id));if(!range)throw fail('Google no devolvió todas las pestañas configuradas.',502);result[key]=range.valueRange?.values||[];}
    if(version===generation){snapshotKey=c.bindingVersion;snapshot=result;snapshotAt=Date.now();}return result;
   });pendingKey=c.bindingVersion;snapshotPending=pending;pending.finally(()=>{if(snapshotPending===pending)snapshotPending=null;}).catch(()=>{});}
   return send(200,await snapshotPending);
  }
  const mode=authorizeOperation(body.path,body.body,tabs);
  if(body.path===sheetMetadataPath)return send(200,{...meta,sheets:Object.values(tabs).map(properties=>({properties}))});
  if(c.test&&mode==='write')throw fail('El modo de pruebas solo permite leer la planilla vinculada.',503);
  if(mode==='write'){
   for(const [role,expected] of Object.entries(writableHeaders)){
    const {sheetId,title}=tabs[role];
    const targets=body.body.requests.filter(request=>(request.updateCells?.range.sheetId??request.updateSheetProperties?.properties.sheetId)===sheetId);
    if(!targets.length)continue;
    const [header]=await readValues(c,{sheetId,startRowIndex:0,endRowIndex:1});
    const compatible=values=>expected.every((label,index)=>values?.[index]===label);
    const firstRow=targets.filter(request=>request.updateCells?.range.startRowIndex===0);
    if((header&&!compatible(header))||(!header&&!firstRow.length)||firstRow.some(({updateCells:{range,rows}})=>
      range.startColumnIndex!==0||!compatible(rows[0].values.map(value=>value.userEnteredValue.stringValue))))
     throw fail('Los encabezados de '+title+' no coinciden con la estructura de esta instalación.',409);
   }
   generation++;snapshot=null;snapshotAt=0;snapshotPending=null;
  }
  let data;
  const owner=mode==='write'&&c.bindingVersion?randomUUID():null;
  if(owner&&!await lock('acquire',owner))throw fail('Hay un guardado en curso.',409);
  let uncertain=false;
  try{
   if(owner){
    await c.assertCurrent();
    if(!await lock('mark',owner))throw fail('Venció la protección del guardado.',409);
    uncertain=true;
   }
   data=await googleRequest(c,body.path,body.body,mode);uncertain=false;
  }catch(error){
   if(error.sheetWriteRejected||[400,401,403,404].includes(error.response?.status))uncertain=false;
   if(error.status)throw error;const status=error.response?.status;throw fail(status===403?'La cuenta de servicio no tiene acceso a la planilla. Revisá Compartir.':status===404?'No se encuentra la planilla configurada.':'Google no pudo completar la operación. Actualizá antes de reintentar.',502);}
  finally{if(owner&&!uncertain)await lock('release',owner);}
  return send(200,data);
 }catch(error){return send(error.status||400,{error:error.status?error.message:'Solicitud inválida.'});}
};}
// Reused by server-only APIs; never accept an owner supplied by the browser.
export {config as serverConfig,session as readSession,defaultGoogle as googleRequest};
export function singleConsultant(env=process.env){
 const c=config(env);
 if(c.allowed.length!==1)throw fail('Las funciones de un solo consultor requieren exactamente una cuenta autorizada.',503);
 return c.allowed[0];
}
export function requireConsultant(req,env=process.env){
 const c=config(env),owner=singleConsultant(env),identity=session(req.headers.cookie,c);
 if(!configured(c))throw fail('Falta configurar la instalación en Vercel.',503);
 if(!identity||identity.email!==owner)throw fail('Ingresá con la cuenta autorizada.',401);
 if(req.method!=='GET'&&req.headers.origin!==c.origin)throw fail('Origen no autorizado.',403);
 return owner;
}
export default createHandler();
