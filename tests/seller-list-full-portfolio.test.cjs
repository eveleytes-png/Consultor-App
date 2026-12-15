const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const results={innerHTML:''},filters={innerHTML:''};
const ctx=vm.createContext({
 document:{addEventListener(){},querySelector(selector){
  if(selector==='#seller-results')return results;
  if(selector==='[data-op="seller-filters"]')return filters;
  return null;
 }},
 addEventListener(){},escapeHtml:String,icon:()=>'',cardPreferences:{},page:'sellers'
});
// Classic browser scripts share the window namespace. A separate mock window would hide the collision.
vm.runInContext('globalThis.window=globalThis;',ctx);
for(const path of ['home.js','operations.js','geolocation.js','customization.js']){
 vm.runInContext(fs.readFileSync('dist/'+path,'utf8'),ctx,{filename:path});
}
vm.runInContext(`
 const headers=['Mail','Nombre comercio','Cust_id comercio','LatLong'];
 const sheet=[headers,...Array.from({length:650},(_,i)=>[
  'seller'+(i+1)+'@example.test','Comercio '+String(i+1).padStart(3,'0'),String(i+1),''
 ])];
 const sellers=parsePortfolioRows(sheet,mapPortfolioHeaders(headers));
 setPortfolioHeaders(headers);
 renderSellerResults();
`,ctx);
assert.equal((results.innerHTML.match(/<article class="card seller live-seller"/g)||[]).length,650);
assert.match(results.innerHTML,/650 comercios encontrados/);
assert.match(results.innerHTML,/Comercio 001/);
assert.match(results.innerHTML,/Comercio 650/);

const app=fs.readFileSync('dist/sheets-app.js','utf8');
const replace=app.slice(app.indexOf('function replaceItems('),app.indexOf('function clearData('));
vm.runInContext(replace+`
 const hydrated=[];
 replaceItems(hydrated,Array.from({length:150000},(_,i)=>i));
 if(hydrated.length!==150000||hydrated[149999]!==149999)throw Error('La carga masiva perdió filas');
 replaceItems(hydrated,[1,2]);
 if(hydrated.length!==2)throw Error('Quedaron filas anteriores');
`,ctx);
console.log('PASS: Listado renders 650 Sheet rows with browser globals; large updates do not spread arguments.');
