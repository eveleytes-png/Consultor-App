import {privateSupabase,assertSupabaseBinding} from '../lib/private-supabase.mjs';

export async function sheetLock(method,owner,env=process.env){
 const config=privateSupabase(env);
 if(!config)throw Object.assign(Error('Falta configurar el almacenamiento privado para el bloqueo.'),{status:503});
 await assertSupabaseBinding(config);
 const {url,key}=config;
 const name=method==='mark'?'consultor_mark_sheet_write':'consultor_'+method+'_sheet_lock';
 const response=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({lock_owner:owner}),redirect:'error',signal:AbortSignal.timeout(10000)});
 const result=await response.json();
 if(!response.ok)throw Object.assign(Error(result.code==='PGRST202'?'Falta habilitar la protección de guardados en Supabase. No se modificó la planilla.':'No se pudo confirmar la protección del guardado. No reintentes hasta actualizar.'),{status:503});
 return result===true;
}
// Vercel discovers files in api/. This helper is not a public lock endpoint.
export default function unavailable(req,res){res.status(404).json({error:'Ruta no disponible.'});}
