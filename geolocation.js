// Resolved coordinates remain in memory; source cells and exports are untouched.
const sellerGeocodes=new Map();
let geolocationEpoch=0;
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
window.clearSellerGeocodes=()=>{geolocationEpoch++;sellerGeocodes.clear();};
window.resolveSellerLocations=async function(load){
 const epoch=++geolocationEpoch;
 const changedLocations=new Set();
 const candidates=sellers.filter(s=>{
  const key=String(s.id),address=sellerAddress(s),hit=sellerGeocodes.get(key);
  if(sellerHasLatLong(s)||!address.trim()){sellerGeocodes.delete(key);return false;}
  return !hit||hit.address!==address||hit.until<=Date.now();
 });
 for(let i=0;i<candidates.length;i+=5){
  if(epoch!==geolocationEpoch)return;
  const batch=candidates.slice(i,i+5),addresses=new Map(batch.map(s=>[String(s.id),sellerAddress(s)]));let results=[];
  try{results=(await load(batch.map(s=>String(s.id)))).results||[];}catch{}
  if(epoch!==geolocationEpoch)return;
  for(const s of batch){
   const current=sellers.find(row=>String(row.id)===String(s.id)),address=addresses.get(String(s.id));
   if(!current||sellerHasLatLong(current)||sellerAddress(current)!==address)continue;
   const r=results.find(r=>String(r.sellerId)===String(s.id)&&r.address===address);
   const coords=r?.status==='resolved'&&Array.isArray(r.coordinates)?parseLatLog(r.coordinates.join(',')):null;
   const key=String(s.id),previous=sellerGeocodes.get(key);
   const previousCoords=previous?.address===address?previous.coordinates:null;
   if(coords?.join(',')!==previousCoords?.join(','))changedLocations.add(key);
   sellerGeocodes.set(key,{address,coordinates:coords,until:Date.now()+(r&&r.status!=='unavailable'?86400000:60000)});
  }
 }
 if(page==='sellers'&&changedLocations.size&&document.querySelector('#seller-results')&&filteredSellers().some(s=>changedLocations.has(String(s.id))))renderSellerResults();
};
