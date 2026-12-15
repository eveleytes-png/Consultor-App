const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'sheets-app.js'),'utf8');
const sync=source.slice(source.indexOf('function startSync(){'),source.indexOf('function googleConnection(){'));
const minimum=Number(source.match(/^const STATE_POLL_MIN_MS=([\d_]+);/m)?.[1].replaceAll('_',''));
const maximum=Number(source.match(/^const STATE_POLL_MAX_MS=([\d_]+);/m)?.[1].replaceAll('_',''));
assert.ok(minimum>=60000,'El sondeo no debe ejecutarse antes de 60 segundos');
assert.equal(maximum,300000);
assert.doesNotMatch(source,/\bsetInterval\s*\(/,'No agregar intervalos de sondeo a la sincronización');
assert.equal((source.match(/\bsetTimeout\s*\(/g)||[]).length,1,'La sincronización usa un solo temporizador');
assert.doesNotMatch(sync,/readBoth|refreshRemote|snapshot/,'El temporizador solo consulta la revisión');

async function checkSchedule(){
 let now=0,check,delay,requests=0,canLock=true;
 const data=new Map();
 const ctx={
  timer:null,shared:true,demo:false,document:{hidden:false},busy:false,cloudReading:false,sheetReading:false,
  STATE_POLL_MIN_MS:minimum,STATE_POLL_MAX_MS:maximum,pendingRemote:undefined,
  navigator:{locks:{request:async(_key,_options,run)=>run(canLock?{}:null)}},
  localStorage:{getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)},
  Date:{now:()=>now},syncScope:()=>'test',
  mayReadAuxiliary:()=>true,editingDialogOpen:()=>false,mainDraftFocused:()=>false,
  setTimeout:(run,ms)=>{check=run;delay=ms;return 1;},clearTimeout:()=>{check=null;},
  refreshCloud:async()=>{requests++;return false;}
 };
 vm.runInNewContext(sync+'\nstartSync();',ctx);
 for(const expected of [60000,120000,180000,240000,300000,300000]){
  assert.equal(delay,expected);
  now+=delay;
  await check();
 }
 assert.equal(requests,6);
 canLock=false;now+=delay;await check();
 assert.equal(requests,6,'Una pestaña sin el lock no consulta');
 ctx.document.hidden=true;ctx.startSync();
 assert.equal(check,null,'Una pestaña oculta no consulta');
 console.log('PASS: frecuencia mínima, espera adaptativa, exclusión entre pestañas y suspensión en segundo plano');
}
checkSchedule().catch(error=>{console.error(error);process.exitCode=1;});
