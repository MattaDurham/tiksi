import test from 'node:test';
import assert from 'node:assert/strict';
import { ws, emptyWorkspace } from '../js/store.js';
import { workingFabricationSheets } from '../js/working-fabrication-sheets.js';
import { approvedFabricationSheets } from '../js/approved-drawing-fabrication.js';

function fixture() {
  ws.data=emptyWorkspace();
  const property={id:'property',name:'Workshop',rooms:[{id:'east',name:'East shop'},{id:'west',name:'West shop'}],trims:[],walls:[]};
  const root={id:'rail',propertyId:property.id,name:'Two-piece rail',items:[],selected:true};
  const purchase={id:'stock-s',product:'Dressed board S-10',price:12.50,packages:3,ext:37.50,package:'1 board',priceSourceUrl:'https://example.com/S-10',priceCheckedAt:'2026-01-10'};
  const stock={kind:'board',supplyId:'stock-s',productId:'s',quantity:3,unit:'board',unitsPerPack:1,lengthIn:96,sawKerfIn:.125,factoryEndTrimIn:.5,
    boards:[{mark:'WB1',cuts:[{mark:'X01',startIn:.5,endIn:21}],offcutIn:74.5},{mark:'WB2',cuts:[{mark:'X02',startIn:.5,endIn:41}],offcutIn:54.5}]};
  const lines=[{mark:'X01',lengthIn:20,installedLengthIn:20,endLeft:'square',endRight:'miter 45°'},{mark:'X02',lengthIn:40,installedLengthIn:40,endLeft:'square',endRight:'square'}]
    .map(l=>({...l,kind:'trim',role:'cap',quantity:1,productId:'s',wallId:'w1',preparation:'Dress the cap before assembly.'}));
  const room={name:'West shop',project:{roomId:'west',selected:true,scopeTakeoff:{lines,stock:[stock]}}};
  const other={name:'East shop',project:{roomId:'east',selected:false,scopeTakeoff:{lines:[{...lines[0],mark:'SKIP'}],stock:[]}}};
  ws.data.properties=[property];ws.data.projects=[root];ws.data.products=[{id:'s',name:'Board',brand:'Mill',model:'S-10',url:purchase.priceSourceUrl}];
  const job={price:{likely:99.25},groups:[{root,rooms:[room,other],settings:{laborRate:100,taxRate:.08375,discount:.25},supplyOrder:{rows:[purchase]}}]};
  const template={sheets:[{number:'A-630',id:'approved-stock-order',viewports:[{id:'accepted-order-title',title:'Sheet heading'}]}],fabrication:{
    rooms:[{name:'East shop',roomId:'east',cutSheet:'A-601',stockSheet:'A-621'},{name:'West shop',roomId:'west',cutSheet:'A-602',stockSheet:'A-622',elevations:{w1:'E03'}}],
    releaseCriteria:[{projectIds:['rail'],roomIds:['west'],text:'Confirm the cap at the door casing.'},{roomIds:['east'],text:'Do the excluded room.'}]}};
  return {property,job,template,stock,room};
}
const visible=sheet=>sheet.viewports.flatMap(v=>v.kind==='text'?[v.text]:(v.marks||[]).map(m=>m.value||'')).join('\n');
test('approved fabrication pages retain each selected room’s issued numbers and link measured cuts to exact appendix stock',()=>{
  const {property,job,template}=fixture(), detail=workingFabricationSheets(property,job);
  const sheets=approvedFabricationSheets(property,job,template,detail), [cuts,stock,order]=sheets;
  assert.deepEqual(sheets.map(s=>s.number),['A-602','A-622','A-630']);
  assert.equal(order.viewports[0].id,'accepted-order-title');
  const words=visible(cuts); for(const key of ['Cut list | West shop','X01','E03','45° miter']) assert.ok(words.includes(key),key);
  assert.match(words,/1\/2″/); assert.match(visible(stock),/Usable offcut 74 1\/2″/);
  const checked=order.viewports.find(v=>v.kind==='fabrication'&&v.title==='Seller listing');
  assert.equal(checked.marks[0].url,'https://example.com/S-10');assert.match(visible(order),/\$37\.50/);assert.match(visible(order),/\$99\.25/);
  assert.match(visible(order),/Confirm the cap at the door casing/);assert.doesNotMatch(sheets.map(visible).join('\n'),/SKIP|Do the excluded room/);
  const targets=new Set(detail.flatMap(s=>s.viewports.map(v=>v.id)));
  assert.ok(targets.has(cuts.viewports.find(v=>v.text==='X01').targetViewportId));
  const full=stock.viewports.find(v=>v.title==='Complete stock layouts');
  for(const l of full.marks.filter(m=>m.targetViewportId)) assert.ok(targets.has(l.targetViewportId));
});
test('unpriced selected sheet materials still produce a nested diagram, true stock coordinates and a priced subtotal',()=>{
  const {property,room,job,template}=fixture();job.groups[0].root.unpricedRequiredProducts=['g'];
  ws.data.products.push({id:'g',name:'Grooved sheet'});
  room.project.scopeTakeoff={stock:[{kind:'sheet',productId:'g',supplyId:'grooves',name:'Grooved plywood',quantity:1,widthIn:48,lengthIn:96}],
    lines:[{mark:'P1',productId:'g',kind:'panel',quantity:1,name:'Wall panel',widthIn:20,lengthIn:33,stockXIn:1,stockYIn:4,stockSheet:1,keepLeftFactoryEdge:true,areaSf:4.58}]};
  const detail=workingFabricationSheets(property,job),[cuts,stock,order]=approvedFabricationSheets(property,job,template,detail);
  assert.match(visible(cuts),/1″, 4″/);assert.match(visible(cuts),/Factory/);
  assert.ok(stock.viewports.some(v=>v.kind==='fabrication' && v.marks.some(m=>m.kind==='rect'&&m.color==='cut')));
  assert.match(visible(order),/Priced subtotal excludes required Grooved sheet/);
});
