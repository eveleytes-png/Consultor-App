import {assertSupabaseBinding} from './private-supabase.mjs';
import {NotificationStore} from './notification-store.mjs';

export const bindingError=(message,status=409)=>Object.assign(Error(message),{status});
export async function readBinding(config,store,request=store?.request){
 if(config.fileId)return {fileId:config.fileId,version:null,marker:null};
 if(!config.supabase)throw bindingError('Falta configurar el almacenamiento privado.',503);
 const {installation_id:id}=await assertSupabaseBinding(config.supabase,request);
 const rows=await store.call('consultor_sheet_binding?id=eq.true&select=spreadsheet_id,title,version,tabs');
 if(!Array.isArray(rows)||rows.length>1)throw bindingError('No se pudo verificar la vinculación.',503);
 const row=rows[0];
 if(row&&(!/^[\w-]+$/.test(row.spreadsheet_id??'')||!/^[-a-f0-9]{36}$/.test(row.version??'')))
  throw bindingError('La vinculación guardada no es válida.',503);
 return {fileId:row?.spreadsheet_id||null,title:row?.title||null,tabs:row?.tabs||{},version:row?.version||null,
  marker:'CONSULTOR_APP_'+id.replaceAll('-','').toUpperCase()};
}

export function bindingStore(env){return new NotificationStore(env);}
export function spreadsheetFromLink(link){
 try{
  if(typeof link!=='string'||link.length>2000)throw Error();
  const url=new URL(link.trim());
  const match=url.pathname.match(/^\/spreadsheets\/d\/([\w-]+)(?:\/|$)/);
  if(url.origin!=='https://docs.google.com'||url.username||url.password||!match)throw Error();
  return match[1];
 }catch{throw bindingError('Pegá el enlace de una hoja de cálculo de Google Sheets.',400);}
}
