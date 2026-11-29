import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validateWriteLayout,sheetMetadataPath,sheetTitles} from '../api/sheets.mjs';
import gateway from '../sheets-gateway.js';

test('Escrituras: estructura vacía válida, fórmulas requeridas, planilla ajena y origen de solo lectura',async()=>{
 const c={fileId:'fixture'};
 const headers=['Mail',...Array(14).fill(''),'Cust_id comercio'];
 const tabs=Object.values(sheetTitles).map((title,sheetId)=>({properties:{title,sheetId}}));
 const ids=Object.fromEntries(tabs.map(({properties:p})=>[p.title,p.sheetId]));
 const rows=[[headers,[...Array(15).fill(''),'=IF(A2="","",1)']],[['Mail','ID']],[['Fecha de eliminación',...headers]],
  [gateway.STOCK_HEADERS],[gateway.LINK_HEADERS]];
 let spreadsheetId=c.fileId;
 const google=async(_,path,body,mode)=>{
  assert.equal(mode,'read');assert.equal(body,undefined);
  if(path===sheetMetadataPath)return {spreadsheetId,sheets:tabs};
  const q=new URLSearchParams(path.split('?')[1]);
  assert.equal(q.get('fields'),'spreadsheetId,sheets(properties(sheetId),data(rowData(values(formattedValue,userEnteredValue))))');
  assert.deepEqual(q.getAll('ranges'),['portfolio','source','archive','stock','links'].map(role=>"'"+sheetTitles[role]+"'!1:2"));
  return {spreadsheetId,sheets:['portfolio','source','archive','stock','links'].map((role,i)=>({
   properties:{sheetId:ids[sheetTitles[role]]},
   data:[{rowData:rows[i].map((columns,r)=>({values:columns.map((v,col)=>
    r===1&&col===15&&v?{userEnteredValue:{formulaValue:v}}:{formattedValue:v})}))}]
  }))};
 };
 const write=sheetId=>({requests:[{updateCells:{range:{sheetId}}}]});
 await validateWriteLayout(c,google,write(ids[sheetTitles.portfolio]));
 await assert.rejects(validateWriteLayout(c,google,write(ids[sheetTitles.source])),/no permitida/);
 await assert.rejects(validateWriteLayout(c,google,write(999)),/no permitida/);
 rows[0][1][15]='';
 await assert.rejects(validateWriteLayout(c,google,write(ids[sheetTitles.stock])),/fórmula/);
 spreadsheetId='other';
 await assert.rejects(validateWriteLayout(c,google,write(ids[sheetTitles.stock])),/identidad/);
});
