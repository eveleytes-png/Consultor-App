// Persist coordinates by hashed address, without storing address text.
const sellerGeocodes=new Map();
let geolocationEpoch=0,activeGeolocation=null;
const geocodeStorageKey='consultor-map-geocodes-v1';
async function addressCacheKey(scope,address){
 const normalized=address.normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(scope+'\n'+normalized));
 return Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('');
}
function sellerAddress(s){
 const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 if(typeof portfolioHeaders==='undefined')return '';
 const col=portfolioHeaders.findIndex(h=>['direccion','direccion comercio','direccion del comercio'].includes(norm(h)));
 return col<0?'':String(s.sourceValues?.[col]??'');
}
function sellerHasLatLong(s){return Boolean(String(s.latlog??'').trim());}
function sellerCoordinates(s){
 if(sellerHasLatLong(s))return parseLatLog(s.latlog);
 const hit=sellerGeocodes.get(String(s.id));
 return hit&&hit.address===sellerAddress(s)&&hit.until>Date.now()?hit.coordinates:null;
}
window.clearSellerGeocodes=()=>{geolocationEpoch++;activeGeolocation=null;sellerGeocodes.clear();};
window.closeSellerMap=()=>{geolocationEpoch++;activeGeolocation=null;};
window.resolveSellerLocations=function(load,rowIndex,scope){
 if(activeGeolocation)return activeGeolocation;
 const epoch=++geolocationEpoch;
 const mapOpen=()=>epoch===geolocationEpoch&&page==='sellers'&&sellerView==='map'&&!document.hidden;
 const task=(async()=>{
  let cached={};
  try{cached=JSON.parse(localStorage.getItem(geocodeStorageKey)||'{}')||{};}catch{}
  const candidates=[];
  let changed=false;
  for(const seller of sellers){
   if(!mapOpen())return;
   const address=sellerAddress(seller),id=String(seller.id);
   if(sellerHasLatLong(seller)||!address.trim()||sellerCoordinates(seller))continue;
   const key=await addressCacheKey(scope,address);
   if(!mapOpen())return;
   const coordinates=Array.isArray(cached[key])?parseLatLog(cached[key].join(',')):null;
   if(coordinates){
    sellerGeocodes.set(id,{address,coordinates,until:Infinity});changed=true;
   }else if(rowIndex(id)>0)candidates.push({id,address,key});
  }
  for(let i=0;i<candidates.length&&mapOpen();i+=5){
   const batch=candidates.slice(i,i+5);
   const missing=new Map();
   for(const item of batch){if(!cached[item.key]&&!missing.has(item.key))missing.set(item.key,item);}
   let results=[];
   if(missing.size){
    try{results=(await load([...missing.values()].map(item=>({id:item.id,row:rowIndex(item.id)})))).results||[];}catch{}
   }
   if(!mapOpen())return;
   const additions={};
   for(const item of missing.values()){
    const result=results.find(r=>r.sellerId===item.id&&r.address===item.address&&r.status==='resolved');
    const coords=Array.isArray(result?.coordinates)?parseLatLog(result.coordinates.join(',')):null;
    if(coords)cached[item.key]=additions[item.key]=coords;
   }
   if(Object.keys(additions).length){
    try{localStorage.setItem(geocodeStorageKey,JSON.stringify({...JSON.parse(localStorage.getItem(geocodeStorageKey)||'{}'),...additions}));}catch{}
   }
   for(const item of batch){
    const current=sellers.find(row=>String(row.id)===item.id),coords=cached[item.key];
    if(!current||!coords||sellerHasLatLong(current)||sellerAddress(current)!==item.address)continue;
    sellerGeocodes.set(item.id,{address:item.address,coordinates:coords,until:Infinity});changed=true;
   }
  }
  if(mapOpen()&&changed&&document.querySelector('#seller-results'))renderSellerResults();
 })();
 activeGeolocation=task;
 task.finally(()=>{if(activeGeolocation===task)activeGeolocation=null;}).catch(()=>{});
 return task;
};
