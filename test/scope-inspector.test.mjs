// The scope line, its purchasable stock and its room must keep separate meanings.
import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.indexedDB = {open() { throw new Error('offline test'); }};
const {ws, emptyWorkspace} = await import('../js/store.js');
const {itemDetailHtml, itemGroupRowsHtml} = await import('../js/scope-items.js');
const {jobSettings, scopeCostGroups} = await import('../js/job.js');

test('an excluded scope line identifies its panel, selected alternative, buy list and net labor', () => {
  const root = {id: 'kit', propertyId: 'home', name: 'Panel kit', panelOptionGroup: 'panels', panelProductIds: ['kitboard'],
    job: {laborRate: 80, discount: 0.25}, selected:false};
  const other = {...root, id:'single', name:'Individual boards'};
  const room = {id:'kit-room', parentId:'kit', name:'Hall', roomId:'hall', selected:false, items:[]};
  const task = {id:'fit', name:'Fit panels', qty:12, unit:'sf', materialsEach:0, hoursEach:0.125, notes:'Scribe to the jamb.', elementIds:[]};
  room.items.push(task);
  ws.data = emptyWorkspace();
  ws.data.projects = [root, room, other, {...room, id:'single-room', parentId:'single', selected:true}];
  ws.data.products = [{id:'kitboard', name:'Primed panel', model:'KIT-8', price:22, unit:'pack', itemIds:[]}];
  const buy = {id:'package', productId:'kitboard', product:'Panel pack', package:'4 boards', price:20, url:'https://example.org/item'};
  const job = {root, schedule:{rows:[]}, supplyOrder:{rows:[buy]}, settings:jobSettings(room)};
  const stock = {...task, id:'stock', hoursEach:0, qty:2, costParentItemId:task.id, supplyUse:{package:1}};
  job.itemPurchases = {stock:[{id:'package', itemId:'stock', product:'Panel pack', costType:'material', package:'4 boards', perPackage:4,
    quantity:2, packages:0.5, price:20, amount:10, url:buy.url}]};
  room.items.push(stock);
  const [group] = scopeCostGroups(room.items, job);
  const html = itemDetailHtml(room, task, job, group);
  for (const text of ['Excluded','Individual boards','Room panel specification','KIT-8','$20.00 / 4 boards',
    'data-d="supply:package"','12 sf','1.5 h × $80.00/h = $120.00','25%', '$90.00','Scribe to the jamb.', '$100.00',
    '$10.00 allocated', '0.5 packages charged to task']) assert.ok(html.includes(text), text);
  const row = itemGroupRowsHtml(group, null, job.settings);
  assert.ok(row.includes('Materials, labor and supplies') && row.includes('$100.00'));
  assert.ok(row.includes('data-edit-si="stock"') && !row.includes('tr data-si="stock"'));
  ws.data.products[0].price = 0;
  job.supplyOrder.rows = [];
  assert.match(itemDetailHtml(room, task, job, group), /Unit price unverified/);
});
