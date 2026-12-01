const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');

(async()=>{
 const maps=[],events={},status={},host={isConnected:true};
 const card={innerHTML:'',replaceChildren(){this.innerHTML='';},querySelector(){return {append(){}};}};
 const root={innerHTML:'',querySelector:s=>s==='.geographic-map'?host:s==='.map-load-status'?status:card};
 const element=()=>({children:[],setAttribute(){},append(child){this.children.push(child);}});
 let configuredStreetStyle;
 const L={
  map(){
   const handlers={},layers=new Set();
   const map={handlers,layers,on(name,fn){handlers[name]=fn;return this;},getZoom(){return this.zoom;},
    getMaxZoom(){return 19;},getCenter(){return this.center;},setView(center,zoom){this.center=center;this.zoom=zoom;handlers.moveend?.();return this;},
    fitBounds(points){this.fitPoints=points;return this.setView(points[0],12);},
    getBounds(){return {pad(){return {contains:point=>point[0]<10};}};},
    project(point){return {x:point[0]*2**this.zoom,y:point[1]*2**this.zoom};},
    hasLayer(layer){return layers.has(layer);},removeLayer(layer){layers.delete(layer);},remove(){},closePopup(){}};
   maps.push(map);
   return map;
  },
  tileLayer(){return {on(){},addTo(map){map.layers.add(this);}};},
  layerGroup(){return {items:[],addTo(map){map.markers=this.items;return this;},clearLayers(){this.items.length=0;}};},
  marker(point,options){const classes=new Set();return {point,options,classes,getElement(){return {classList:{add:value=>classes.add(value),remove:value=>classes.delete(value)}}},setZIndexOffset(){},addTo(group){group.items.push(this);return this;},
   on(name,fn){this.click=fn;},bindPopup(content){this.content=content;return this;},openPopup(){}};},
  divIcon:options=>options,
  control:()=>({addTo(){}})
 };
 L.control.layers=L.control.zoom=()=>({addTo(){}});
 let vectorFailure;
 L.maplibreGL=options=>{configuredStreetStyle=options;return {addTo(map){map.layers.add(this);},getMaplibreMap(){return {
  on(name,fn){vectorFailure=fn;},isStyleLoaded(){return false;}
 };}};};
 const row=(id,lat)=>({id,n:id,latlog:[lat,1]});
 let rows=[row('A',1),row('B',1.001),row('C',15)];
 const ctx=vm.createContext({URL,window:{L,addEventListener:(name,fn)=>events[name]=fn},
  document:{addEventListener(){},querySelector:s=>s==='#seller-results'?root:null,createElement:element},
  cardPreferences:{},renderSellerResults(){},sellerView:'map',page:'sellers',icon:()=>'',filterCount:()=>0,
  filteredSellers:()=>rows,parseLatLog:v=>Array.isArray(v)?v:null,sellerColor:()=>'',liveSellerCard:s=>'card '+s.id,mapSelected:null});
 vm.runInContext("let sellerSearch='';const sellerFilters={zones:new Set(),subzones:new Set()};",ctx);
 for(const file of [path.join(__dirname,'../geolocation.js'),'dist/customization.js'])vm.runInContext(fs.readFileSync(file,'utf8'),ctx);
 async function render(){
  vm.runInContext('renderSellerResults()',ctx);
  await new Promise(resolve=>setImmediate(resolve));
  return maps.at(-1);
 }
 let map=await render();
 assert.equal(map.markers?.length,1,status.textContent||'El mapa no terminó de iniciar');
 assert.match(new URL(configuredStreetStyle.style).pathname,/streets-v4\/style\.json/);
 assert.equal(new URL(configuredStreetStyle.style).hostname,'api.maptiler.com');
 assert.ok(new URL(configuredStreetStyle.style).searchParams.get('key')?.trim());
 assert.equal(configuredStreetStyle.interactive,false);
 assert.equal(map.fitPoints.length,3);
 assert.equal(map.markers.length,1);
 assert.equal(map.markers[0].options.title,'2 comercios');
 map.markers[0].click();
 assert.equal(map.zoom,14);
 map.markers[0].click();
 assert.equal(map.zoom,16);
 assert.equal(map.markers.length,2);
 map.markers[1].click();
 assert.equal(card.innerHTML,'card B');
 assert.ok(map.markers[1].classes.has('seller-map-marker-selected'));
 assert.equal(map.markers[1].options.visitSellerId,'B');
 map=await render();
 assert.equal(map.zoom,16);
 assert.equal(map.fitPoints,undefined);
 vectorFailure();
 assert.match(status.textContent,/respaldo/);
 assert.equal(map.layers.size,1);

 rows=[row('A',1),row('B',1)];
 vm.runInContext("sellerFilters.zones.add('Entre Ríos')",ctx);
 map=await render();
 assert.equal(map.fitPoints.length,2);
 map.markers[0].click();
 const buttons=map.markers[0].content.children;
 assert.deepEqual(buttons.map(button=>button.textContent),['A','B']);
 buttons[1].onclick();
 assert.equal(card.innerHTML,'card B');
 map.handlers.click({originalEvent:{target:{closest:()=>null}}});
 assert.equal(card.innerHTML,'');

 vm.runInContext("portfolioHeaders.splice(0,portfolioHeaders.length,'Dirección')",ctx);
 rows=[{...row('LatLong',1),sourceValues:['Ejemplo 10']},{id:'address',latlog:'',sourceValues:['Ejemplo 20']},{id:'empty',latlog:' ',sourceValues:['']}];
 await render();
 assert.match(root.innerHTML,/Sin ubicación: <strong>2<\/strong>/);
 assert.match(root.innerHTML,/Ubicación planilla: <strong>1<\/strong>/);
 rows=[];
 events.popstate();
 L.maplibreGL=undefined;
 await render();
 assert.equal(status.hidden,false);
 assert.match(status.textContent,/No hay comercios/);
 rows=[row('Nueva',1)];
 map=await render();
 assert.equal(map.fitPoints.length,1);
 assert.equal(map.markers[0].options.title,'Nueva');
 assert.match(status.textContent,/respaldo/);
})().catch(error=>{console.error(error);process.exitCode=1;});
