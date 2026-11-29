import {createHash} from 'node:crypto';
const bindings=new WeakMap();

export function privateSupabase(env){
 const {SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY:key, APP_ORIGIN:origin, GOOGLE_SPREADSHEET_ID:spreadsheet,GOOGLE_SERVICE_ACCOUNT_EMAIL:googleEmail}=env;
 try{
  const uri=new URL(SUPABASE_URL);
  const project=uri.hostname.match(/^([a-z0-9]{20})\.supabase\.co$/)?.[1];
  const claims=JSON.parse(Buffer.from((key||'').split('.')[1]||'', 'base64url').toString());
  if(!project||uri.port||claims.ref!==project||claims.role!=='service_role')return null;
  if((env.VERCEL==='1'||env.VERCEL_PROJECT_ID||env.INSTALLATION_VERCEL_PROJECT_ID)&&
     (!env.VERCEL_PROJECT_ID||env.VERCEL_PROJECT_ID!==env.INSTALLATION_VERCEL_PROJECT_ID))return null;
  if(uri.protocol!=='https:'||!/^\/?$/.test(uri.pathname)||uri.username||uri.password||uri.search||uri.hash||!key||!origin||!googleEmail)return null;
  const projectId=env.INSTALLATION_VERCEL_PROJECT_ID;
  if(!/^prj_[A-Za-z0-9]+$/.test(projectId||''))return null;
  return {url:uri.origin,key,origin,projectId,googleEmail,spreadsheetDigest:spreadsheet?createHash('sha256').update(spreadsheet).digest('hex'):null};
 }catch{return null;}
}

export async function assertSupabaseBinding(config,request=fetch){
 const {url,key,origin,projectId,googleEmail,spreadsheetDigest}=config;
 let cache=bindings.get(request);
 if(!cache){cache=new Map();bindings.set(request,cache);}
 const id=JSON.stringify([url,key,origin,projectId,googleEmail,spreadsheetDigest]);
 let entry=cache.get(id);
 if(!entry||entry.until<Date.now()){
  const check=(async()=>{
   const identityFields='app_origin,vercel_project_id,google_service_account_email,'+(spreadsheetDigest?'spreadsheet_digest':'installation_id');
   const response=await request(url+'/rest/v1/consultor_installation?id=eq.true&select='+identityFields,{
    headers:{apikey:key,Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(10000)
   });
   const rows=response.ok?await response.json():null;
   if(!Array.isArray(rows)||rows.length!==1||rows[0].app_origin!==origin||rows[0].vercel_project_id!==projectId||rows[0].google_service_account_email!==googleEmail||(spreadsheetDigest?rows[0].spreadsheet_digest!==spreadsheetDigest:!/^[-a-f0-9]{36}$/.test(rows[0].installation_id??'')))
    throw Object.assign(Error('Supabase no corresponde a esta instalación.'),{status:503});
   return rows[0];
  })();
  entry={check,until:Date.now()+300000};
  cache.set(id,entry);
  check.catch(()=>{if(cache.get(id)===entry)cache.delete(id);});
 }
 return entry.check;
}
