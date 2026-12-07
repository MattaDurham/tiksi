import test from 'node:test';
import assert from 'node:assert/strict';
import { ws, emptyWorkspace, escapeHtml } from '../js/store.js';
import { workingFabricationSheets } from '../js/working-fabrication-sheets.js';
import { normalizeViewport } from '../js/doc-sets.js';
import { fabricationSvg } from '../js/fabrication-viewport.js';
import { stockCutDocument } from '../js/stock-cut-document.js';

function fixture() {
  ws.data = emptyWorkspace();
  const property = {id:'property', name:'Workshop', walls:[], rooms:[], trimSections:[]};
  const root = {id:'job',propertyId:property.id,name:'Capped rails',selected:true,items:[]};
  const stock = {kind:'board',productId:'wood',supplyId:'cap',name:'Common board',quantity:2,
    lengthIn:96,unitsPerPack:1,spareBoards:1,sawKerfIn:.125,factoryEndTrimIn:.5,
    boards:[{mark:'B1',cuts:[{mark:'P1',startIn:.5,endIn:24.5}],offcutIn:71}]};
  const part = {mark:'P1',productId:'wood',name:'North wall',wall:'W1',lengthIn:23.5,
    endLeft:'square',endRight:'miter',preparation:'Dress cap to finished section.'};
  const room = {name:'Study', project:{id:'room',name:'Study',selected:true,scopeTakeoff:{stock:[stock],lines:[part]}}};
  const excluded = {name:'Omitted room', project:{selected:false,scopeTakeoff:{stock:[{...stock,boards:[{mark:'OMITTED',cuts:[]}]}],lines:[part]}}};
  const url = 'https://example.com/catalog/stock';
  const supply = {id:'cap',product:'Common board',package:'1 board',price:4.25,packages:2,ext:8.5,priceSourceUrl:url,store:'Yard',priceCheckedAt:'2025-01-05'};
  ws.data.properties = [property];
  ws.data.projects = [root];
  ws.data.products = [{id:'wood',name:'Common board',brand:'Test Mill',model:'A1',url}];
  return {property, job:{groups:[{root,rooms:[room,excluded],supplyOrder:{rows:[supply]}}]}, stock, part, room};
}
const allText = sheets => sheets.flatMap(sheet=>sheet.viewports.flatMap(v=>v.marks.filter(m=>m.kind==='text').map(m=>m.value))).join('\n');

test('native purchasing and cutting pages preserve selected quantities, marks, artwork and retailer links', () => {
  const {property,job} = fixture();
  assert.deepEqual(workingFabricationSheets(property,null),[]);
  const sheets=workingFabricationSheets(property,job);
  assert.deepEqual(sheets.map(s=>s.number),['M-001','F-001']);
  const text=allText(sheets);
  for (const value of ['Purchases before tax $8.50','Model A1','North wall','B1','P1','16 LF','2025-01-05','Dress cap to finished section.','Keep 1 full board','usable offcut','Right miter']) assert.ok(text.includes(value),value);
  assert.doesNotMatch(text,/Omitted room|OMITTED/);
  const orderView=sheets[0].viewports[0], normalized=normalizeViewport(orderView), links=[];
  assert.equal(normalized.marks.length,orderView.marks.length);
  const svg=fabricationSvg(normalized,links,escapeHtml);
  assert.match(svg,/<text /);
  assert.ok(links.some(l=>l.url==='https://example.com/catalog/stock'));
  assert.ok(links.some(l=>l.targetId===sheets[1].viewports[0].id));
  const cutDoc = stockCutDocument(job.groups,ws.data.products).html;
  for (const detail of ['Dress cap to finished section','Test Mill','A1','2025-01-05','$4.25 per 1 board','https://example.com/catalog/stock']) assert.ok(cutDoc.includes(detail),detail);
  for (const sheet of sheets) for (const m of sheet.viewports[0].marks) {
    assert.ok(m.x >= 0 && m.y >= 0);
    assert.ok(m.x+(m.w || 0) <= 13.1*72+.01);
    assert.ok(m.y+(m.h || 0) <= 9.65*72+.01);
  }
});

test('nested sheet pages carry actual stock coordinates, finished outline, factory edges and required material exclusion', () => {
  const {property,job,room}=fixture();
  job.groups[0].root.unpricedRequiredProducts=['panel'];
  ws.data.products.push({id:'panel',name:'Grooved sheet'});
  room.project.scopeTakeoff={lines:[{mark:'K01',productId:'panel',name:'Wall 2',stockSheet:4,stockXIn:2,stockYIn:6,
    widthIn:17,lengthIn:34,blankWidthIn:17.125,blankLengthIn:34.125,keepLeftFactoryEdge:true,faceRectsIn:[[0,0,12,34],[12,6,17,34]]}],
    stock:[{kind:'sheet',productId:'panel',supplyId:'s',quantity:2,lengthIn:96,widthIn:48,spareSheets:1,groovePitchIn:4}]};
  const sheets=workingFabricationSheets(property,job), text=allText(sheets);
  for (const name of ['Required material excluded from priced purchases','Grooved sheet','Priced purchases before tax','Sheet 4','K01','Factory edge','Keep left factory edge','Retain the union','1 full sheet']) assert.ok(text.includes(name),name);
  assert.ok(sheets.at(-1).viewports[0].marks.some(m=>m.kind==='rect' && m.color==='cut'));
});
