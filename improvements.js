/* Scoped presentation improvements using the existing data and persistence handlers. */
(()=>{
window.captureConsultorView=()=>({page,sellerView,sellerSearch,sellerFilters:{surveyAges:[...(sellerFilters.surveyAges||[])],survey:sellerFilters.survey,accept:sellerFilters.accept,blind:!!sellerFilters.blind,actions:[...sellerFilters.actions],zones:[...sellerFilters.zones],subzones:[...sellerFilters.subzones]},actionSearch,actionFilters:[...actionFilters],pointSearch,pointType,pointStatus});
window.restoreConsultorView=s=>{if(!s)return;if(s.page==='sellers'){sellerView=s.sellerView;sellerSearch=s.sellerSearch;Object.assign(sellerFilters,{survey:s.sellerFilters.survey,accept:s.sellerFilters.accept,blind:s.sellerFilters.blind});for(const k of ['actions','zones','subzones','surveyAges'])sellerFilters[k]=new Set(s.sellerFilters[k]||[]);}if(s.page==='acciones'){actionSearch=s.actionSearch;actionFilters=new Set(s.actionFilters);}if(s.page==='points'){pointSearch=s.pointSearch;pointType=s.pointType;pointStatus=s.pointStatus;}};
function recordView(){history.replaceState({...history.state,consultorView:window.captureConsultorView()},'');}
// A filter edit creates one browser-history entry for that dialog, so Back restores its previous values.
const pushFilterHistory=new WeakSet();document.addEventListener('change',e=>{const d=e.target.closest('dialog.bottom-sheet');if(!d||!e.target.matches('input,select')||pushFilterHistory.has(d))return;recordView();history.pushState({...history.state},'');pushFilterHistory.add(d);},true);
document.addEventListener('change',()=>queueMicrotask(recordView));document.addEventListener('input',e=>{if(e.target.matches('#seller-search,#action-search,#point-search'))queueMicrotask(recordView);});
window.applyPortfolioShortcut=kind=>{if(!kind)return;clearSellerFilters();sellerSearch='';if(kind==='aceptacion')sellerFilters.accept='si';if(kind==='sin-aceptacion')sellerFilters.accept='no';if(kind==='blindados')sellerFilters.blind=true;if(kind==='encuestas'){sellerFilters.accept='si';sellerFilters.survey='si';}if(kind==='pendientes'){sellerFilters.accept='si';sellerFilters.survey='pending';}};
const oldFiltered=filteredSellers;filteredSellers=()=>oldFiltered().filter(s=>!sellerFilters.blind||String(s.blindaje||'').trim());const oldClear=clearSellerFilters;clearSellerFilters=()=>{oldClear();sellerFilters.blind=false;};const oldCount=filterCount;filterCount=()=>oldCount()+(sellerFilters.blind?1:0);
const oldHome=home;home=function(){let html=oldHome();const keys=['todos','aceptacion','sin-aceptacion','blindados'];let i=0;html=html.replace(/class="(card metric[^"]*)"/g,(m,cls)=>`class="${cls}" role="link" tabindex="0" data-portfolio="${keys[i++]||'todos'}"`);html=html.replace('class="survey-progress"','class="survey-progress" role="link" tabindex="0" data-portfolio="encuestas"').replaceAll('class="goal"','class="goal" role="link" tabindex="0" data-portfolio="pendientes"');return html;};
function manageAction(id){ensureActionIds();const a=actionRegistry.find(a=>a.id===id);if(!a)return;const count=liveAssignments.filter(x=>x.actionId===id).length;const d=opDialog(a.name,`<p>${count} comercios vinculados a esta etiqueta.</p><div class="form-footer"><button class="primary" data-add-members>Agregar comercios</button>${deleteControl('Eliminar etiqueta de todos los comercios','data-delete-global')}</div>`);d.querySelector('[data-add-members]').onclick=()=>{d.close();newActionDialog(a);};d.querySelector('[data-delete-global]').onclick=()=>confirmDelete(`¿Eliminar la etiqueta «${a.name}» y sus asignaciones de todos los comercios? Los comercios se conservarán.`,()=>{liveAssignments=liveAssignments.filter(x=>x.actionId!==id);actionRegistry=actionRegistry.filter(x=>x.id!==id);actionFilters.delete(id);syncSellerActions();savePrototype();d.close();if(page==='acciones')renderActionResults();else if(page==='sellers')renderSellerResults();});}
function labelsDialog(){ensureActionIds();const d=opDialog('Etiquetas comerciales',`<div class="option-list">${actionRegistry.map(a=>`<button class="secondary" data-label-id="${opEscape(a.id)}">${actionPill(opEscape(a.name),a.color)} · ${liveAssignments.filter(x=>x.actionId===a.id).length} comercios</button>`).join('')||'<p class="muted">No hay etiquetas.</p>'}</div>`);d.onclick=e=>{const b=e.target.closest('[data-label-id]');if(b){d.close();manageAction(b.dataset.labelId);}};}
const oldOperations=renderOperations;renderOperations=function(){if(page!=='sellers')stopDeviceLocation();oldOperations();const search=document.querySelector('#action-search,#point-search');if(search)search.value=page==='acciones'?actionSearch:pointSearch;};
document.addEventListener('click',e=>{const tag=e.target.closest('[data-manage-action]');if(tag){e.preventDefault();e.stopImmediatePropagation();manageAction(tag.dataset.manageAction);return;}const m=e.target.closest('[data-portfolio]');if(m&&!e.target.closest('a')){const a=document.createElement('a');a.href='?pantalla=sellers&cartera='+m.dataset.portfolio;a.hidden=true;document.body.append(a);a.click();a.remove();}},true);
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-manage-action],[data-portfolio]')){e.preventDefault();e.target.click();}});
window.enableColumnDrag=(body,chosen,paint)=>{
 const list=body.querySelector('.column-choice-list');
 for(const row of list.querySelectorAll('.column-choice')){
  const key=row.querySelector('[data-column]').dataset.column;if(!chosen.includes(key))continue;
  const handle=document.createElement('button');handle.type='button';handle.className='column-drag icon-action';handle.textContent='⠿';handle.setAttribute('aria-label','Arrastrar columna');row.prepend(handle);row.classList.add('is-sortable');
  row.onpointerdown=e=>{
   if(e.button!==0||e.target.closest('input')||e.target.closest('button')!==handle&&e.target.closest('button'))return;
   if(e.pointerType==='touch'&&!handle.contains(e.target))return;
   const initial=[...chosen],x=e.clientX,y=e.clientY;let ghost=null,frame=0,lastY=y,timer,ended=false;
   function finish(cancel=false){if(ended)return;ended=true;window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',cancelPointer,true);clearTimeout(timer);cancelAnimationFrame(frame);if(ghost&&!cancel)reorder();ghost?.remove();row.classList.remove('is-dragging');if(cancel)chosen.splice(0,chosen.length,...initial);row.onpointermove=row.onpointerup=row.onpointercancel=null;if(ghost)paint();}
   function reorder(){const target=[...list.querySelectorAll('.is-sortable')].filter(r=>r!==row).find(r=>lastY<r.getBoundingClientRect().top+r.getBoundingClientRect().height/2);if(target)list.insertBefore(row,target);else{const last=list.querySelector('.column-choice:not(.is-sortable)');list.insertBefore(row,last||null);}const order=[...list.querySelectorAll('.is-sortable')].map(r=>r.querySelector('[data-column]').dataset.column);chosen.splice(0,chosen.length,...order);}
   function tick(){if(!ghost)return;const r=list.getBoundingClientRect();if(lastY<r.top+40)list.scrollTop-=8;else if(lastY>r.bottom-40)list.scrollTop+=8;reorder();frame=requestAnimationFrame(tick);}
   function begin(){if(!row.isConnected)return;const r=row.getBoundingClientRect();ghost=row.cloneNode(true);ghost.classList.remove('is-dragging','is-sortable');ghost.classList.add('column-drag-ghost');ghost.setAttribute('aria-hidden','true');ghost.querySelectorAll('input,button').forEach(el=>{el.disabled=true;el.tabIndex=-1;});Object.assign(ghost.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});(body.closest('dialog')||document.body).append(ghost);row.addEventListener('click',ev=>{ev.preventDefault();ev.stopPropagation();},{capture:true,once:true});row.classList.add('is-dragging');row.setPointerCapture(e.pointerId);frame=requestAnimationFrame(tick);}
   const move=ev=>{if(ev.pointerId!==e.pointerId)return;lastY=ev.clientY;if(ghost){ev.preventDefault();ghost.style.transform='translate('+Math.max(-x,Math.min(innerWidth-x,ev.clientX-x))+'px,'+(ev.clientY-y)+'px)';reorder();}else if(Math.abs(ev.clientY-y)>8)clearTimeout(timer);};
   const up=ev=>{if(ev.pointerId===e.pointerId)finish();},cancelPointer=ev=>{if(ev.pointerId===e.pointerId)finish(true);};window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',cancelPointer,true);
   if(e.target.closest('.column-drag')){e.preventDefault();begin();}else timer=setTimeout(begin,220);
  };
 }
};

window.consultorMerchantUrl=seller=>{if(seller.hasMerchantId===false)return null;const index=portfolioHeaders.findIndex(h=>String(h).replace(/[\s_]/g,'').toLowerCase()==='businessid');const businessId=String(seller.businessId||seller.business_id||(index>=0?seller.sourceValues?.[index]:'')||seller.id||'').trim(),custId=String(seller.id??'').trim();if(!businessId||!custId)return null;const url='https://www.mercadopago.com.ar/multichannel/channel/cc/store?'+new URLSearchParams({businessId,custId}).toString();return 'mercadopago://webview?url='+encodeURIComponent(url);};
window.consultorSurveyUrl=(seller,kind)=>{if(seller.hasMerchantId===false)return null;if(kind==='coach')return window.consultorMerchantUrl(seller);if(kind==='register'){const custId=window.ConsultorMercadoPago.custId(seller,portfolioHeaders);if(!custId)return null;return 'mercadopago://webview?url='+encodeURIComponent('https://www.mercadopago.com.ar/blue-hero/new-consultation?sellerId='+custId+'&page=CC');}const id=String(kind==='coach'?(seller.id??''):(seller.sourceValues?.[15]??seller.id??'')).trim();if(!id)return null;const url=kind==='register'?'https://www.mercadopago.com.ar/blue-hero/new-consultation?sellerId='+encodeURIComponent(id)+'&page=CC':'https://www.mercadopago.com.ar/blue-hero/store/details?storeId='+encodeURIComponent(id);return 'mercadopago://webview?url='+encodeURIComponent(url);};
const oldContactButtons=contactButtons;contactButtons=s=>oldContactButtons(s)+`<div class="survey-buttons">${[['register','Registrar encuesta'],['verify','Corroborar encuesta']].map(([kind,label])=>{const url=window.consultorSurveyUrl(s,kind);return url?`<a class="mini" ${kind==='register'?window.ConsultorMercadoPago.attributes(url)+' data-survey-visit='+JSON.stringify(opEscape(String(s.id))):`href="${opEscape(url)}"`} aria-label="${label} de ${opEscape(s.n)}" ${kind==='coach'?'target="_blank" rel="noopener noreferrer" title="Abrir la ficha del comercio en Mercado Pago"':''}>${label}</a>`:kind==='coach'?`<button class="mini" disabled title="Falta el ID del comercio para abrirlo" aria-label="Abrir en MP: faltan identificadores">${label}</button>`:`<button class="mini" data-survey-missing>${label}</button>`;}).join('')}</div>`;
document.addEventListener('click',event=>{
 const link=event.target.closest('a[data-survey-visit]');
 if(!link)return;
 fetch('/api/sheets',{
  method:'POST',credentials:'same-origin',keepalive:true,
  headers:{'Content-Type':'application/json'},
  body:JSON.stringify({operation:'recordSurveyVisit',sellerId:link.dataset.surveyVisit,clickedAt:Date.now()})
 }).then(async response=>{
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'No se pudo registrar la fecha de visita.');
 }).catch(error=>showOpNotice(error.message||'No se pudo registrar la fecha de visita.'));
},true);
document.addEventListener('click',e=>{if(e.target.closest('[data-survey-missing]')){e.preventDefault();e.stopImmediatePropagation();showOpNotice('Este comercio no tiene Cust ID. No se puede abrir su página en Mercado Pago.');}},true);

let devicePosition=null,deviceMarker=null,deviceAccuracy=null,deviceMap=null;
let deviceWatch=null,deviceBusy=false,deviceLocationEpoch=0,locationMessage='',deviceRequested=false;
function locationStatus(message){locationMessage=message;const el=document.querySelector('[data-location-status]');if(el)el.textContent=message;}
window.restoreDeviceMarker=map=>{
 if(!devicePosition||!window.L)return;
 const radius=devicePosition.accuracy||10;
 if(deviceMap===map&&deviceMarker&&deviceAccuracy){
  deviceMarker.setLatLng(devicePosition);
  deviceAccuracy.setLatLng(devicePosition).setRadius(radius);
  return;
 }
 removeDeviceLayers();
 deviceMap=map;
 deviceAccuracy=window.L.circle(devicePosition,{radius,color:'#155EEF',weight:1,fillOpacity:.07,interactive:false}).addTo(map);
 deviceMarker=window.L.marker(devicePosition,{title:'Tu ubicación',zIndexOffset:1000,icon:window.L.divIcon({className:'device-location-marker',html:'<span></span>',iconSize:[24,24],iconAnchor:[12,12]})}).addTo(map).bindTooltip('Tu ubicación');
};
function removeDeviceLayers(){
 deviceMarker?.remove();
 deviceAccuracy?.remove();
 deviceMarker=null;
 deviceAccuracy=null;
 deviceMap=null;
}
function locationSuccess(pos,center=false){
 devicePosition=[pos.coords.latitude,pos.coords.longitude];
 devicePosition.accuracy=pos.coords.accuracy;
 locationStatus('');
 if(geographicMap&&window.L){
  window.restoreDeviceMarker(geographicMap);
  if(center)geographicMap.setView(devicePosition,Math.max(geographicMap.getZoom(),17));
 }
 if(center)startDeviceLocation();
}
function locationError(error){
 const message=error.code===1?'Ubicación no autorizada. Habilitala en los permisos del navegador.':error.code===2?'No se pudo determinar tu ubicación. Activá la ubicación del dispositivo y reintentá.':'La ubicación tardó demasiado. Tocá el botón de centrar ubicación para reintentar.';
 locationStatus(message);
 if(error.code===1)stopDeviceLocation();
}
function showDevicePosition(){
 deviceRequested=true;
 if(devicePosition&&geographicMap)geographicMap.setView(devicePosition,Math.max(geographicMap.getZoom(),17));
 if(!navigator.geolocation){locationStatus('Este dispositivo no permite obtener la ubicación.');return;}
 if(deviceBusy)return;
 deviceBusy=true;
 locationStatus('Buscando tu ubicación…');
 const epoch=deviceLocationEpoch;
 navigator.geolocation.getCurrentPosition(pos=>{
  if(epoch!==deviceLocationEpoch)return;
  deviceBusy=false;
  locationSuccess(pos,true);
 },error=>{
  if(epoch!==deviceLocationEpoch)return;
  deviceBusy=false;
  locationError(error);
 },{enableHighAccuracy:true,timeout:20000,maximumAge:0});
}
window.centerDeviceOnMap=showDevicePosition;
window.clearDeviceLocation=()=>{
 stopDeviceLocation();
 removeDeviceLayers();
 devicePosition=null;
 deviceRequested=false;
 locationStatus('');
};
function startDeviceLocation(){
 if(!deviceRequested||deviceWatch!==null||!navigator.geolocation?.watchPosition)return;
 locationStatus(devicePosition?locationMessage:'Buscando tu ubicación…');
 const epoch=deviceLocationEpoch;
 deviceWatch=navigator.geolocation.watchPosition(pos=>{
  if(epoch===deviceLocationEpoch)locationSuccess(pos);
 },error=>{
  if(epoch===deviceLocationEpoch)locationError(error);
 },{enableHighAccuracy:true,timeout:20000,maximumAge:15000});
}
function stopDeviceLocation(){
 deviceLocationEpoch++;
 deviceBusy=false;
 if(deviceWatch!==null){navigator.geolocation?.clearWatch(deviceWatch);deviceWatch=null;}
}
window.addEventListener('pagehide',stopDeviceLocation);window.addEventListener('popstate',()=>{if(new URL(location.href).searchParams.get('pantalla')!=='sellers')stopDeviceLocation();});document.addEventListener('click',e=>{const a=e.target.closest('a[href]');if(a){try{const url=new URL(a.href,location.href);if(url.origin===location.origin&&url.searchParams.get('pantalla')!=='sellers')stopDeviceLocation();}catch{}}},true);document.addEventListener('visibilitychange',()=>{if(document.hidden)stopDeviceLocation();else if(page==='sellers'&&sellerView==='map')startDeviceLocation();});

function routeLinks(rows,mobile=/Android|iPhone|iPad/i.test(navigator.userAgent)){const coords=rows.map(s=>sellerCoordinates(s)).filter(Boolean);if(!coords.length)return [];const limit=mobile?4:10,links=[];let origin=devicePosition||coords.shift();while(coords.length){const stops=coords.splice(0,limit-1),dest=stops.at(-1),url=new URL('https://www.google.com/maps/dir/');url.search=new URLSearchParams({api:'1',origin:origin.join(','),destination:dest.join(','),travelmode:'driving',...(stops.length>1?{waypoints:stops.slice(0,-1).map(p=>p.join(',')).join('|')}:{})}).toString();links.push(url.href);origin=dest;}if(!links.length){const url=new URL('https://www.google.com/maps/dir/');url.search=new URLSearchParams({api:'1',destination:origin.join(','),travelmode:'driving'}).toString();links.push(url.href);}return links;}
window.consultorRouteLinks=routeLinks;
function routesDialog(){const rows=filteredSellers(),located=rows.filter(s=>sellerCoordinates(s)),links=routeLinks(rows);const d=opDialog('Rutas de comercios filtrados',`<p>${located.length} comercios con ubicación. ${rows.length-located.length} sin ubicación quedan fuera de la ruta.</p>${devicePosition?'':'<p class="muted">La ruta empieza en el primer comercio. Usá el botón de centrar ubicación del mapa para comenzar desde tu dispositivo.</p>'}<div class="option-list">${links.map((url,i)=>`<a class="primary" href="${opEscape(url)}" target="_blank" rel="noopener">Abrir ruta ${i+1} en Google Maps</a>`).join('')||'<p>No hay comercios con ubicación para generar una ruta.</p>'}</div>`);}
function exportRows(print=false,rows=filteredSellers()){const keys=(print?['c1','c0','c19','c21','c49','c35']:visibleDetailColumns()).filter(k=>rows.some(s=>columnValue(s,k).trim()));return {rows,keys,table:[keys.map(k=>portfolioColumns.find(c=>c.key===k).label),...rows.map(s=>keys.map(k=>columnValue(s,k)))]};}
let xlsxPromise;async function loadExcel(){if(window.XLSX)return window.XLSX;if(!xlsxPromise)xlsxPromise=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://unpkg.com/xlsx@0.18.5/dist/xlsx.full.min.js';s.onload=()=>resolve(window.XLSX);s.onerror=()=>{xlsxPromise=null;s.remove();reject(Error('No se pudo cargar la exportación. Revisá tu conexión.'));};document.head.append(s);});return xlsxPromise;}
const PLANILLA_MAX_COLUMNS=8;
function planillaContext(kind='sellers',selection){
 const actions=kind==='actions',subset=Array.isArray(selection),columns=[...portfolioColumns].sort((a,b)=>a.index-b.index).concat(actions?[{key:'action',label:'Acción comercial'}]:[]);
 const rows=[...(actions?filteredAssignments():subset?selection:filteredSellers())];
 const defaults=[];
 return {columns,rows,defaults,title:actions?'Acciones comerciales':subset?'Comercios sin ubicación':'Comercios',filename:actions?'Consultor_App_Acciones':subset?'Consultor_App_Sin_ubicacion':'Consultor_App_Comercios',value:(row,key)=>actions?assignmentCell(row,{key}):columnValue(row,key)};
}
function planillaTable(context,keys){if(!keys.length||keys.length>PLANILLA_MAX_COLUMNS)throw Error('Seleccioná entre 1 y 8 columnas.');keys=[...keys].sort((a,b)=>context.columns.findIndex(c=>c.key===a)-context.columns.findIndex(c=>c.key===b));return [keys.map(key=>{const c=context.columns.find(c=>c.key===key);if(!c)throw Error('La columna seleccionada no está disponible.');return c.label;}),...context.rows.map(row=>keys.map(key=>String(context.value(row,key)??'')))];}
let pdfPromise;
async function loadPlanillaPdf(){
 if(window.jspdf?.jsPDF?.API.autoTable)return window.jspdf.jsPDF;
 if(!pdfPromise)pdfPromise=(async()=>{const load=src=>new Promise((resolve,reject)=>{const el=document.createElement('script');el.src=src;el.onload=resolve;el.onerror=()=>{el.remove();reject(Error('No se pudo cargar la descarga PDF. Revisá tu conexión y reintentá.'));};document.head.append(el);});if(!window.jspdf?.jsPDF)await load('https://unpkg.com/jspdf@3.0.3/dist/jspdf.umd.min.js');if(!window.jspdf.jsPDF.API.autoTable)await load('https://unpkg.com/jspdf-autotable@5.0.2/dist/jspdf.plugin.autotable.min.js');return window.jspdf.jsPDF;})().catch(error=>{pdfPromise=null;throw error;});
 return pdfPromise;
}
async function downloadPlanilla(context,keys,format){
 const table=planillaTable(context,keys);if(!context.rows.length)throw Error('No hay registros para descargar.');
 if(format==='pdf'){const PDF=await loadPlanillaPdf(),doc=new PDF({orientation:'landscape',unit:'mm',format:'a4'});doc.setFontSize(13);doc.text('Consultor App · '+context.title,10,12);doc.autoTable({head:[table[0]],body:table.slice(1),startY:18,margin:{top:12,right:10,bottom:12,left:10},tableWidth:277,styles:{fontSize:8,cellPadding:2,overflow:'linebreak',valign:'top'},headStyles:{fillColor:[255,230,0],textColor:[41,41,50],fontStyle:'bold'},columnStyles:Object.fromEntries(keys.map((_,i)=>[i,{cellWidth:277/keys.length}])),showHead:'everyPage',rowPageBreak:'avoid'});doc.save(context.filename+'.pdf');return;}
 if(format!=='xlsx')throw Error('Elegí PDF o Excel.');
 const X=await loadExcel(),sheet=X.utils.aoa_to_sheet(table);sheet['!cols']=keys.map((_,i)=>({wch:Math.min(45,Math.max(14,...table.map(r=>String(r[i]??'').length)))}));sheet['!autofilter']={ref:sheet['!ref']};const book=X.utils.book_new();X.utils.book_append_sheet(book,sheet,'Planilla');X.writeFile(book,context.filename+'.xlsx');
}
function openPlanillaDialog(kind='sellers',selection){
 const context=planillaContext(kind,selection);if(!context.rows.length){showOpNotice('No hay registros para descargar.');return;}
 const chosen=new Set(context.defaults),d=opDialog('Descargar planilla','',true);d.classList.add('planilla-dialog');const body=document.createElement('div');body.className='planilla-body';d.append(body);let format='xlsx';
 const keys=()=>context.columns.filter(c=>chosen.has(c.key)).map(c=>c.key);
 function steps(active){return `<nav class="planilla-steps" aria-label="Progreso de la descarga"><ol>${['Columnas','Formato','Descarga'].map((label,i)=>`<li class="${i===active?'is-current':i<active?'is-complete':''}" ${i===active?'aria-current="step"':''}><span class="planilla-step-number" aria-hidden="true">${i<active?'✓':i+1}</span><strong>${label}</strong><small>${i===active?'En curso':i<active?'Completado':i===active+1?'Siguiente':'Pendiente'}</small></li>`).join('')}</ol></nav>`;}
 const footer=(first=false,last=false)=>`<div class="form-footer">${first?'<button type="button" class="secondary" data-modal-close>Cancelar</button>':'<button type="button" class="secondary" data-planilla-back>Volver</button>'}<button type="button" class="primary" ${last?'data-planilla-download':'data-planilla-next'} ${first&&!chosen.size?'disabled':''}>${last?'Descargar planilla':'Continuar'}</button></div>`;
 function columnsStep(){body.innerHTML=steps(0)+`<section class="planilla-content"><h3>Elegí las columnas</h3><p class="planilla-description">Seleccioná hasta 8 columnas para incluir en tu planilla.</p><p class="planilla-count" data-planilla-count>${chosen.size} de 8 seleccionadas</p><div class="planilla-progress" role="progressbar" aria-label="Columnas seleccionadas" aria-valuemin="0" aria-valuemax="8" aria-valuenow="${chosen.size}"><span style="width:${chosen.size/8*100}%"></span></div><div class="planilla-columns">${context.columns.map(c=>`<label><input type="checkbox" data-planilla-column="${opEscape(c.key)}" ${chosen.has(c.key)?'checked':''}><span>${opEscape(c.label)}</span></label>`).join('')}</div><p class="form-error" role="alert" data-planilla-error></p></section>`+footer(true);
 body.onchange=e=>{const key=e.target.dataset.planillaColumn;if(!key)return;const error=body.querySelector('[data-planilla-error]');error.textContent='';if(e.target.checked){if(chosen.size>=PLANILLA_MAX_COLUMNS){e.target.checked=false;error.textContent='Podés seleccionar hasta 8 columnas.';return;}chosen.add(key);}else chosen.delete(key);body.querySelector('[data-planilla-count]').textContent=chosen.size+' de 8 seleccionadas';const progress=body.querySelector('.planilla-progress');progress.setAttribute('aria-valuenow',chosen.size);progress.querySelector('span').style.width=chosen.size/8*100+'%';body.querySelector('[data-planilla-next]').disabled=!chosen.size;};body.querySelector('[data-planilla-next]').onclick=formatStep;
 }
 function formatStep(){body.onchange=null;body.innerHTML=steps(1)+`<section class="planilla-content"><h3>Elegí el formato</h3><p class="planilla-description">Seleccioná cómo querés descargar tu planilla.</p><div class="planilla-formats">${[['xlsx','Excel','Archivo editable · .xlsx'],['pdf','PDF horizontal','Documento listo para imprimir · .pdf']].map(([value,label,description])=>`<label><input type="radio" name="planilla-format" value="${value}" ${format===value?'checked':''}><span class="planilla-format-info"><strong>${label}</strong><small>${description}</small></span></label>`).join('')}</div><p class="planilla-description">${context.rows.length} registros · ${chosen.size} columnas seleccionadas</p></section>`+footer();body.onchange=e=>{if(e.target.name==='planilla-format')format=e.target.value;};body.querySelector('[data-planilla-back]').onclick=columnsStep;body.querySelector('[data-planilla-next]').onclick=downloadStep;
 }
 function downloadStep(){body.onchange=null;const selected=keys();body.innerHTML=steps(2)+`<section class="planilla-content"><h3>Revisá tu descarga</h3><p class="planilla-description">Confirmá los datos antes de descargar la planilla.</p><dl class="planilla-review"><div><dt>Contenido</dt><dd>${opEscape(context.title)}</dd></div><div><dt>Registros</dt><dd>${context.rows.length}</dd></div><div><dt>Formato</dt><dd>${format==='pdf'?'PDF horizontal':'Excel (.xlsx)'}</dd></div><div><dt>Columnas seleccionadas</dt><dd>${selected.length} de 8</dd></div></dl><div class="planilla-selected-columns">${context.columns.filter(c=>chosen.has(c.key)).map(c=>`<span>${opEscape(c.label)}</span>`).join('')}</div><p class="form-error" role="alert" data-planilla-error></p></section>`+footer(false,true);body.querySelector('[data-planilla-back]').onclick=formatStep;body.querySelector('[data-planilla-download]').onclick=async()=>{const controls=[...body.querySelectorAll('button,input')],button=body.querySelector('[data-planilla-download]');controls.forEach(c=>c.disabled=true);button.textContent='Preparando archivo…';body.querySelector('[data-planilla-error]').textContent='';try{await downloadPlanilla(context,selected,format);d.close();}catch(error){body.querySelector('[data-planilla-error]').textContent=error.message;}finally{controls.forEach(c=>c.disabled=false);button.textContent='Descargar planilla';}};
 }
 columnsStep();
}
let baseAppBackupBusy=false;
async function backupBaseApp(button){
 if(baseAppBackupBusy)return;
 baseAppBackupBusy=true;button.disabled=true;button.textContent='Preparando copia…';
 let writable;
 try{
  const stamp=new Date().toLocaleString('sv-SE',{timeZone:'America/Argentina/Buenos_Aires'}).replace(/[: ]/g,'-');
  const filename='BaseApp_Respaldo_'+stamp+'.xlsx';
  const handle=window.showSaveFilePicker?await window.showSaveFilePicker({suggestedName:filename,types:[{description:'Excel',accept:{'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['.xlsx']}}]}):null;
  if(!window.SheetsApp?.readBaseAppBackup)throw Error('La conexión con BaseApp todavía no está disponible.');
  const rows=await window.SheetsApp.readBaseAppBackup(),X=await loadExcel(),book=X.utils.book_new();
  X.utils.book_append_sheet(book,X.utils.aoa_to_sheet(rows.map(row=>row.map(value=>String(value??'')))),'BaseApp');
  const blob=new Blob([X.write(book,{bookType:'xlsx',type:'array'})],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  if(handle){writable=await handle.createWritable();await writable.write(blob);await writable.close();writable=null;showOpNotice('Copia de BaseApp guardada.');}
  else{const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);showOpNotice('Descarga de BaseApp iniciada. La ubicación depende de la configuración de tu navegador.');}
 }catch(error){if(writable)await writable.abort().catch(()=>{});if(error.name!=='AbortError')showOpNotice('No se pudo crear la copia. '+error.message);}
 finally{baseAppBackupBusy=false;button.disabled=false;button.textContent='Copia de BaseApp';}
}
function exportPortfolio(selection){openPlanillaDialog('sellers',Array.isArray(selection)?selection:undefined);}
exportActions=()=>openPlanillaDialog('actions');
window.showUnlocatedSellers=function(rows){
 const d=opDialog('Comercios sin ubicación',`<div class="unlocated-dialog-toolbar"><p class="muted">${rows.length} comercios</p><button type="button" class="secondary" data-export-unlocated ${rows.length?'':'disabled'}>Descargar planilla</button></div><div class="unlocated-sellers">${rows.map(liveSellerCard).join('')||'<p class="muted">No hay comercios sin ubicación con estos criterios.</p>'}</div>`,true);
 d.classList.add('unlocated-dialog');
 d.refreshUnlocated=()=>{rows=filteredSellers().filter(s=>!sellerHasLatLong(s));d.querySelector('.unlocated-sellers').innerHTML=rows.map(liveSellerCard).join('')||'<p class="muted">No hay comercios sin ubicación con estos criterios.</p>';d.querySelector('.unlocated-dialog-toolbar p').textContent=rows.length+' comercios';d.querySelector('[data-export-unlocated]').disabled=!rows.length;};
 d.querySelector('[data-export-unlocated]').onclick=()=>exportPortfolio(rows);
};
window.refreshUnlocatedSellers=()=>document.querySelectorAll('dialog[open].unlocated-dialog').forEach(d=>d.refreshUnlocated?.());
function printPortfolio(){const {table,rows}=exportRows(true);if(!rows.length){showOpNotice('No hay comercios para imprimir.');return;}const d=opDialog('Comercios filtrados',`<p>${rows.length} comercios</p><div class="print-portfolio"><table><thead><tr>${table[0].map(v=>`<th>${opEscape(v)}</th>`).join('')}</tr></thead><tbody>${table.slice(1).map(r=>`<tr>${r.map(v=>`<td>${opEscape(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div><div class="form-footer"><button class="primary" data-print>Imprimir</button></div>`,true);d.classList.add('portfolio-print-dialog');d.querySelector('[data-print]').onclick=()=>window.print();}
const oldSellerResults=renderSellerResults;renderSellerResults=function(){oldSellerResults();const root=document.querySelector('#seller-results');if(!root)return;const tools=document.createElement('div');tools.className='toolbar portfolio-tools';tools.innerHTML=`${sellerView==='map'?'<span class="location-status" data-location-status role="status"></span>':''}<button class="secondary" data-routes>Crear rutas</button><button class="secondary" data-excel>Descargar planilla</button><button class="secondary" data-backup-baseapp title="Guardar todos los valores de BaseApp sin filtros. No incluye fórmulas, formatos ni otras pestañas.">Copia de BaseApp</button><button type="button" class="secondary" data-reconcile-sellers>Conciliar sellers</button>`;root.prepend(tools);tools.querySelector('[data-device-position]')?.addEventListener('click',showDevicePosition);if(sellerView==='map'){locationStatus(locationMessage);startDeviceLocation();}else stopDeviceLocation();const rows=filteredSellers(),hasLocation=rows.some(s=>sellerCoordinates(s));const routes=tools.querySelector('[data-routes]'),download=tools.querySelector('[data-excel]');routes.disabled=!hasLocation;download.disabled=!rows.length;if(!hasLocation){const reason=document.createElement('small');reason.className='tool-unavailable';reason.textContent='No hay comercios con ubicación válida para crear rutas.';routes.setAttribute('aria-describedby','route-unavailable');reason.id='route-unavailable';tools.append(reason);}routes.onclick=routesDialog;download.onclick=exportPortfolio;const backup=tools.querySelector('[data-backup-baseapp]');backup.disabled=baseAppBackupBusy;backup.onclick=()=>backupBaseApp(backup);};
})();


