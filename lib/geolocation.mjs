import {createHash} from 'node:crypto';
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const streetName=value=>norm(value).replace(/^(?:av|avda) /,'avenida ');
function geocodingAddress(address){
 return address.replace(/\b(?:av|avda)\.?\s+/gi,'Avenida ').replace(/,\s*[A-Z]\d{4}(?:[A-Z]{3})?\s+(?=[\p{L}])/gu,', ');
}
export function coordinates(value){
 if(typeof value!=='string'||!value.trim())return null;
 const text=value.trim(),p=/[;,]/.test(text)?text.split(/[;,]/).map(v=>v.trim()):text.split(/\s+/);
 if(p.length!==2||p.some(v=>!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v)))return null;
 const c=p.map(Number);return c.every(Number.isFinite)&&Math.abs(c[0])<=90&&Math.abs(c[1])<=180?c:null;
}
export function addressColumn(headers){return headers.findIndex(h=>['direccion','direccion comercio','direccion del comercio'].includes(norm(h)));}
const plusDigits='23456789CFGHJMPQRVWX';
function plusCodeCoordinates(address){
 const matches=[...address.toUpperCase().matchAll(/(?:^|[^A-Z0-9+])([23456789CFGHJMPQRVWX]{8}\+[23456789CFGHJMPQRVWX]{2,7})(?![A-Z0-9+])/g)];
 if(matches.length!==1)return null;
 const digits=matches[0][1].replace('+','').split('').map(char=>plusDigits.indexOf(char));
 if(digits[0]>=9||digits[1]>=18)return null;
 let latitude=-90,longitude=-180,latStep=20,lonStep=20;
 for(let i=0;i<10;i+=2){
  if(i){latStep/=20;lonStep/=20;}
  latitude+=digits[i]*latStep;longitude+=digits[i+1]*lonStep;
 }
 for(const digit of digits.slice(10)){
  latStep/=5;lonStep/=4;
  latitude+=Math.floor(digit/4)*latStep;longitude+=(digit%4)*lonStep;
 }
 return [latitude+latStep/2,longitude+lonStep/2];
}
export function strictResult(data,address){
 const results=data?.results,parsed=data?.query?.parsed;
 if(!Array.isArray(results)||!parsed?.housenumber||!parsed.street||/\b(?:s\s*\/\s*n|sin numero)\b/i.test(address))return null;
 const segments=address.split(',').map(streetName),street=streetName(parsed.street),number=norm(parsed.housenumber);
 const streetIndex=segments.findIndex(part=>(' '+part+' ').includes(' '+street+' '));
 if(streetIndex<0||!number)return null;
 // The house number may be separated from the street by a comma.
 const streetPart=segments[streetIndex].replace(street,'').trim();
 if(!(' '+streetPart+' ').includes(' '+number+' ')&&segments[streetIndex+1]!==number)return null;
 const matches=[];
 for(const r of results){
  const rank=r.rank||{},city=norm(r.city);
  if(!['building','amenity'].includes(r.result_type)||!['full_match','match_by_building'].includes(rank.match_type)||!(rank.confidence>=.85)||(rank.confidence_building_level!=null&&rank.confidence_building_level<.9)||r.country_code!=='ar')continue;
  if(norm(r.housenumber)!==number||streetName(r.street)!==street||!city)continue;
  if(parsed.city?norm(parsed.city)!==city:!segments.slice(streetIndex+1).includes(city))continue;
  if(parsed.state&&norm(parsed.state)!==norm(r.state))continue;
  const point=coordinates(`${r.lat},${r.lon}`);
  if(point)matches.push(point);
 }
 return matches.length===1?matches[0]:null;
}
export function createGeocoder({env=process.env,request=fetch,now=Date.now}={}){
 const cache=new Map(),pending=new Map();let queue=Promise.resolve(),next=0;
 return async address=>{
  if(!address?.trim()||address.length>1000)return {status:'insufficient',coordinates:null};
  const localPoint=plusCodeCoordinates(address);
  if(localPoint)return {status:'resolved',coordinates:localPoint};
  if(!env.GEOAPIFY_API_KEY)return {status:'unavailable',coordinates:null};
  const key=createHash('sha256').update(address).digest('hex'),hit=cache.get(key);
  if(hit&&hit.until>now())return hit.value;
  if(pending.has(key))return pending.get(key);
  const work=queue.catch(()=>{}).then(async()=>{
   await new Promise(resolve=>setTimeout(resolve,Math.max(0,next-now())));next=now()+300;
   let value;
   try{
    const query=geocodingAddress(address);
    const url=new URL('https://api.geoapify.com/v1/geocode/search');url.search=new URLSearchParams({text:query,filter:'countrycode:ar',format:'json',limit:'2',apiKey:env.GEOAPIFY_API_KEY}).toString();
    const response=await request(url,{signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('Geocoding unavailable');
    const coords=strictResult(await response.json(),query);value={status:coords?'resolved':'unresolved',coordinates:coords};
   }catch{value={status:'unavailable',coordinates:null};}
   if(cache.size>=5000)cache.delete(cache.keys().next().value);
   cache.set(key,{until:now()+(value.status==='unavailable'?60000:86400000),value});return value;
  });
  queue=work;pending.set(key,work);try{return await work;}finally{pending.delete(key);}
 };
}
