import {requireConsultant,googleRequest,serverConfig} from './sheets.mjs';
import visits from '../visit-visualization.js';
import bobbins from '../bobbins.js';
import {NotificationStore,workspaceKey} from '../lib/notification-store.mjs';
import {validateUserProfile} from '../lib/profile-settings.mjs';
export function createStateHandler({env=process.env,store=new NotificationStore(env),google=googleRequest}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  try{
   const owner=requireConsultant(req,env,{shared:true});
   if(req.method!=='POST')return res.status(405).json({error:'Método no permitido.'});
   const b=typeof req.body==='string'?JSON.parse(req.body):req.body;
   if(!b||JSON.stringify(b).length>2100000)throw Error('Solicitud inválida.');
   const config=serverConfig(env);
   const portfolioId=config.source?.portfolioId??192864634;
   if(b.operation==='bobbinVisualization'){
    if(b.method==='GET'){const {state}=await store.read(owner);return res.status(200).json({settings:state.bobbinVisualization||{column:''},revision:state.bobbinVisualizationRevision||0});}
    if(b.method!=='PUT'||!Number.isSafeInteger(b.expectedRevision)||b.expectedRevision<0||typeof b.settings?.column!=='string'||b.settings.column.length>500)throw Error('Solicitud inválida.');
    const settings={column:b.settings.column};
    if(settings.column){
     const result=await google(config,'/values:batchGetByDataFilter',{dataFilters:[{gridRange:{sheetId:portfolioId,startRowIndex:0,endRowIndex:1}}],majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'},'read');
     const headers=result.valueRanges?.[0]?.valueRange?.values?.[0];
     if(!Array.isArray(headers))throw Object.assign(Error('No se pudieron verificar las columnas de la cartera.'),{status:503});
     if(!bobbins.columns(headers).some(c=>c.header===settings.column))throw Object.assign(Error('Seleccioná una columna disponible en tu cartera.'),{status:400});
    }
    await store.update(owner,state=>{if((state.bobbinVisualizationRevision||0)!==b.expectedRevision)throw Object.assign(Error('Otro dispositivo cambió esta preferencia. Actualizá antes de guardar.'),{status:409});state.bobbinVisualization=settings;state.bobbinVisualizationRevision=b.expectedRevision+1;});
    return res.status(200).json({settings,revision:b.expectedRevision+1});
   }
   if(b.operation==='visitVisualization'){
    if(b.method==='GET'){
     const {state}=await store.read(owner);return res.status(200).json({settings:state.visitVisualization||visits.defaults(),revision:state.visitVisualizationRevision||0});
    }
    if(b.method!=='PUT'||!Number.isSafeInteger(b.expectedRevision)||b.expectedRevision<0)throw Error('Solicitud inválida.');
    let columns=[];
    if(b.settings?.mode==='manual'){
     const result=await google(config,'/values:batchGetByDataFilter',{dataFilters:[{gridRange:{sheetId:portfolioId,startRowIndex:0}}],majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'},'read');
     const values=result.valueRanges?.[0]?.valueRange?.values;
     if(!Array.isArray(values)||!values.length)throw Object.assign(Error('No se pudieron verificar las columnas de la cartera.'),{status:503});
     columns=visits.dateColumns(values[0],values.slice(1));
    }
    let settings;try{settings=visits.validate(b.settings,columns);}catch(e){throw Object.assign(e,{status:400});}
    await store.update(owner,state=>{
     if((state.visitVisualizationRevision||0)!==b.expectedRevision)throw Object.assign(Error('Otro dispositivo cambió esta preferencia. Actualizá antes de guardar.'),{status:409});
     state.visitVisualization=settings;state.visitVisualizationRevision=b.expectedRevision+1;
    });
    return res.status(200).json({settings,revision:b.expectedRevision+1});
   }
   const reads=['consultor_shared_state?id=eq.demo&select=revision,sellers,data','consultor_shared_state?id=eq.demo&select=revision'];
   const workspacePreference=b.path==='rpc/consultor_update_details'&&['card','detailColumns','actionColumns'].includes(b.data?.change?.kind);
   if(config.source&&(reads.includes(b.path)||b.path==='rpc/consultor_save_demo'||workspacePreference)){
    const key=workspaceKey(owner,config.source.fileId);
    const sections=['activities','actions','assignments'];
    const workspace=state=>state.workspace||{revision:0,sellers:[],data:{activities:[],actions:[],assignments:[],links:[],equipment:[]}};
    if(b.method==='GET'&&reads.includes(b.path)){
     if(b.path===reads[1])return res.status(200).json([{revision:await store.revision(key)}]);
     const {revision,state}=await store.read(key);
     return res.status(200).json([{...workspace(state),pollRevision:revision??-1,sheetRevision:state.sheetRevision||0}]);
    }
    const {expected_revision:revision,new_data:data,change}=b.data||{};
    if(b.method!=='POST'||!Number.isSafeInteger(revision)||(!workspacePreference&&!sections.every(section=>Array.isArray(data?.[section]))))throw Error('Solicitud inválida.');
    let patch;
    if(workspacePreference){
     const column=value=>typeof value==='string'&&/^c\d{1,3}$/.test(value);
     const columns=(values,max)=>Array.isArray(values)&&values.length<=max&&values.every(column)&&new Set(values).size===values.length;
     if(change.kind==='card'){
      if(!column(change.title)||!columns(change.additionalColumns,1))throw Object.assign(Error('Elegí columnas válidas para la ficha.'),{status:400});
      patch={card:{title:change.title,additional:change.additionalColumns[0]||'',additionalColumns:change.additionalColumns}};
     }else{
      if(!columns(change.columns,1000))throw Object.assign(Error('Elegí columnas válidas para mostrar.'),{status:400});
      patch={[change.kind]:change.columns};
     }
    }
    const row=await store.update(key,state=>{
     const previous=workspace(state);
     if(previous.revision!==revision)throw Object.assign(Error('Otro dispositivo guardó cambios. Actualizá antes de reintentar.'),{status:409});
     const changes=patch?{settings:{...previous.data.settings,...patch}}:Object.fromEntries(sections.map(section=>[section,data[section]]));
     state.workspace={...previous,revision:revision+1,data:{...previous.data,...changes}};
     return state.workspace;
    });
    return res.status(200).json(row);
   }
   if(reads.includes(b.path)&&b.method==='GET')return res.status(200).json(await store.call(b.path));
   if(b.path==='rpc/consultor_update_details'&&b.method==='POST'&&b.data?.change?.kind==='userProfile'){
    const {expected_revision:revision,change}=b.data;
    const profile=validateUserProfile(change);
    if(!Number.isInteger(revision))throw Error('Revisión de perfil inválida.');
    const rows=await store.call(reads[0]),row=rows[0];
    if(!row||row.revision!==revision)throw Object.assign(Error('Otro dispositivo guardó cambios. Actualizá antes de reintentar.'),{status:409});
    const data={...row.data,settings:{...row.data.settings,profile:{...row.data.settings?.profile,...profile}}};
    const updated=await store.call('consultor_shared_state?id=eq.demo&revision=eq.'+revision,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({data,revision:revision+1,updated_at:new Date().toISOString()})});
    if(updated.length!==1)throw Object.assign(Error('El perfil cambió. Actualizá antes de reintentar.'),{status:409});
    return res.status(200).json(updated[0]);
   }
   if(b.path==='rpc/consultor_update_details'&&b.method==='POST'&&b.data?.change?.kind==='card'&&Object.hasOwn(b.data.change,'additionalColumns')){
    const {expected_revision:revision,change}=b.data;
    const valid=value=>typeof value==='string'&&/^c\d{1,3}$/.test(value);
    if(!Number.isInteger(revision)||!valid(change.title)||!Array.isArray(change.additionalColumns)||change.additionalColumns.length>1||!change.additionalColumns.every(valid)||new Set(change.additionalColumns).size!==change.additionalColumns.length)throw Error('Preferencias inválidas.');
    const rows=await store.call(reads[0]),row=rows[0];
    if(!row||row.revision!==revision)throw Object.assign(Error('Otro dispositivo guardó cambios. Actualizá antes de reintentar.'),{status:409});
    const data={...row.data,settings:{...row.data.settings,card:{...row.data.settings?.card,title:change.title,additional:change.additionalColumns[0]||'',additionalColumns:change.additionalColumns}}};
    const updated=await store.call('consultor_shared_state?id=eq.demo&revision=eq.'+revision,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({data,revision:revision+1,updated_at:new Date().toISOString()})});
    if(updated.length!==1)throw Object.assign(Error('La configuración cambió. Actualizá antes de reintentar.'),{status:409});
    return res.status(200).json(updated[0]);
   }
   if(['rpc/consultor_save_demo','rpc/consultor_update_details'].includes(b.path)&&b.method==='POST')return res.status(200).json(await store.call(b.path,{method:'POST',body:JSON.stringify(b.data)}));
   return res.status(400).json({error:'Operación no permitida.'});
  }catch(e){return res.status(e.status||400).json({error:e.status?e.message:'Solicitud inválida.'});}
 };
}
export default createStateHandler();
