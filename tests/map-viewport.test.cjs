const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
(async()=>{
const events={},markers=[],maps=[],card={innerHTML:'',replaceChildren(){this.innerHTML='';},querySelector(){return {append(){}};}},status={},host={isConnected:true},root={innerHTML:'',querySelector:s=>s==='.geographic-map'?host:s==='.map-load-status'?status:card};
const L={map(h,options){const handlers={},m={options,zoom:12,center:[0,0],on(name,fn){for(const n of name.split(' '))handlers[n]=fn;return this;},getZoom(){return this.zoom;},getMaxZoom(){return 19;},getCenter(){return this.center;},setView(c,z){this.center=c;this.zoom=z;handlers.moveend?.();return this;},fitBounds(points,options){this.fitted=true;this.fitPoints=points;this.fitOptions=options;return this.setView([1,1],Math.min(12,options.maxZoom));},remove(){},hasLayer(){return true;},closePopup(){},latLngToContainerPoint(c){return {distanceTo(p){return Math.abs(c[0]-p.c[0])*2**m.zoom;},c};}};m.handlers=handlers;maps.push(m);return m;},tileLayer(){return {on(){},addTo(){}};},marker(c){const classes=new Set(),element={classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)}};const m={classes,getElement:()=>element,setZIndexOffset(){},getLatLng:()=>c,addTo(){return this;},on(n,fn){this.click=fn;markers.push(this);}};return m;},divIcon:v=>v,control:()=>({addTo(){}}),DomEvent:{disableClickPropagation(){},disableScrollPropagation(){}}};L.control.layers=()=>({addTo(){}});L.control.zoom=()=>({addTo(){}});
const ctx=vm.createContext({console,URL,L,window:{L,addEventListener:(n,f)=>events[n]=f},document:{addEventListener(){},querySelector:s=>s==='#seller-results'?root:null,createElement:()=>({setAttribute(){}})},cardPreferences:{},renderSellerResults(){},sellerView:'map',page:'sellers',icon:()=>'',filterCount:()=>0,filteredSellers:()=>[{id:'a',latlog:[1,1],n:'A'},{id:'b',latlog:[1.001,1],n:'B'}],parseLatLog:v=>v,sellerColor:()=>'',liveSellerCard:s=>'card '+s.id,mapSelected:null});
L.maplibreGL=options=>{assert(options.style.includes('/streets-v4/style.json?'));assert.equal(new URL(options.style).hostname,'api.maptiler.com');assert(new URL(options.style).searchParams.get('key')?.trim(),'Falta la configuración del proveedor del mapa');assert.equal(options.interactive,false);return {on(){},addTo(){}};};
vm.runInContext("let sellerSearch='';const sellerFilters={accept:'',survey:'',actions:new Set(),zones:new Set(),subzones:new Set()};",ctx);
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../geolocation.js'),'utf8'),ctx);vm.runInContext(fs.readFileSync('dist/customization.js','utf8'),ctx);const render=async()=>{vm.runInContext('renderSellerResults()',ctx);await Promise.resolve();};
await render();assert.equal(markers.length,2,status.textContent||'El mapa no terminó de iniciar');assert(maps[0].fitted);maps[0].setView([3,4],17);await render();assert.equal(maps[1].zoom,17);assert.deepEqual(maps[1].center,[3,4]);assert(!maps[1].fitted);assert(!root.innerHTML.includes('seller-unlocated'));assert(!root.innerHTML.includes('card a'));
maps[1].setView([1,1],12);markers[2].click({});assert.equal(maps[1].fitOptions.maxZoom,15);assert.equal(maps[1].fitPoints.length,2);assert.equal(card.innerHTML,'');const beforeSelection=maps[1].zoom;markers[2].click({});assert.equal(card.innerHTML,'card a');assert.equal(maps[1].zoom,beforeSelection);maps[1].handlers.click({originalEvent:{target:{closest:()=>null}}});assert.equal(card.innerHTML,'');events.popstate();await render();assert(maps[2].fitted);assert.equal(maps[2].options.zoomControl,false);
const scenarios=[
 {name:'dense',points:Array.from({length:40},(_,i)=>({id:String(i),z:'Centro',s:'Norte',latlog:[-27.37+i*.00001,-55.9]}))},
 {name:'few',points:[{id:'a',z:'Centro',s:'Norte',latlog:[-27.37,-55.9]},{id:'b',z:'Centro',s:'Norte',latlog:[-27.371,-55.901]}]},
 {name:'spread',points:[{id:'a',z:'Centro',s:'Norte',latlog:[-27.37,-55.9]},{id:'b',z:'Centro',s:'Norte',latlog:[-27.375,-55.905]},{id:'c',z:'Centro',s:'Norte',latlog:[-27.42,-55.94]}]}
];
for(const scenario of scenarios){events.popstate();const otherZone={id:'excluded',z:'Otra',s:'Sur',latlog:scenario.points[0].latlog};ctx.filteredSellers=()=>[...scenario.points,otherZone];const start=markers.length;await render();markers[start].click({});const map=maps.at(-1);assert.equal(map.fitPoints.length,scenario.points.length,scenario.name);assert.deepEqual(JSON.parse(JSON.stringify(map.fitPoints)),scenario.points.map(s=>s.latlog));assert.equal(map.fitOptions.maxZoom,15);assert(map.fitOptions.paddingTopLeft[0]>=48);assert(map.fitOptions.paddingBottomRight[1]>=80);const zoom=map.zoom;for(let i=0;i<scenario.points.length;i++){markers[start+i].click({});assert.equal(card.innerHTML,'card '+scenario.points[i].id);assert.equal(map.zoom,zoom);} }
ctx.filteredSellers=()=>[{id:'same1',latlog:[1,1]},{id:'same2',latlog:[1,1]}];events.popstate();const start=markers.length;await render();markers[start].click({});markers[start].click({});assert.equal(card.innerHTML,'card same1');markers[start].click({});assert.equal(card.innerHTML,'card same2');assert(!markers[start].classes.has('seller-map-marker-selected'));assert(markers[start+1].classes.has('seller-map-marker-selected'));maps.at(-1).handlers.click({});assert(!markers[start+1].classes.has('seller-map-marker-selected'));
ctx.zoneRows=[{id:'near',latlog:[-27.37,-55.9]},{id:'near2',latlog:[-27.371,-55.9]},{id:'far',latlog:[-28,-56]}];assert.deepEqual(Array.from(vm.runInContext('sellerMapZone(zoneRows[0],zoneRows).map(s=>s.id)',ctx)),['near','near2']);
const searchRows=[{id:'search1',latlog:[-27.37,-55.9]},{id:'search2',latlog:[-27.39,-55.93]}];ctx.filteredSellers=()=>searchRows;
vm.runInContext("sellerSearch='busqueda'",ctx);await render();assert.equal(maps.at(-1).fitPoints.length,2);maps.at(-1).setView([-27.38,-55.91],18);await render();assert(!maps.at(-1).fitted);assert.equal(maps.at(-1).zoom,18);
vm.runInContext("sellerFilters.zones.add('Centro')",ctx);ctx.filteredSellers=()=>searchRows.slice(0,1);await render();assert.equal(maps.at(-1).fitPoints.length,1);assert.equal(maps.at(-1).fitOptions.maxZoom,15);
vm.runInContext("sellerFilters.zones.clear();sellerFilters.accept='si'",ctx);await render();assert(maps.at(-1).fitted);
vm.runInContext("sellerSearch='';sellerFilters.accept=''",ctx);ctx.filteredSellers=()=>searchRows;await render();assert.equal(maps.at(-1).fitPoints.length,2);
console.log('PASS: changing search or filters reframes all matching coordinates; clearing criteria reframes again; unchanged criteria preserve manual zoom across refresh.');
console.log('PASS: dense, sparse and dispersed zones include every filtered zone seller with padding and max zoom 15; all markers selectable without recentering; coincident sellers cycle; unlabelled zones use geographic distance.');
console.log('PASS: refresh preserves viewport; navigation resets it; nearby marker clicks zoom before selecting; empty-map click closes card; no seller list below map.');
vm.runInContext("portfolioHeaders.splice(0,portfolioHeaders.length,'Dirección')",ctx);
ctx.filteredSellers=()=>[{id:'coords',latlog:[-27,-55],sourceValues:['Ejemplo 10']},{id:'address',latlog:'',sourceValues:['Ejemplo 20']},{id:'empty',latlog:' ',sourceValues:['']}];
await render();
assert.match(root.innerHTML,/Sin ubicación: <strong>2<\/strong>/);
assert.match(root.innerHTML,/Ubicación planilla: <strong>1<\/strong>/);
})().catch(e=>{console.error(e);process.exitCode=1;});

const deviceSource=fs.readFileSync(require('node:path').join(__dirname,'../improvements.js'),'utf8');
const deviceStart=deviceSource.indexOf('let devicePosition=');
const deviceEnd=deviceSource.indexOf('function routeLinks',deviceStart);
const deviceListeners={},documentListeners={},requests=[],watches=[];
const newLayer=(position)=>({
 position,
 addTo(map){this.map=map;map.layers.add(this);return this;},
 remove(){this.map.layers.delete(this);},
 setLatLng(point){this.position=point;return this;},
 setRadius(radius){this.radius=radius;return this;},
 bindTooltip(){return this;}
});
const newMap=()=>({layers:new Set(),getZoom:()=>17,setView(){}});
const deviceWindow={L:{circle:newLayer,marker:newLayer,divIcon:options=>options},addEventListener:(name,handler)=>deviceListeners[name]=handler};
const deviceDocument={hidden:false,querySelector:()=>null,addEventListener:(name,handler)=>documentListeners[name]=handler};
const deviceContext=vm.createContext({window:deviceWindow,document:deviceDocument,page:'sellers',sellerView:'map',geographicMap:newMap(),
 navigator:{geolocation:{getCurrentPosition:success=>requests.push(success),watchPosition(success){watches.push(success);return watches.length;},clearWatch(){}}}});
vm.runInContext(deviceSource.slice(deviceStart,deviceEnd),deviceContext);
const fix=(latitude)=>({coords:{latitude,longitude:-55,accuracy:12}});
deviceWindow.centerDeviceOnMap();
requests[0](fix(-27));
const firstMap=deviceContext.geographicMap;
const initialLayers=[...firstMap.layers];
assert.equal(initialLayers.length,2);
deviceDocument.hidden=true;
documentListeners.visibilitychange();
deviceDocument.hidden=false;
documentListeners.visibilitychange();
watches[0](fix(-29));
assert.equal(initialLayers[1].position[0],-27);
watches[1](fix(-28));
assert.deepEqual([...firstMap.layers],initialLayers);
assert.equal(initialLayers[1].position[0],-28);
deviceContext.geographicMap=newMap();
deviceWindow.restoreDeviceMarker(deviceContext.geographicMap);
assert.equal(firstMap.layers.size,0);
assert.equal(deviceContext.geographicMap.layers.size,2);
deviceWindow.centerDeviceOnMap();
deviceWindow.clearDeviceLocation();
requests[1](fix(-30));
watches[1](fix(-30));
assert.equal(deviceContext.geographicMap.layers.size,0);
console.log('PASS: device marker is reused on updates, restored without duplicates after visibility changes, and removed on map replacement or logout.');
