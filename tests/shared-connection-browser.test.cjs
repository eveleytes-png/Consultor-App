// Browser → local handlers with a signed fixture session → simulated Sheets and Supabase.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const {createHandler}=await import('../api/sheets.mjs'),{createStateHandler}=await import('../api/state.mjs');
 const {fixtureEnv,fixtureCookie}=await import('./installation-fixtures.mjs');
 const env={...fixtureEnv,AUTH_ALLOWED_EMAILS:'owner@example.test'};
 const headers=['Mail','Nombre del comercio','Cust_id comercio','Aceptación','Encuesta valida','Blindaje','LatLog'];
 const portfolio=[headers,['qa@example.test','Café de prueba','1','Si','Si','','-34,-58']];
 const row={revision:7,sellers:[],data:{activities:[{id:'kept',description:'Actividad existente',date:'2026-10-25',time:'09:00'}],links:[],actions:[],assignments:[],equipment:[],settings:{profile:{name:'Consultor de prueba'}}}};
 let reads=0,loginCalls=0;const sheets=createHandler({env,googleRequest:async(c,p,b)=>{reads++;if(p.startsWith('?'))return {spreadsheetId:env.GOOGLE_SPREADSHEET_ID,properties:{title:'Planilla existente'},sheets:[{properties:{sheetId:101,title:'Base Consultor App'}},{properties:{sheetId:102,title:'Points_ConsultoresApp'}},{properties:{sheetId:103,title:'Links_ConsultoresApp'}}]};return {valueRanges:b.dataFilters.map(f=>({dataFilters:[f],valueRange:{values:f.gridRange.sheetId===101?portfolio:[]}}))};}});
 const state=createStateHandler({env,store:{call:async p=>p.includes('revision,sellers,data')?[structuredClone(row)]:[{revision:row.revision}]}});
 const root=path.resolve('dist'),origin=env.APP_ORIGIN;
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const cookie=fixtureCookie(env).split(';')[0];
  await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin)return route.fulfill({status:204});
   if(u.pathname==='/api/sheets'||u.pathname==='/api/state'){
    const handler=u.pathname==='/api/sheets'?sheets:state;
    const body=req.postDataJSON()||undefined;
    if(body?.operation==='login')loginCalls++;
    const response={statusCode:200,headers:{},setHeader(k,v){this.headers[k]=v;},
     status(n){this.statusCode=n;return this;},json(value){this.value=value;}};
    await handler({method:req.method(),body,headers:{...req.headers(),origin,cookie}},response);
    return route.fulfill({status:response.statusCode,headers:response.headers,json:response.value});
   }
   if(u.pathname==='/api/notifications')return route.fulfill({json:{needsAttention:false,changes:[],jobs:[]}});
   if(u.pathname==='/sw.js')return route.fulfill({status:404});
   const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
   return file.startsWith(root+path.sep)&&fs.existsSync(file)?route.fulfill({path:file}):route.fulfill({status:404});
  });
  page.setDefaultTimeout(8000);await page.goto(origin+'/?pantalla=sellers');await page.waitForFunction(()=>window.SheetsApp?.ready===true);await page.locator('.live-seller').waitFor();assert.equal(await page.locator('.live-seller').count(),1);assert.equal(await page.getByRole('button',{name:'Ingresar con Google',exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>activities[0].id),'kept');assert(reads>0);assert.equal(loginCalls,0);
  await page.reload();await page.waitForFunction(()=>window.SheetsApp?.ready===true);await page.locator('.live-seller').waitFor();assert.equal(await page.locator('.live-seller').count(),1);assert.equal(await page.evaluate(()=>activities[0].id),'kept');
  await page.goto(origin+'/?pantalla=usuario');await page.waitForFunction(()=>window.SheetsApp?.ready===true,{},{timeout:8000});assert.equal(await page.getByRole('button',{name:'Ingresar con Google',exact:true}).count(),0);
  assert.equal(loginCalls,0);assert.deepEqual(errors,[]);
  // Actual source shape: only A:G; no merchant ID or survey/status columns yet.
  portfolio.splice(0,portfolio.length,['Mail','Nombre Comercio','Zona','Sub-Zona','LatLong','Comentarios','Teléfono Oficial'],['qa@example.test','Café de prueba','Centro','Norte','-34,-58','','5491112345678'],['second@example.test','Sin ubicación']);
  row.revision++;row.data.actions=[{id:'tag1',name:'Visitar',color:'red'}];row.data.assignments=[{id:'assignment1',actionId:'tag1',action:'Visitar',color:'red',email:'qa@example.test',sellerId:'previous-id'}];
  await page.goto(origin+'/?pantalla=sellers');await page.waitForFunction(()=>window.SheetsApp?.ready===true);await page.locator('.live-seller').first().waitFor();assert.equal(await page.locator('.live-seller').count(),2);
  await page.locator('.source-columns-notice').waitFor();
  const partial=await page.evaluate(()=>({ids:sellers.map(s=>s.id),merchantIds:sellers.map(s=>s.hasMerchantId),links:sellers.map(s=>window.consultorSurveyUrl(s,'register')),merchantLinks:sellers.map(s=>window.consultorMerchantUrl(s)),tags:sellers[0].a.length,stats:computePortfolio(sellers)}));
  assert.equal(new Set(partial.ids).size,2);assert.deepEqual(partial.merchantIds,[false,false]);assert.deepEqual(partial.links,[null,null]);assert.deepEqual(partial.merchantLinks,[null,null]);assert.equal(partial.tags,1);assert.equal(partial.stats.unknown,2);assert.equal(partial.stats.percentage,null);
  await page.reload();await page.waitForFunction(()=>window.SheetsApp?.ready===true);await page.locator('.live-seller').first().waitFor();assert.deepEqual(await page.evaluate(()=>sellers.map(s=>s.id)),partial.ids);
  row.data.assignments[0].sellerId=partial.ids[0];row.revision++;while(portfolio[0].length<15)portfolio[0].push('');portfolio[0][15]='Cust_id comercio';portfolio[1][15]='12345';
  await page.reload();await page.waitForFunction(()=>window.SheetsApp?.ready===true);await page.locator('.live-seller').first().waitFor();assert.equal(await page.evaluate(()=>sellers[0].a.length),1);assert.equal(await page.evaluate(()=>sellers[0].hasMerchantId),true);assert.match(await page.evaluate(()=>window.consultorSurveyUrl(sellers[0],'register')),/12345/);
  portfolio[0][0]='Sin columna de correo';await page.reload();await page.locator('.source-state[role=alert]').waitFor();await page.evaluate(()=>window.dispatchEvent(new Event('focus')));assert.match(await page.locator('.source-state[role=alert]').innerText(),/Faltan columnas requeridas en BaseApp: Mail/);assert.equal(await page.evaluate(()=>window.SheetsApp.ready),false);
  assert.deepEqual(errors,[]);
  console.log('PASS: authorized shared source, retained agenda/tags, stable identities and meaningful schema errors');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

