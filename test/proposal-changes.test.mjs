import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const vendor = new URL('../vendor/', import.meta.url).href;
registerHooks({ resolve(name, ctx, next) {
  if (name === 'three') return { url: vendor + 'three.module.min.js', shortCircuit: true };
  if (name.startsWith('three/addons/')) return { url: vendor + 'addons/' + name.slice(13), shortCircuit: true };
  return next(name, ctx);
} });
globalThis.location ||= {hash: ''};
const { ws, emptyWorkspace, propertyTemplate } = await import('../js/store.js');
const { useJobRules } = await import('../js/job.js');
const { selectedDocumentJobs } = await import('../js/document-selection.js');
const { proposalSnapshot, compareProposals, bindComparisonNotes, resolveProposalBaseline } = await import('../js/proposal-changes.js');

function example() {
  const data = emptyWorkspace(), property = propertyTemplate('Test apartment');
  const common = {propertyId:property.id, selected:true, items:[]};
  const job = {laborRate:60, discount:0.25, taxRate:0.1, contingency:0, markup:0, supplyCatalog:[
    {id:'finish-stock', productId:'sku-stock', product:'Paint-grade boards', package:'8 ft board', price:8.42,
      costType:'material', per_package:1, store:'Test mill', url:'https://example.com/board', seen:'2026-05-15'},
    {id:'finish-glue', productId:'sku-glue', product:'Panel glue', package:'cartridge', price:4.11,
      costType:'supply', per_package:1, store:'Test mill', url:'https://example.com/glue', seen:'2026-05-15'},
  ]};
  const rail = {...common, id:'rails', name:'Millwork', job};
  const room = {...common, id:'rails-front', parentId:rail.id, roomId:'model-front', name:'Front room',
    items:[{id:'install', name:'Fit rail', qty:2, unit:'run', materialsEach:0, hoursEach:1.5,
      supplyUse:{'finish-stock':1,'finish-glue':0.25}, deps:[]}]};
  const alt = {...common, id:'other', name:'Alternative pattern', selected:false,
    items:[{id:'off', name:'Omitted', qty:1, likely:100, low:100, high:100, deps:[]}]};
  data.properties = [property];
  data.projects = [rail,room,alt];
  data.products = [{id:'sku-stock', propertyIds:[property.id], name:'Board', brand:'Mill', model:'P8', url:job.supplyCatalog[0].url},
    {id:'archived-stock',propertyIds:['another-property'], name:'Historic board', model:'P8-ARCHIVE',url:job.supplyCatalog[0].url}];
  data.settings.programStart = '2026-06-01';
  ws.data = data;
  useJobRules();
  return {data, property, rail, room};
}

const capture = ({property,data}, date = '') => proposalSnapshot(property, selectedDocumentJobs(data.projects,data.settings.programStart), {date});

test('snapshot records the checked rooms, actual purchases, labor and the same client price as the estimate', () => {
  const model = example(), original = capture(model);
  assert.deepEqual(original.projects.map(p => p.name), ['Millwork']);
  assert.deepEqual(original.projects[0].roomIds, ['model-front']);
  assert.deepEqual(original.rooms.map(r => r.name), ['Front room']);
  const {amounts} = original;
  assert.deepEqual([amounts.materials,amounts.supplies,amounts.materialsAndSupplies], [16.84,4.11,20.95]);
  assert.deepEqual([amounts.grossLabor,amounts.hours,amounts.discount,amounts.netLabor], [180,3,45,135]);
  assert.deepEqual([amounts.tax,amounts.total,original.rooms[0].amounts.total], [2.1,158.05,158.05]);
  const board = original.products.find(p => p.productId === 'sku-stock');
  assert.deepEqual([board.name,board.model,board.quantity,board.cost], ['Paint-grade boards','P8',2,16.84]);
  assert.equal(original.tasks[0].name, 'Fit rail');
  assert.equal(original.tasks[0].quantity, 2);
  const saved = JSON.stringify(original);
  model.room.items[0].qty = 3;
  ws.data = {...model.data};
  const dif = compareProposals(original,capture(model));
  assert.equal(JSON.stringify(original),saved);
  assert.deepEqual([dif.taskChanges[0].change,dif.taskChanges[0].afterQuantity], [1.5,3]);
  assert.match(dif.taskChanges[0].reason, /quantity changed from 2 to 3.*90 min per run/);
  assert.equal(dif.productChanges.find(p => p.name === 'Paint-grade boards').costChange, 8.42);
  assert.equal(dif.roomChanges[0].change, dif.reconciliation.totalChange);
  assert.ok(Math.abs(dif.reconciliation.remainder) <= 0.01);
});

test('added and removed work and a change in minutes per unit each explain their share of labor', () => {
  const before = {amounts:{}, tasks:[
    {id:'saw',name:'Saw and prime',hours:1,quantity:2,unit:'board'},
    {id:'demolish',name:'Remove trim',hours:3,quantity:1,unit:'room'}]};
  const after = {amounts:{}, tasks:[
    {...before.tasks[0],hours:3},
    {id:'finish',name:'Finish rail',hours:1.5,quantity:2,unit:'board'}]};
  const changes = compareProposals(before,after).taskChanges;
  assert.match(changes.find(t => t.id === 'saw').reason, /30 min per board to 90 min per board/);
  assert.equal(changes.find(t => t.id === 'demolish').change,-3);
  assert.match(changes.find(t => t.id === 'demolish').reason,/removed/);
  assert.match(changes.find(t => t.id === 'finish').reason,/added/);
});

test('imported PDFs retain published cents and unknown product and labor allocations', () => {
  const old = {version:1,title:'Sent PDF', amounts:{materialsAndSupplies:96.03, netLabor:65.01,tax:10.25,total:171.30},
    projects:[{id:'retired', name:'Earlier work'}], rooms:[{id:'front',name:'Front room',amounts:{total:171.30}}]};
  const now = {version:1,title:'New proposal',amounts:{materials:90,supplies:4.32,materialsAndSupplies:94.32,
    netLabor:88.25,tax:12.27,total:194.84},projects:[],rooms:[],tasks:[],products:[]};
  const diff = compareProposals(old,now);
  assert.deepEqual(diff.reconciliation, {totalChange:23.54,explainedChange:23.55,remainder:-0.01});
  assert.deepEqual(diff.financial.find(x => x.key === 'materials'), {key:'materials',label:'Installed materials',unit:'money',before:null,after:90,change:null});
  assert.deepEqual(diff.productChanges,[]);
  assert.deepEqual(diff.taskChanges,[]);
  assert.deepEqual(diff.roomChanges[0], {id:'front',name:'Front room',unit:'money',before:171.30,after:0,change:-171.30});
  assert.match(diff.scope[0].reason,/Removed/);
});

test('explanations are bound to the priced scope and return when that exact scope is restored', () => {
  const model = example(), current = capture(model), before = structuredClone(current);
  const authored = {subject:'Rail shape',before:'Square',after:'Beveled',reason:'The bevel is milled on site.',source:'Reviewed field note'};
  const notes = bindComparisonNotes([authored],current), contains = snap =>
    compareProposals(before,snap,notes).scope.some(line => line.source === authored.source);
  assert.ok(contains(capture(model,'2026-12-01')));
  assert.ok(!contains({...current, projects:[{...current.projects[0],roomIds:['a-different-room']}]}));
  assert.ok(!contains({...current, tasks:[{...current.tasks[0],quantity:17}]}));
  assert.ok(!contains({...current, products:current.products.map(p => ({...p,model:'another specification'}))}));
  const inventoryRefresh = structuredClone(current);
  for (const p of inventoryRefresh.products) for (const offer of p.offers) {
    offer.store = 'Additional locations';
    offer.date = '2027-01-12';
  }
  assert.ok(contains(inventoryRefresh));
  assert.equal(compareProposals(current,inventoryRefresh).changed,false);
  inventoryRefresh.products[0].offers[0].price += 1;
  assert.ok(!contains(inventoryRefresh));
  model.room.items[0].qty = 3;
  assert.ok(!contains(capture(model)));
  model.room.items[0].qty = 2;
  assert.ok(contains(capture(model)));
  assert.equal(authored.basis,undefined);
  assert.equal(compareProposals(before,current).changed,false);
});

test('the same catalog item at a new location or with an equivalent board unit remains one purchase', () => {
  const old = {id:'catalog-url',productId:'board-stock',name:'Pine rail',unit:`8'-0" board`,quantity:2,cost:18};
  const now = {...old,id:'store-124',unit:'8 ft board',quantity:3,cost:27};
  const item = compareProposals({products:[old]},{products:[now]}).productChanges;
  assert.equal(item.length,1);
  assert.deepEqual([item[0].before,item[0].after,item[0].change,item[0].costChange],[2,3,1,9]);
  const differentSize = compareProposals({products:[old]}, {products:[{...now,unit:'12 ft board'}]}).productChanges;
  assert.equal(differentSize.length,2);
});

test('sent proposals remain the basis across later prepared revisions, including missing historical data', () => {
  const snap = {version:1,amounts:{total:100}}, later = {version:1,amounts:{total:115}};
  const property = {id:'house',docSets:[{id:'working-house',revisions:[
    {n:1,date:'2026-01-02',documentId:'file-one',pdfHash:'old-hash',proposalSnapshot:snap},
    {n:2,date:'2026-01-10',documentId:'file-two',pdfHash:'new-hash',proposalSnapshot:later}]}]};
  assert.deepEqual([resolveProposalBaseline(property).kind,resolveProposalBaseline(property).snapshot],['saved',later]);
  property.proposalBaseline = {kind:'sent',date:'2026-01-08',documentId:'file-one',pdfHash:'old-hash'};
  assert.deepEqual([resolveProposalBaseline(property).kind,resolveProposalBaseline(property).date,resolveProposalBaseline(property).snapshot],['sent','2026-01-08',snap]);
  property.proposalBaseline.pdfHash = 'a-different-attachment';
  assert.equal(resolveProposalBaseline(property).snapshot,null);
  delete property.proposalBaseline.pdfHash;
  assert.equal(resolveProposalBaseline(property).snapshot,null);
  property.proposalBaseline.snapshot = {version:5};
  assert.equal(resolveProposalBaseline(property).snapshot,null);
  property.proposalBaseline.kind = 'reviewed';
  assert.equal(resolveProposalBaseline(property).kind,'saved');
  assert.equal(resolveProposalBaseline({id:'other'}),null);
});

test('a prepared drawing with an issued proposal appendix can establish the next comparison', () => {
  const first = {version:1,amounts:{total:450}}, second = {version:1,amounts:{total:480}};
  const property = {id:'house',docSets:[
    {id:'working-house',revisions:[{n:5,date:'2026-01-03',documentId:'working',proposalSnapshot:first}]},
    {id:'client-drawings',revisions:[
      {n:3,date:'2026-01-04',issuedAt:'2026-01-04T15:00:00Z',documentId:'afternoon',proposalSnapshot:second,proposalSnapshotAuthority:'issued-proposal-appendix'},
      {n:2,date:'2026-01-04',issuedAt:'2026-01-04T10:00:00Z',documentId:'morning',proposalSnapshot:first,proposalSnapshotAuthority:'issued-proposal-appendix'},
      {n:4,date:'2026-01-05',documentId:'unrelated'}]},
  ]};
  assert.equal(resolveProposalBaseline(property).kind,'saved');
  assert.equal(resolveProposalBaseline(property).documentId,'afternoon');
  property.proposalBaseline = {kind:'sent',documentId:'imported',pdfHash:'issued',snapshot:first};
  assert.equal(resolveProposalBaseline(property).documentId,'imported');
});
