/* Direct browser–Google connection. Tokens stay in memory, never in storage. */
(()=>{
const KEY='consultor-sheet-binding-v1',config=window.CONSULTOR_GOOGLE_CONFIG;
const shared=!!window.CONSULTOR_SUPABASE?.enabled;
const googleSource=!!config?.enabled;
let startupPending=googleSource;
const demo=!googleSource&&!shared&&!!window.CONSULTOR_DEMO_DATA;
let googleReady=false,cloudState=null,sheetReading=false,googleError='';
let serverMode=false,serverIdentity=null;
function serverConnected(){return !!(serverIdentity?.authenticated||(serverIdentity?.loginRequired===false&&serverIdentity?.connectionReady===true));}
let initialNotificationShortcut=true;
let accessEpoch=0;
function mayReadAuxiliary(){if(serverIdentity?.readOnlySource)return !!(serverIdentity.privateStateEnabled&&googleReady&&serverConnected());return !googleSource||googleReady||!!(serverMode&&serverConnected());}
function clearSessionMemory(){accessEpoch++;clearTimeout(timer);pollRevision=sheetRevision=pendingRemote=lastBroadcastSheetRevision=undefined;window.clearSellerGeocodes?.();gateway?.stop();gateway=null;baseline=null;cloudState=null;googleReady=false;ready=false;token='';expires=0;clearData();window.restoreConsultorSettings?.({});window.setPortfolioHeaders?.([]);window.clearDeviceLocation?.();for(const d of document.querySelectorAll('dialog[open]'))d.close();document.querySelectorAll('.toast,.load-success').forEach(n=>n.remove());}
const cloud=shared?new SupabaseStore(window.CONSULTOR_SUPABASE):null;
let cloudError='',cloudReading=false,pollRevision,sheetRevision,pendingRemote,lastBroadcastSheetRevision;
const STATE_POLL_MIN_MS=60_000;
const STATE_POLL_MAX_MS=300_000;
const channel=shared&&typeof BroadcastChannel==='function'?new BroadcastChannel('consultor-workspace-sync'):null;

function editingDialogOpen(){return !!document.querySelector('dialog[open]:not(.configured-detail):not(.unlocated-dialog)');}
function mainDraftFocused(){if(document.querySelector('main [data-user-profile][data-dirty="true"]'))return true;const focused=document.querySelector('main input:focus,main textarea:focus,main select:focus');return !!focused&&!focused.matches('input[type="search"],#seller-search,#point-search,#action-search');}
function paintSync(){const search=document.querySelector('main input[type="search"]:focus,#seller-search:focus,#point-search:focus,#action-search:focus');if(search&&page==='sellers')renderSellerResults();else if(search&&page==='points')renderPointResults();else if(search&&page==='acciones')renderActionResults();else render();window.refreshOpenSellerDetails?.();}
function cloudStatus(){if(!cloudError)return '';return '<div class="sync-status" role="status">'+escape(cloudError||(!ready?'Conectando con la base compartida…':'Datos compartidos'))+' <button class="text-button" data-cloud-refresh>Actualizar</button></div>';}
function applyCloud(row){
 cloud.revision=row.revision;pollRevision=row.pollRevision??row.revision;cloudState=row.data;
 if(!googleSource)replaceItems(sellers,row.sellers);
 restore(googleSource?{...row.data,links:googleReady?usefulLinks:[],equipment:googleReady?liveEquipment:[],settings:row.data.settings}:row.data);
 ready=true;cloudError='';paintSync();
}
function syncScope(){return binding?.fileId||'workspace';}
function broadcastWorkspace(row,data){
 channel?.postMessage({scope:syncScope(),row,data});
}
function acceptWorkspace({row,data}){
 if(data&&(row.sheetRevision??-1)>(sheetRevision??-1)){hydrate(data);sheetRevision=row.sheetRevision;}
 else if(sheetRevision===undefined)sheetRevision=row.sheetRevision;
 applyCloud(row);
}
channel?.addEventListener('message',({data:message})=>{
 if(message?.scope!==syncScope()||!message.row||!mayReadAuxiliary())return;
 const revision=message.row.pollRevision??message.row.revision;
 if(pollRevision!==undefined&&revision<=pollRevision)return;
 if(cloudReading||sheetReading||busy||document.hidden||editingDialogOpen()||mainDraftFocused()){
  if(!pendingRemote||revision>(pendingRemote.row.pollRevision??pendingRemote.row.revision))pendingRemote=message;
  return;
 }
 acceptWorkspace(message);
});
async function refreshCloud(force=false){
 if(!mayReadAuxiliary()||cloudReading||busy||(!force&&(document.hidden||sheetReading||editingDialogOpen()||mainDraftFocused())))return false;
 cloudReading=true;const epoch=accessEpoch;
 try{
  if(!force){
   const revision=await cloud.readRevision();
   if(revision===pollRevision)return false;
  }
  const row=await cloud.read();
  if(epoch!==accessEpoch||!mayReadAuxiliary())return false;
  const data=sheetRevision!==undefined&&row.sheetRevision!==undefined&&row.sheetRevision!==sheetRevision&&gateway?await readBoth():null;
  if(epoch!==accessEpoch||!mayReadAuxiliary())return false;
  if(!force&&(document.hidden||editingDialogOpen()||mainDraftFocused())){pendingRemote={row,data};return true;}
  acceptWorkspace({row,data});
  if(!force||data){
   broadcastWorkspace(row,data??(row.sheetRevision!==lastBroadcastSheetRevision&&sheetRevision===row.sheetRevision?baseline:null));
   lastBroadcastSheetRevision=row.sheetRevision;
  }else lastBroadcastSheetRevision=row.sheetRevision;
  return true;
 }catch(error){
  if(epoch===accessEpoch){cloudError=errorText(error);render();}
  return false;
 }finally{cloudReading=false;}
}

function saveDemo(after){DemoStore.save(localStorage,{...window.CONSULTOR_DEMO_DATA,...after,sellers,columns:actionColumns});}
function loadDemo(){const data=DemoStore.load(localStorage,window.CONSULTOR_DEMO_DATA);replaceItems(sellers,data.sellers);restore(data);if(data.columns)actionColumns=data.columns;ready=true;}
let binding=null,token='',expires=0,gateway=null,baseline=null,ready=false,busy=false,timer=null,pendingTransaction=null,lastSync='',wizard=null;
try{binding=JSON.parse(localStorage.getItem(KEY));if(googleSource&&binding&&(binding.fileId!==window.CONSULTOR_IMPORT_TARGET.fileId||binding.portfolioId!==window.CONSULTOR_IMPORT_TARGET.portfolioId||binding.stockTitle!==window.CONSULTOR_IMPORT_TARGET.stockTitle))binding=null;}catch{}
const escape=escapeHtml,linkButton=()=>'<a class="primary connect-link" href="?pantalla=usuario&importar=1">Vincular planilla</a>';
const fields={n:'Nombre del comercio',e:'Mail',id:'ID',nombre:'Nombre',apellido:'Apellido',telefono1:'Teléfono 1',whatsapp:'WhatsApp oficial',latlog:'LatLog',z:'Zona',s:'Subzona',accept:'Aceptación',survey:'Encuesta valida',blindaje:'Blindaje',d:'Última respuesta'};
const required=['e'];
function partialSourceNotice(){
 if(!googleSource||!googleReady||!binding)return '';
 const missing=['id','accept','survey','blindaje'].filter(key=>binding.mapping[key]<0);
 return missing.length?'<section class="card source-columns-notice" role="status"><p>Tu cartera está disponible. La planilla todavía no trae: '+escape(missing.map(key=>fields[key]).join(', '))+'. Las métricas y acciones que requieren esos datos no están disponibles.</p></section>':'';
}
const stockKeys=['id','type','serial','status','loaded','seller','email','delivered','sent'];
const errorText=e=>e?.message||'No se pudo completar la operación.';
function replaceItems(target,items){
 target.length=items.length;
 for(let i=0;i<items.length;i++)target[i]=items[i];
}
function clearData(){sellers.length=0;activities.length=0;usefulLinks.length=0;liveAssignments=[];actionRegistry=[];liveEquipment=[];pointSelection.clear();actionSelection.clear();}
function snapshot(){return JSON.parse(JSON.stringify({activities,links:usefulLinks,actions:actionRegistry,assignments:liveAssignments,equipment:liveEquipment,settings:window.getConsultorSettings?.()||{}}));}
function restore(s){replaceItems(activities,s.activities);replaceItems(usefulLinks,s.links);actionRegistry=s.actions;liveAssignments=s.assignments;liveEquipment=s.equipment;ensureActionIds();syncSellerActions();if(window.restoreConsultorSettings)window.restoreConsultorSettings(s.settings);}
function localKey(){return 'consultor-local:'+binding.fileId+':'+binding.portfolioId;}
function localState(){const raw=localStorage.getItem(localKey());const value=raw?JSON.parse(raw):{activities:[],actions:[],assignments:[]};if(!['activities','actions','assignments'].every(k=>Array.isArray(value[k])))throw Error('Los datos locales no son compatibles.');return value;}
function stockRows(s=snapshot()){return s.equipment.map(p=>stockKeys.map(k=>String(p[k]??'')));}
function linkRows(s=snapshot()){return s.links.map(l=>[l.id,l.url,l.comment,l.copyText,l.favorite?'Si':'No'].map(v=>String(v??'')));}
function parseLinks(rows){const ids=new Set();const links=rows.slice(1).filter(r=>r.slice(0,5).some(Boolean)).map(r=>{if(!r[0]||ids.has(r[0]))throw Error('Hay IDs faltantes o duplicados en LinksConsultoresApp.');ids.add(r[0]);let url;try{url=new URL(r[1]);}catch{throw Error('Hay un link inválido.');}if(!['http:','https:'].includes(url.protocol))throw Error('Solo se admiten links HTTP/HTTPS.');if(!['si','no',''].includes(opNorm(r[4])))throw Error('Favorito debe ser Si o No.');return {id:r[0],url:url.href,comment:r[2]||'',copyText:r[3]||'',favorite:opNorm(r[4])==='si'};});if(links.filter(l=>l.favorite).length>4)throw Error('Hay más de cuatro links favoritos en la planilla.');return links;}
function validateHeaders(portfolio,stock,links){for(const [key,col] of Object.entries(binding.mapping))if(col>=0&&portfolio[0]?.[col]!==binding.headers[col])throw Error('Cambió el encabezado mapeado de '+fields[key]+'. Revisá el mapeo antes de continuar.');if((stock.length&&STOCK_HEADERS.some((h,i)=>stock[0]?.[i]!==h))||(links.length&&LINK_HEADERS.some((h,i)=>links[0]?.[i]!==h)))throw Error('Los encabezados de Points o Links no son compatibles.');}
function hydrate(data){validateHeaders(data.portfolio,data.stock,data.links);const meta=googleSource&&shared?(cloudState||snapshot()):localState(),rows=parsePortfolioRows(data.portfolio,binding.mapping);const equipment=[];const series=new Set(),pointIds=new Set();for(const row of data.stock.slice(1)){if(!row.slice(0,stockKeys.length).some(Boolean))continue;const p=Object.fromEntries(stockKeys.map((k,i)=>[k,String(row[i]??'')]));if(!p.id||pointIds.has(p.id)||!p.serial||!['Propio','Recambio'].includes(p.type)||!['Disponible','Entregado','Enviado a Mercado Pago'].includes(p.status)||series.has(opNorm(p.serial)))throw Error('Hay registros inválidos o series duplicadas en PointsConsultoresApp.');series.add(opNorm(p.serial));pointIds.add(p.id);equipment.push(p);}const parsedLinks=parseLinks(data.links);replaceItems(sellers,rows);window.setPortfolioHeaders?.(data.portfolio[0]||[]);restore({...meta,links:parsedLinks,equipment});baseline=data;googleReady=true;lastSync=new Date().toLocaleTimeString('es-AR');window.refreshUnlocatedSellers?.();}
async function readBoth(fresh=true){if(serverMode)return gateway.snapshot(fresh);const [portfolio,stock,links]=await Promise.all([gateway.read(binding.fileId,binding.portfolioId),gateway.read(binding.fileId,binding.stockId),gateway.read(binding.fileId,binding.linksId)]);return {portfolio,stock,links};}
function sellerRowIndex(id){
 const {id:column,e:email}=binding.mapping;
 return baseline.portfolio.findIndex((row,index)=>index>0&&(String(row[column]??'').trim()?String(row[column]):'sheet-mail:'+String(row[email]??'').trim().toLowerCase())===String(id));
}
function resolveLocations(){
 if(serverMode&&googleReady&&gateway&&page==='sellers'&&sellerView==='map'){
  const activeGateway=gateway;
  window.resolveSellerLocations?.(targets=>activeGateway.geolocateSellers(targets),sellerRowIndex,syncScope())?.catch(()=>{});
 }
}
async function refreshRemote(force=false){
 if(!force||demo||!gateway||!binding||startupPending||busy||sheetReading||document.hidden||editingDialogOpen()||mainDraftFocused())return;
 sheetReading=true;const epoch=accessEpoch;
 try{
  const data=await readBoth();if(epoch!==accessEpoch)return;
  hydrate(data);googleError='';ready=true;paintSync();
  if(shared){sheetRevision=undefined;await refreshCloud(true);}
 }catch(e){
  if(epoch!==accessEpoch)return;
  if(e.status===401){if(serverIdentity)serverIdentity.authenticated=false;clearSessionMemory();}
  googleReady=false;googleError=errorText(e);render();notice(googleError);
 }finally{sheetReading=false;}
}

function notice(message){showOpNotice(message);}
const originalNotice=showOpNotice;showOpNotice=function(...args){if(pendingTransaction)pendingTransaction.notices.push(args);else originalNotice(...args);};
const originalClose=HTMLDialogElement.prototype.close;HTMLDialogElement.prototype.close=function(...args){if(pendingTransaction){pendingTransaction.closes.push([this,args]);return;}originalClose.apply(this,args);};
savePrototype=()=>{if(demo&&!pendingTransaction){try{saveDemo(snapshot());}catch(e){notice(errorText(e));return false;}}return true;};persistActivities=()=>true;
function canonicalData(data){return JSON.stringify(Object.fromEntries(Object.entries(data).map(([key,rows])=>{const clean=rows.map(row=>{const copy=[...row].map(v=>String(v??''));while(copy.length&&copy.at(-1)==='')copy.pop();return copy;});while(clean.length&&!clean.at(-1).length)clean.pop();return [key,clean];})));}
async function persistRemote(before,after){
 if(shared&&!googleSource){await cloud.save(after);return;}
 if(demo){saveDemo(after);return;}
 const localBefore=JSON.stringify({activities:before.activities,actions:before.actions,assignments:before.assignments}),localAfter=JSON.stringify({activities:after.activities,actions:after.actions,assignments:after.assignments});
 const changedStock=JSON.stringify(before.equipment)!==JSON.stringify(after.equipment),changedLinks=JSON.stringify(before.links)!==JSON.stringify(after.links);
 if(!changedStock&&!changedLinks){if(googleSource&&shared){await saveAuxiliary(after);}else if(localBefore!==localAfter)localStorage.setItem(localKey(),localAfter);return;}
 if(!ready||!gateway||(googleSource&&!googleReady)||(!serverMode&&Date.now()>=expires))throw Error('Reconectá con Google para guardar.');
 const current={...baseline};
 await Promise.all([
  changedStock&&gateway.read(binding.fileId,binding.stockId).then(rows=>{current.stock=rows;}),
  changedLinks&&gateway.read(binding.fileId,binding.linksId).then(rows=>{current.links=rows;})
 ]);
 if(canonicalData(current)!==canonicalData(baseline))throw Error('La planilla cambió. Cerrá el formulario y actualizá desde el perfil antes de reintentar.');
 const meta=await gateway.metadata(),requests=[],expected=JSON.parse(JSON.stringify(current));
 function patch(sheetId,oldRows,newRows,width,section){
  const byId=new Map(oldRows.slice(1).map((r,i)=>[r[0],i+1]).filter(([id])=>id)),nextIds=new Set(newRows.map(r=>r[0]));let nextRow=Math.max(1,oldRows.length);if(!oldRows.length){const headers=section==='stock'?STOCK_HEADERS:LINK_HEADERS;requests.push(gateway.cell(sheetId,0,0,[headers]));expected[section]=[headers.slice()];}
  for(const row of newRows){const index=byId.has(row[0])?byId.get(row[0]):nextRow++;for(let col=0;col<width;col++)if(String(oldRows[index]?.[col]??'')!==row[col])requests.push(gateway.cell(sheetId,index,col,[[row[col]]]));const values=expected[section][index]||=[];row.forEach((v,c)=>values[c]=v);}
  for(const [id,index] of byId)if(!nextIds.has(id)){requests.push(gateway.cell(sheetId,index,0,[Array(width).fill('')]));expected[section][index].splice(0,width,...Array(width).fill(''));}
  const props=meta.sheets.find(t=>t.properties.sheetId===sheetId)?.properties;if(!props)throw Error('No se encuentra la pestaña autorizada.');if(nextRow>props.gridProperties.rowCount)requests.unshift({updateSheetProperties:{properties:{sheetId,gridProperties:{rowCount:nextRow+100}},fields:'gridProperties.rowCount'}});
 }
 if(changedStock)patch(binding.stockId,current.stock,stockRows(after),9,'stock');
 if(changedLinks)patch(binding.linksId,current.links,linkRows(after),5,'links');
 if(requests.length){try{const result=await gateway.batch(binding.fileId,requests);if(result?.sheetRevision===sheetRevision+1)sheetRevision=result.sheetRevision;}catch(error){ready=false;throw Error('No se pudo confirmar el guardado. Reconectá para comprobar el resultado antes de volver a enviarlo. '+errorText(error));}}
 baseline=expected;
 if(serverIdentity?.readOnlySource&&shared&&localBefore!==localAfter)await saveAuxiliary(after);
 // A confirmed write is not turned into a failed save by a subsequent read outage.
 if(!shared&&localBefore!==localAfter)localStorage.setItem(localKey(),localAfter);
}
async function saveAuxiliary(after){if(!cloudState)throw Error('Esperá a que termine la lectura de los datos compartidos.');const payload={...cloudState,activities:after.activities,actions:after.actions,assignments:after.assignments};const row=await cloud.save(payload);cloudState=row.data;}
function clearLocalSourceCaches(){for(const [store,key,fields] of [[localStorage,window.DemoStore?.key,['sellers','links','equipment']],[sessionStorage,'consultor-operations-v1',['equipment']]]){if(!key)continue;const raw=store.getItem(key);if(!raw)continue;const data=JSON.parse(raw);for(const field of fields)if(Array.isArray(data[field]))data[field]=[];store.setItem(key,JSON.stringify(data));}}

function mutationEvent(e){if(e.type==='submit')return !!e.target.closest('dialog')&&!e.target.closest('[data-connection-wizard]')&&!e.target.closest('.profile-config')&&!e.target.closest('[data-extra-form]');if(e.type!=='click')return false;return !!e.target.closest('[data-complete-activity],[data-confirm-delete],[data-star-link],[data-send],[data-confirm]');}
async function runMutation(e){busy=true;const before=snapshot(),refs={activities:[...activities],links:[...usefulLinks],equipment:[...liveEquipment]},tx={closes:[],notices:[]};pendingTransaction=tx;const clone=e.type==='submit'?new Event('submit',{bubbles:true,cancelable:true}):new MouseEvent('click',{bubbles:true,cancelable:true});replayedEvents.add(clone);try{e.target.dispatchEvent(clone);await Promise.resolve();usefulLinks.forEach(l=>{if(!l.id)l.id=crypto.randomUUID();});const after=snapshot();pendingTransaction=null;if(JSON.stringify(before)!==JSON.stringify(after)){await persistRemote(before,after);}for(const [d,args] of tx.closes)originalClose.apply(d,args);if(tx.notices.length)originalNotice(...tx.notices.at(-1));else if(JSON.stringify(before)!==JSON.stringify(after))originalNotice('Cambios guardados.');render();}catch(error){if(shared&&!googleSource){ready=false;cloudError=errorText(error);}else if(googleSource){googleReady=false;googleError=errorText(error);ready=!!cloudState;}pendingTransaction=null;restore(before);for(const [key,target] of [['activities',activities],['links',usefulLinks],['equipment',liveEquipment]]){replaceItems(target,before[key].map((value,i)=>{const ref=refs[key][i];if(ref){for(const field of Object.keys(ref))if(!Object.prototype.hasOwnProperty.call(value,field))delete ref[field];Object.assign(ref,value);return ref;}return value;}));}if(error.status===401){if(serverIdentity)serverIdentity.authenticated=false;clearSessionMemory();}const d=[...document.querySelectorAll('dialog[open]')].at(-1);if(d){if(d.classList.contains('calendar-day-dialog'))refreshCalendarDayDialog(d);let output=d.querySelector('.sync-error');if(!output){output=document.createElement('p');output.className='sync-error form-error';output.setAttribute('role','alert');d.append(output);}output.textContent=errorText(error);}else originalNotice(errorText(error));render();}finally{pendingTransaction=null;busy=false;}}
function navigate(url,fromWorkspaceDetail=false){if(busy){notice('Esperá a que termine el guardado.');return;}document.querySelectorAll('.toast,.load-success').forEach(n=>n.remove());for(const d of document.querySelectorAll('dialog[open]'))d.close();history.replaceState({...history.state,consultorView:window.captureConsultorView?.()},'');history.pushState(null,'',url);page=new URL(url,location.href).searchParams.get('pantalla')||'inicio';window.applyPortfolioShortcut?.(new URL(url,location.href).searchParams.get('cartera'));if(!['inicio','agenda','acciones','sellers','points','usuario','perfil'].includes(page))page='inicio';if(page==='agenda'){calendarSelected=todayKey;calendarView='month';}render();document.dispatchEvent(new Event('consultor-navigation'));if(fromWorkspaceDetail)requestAnimationFrame(()=>window.scrollTo({top:0,left:0,behavior:'instant'}));if(page==='usuario'&&new URL(location.href).searchParams.has('importar')&&!binding)openWizard();}
function intercept(e){if(googleSource&&!googleReady&&e.type==='click'&&(e.target.closest('[data-add-link],[data-edit-link],[data-star-link],[data-delete-link],[data-delete-selected]')||(page==='points'&&e.target.closest('[data-op],[data-edit-point]')))){e.preventDefault();e.stopImmediatePropagation();notice('Vinculá o reconectá la planilla desde tu perfil antes de guardar equipos o links.');return;}if(e.type==='click'){if(e.target.closest('[data-retry-source]')){e.preventDefault();e.stopImmediatePropagation();if(googleSource){startupPending=true;googleError='';render();connectServer().catch(error=>{startupPending=false;googleError=errorText(error);render();});}else refreshCloud(true);return;}if(e.target.closest('[data-cloud-refresh]')){e.preventDefault();e.stopImmediatePropagation();refreshCloud(true);return;}const a=e.target.closest('a');if(a&&a.href&&a.target!=='_blank'&&!e.ctrlKey&&!e.metaKey){const url=new URL(a.href);if(url.origin===location.origin&&url.pathname===location.pathname){e.preventDefault();e.stopImmediatePropagation();navigate(url.href,a.hasAttribute('data-workspace-detail'));return;}}if(e.target.closest('[data-link-sheet]')){e.preventDefault();e.stopImmediatePropagation();openWizard();return;}if(e.target.closest('[data-reconnect]')){e.preventDefault();e.stopImmediatePropagation();reconnect();return;}if(e.target.closest('[data-refresh-google]')){e.preventDefault();e.stopImmediatePropagation();refreshRemote(true);return;}if(e.target.closest('[data-reset-sheet]')){e.preventDefault();e.stopImmediatePropagation();resetDialog();return;}}if(mutationEvent(e)){if(!ready||busy||cloudReading||sheetReading){e.preventDefault();e.stopImmediatePropagation();notice((busy||cloudReading)?'Hay una actualización en curso.':shared?'Actualizá la conexión antes de guardar.':'Conectá con Google antes de guardar.');return;}e.preventDefault();e.stopImmediatePropagation();runMutation(e);}}
function lockedMessage(text){if(shared&&!googleSource)return '<p class="muted">'+escape(text)+'</p>';return `<div class="connection-empty"><p>${text}</p>${binding?'<button class="primary" data-reconnect>Reconectar con Google</button>':linkButton()}</div>`;}
function loadingScreen(){return '<section class="connection-loading" role="status" aria-live="polite" aria-busy="true"><p>Cargando tus datos…</p><div class="loading-skeleton loading-toolbar"></div><div class="card loading-card"><div class="loading-skeleton loading-heading"></div><div class="loading-skeleton"></div><div class="loading-skeleton"></div></div><div class="card loading-card"><div class="loading-skeleton loading-heading"></div><div class="loading-skeleton"></div></div></section>';}
function sourceState(){
 if(googleSource){if(startupPending)return 'loading';if(googleError)return 'error';if(serverMode&&!serverConnected())return 'access';if(!googleReady)return binding?'access':'unconfigured';}
 if(!ready){if(cloudError)return 'error';if(cloudReading||sheetReading)return 'loading';if(!demo&&!binding&&!shared)return 'unconfigured';return 'loading';}
 return 'ready';
}
function sourceMessage(){const current=sourceState();if(current==='loading')return loadingScreen();if(current==='error')return `<section class="card source-state" role="alert"><h2>No pudimos cargar los datos</h2><p>${escape(googleError||cloudError)}</p><button class="primary" data-retry-source>Reintentar</button></section>`;if(current==='access')return `<section class="card source-state"><h2>Ingresá para consultar tus datos</h2><p>Usá tu cuenta autorizada para acceder a la cartera y las herramientas del consultor.</p><button class="primary" ${serverMode?'data-link-sheet':'data-reconnect'}>Ingresar con Google</button></section>`;return `<section class="card source-state"><h2>Planilla sin configurar</h2><p>Conectá la planilla de tu cartera desde el perfil para comenzar.</p>${linkButton()}</section>`;}
// The same state gate is used for initial rendering and later searches/view changes.
for(const [selector,get,set] of [['#seller-results',()=>renderSellerResults,f=>renderSellerResults=f],['#point-results',()=>renderPointResults,f=>renderPointResults=f],['#action-results',()=>renderActionResults,f=>renderActionResults=f]]){const original=get();set(function(...args){const root=document.querySelector(selector);if(!root)return;if(sourceState()!=='ready'){root.innerHTML=sourceMessage();return;}original(...args);if(selector==='#seller-results'){const message=partialSourceNotice();if(message)root.insertAdjacentHTML('afterbegin',message);}});}
function renderUnavailable(main){
 if(['sellers','points','acciones'].includes(page)){renderOperations();if(page==='points'){const type=main.querySelector('#point-type');type?.insertAdjacentHTML('beforebegin',filtersButton('point-filters'));type?.remove();main.querySelector('#point-status')?.remove();}}
 else if(page==='inicio'){main.innerHTML=home()+sourceMessage();}
 else if(page==='agenda'){main.innerHTML=agendaScreen();main.querySelector('.calendar-access-message').innerHTML=sourceMessage();}
 else main.innerHTML=sourceMessage();
 main.querySelectorAll('button,input,select,textarea').forEach(el=>{if(!el.matches('[data-retry-source],[data-reconnect],[data-link-sheet],[data-op="seller-list"],[data-op="seller-map"]'))el.disabled=true;});
 decorateControls();
}
function render(){name=pages.find(p=>p[0]===page)?.[1]||(page==='agenda'?'Inicio':'Perfil del consultor');document.title='Consultor App · '+name;document.querySelector('header>nav').innerHTML=nav();document.querySelector('.mobile-nav .current').textContent=name;menu.querySelector('nav').innerHTML=nav(true);const main=document.querySelector('main');main.classList.remove('settings-page','user-profile-page');if(googleSource&&startupPending){main.innerHTML=loadingScreen();document.body?.classList?.add('connection-checked');return;}document.body?.classList?.add('connection-checked');if(sourceState()!=='ready'){renderUnavailable(main);return;}if(page==='perfil'){window.renderConsultorProfile();return;}if(page==='usuario'&&shared){profileConfiguration();return;}if(page==='usuario'&&demo){main.innerHTML='<section class="card form"><h2>Perfil del consultor</h2><p>Versión demostrativa con datos del Excel.</p><p>Los cambios se guardan en este navegador y se conservan al recargar.</p></section>';profileConfiguration();return;}if(page==='usuario'){main.innerHTML=`<section class="card form"><h2>Perfil del consultor</h2><h3>Importar planilla</h3>${binding?`<p><strong>${escape(binding.title)}</strong></p><p>Cartera: ${escape(binding.portfolioTitle)}<br>PointsConsultoresApp<br>LinksConsultoresApp</p><p class="muted">Agenda y acciones comerciales: guardado local en este navegador.</p><p class="muted">${ready?'Conectada. Última actualización: '+lastSync:'Planilla vinculada. Reconectá con Google para consultar y guardar datos.'}</p><div class="connection-actions"><button class="secondary" data-reconnect>Reconectar con Google</button><button class="secondary" data-refresh-google ${ready?'':'disabled'}>Actualizar desde Google</button></div><button class="delete-control" data-reset-sheet>Desvincular planilla y restablecer app</button>`:`<p>Vinculá el archivo de Google Sheets que contiene tu cartera.</p><button class="primary" data-link-sheet>Vincular planilla</button>`}</section>`;return;}
 if(page==='inicio'){main.innerHTML=partialSourceNotice()+home();if(!ready&&!shared)main.insertAdjacentHTML('afterbegin',lockedMessage('Vinculá tu planilla para consultar tu cartera y agenda.'));}
 else if(page==='agenda'){main.innerHTML=agendaScreen();if(!ready){main.querySelector('.calendar-access-message').innerHTML=lockedMessage('Organizá las actividades y seguimientos de tu cartera.');}}
 else{renderOperations();if(page==='points'){const type=main.querySelector('#point-type'),status=main.querySelector('#point-status');type.insertAdjacentHTML('beforebegin',filtersButton('point-filters'));type.remove();status.remove();}if(!ready){main.querySelector('#action-results,#point-results,#seller-results').innerHTML=lockedMessage({acciones:'Asigná acciones comerciales a los comercios de tu cartera.',points:'Cargá y administrá tus equipos en PointsConsultoresApp.',sellers:'Consultá los comercios de tu cartera y sus ubicaciones.'}[page]);}}
 if(googleSource&&!googleReady){if(page==='inicio'||page==='sellers'||page==='points')main.insertAdjacentHTML('afterbegin',googleConnection());if(page==='points')main.querySelectorAll('button,input,select,textarea').forEach(el=>{if(!el.matches('[data-reconnect],[data-link-sheet]'))el.disabled=true;});main.querySelectorAll('[data-add-link],[data-new-link]').forEach(el=>el.disabled=true);}if(!ready){main.querySelectorAll('button,input,select,textarea').forEach(el=>{if(!el.matches('[data-reconnect],[data-link-sheet]'))el.disabled=true;});}else if(!demo&&!shared){const status=document.createElement('p');status.className='sync-status';status.textContent='Actualizado desde Google '+lastSync+' · Revisamos cambios cada 30 segundos mientras la app está abierta.';main.prepend(status);}if(demo)main.insertAdjacentHTML('afterbegin','<p class="demo-banner" role="status">Demostración · Datos de ejemplo guardados solo en este navegador.</p>');decorateControls();if(shared)main.insertAdjacentHTML('afterbegin',cloudStatus());}
function script(src){return new Promise((resolve,reject)=>{const old=document.querySelector(`script[src="${src}"]`);if(old?.dataset.loaded)return resolve();const s=old||document.createElement('script');s.src=src;s.onload=()=>{s.dataset.loaded='1';resolve();};s.onerror=()=>{s.remove();reject(Error('No se pudieron cargar los servicios de Google. Revisá tu conexión y reintentá.'));};if(!old)document.head.append(s);});}
async function auth(){if(!config.clientId||!config.apiKey||!config.appId)throw Error('Falta configurar Google Cloud: Client ID, API key y número de proyecto. Consultá GOOGLE_SETUP.md.');await script('https://accounts.google.com/gsi/client');return new Promise((resolve,reject)=>{google.accounts.oauth2.initTokenClient({client_id:config.clientId,scope:'https://www.googleapis.com/auth/drive.file',include_granted_scopes:false,callback:r=>{if(r.error)return reject(Error(r.error_description||r.error));token=r.access_token;expires=Date.now()+Number(r.expires_in)*1000-60000;resolve();},error_callback:()=>reject(Error('Se cerró o bloqueó la autorización de Google. Podés reintentar.'))}).requestAccessToken({prompt:''});});}
async function picker(){await script('https://apis.google.com/js/api.js');await new Promise(resolve=>gapi.load('picker',resolve));return new Promise((resolve,reject)=>{const view=new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setMimeTypes('application/vnd.google-apps.spreadsheet');new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(config.apiKey).setAppId(config.appId).setOrigin(location.origin).setCallback(data=>{if(data.action===google.picker.Action.PICKED)resolve(data.docs[0]);else if(data.action===google.picker.Action.CANCEL)reject(Error('No seleccionaste ningún archivo.'));}).build().setVisible(true);});}
async function reconnect(){if(serverMode){if(!serverConnected())return openServerLogin();return connectServer();}if(demo)return;try{await auth();gateway?.stop();gateway=new SheetsGateway({token:()=>token,fileId:binding.fileId,portfolioId:binding.portfolioId,stockId:binding.stockId,linksId:binding.linksId});hydrate(await readBoth());googleError='';ready=true;startSync();render();}catch(e){googleError=errorText(e);googleReady=false;render();notice(googleError);}}
function startSync(){
 clearTimeout(timer);
 if(!shared||demo||document.hidden||!navigator.locks||!mayReadAuxiliary())return;
 const key='consultor-state-poll:'+syncScope();
 let scheduled;
 try{scheduled=JSON.parse(localStorage.getItem(key)||'{}');}catch{return;}
 timer=setTimeout(async()=>{
  try{
   await navigator.locks.request(key,{ifAvailable:true},async lock=>{
    if(!lock||document.hidden||busy||sheetReading||cloudReading||editingDialogOpen()||mainDraftFocused())return;
    if(pendingRemote){
     const pending=pendingRemote;pendingRemote=undefined;
     const next=pending.row.pollRevision??pending.row.revision;
     if(pollRevision===undefined||next>pollRevision)acceptWorkspace(pending);
    }
    const now=Date.now();
    const previous=JSON.parse(localStorage.getItem(key)||'{}');
    if(now<(previous.due||0))return;
    localStorage.setItem(key,JSON.stringify({due:now+STATE_POLL_MIN_MS,delay:previous.delay}));
    const changed=await refreshCloud();
    const delay=changed?STATE_POLL_MIN_MS:Math.min(STATE_POLL_MAX_MS,(previous.delay||STATE_POLL_MIN_MS)+STATE_POLL_MIN_MS);
    localStorage.setItem(key,JSON.stringify({due:now+delay,delay}));
   });
  }catch{}finally{startSync();}
 },Math.max(STATE_POLL_MIN_MS,(scheduled.due||0)-Date.now()));
}
function googleConnection(){
 if(serverMode)return `<section class="card form"><h3>Planilla compartida</h3><p>${googleReady?'BaseApp conectada para todos tus dispositivos.':'Ingresá con tu cuenta autorizada para ver la misma cartera en computadora y celular.'}</p>${googleError?'<p class="form-error" role="alert">'+escape(googleError)+'</p>':''}${googleReady?'<button class="secondary" data-refresh-google>Actualizar desde Google</button>':'<button class="primary" data-link-sheet>Ingresar con Google</button>'}</section>`;
 return `<section class="card form"><h3>Importar planilla</h3><p>${googleReady?'Conectada: '+escape(binding?.portfolioTitle||'BaseApp'):'Vinculá BaseApp para consultar tu cartera y guardar equipos y links en Google Sheets.'}</p>${googleError?'<p class="form-error" role="alert">'+escape(googleError)+'</p>':''}${binding?'<button class="secondary" data-reconnect>Reconectar con Google</button><button class="secondary" data-refresh-google>Actualizar desde Google</button>':'<button class="primary" data-link-sheet>Vincular planilla</button>'}</section>`;
}
function resetDialog(){const d=opDialog('Desvincular planilla y restablecer app','<p>Se eliminarán los datos temporales y la configuración de la app, y se desvinculará tu planilla. El archivo de Google Sheets y todas sus pestañas seguirán existiendo sin modificaciones. ¿Querés continuar?</p><div class="form-footer"><button class="secondary" data-modal-close>Cancelar</button><button class="delete-control" data-confirm-reset>Desvincular y restablecer</button></div>');d.querySelector('[data-confirm-reset]').onclick=()=>{if(busy){notice('Esperá a que termine la operación en curso.');return;}clearTimeout(timer);gateway?.stop();gateway=null;token='';binding=null;baseline=null;ready=false;clearData();for(const store of [localStorage,sessionStorage])for(const key of Object.keys(store))if(key.startsWith('consultor-')&&key!=='consultor-clean-schema')store.removeItem(key);cardPreferences={title:'n',additional:'d'};actionColumns=[2,3,4,5,6,7];d.close();render();};}
function openWizard(){if(serverMode){if(serverConnected())connectServer().catch(e=>notice(errorText(e)));else openServerLogin();return;}if(demo||(shared&&!googleSource))return;if(binding){render();return;}if(wizard?.isConnected)return;const d=document.createElement('dialog');wizard=d;d.className='edit-dialog connection-wizard';d.dataset.connectionWizard='';d.setAttribute('aria-label','Importar planilla');d.innerHTML='<div class="section-head"><h2>Importar planilla</h2><button class="menu-close" data-cancel-link aria-label="Cerrar">'+icon('close')+'</button></div><div data-step></div><p class="form-error" role="alert"></p>';document.body.append(d);d.show();document.querySelector('#app').inert=true;document.body.classList.add('op-modal-open');const close=()=>{if(busy)return;d.remove();wizard=null;document.querySelector('#app').inert=false;document.body.classList.remove('op-modal-open');};d.querySelector('[data-cancel-link]').onclick=close;d.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}});const body=d.querySelector('[data-step]'),err=d.querySelector('[role=alert]');let selected=null,meta=null,temp=null,headers=[],mapping={},portfolioTitle='',portfolioId=null;const step1=()=>{body.innerHTML='<p class="step-label">Paso 1 de 2 · Cómo funciona</p><p>Tu planilla permanece en Google Drive. Consultor App se conecta para mantener los datos actualizados en ambos sentidos: los cambios de Points y links guardados en la app se reflejan en Sheets. La app comprueba la revisión del espacio compartido mientras está visible. Si modificás la planilla por fuera de la app, usá Actualizar desde Google.</p><p>BaseApp es de solo lectura. No se escribe ni se borra contenido de Google Sheets al vincular. Los encabezados de Points y Links se agregan solo al guardar el primer registro si la pestaña está vacía.</p><p>Google autoriza el acceso al archivo elegido mediante Google Picker. El permiso no aísla pestañas: la app restringe por código las lecturas y escrituras a la cartera seleccionada, Points_ConsultoresApp y Links_ConsultoresApp. Para elegir la cartera, consulta solo los nombres e identificadores de las pestañas.</p><p>La cartera se consulta sin agregar columnas ni modificar sus celdas. Points y links se guardan en las pestañas existentes Points_ConsultoresApp y Links_ConsultoresApp. No se crean, renombran ni recolorean pestañas al vincular. Agenda, acciones, etiquetas y configuraciones permanecen en la base compartida actual. Los datos de la cartera no se copian a Supabase.</p><label class="consent"><input type="checkbox" data-consent> Entiendo cómo funciona la vinculación de mi planilla con Consultor App</label><div class="form-footer"><button class="secondary" data-cancel>Cancelar</button><button class="primary" data-next disabled>Continuar</button></div>';body.querySelector('[data-consent]').onchange=e=>body.querySelector('[data-next]').disabled=!e.target.checked;body.querySelector('[data-next]').onclick=step2;body.querySelector('[data-cancel]').onclick=close;};
const step2=()=>{body.innerHTML='<p class="step-label">Paso 2 de 2 · Archivo y pestañas</p><p>Seleccioná tu archivo y la cartera BaseApp.</p><button class="primary" data-picker>Seleccionar archivo con Google Picker</button><div data-selection></div><div class="form-footer"><button class="secondary" data-back>Volver</button></div>';body.querySelector('[data-back]').onclick=()=>{err.textContent='';step1();};body.querySelector('[data-picker]').onclick=async e=>{err.textContent='';const button=e.currentTarget;button.disabled=true;try{await auth();d.style.visibility='hidden';try{selected=await picker();}finally{d.style.visibility='';}if(window.CONSULTOR_IMPORT_TARGET&&selected.id!==window.CONSULTOR_IMPORT_TARGET.fileId)throw Error('Seleccioná el archivo que contiene BaseApp.');temp?.stop();temp=new SheetsGateway({token:()=>token,fileId:selected.id});meta=await temp.metadata();const area=body.querySelector('[data-selection]');area.innerHTML=`<p>Archivo: <strong>${escape(meta.properties.title)}</strong></p><label>Pestaña de cartera<select class="input" data-tab><option value="">Seleccionar pestaña</option>${meta.sheets.filter(s=>!['PointsConsultoresApp','LinksConsultoresApp','Points_ConsultoresApp','Links_ConsultoresApp','Stock Points'].includes(s.properties.title)).map(s=>`<option value="${s.properties.sheetId}">${escape(s.properties.title)}</option>`).join('')}</select></label><div data-mapping></div>`;area.querySelector('[data-tab]').onchange=async ev=>{err.textContent='';const output=area.querySelector('[data-mapping]');output.innerHTML='';if(ev.target.value==='')return;portfolioId=Number(ev.target.value);if(window.CONSULTOR_IMPORT_TARGET&&portfolioId!==window.CONSULTOR_IMPORT_TARGET.portfolioId){err.textContent='Seleccioná la pestaña BaseApp indicada para esta importación.';return;}temp.portfolioId=portfolioId;portfolioTitle=meta.sheets.find(s=>s.properties.sheetId===portfolioId).properties.title;try{headers=(await temp.read(temp.fileId,portfolioId,true))[0]||[];if(!headers.length)throw Error('La pestaña está vacía y no tiene encabezados. Agregá una primera fila con Nombre del comercio, Mail, ID, Aceptación, Encuesta valida y Blindaje, y volvé a seleccionarla. Puede estar sin registros.');output.innerHTML=`<h3>Mapeo de columnas</h3><p class="muted">La primera fila debe contener los encabezados. Los campos con * son obligatorios.</p><div class="mapping-grid">${Object.entries(fields).map(([key,label])=>{const guess=headers.findIndex(h=>opNorm(h)===opNorm(label)||({n:['comercio','nombre comercio'],id:['cust_id comercio'],s:['sub-zona'],latlog:['latlong'],whatsapp:['telefono oficial'],telefono1:['telefono1'],d:['ultima fecha contesto']}[key]||[]).includes(opNorm(h)));return `<label>${label}${required.includes(key)?' *':''}<select class="input" data-field="${key}"><option value="-1">No utilizar</option>${headers.map((h,i)=>h?`<option value="${i}" ${i===guess?'selected':''}>${escape(h)} (${i+1})</option>`:'').join('')}</select></label>`;}).join('')}</div><div class="link-preview"><strong>Antes de confirmar</strong><p>Archivo: ${escape(meta.properties.title)}<br>Cartera: ${escape(portfolioTitle)}<br>Equipos: Points_ConsultoresApp (se verificará sin modificar)</p><p>Links: Links_ConsultoresApp (solo lectura durante la vinculación). La cartera no se modificará. Agenda, acciones y configuración conservan su almacenamiento compartido.</p></div><button class="primary" data-confirm-link>Confirmar vinculación</button>`;output.querySelector('[data-confirm-link]').onclick=confirmLink;}catch(error){err.textContent=errorText(error);}};}catch(error){err.textContent=errorText(error);}finally{button.disabled=false;}};};
async function confirmLink(e){err.textContent='';mapping=Object.fromEntries([...body.querySelectorAll('[data-field]')].map(s=>[s.dataset.field,Number(s.value)]));if(required.some(k=>mapping[k]<0)){err.textContent='Completá todos los campos obligatorios del mapeo.';return;}const used=Object.values(mapping).filter(v=>v>=0);if(new Set(used).size!==used.length){err.textContent='Elegí una columna distinta para cada campo.';return;}busy=true;e.currentTarget.disabled=true;const button=e.currentTarget;try{let portfolio=await temp.read(temp.fileId,portfolioId);const currentHeaders=portfolio[0]||[];if(JSON.stringify(currentHeaders)!==JSON.stringify(headers))throw Error('Los encabezados cambiaron. Volvé a seleccionar la pestaña.');const target=window.CONSULTOR_IMPORT_TARGET;const stockId=googleSource?await temp.selectExisting('stock',target.stockTitle):await temp.ensureStock(),linksId=googleSource?await temp.selectExisting('links',target.linksTitle):await temp.ensureLinks();const candidate={fileId:temp.fileId,title:meta.properties.title,portfolioId,portfolioTitle,stockId,linksId,stockTitle:window.CONSULTOR_IMPORT_TARGET?.stockTitle,linksTitle:window.CONSULTOR_IMPORT_TARGET?.linksTitle,mapping,headers,consentedAt:new Date().toISOString()};binding=candidate;gateway=temp;const data=await readBoth();hydrate(data);localStorage.setItem(KEY,JSON.stringify(candidate));if(googleSource)clearLocalSourceCaches();ready=true;busy=false;close();startSync();render();notice('Planilla vinculada correctamente.');}catch(error){binding=null;gateway=null;googleReady=false;if(!shared)ready=false;sellers.length=0;usefulLinks.length=0;liveEquipment=[];err.textContent=errorText(error);button.disabled=false;}finally{busy=false;}}
step1();}
async function serverStatus(){const r=await fetch('/api/sheets',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok||!r.headers.get('content-type')?.includes('application/json'))return null;return r.json();}
function mappedServerHeaders(headers){return mapPortfolioHeaders(headers);}
async function connectServer(){
 if(busy||sheetReading||cloudReading)return;
 const status=await serverStatus();if(!status?.configured){startupPending=false;render();return;}
 serverMode=true;serverIdentity=status;if(cloud)cloud.config.server=!!status.privateStateEnabled;
 if(wizard){wizard.querySelector('[data-cancel-link]')?.click();}
 if(!serverConnected()){clearSessionMemory();googleError='';startupPending=false;render();return;}
 sheetReading=true;
 try{
  gateway?.stop();gateway=new SheetsGateway({server:true});
  const meta=await gateway.metadata();
  const target=status.readOnlySource?{
   fileId:meta.spreadsheetId,portfolioId:meta.sheets?.find(tab=>tab.properties?.title==='Base Consultor App')?.properties?.sheetId,
   portfolioTitle:'Base Consultor App',stockTitle:'Points_ConsultoresApp',linksTitle:'Links_ConsultoresApp'
  }:window.CONSULTOR_IMPORT_TARGET;
  gateway.fileId=target.fileId;gateway.portfolioId=target.portfolioId;
  const data=await gateway.snapshot(true);
  const headers=data.portfolio[0]||[],mapping=mappedServerHeaders(headers);
  if(required.some(key=>mapping[key]<0))throw Error('Faltan columnas requeridas en BaseApp: '+required.filter(key=>mapping[key]<0).map(key=>fields[key]).join(', '));
  const stockId=meta.sheets.find(tab=>tab.properties.title===target.stockTitle).properties.sheetId,linksId=meta.sheets.find(tab=>tab.properties.title===target.linksTitle).properties.sheetId;
  gateway.stockId=stockId;gateway.linksId=linksId;
  binding={...target,title:meta.properties.title,stockId,linksId,mapping,headers};
  if(status.readOnlySource){clearData();cloudState=null;sheetRevision=pollRevision=undefined;}
  hydrate(data);if(initialNotificationShortcut){window.applyPortfolioShortcut?.(new URL(location.href).searchParams.get('cartera'));initialNotificationShortcut=false;}startupPending=false;googleError='';ready=true;if(shared)await refreshCloud(true);startSync();render();
 }catch(e){startupPending=false;googleReady=false;googleError=errorText(e);render();}finally{sheetReading=false;}
}
async function openServerLogin(){
 const d=opDialog('Ingresar a Consultor App','<p>Ingresá con tu cuenta autorizada. La aplicación usa la misma planilla en computadora y celular, sin vincularla en cada dispositivo.</p><div data-google-login></div><p class="form-error" role="alert"></p>');
 const err=d.querySelector('[role=alert]');
 try{await script('https://accounts.google.com/gsi/client');if(!d.isConnected)return;google.accounts.id.initialize({client_id:serverIdentity?.clientId||config.clientId,auto_select:false,callback:async response=>{try{const r=await fetch('/api/sheets',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'login',credential:response.credential})});const data=await r.json();if(!r.ok)throw Error(data.error||'No se pudo iniciar sesión.');d.close();clearSessionMemory();await connectServer();document.dispatchEvent(new Event('consultor-session-ready'));}catch(e){err.textContent=errorText(e);}}});google.accounts.id.renderButton(d.querySelector('[data-google-login]'),{theme:'outline',size:'large',text:'signin_with',width:280});}catch(e){err.textContent=errorText(e);}
}
async function readBaseAppBackup(){
 if(!gateway||!binding||!googleReady)throw Error('Conectá BaseApp desde tu perfil antes de crear una copia.');
 if(busy)throw Error('Esperá a que termine el guardado antes de crear una copia.');
 const epoch=accessEpoch,rows=await gateway.read(binding.fileId,binding.portfolioId);
 if(epoch!==accessEpoch)throw Error('La sesión cambió. Volvé a ingresar para crear una copia.');
 if(!rows.length||!rows[0]?.length)throw Error('BaseApp no tiene encabezados para generar una copia.');
 return rows;
}
function removeReconciledSellers(ids,revision){
 if(!baseline||!ids.length)return;
 const indexes=ids.map(id=>id.startsWith('id:')?sellerRowIndex(id.slice(3)):sellerRowIndex('sheet-mail:'+id.slice(6))).filter(index=>index>0);
 const removals=new Set(indexes);
 hydrate({...baseline,portfolio:baseline.portfolio.filter((_,index)=>!removals.has(index))});
 if(revision===sheetRevision+1&&removals.size===ids.length)sheetRevision=revision;
 paintSync();
}
function addReconciledSeller(row){
 if(!baseline||!Number.isInteger(row?.index)||row.index<1||!Array.isArray(row.values))return;
 const portfolio=Array.from({length:Math.max(baseline.portfolio.length,row.index+1)},(_,i)=>i===row.index?row.values:baseline.portfolio[i]||[]);
 hydrate({...baseline,portfolio});
 paintSync();
}
window.SheetsApp={intercept,refreshRemote,readBaseAppBackup,openServerLogin,resolveLocations,removeReconciledSellers,addReconciledSeller,get linked(){return !!binding;},get ready(){return sourceState()==='ready';}};
window.readConsultorSellerCells=async(sellerId,columns)=>{if(!serverMode||!googleReady)throw Error('Ingresá con Google para leer la ficha.');return (await gateway.serverOperation({operation:'sellerCells',sellerId,columns})).cells;};
window.readConsultorSellerCell=async(sellerId,column)=>{if(!serverMode||!googleReady)throw Error('Ingresá con Google para leer el dato original.');return gateway.sellerCell(sellerId,column);};
window.addEventListener('popstate',e=>{for(const d of document.querySelectorAll('dialog[open]'))d.close();window.restoreConsultorView?.(e.state?.consultorView);document.querySelectorAll('.toast,.load-success').forEach(n=>n.remove());page=new URL(location.href).searchParams.get('pantalla')||'inicio';render();});
window.addEventListener('storage',e=>{if(!demo&&!shared&&e.key===KEY&&!e.newValue){gateway?.stop();gateway=null;token='';binding=null;ready=false;clearTimeout(timer);clearData();render();}});
window.addEventListener('pageshow',startSync);
document.addEventListener('visibilitychange',startSync);
window.addEventListener('pagehide',()=>clearTimeout(timer));
window.prepareSellerChanges=async function(changes){
 if(!googleSource)return changes;
 const prepared=[];
 for(const change of changes){
  if(!serverMode||!googleReady)throw Error('Reconectá con Google para comprobar las fórmulas antes de guardar.');
  const {sellerId,column,value,expected,header}=change,cell=await gateway.sellerCell(sellerId,column);
  if(cell.value!==expected||cell.header!==header)throw Error('Este dato cambió en Sheets. Cerrá la edición y revisá el valor actualizado.');
  let formulaApproval;
  if(cell.hasFormula){
   if(!window.confirm('El campo «'+header+'» contiene una fórmula. Modificarlo o vaciarlo puede sobrescribir o eliminar el cálculo original. ¿Querés continuar?'))return null;
   const binding={sellerId,column,value,expected,header},first=await gateway.formulaConsent(binding,1);
   if(!window.confirm('Confirmación final: el campo «'+header+'» contiene una fórmula. ¿Confirmás reemplazarla'+(value?' por el nuevo valor':' y eliminar su cálculo')+'?'))return null;
   formulaApproval=(await gateway.formulaConsent(binding,2,first.token)).token;
  }
  prepared.push({...change,formulaApproval});
 }
 return prepared;
};
window.saveConsultorExtra=async function(change){
 if(!ready||(!mayReadAuxiliary()&&!(googleSource&&change.kind==='sellerField')))throw Error('Ingresá y esperá a que termine la carga antes de guardar.');if(busy||cloudReading)throw Error('Hay una actualización en curso. Intentá nuevamente.');
 if(googleSource&&change.kind==='sellerField'){
  if(!serverMode||!googleReady)throw Error('Ingresá con Google desde el perfil para guardar en la planilla compartida.');
  if(!serverIdentity?.sellerWritesEnabled)throw Error('El guardado en BaseApp todavía está pendiente de verificar. Podés consultar la cartera.');
  busy=true;try{if(change.column===0&&liveAssignments.some(a=>String(a.sellerId)===String(change.sellerId))){await saveAuxiliary(snapshot());}const {sellerId,column,value,expected}=change;const index=sellerRowIndex(sellerId);if(index<1)throw Error('Actualizá la cartera antes de editar este comercio.');const result=await gateway.editSeller({sellerId,column,value,expected,header:String(change.header??binding.headers[column]??''),formulaApproval:change.formulaApproval});const portfolio=baseline.portfolio.slice();portfolio[index]=result.row;hydrate({...baseline,portfolio});if(result.sheetRevision===sheetRevision+1)sheetRevision=result.sheetRevision;googleError='';ready=true;render();return;}catch(error){if(error.status===401){if(serverIdentity)serverIdentity.authenticated=false;clearSessionMemory();googleError=errorText(error);render();}throw error;}finally{busy=false;}
 }
 if(!shared)throw Error('Esta edición requiere la base compartida.');
 busy=true;try{const row=cloud.validate(await cloud.call('rpc/consultor_update_details',{method:'POST',body:JSON.stringify({expected_revision:cloud.revision,change})}));cloud.revision=row.revision;cloudState=row.data;if(!googleSource)replaceItems(sellers,row.sellers);restore(googleSource?{...row.data,links:usefulLinks,equipment:liveEquipment}:row.data);ready=true;cloudError='';render();}catch(error){throw Error(errorText(error));}finally{busy=false;}
};
clearData();if(shared&&!googleSource){refreshCloud(true);startSync();}if(demo){try{loadDemo();}catch(e){ready=false;notice(errorText(e));}}render();if(!demo&&(!shared||googleSource)&&page==='usuario'&&query.has('importar')&&!binding)openWizard();if(googleSource)connectServer().catch(e=>{startupPending=false;googleError=errorText(e);render();});
})();











