const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {test}=require('node:test');
const {chromium}=require('playwright');

test('Navegador: estado vacío, aviso y asistente de vinculación con error visible',async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage(),origin='https://bind.example.invalid',root=path.resolve('dist');
  page.setDefaultTimeout(8000);
  const marker='CONSULTOR_APP_FICTITIOUS';
  const sheetOperations=[];
  await page.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin!==origin)return route.fulfill({status:204});
   if(url.pathname==='/api/sheets'){
    if(request.method()==='GET')return route.fulfill({json:{configured:true,authenticated:true,dynamicBinding:true,sheetLinked:false,bindingMarker:marker}});
    sheetOperations.push(request.postDataJSON());
    return route.fulfill({status:403,json:{error:'La cuenta de servicio no tiene acceso a esta planilla.'}});
   }
   if(url.pathname==='/sw.js'||url.pathname.startsWith('/api/'))return route.fulfill({status:404});
   const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
   return file.startsWith(root+path.sep)&&fs.existsSync(file)?route.fulfill({path:file}):route.fulfill({status:404});
  });
  await page.goto(origin+'/?pantalla=sellers');
  await page.getByRole('heading',{name:'Conectá tu planilla'}).waitFor();
  assert.equal(await page.locator('.live-seller').count(),0);
  const reconcile=page.getByRole('button',{name:'Conciliar sellers'});
  assert.ok(await reconcile.count()===0||await reconcile.isDisabled());
  assert.deepEqual(sheetOperations,[]);
  await page.getByRole('button',{name:'Conectar mi planilla',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Conectar mi planilla'});
  await dialog.getByText(marker).waitFor();
  await dialog.getByLabel('Enlace de Google Sheets').fill('https://docs.google.com/spreadsheets/d/fake/edit');
  await dialog.getByRole('button',{name:'Revisar pestañas'}).click();
  await dialog.getByText('La cuenta de servicio no tiene acceso a esta planilla.',{exact:true}).waitFor();
  assert.equal(sheetOperations.length,1);
  assert.equal(sheetOperations[0].operation,'scanSheet');
 }finally{await browser.close();}
});
