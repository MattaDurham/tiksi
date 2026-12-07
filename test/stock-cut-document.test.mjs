import assert from 'node:assert/strict';
import test from 'node:test';
import { stockCutDocument, stockAnchor } from '../js/stock-cut-document.js';

const board = {supplyId:'stock',productId:'p',lengthIn:96,kind:'board',quantity:2,spareBoards:1,
  sawKerfIn:.125,factoryEndTrimIn:.25,boards:[{mark:'B1',offcutIn:41.5,
    cuts:[{mark:'C1',startIn:.25,endIn:30.25},{mark:'C2',startIn:30.375,endIn:54.375}]}]};
const sheet = {supplyId:'sheet',productId:'s',widthIn:48,lengthIn:96,kind:'sheet',quantity:2,spareSheets:1,groovePitchIn:6};
const takeoff = {stock:[board,sheet],lines:[
  {productId:'p',mark:'C1',name:'Left cap',lengthIn:30,endLeft:'square',endRight:'miter 45°'},
  {productId:'p',mark:'C2',name:'Right cap',lengthIn:23.5,squareBlankBeforeMiterIn:24},
  {productId:'s',mark:'S1',name:'Panel',stockSheet:1,stockXIn:2,stockYIn:0,widthIn:22,lengthIn:30,blankWidthIn:22.125,blankLengthIn:30.125,keepLeftFactoryEdge:true},
]};
const groups = [{root:{id:'job',name:'Trim'},rooms:[
  {name:'Study',project:{selected:true,scopeTakeoff:takeoff}}, {name:'Omitted room',project:{selected:false,scopeTakeoff:takeoff}}]}];
const products = [{id:'p',name:'Stock board'},{id:'s',name:'Grooved sheet'}];

test('turns a purchase row into an ordered cut list with blank stations, actual finish, spares and offcut', () => {
  const {html} = stockCutDocument(groups,products,{projectId:'job',supplyId:'stock'});
  for(const text of ['Stock board','Study','C1','C2','B1','Usable offcut','Keep 1 full board','miter 45°','Crosscut square blank','Saw kerf','Stock stations',stockAnchor('job','stock')]) assert.ok(html.includes(text),text);
  for(const excluded of ['S1','Omitted room','Grooved sheet']) assert.ok(!html.includes(excluded),excluded);
  assert.match(html,/1&#39;-11 1\/2&quot;/);
});
test('gives stock XY positions, blank size, groove direction and retained sheet edge', () => {
  const {html} = stockCutDocument(groups,products,{productId:'s'});
  for(const text of ['S1','Sheet 1','X from the left edge','Grooves run along the length','Keep left factory edge','Keep 1 full sheet','cu-sheet']) assert.ok(html.includes(text),text);
  assert.ok(!html.includes('C1'));
  assert.match(stockCutDocument(groups,products,{supplyId:'missing'}).html,/No cut layout/);
});
test('reuses drawn trim stock positions when a measured takeoff has not replaced them', () => {
  const trim = {boards:[{key:'N5',short:'Board',room:'Study',stockIn:96,product:'native',cuts:[
    {mark:'N04',lin:14,use:15,at:.5,name:'Wall 3',endL:'miter',endR:'square'}]}]};
  const room = {name:'Study',project:{selected:true},trim:[{name:'Study'}]};
  assert.match(stockCutDocument([{root:{id:'job'},rooms:[room],trim}],[]).html,/N04/);
  room.project.scopeTakeoff = {...takeoff,includesNativeTrim:true};
  assert.doesNotMatch(stockCutDocument([{root:{id:'job'},rooms:[room],trim}],[]).html,/N04/);
});

test('a drawn-trim purchase ID opens the measured board schedule for its exact listing', () => {
  const catalog = { drawn: {url:'https://example.com/stock'} };
  const actual = products.map(p => p.id === 'p' ? {...p,url:'https://example.com/stock'} : p);
  const jobs = [{...groups[0],trim:{catalog}}];
  const {html} = stockCutDocument(jobs,actual,{supplyId:'drawn'});
  assert.match(html,/B1/);
  assert.doesNotMatch(html,/Grooved sheet/);
});
