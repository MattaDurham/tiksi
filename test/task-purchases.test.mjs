import test from 'node:test';
import assert from 'node:assert/strict';
import { distributePurchase } from '../js/task-purchases.js';
import { ws, emptyWorkspace } from '../js/store.js';
import { jobOf, selectedJobGroups, scopeCostGroups } from '../js/job.js';

function near(a,b) { assert.ok(Math.abs(a-b) < 0.000001, `${a} should equal ${b}`); }

test('assigns the purchased packages and carried stock across drawn work and actual task demand', () => {
  const row = { id:'finish', package:'box', price:10, packages:2, ext:20, carried:0.25, per_package:100 };
  const parts = [{ key:'den', trim:[{trimLf:30}], items:[{id:'fasten', qty:2, supplyUse:{finish:15}}] },
    { key:'entry', trim:[{trimLf:10}], items:[] }];
  const shares = distributePurchase(row,parts,20,40,'job');
  assert.deepEqual(shares.map(x => [x.key,x.itemId,x.purchase.quantity]), [['den',undefined,15],['den','fasten',30],['entry',undefined,5]]);
  for (const [key,expected] of [['amount',20],['packages',2],['carried',0.25]]) near(shares.reduce((n,s) => n + s.purchase[key],0),expected);
  const noNeed = distributePurchase({...row, need:0},[],0,0,'general');
  assert.equal(noNeed.length,1);
  assert.equal(noNeed[0].key,'general');
  near(noNeed[0].purchase.amount,20);
});

function setup() {
  ws.data = emptyWorkspace();
  const root = {id:'work',propertyId:'house', selected:true, items:[], job:{ laborRate:50, discount:.2, markup:.12, contingency:.1, taxRate:.09,
    supplyCatalog:[{id:'panel',product:'Panel',per_package:4,price:40,package:'4 boards',costType:'material'},
      {id:'nails',product:'Nails',per_package:100,price:10,package:'box of 100'}] }};
  const make = (id,selected) => ({id,propertyId:'house',parentId:'work',name:id,selected,items:[
    {id:id+'-boards', costParentItemId:id+'-fit', qty:2, supplyUse:{panel:1}, materialsEach:0, hoursEach:0},
    {id:id+'-fit',qty:4,materialsEach:1.1,hoursEach:.25,supplyUse:{nails:3}},
    {id:id+'-deliver',qty:1,likely:12,unit:'trip'} ]});
  ws.data.projects.push(root,make('entry',true),make('den',true),make('alternate',false));
  return root;
}

test('the selected tasks add up to room and program prices across shared boxes, stock and labor', () => {
  const root = setup(), job = jobOf(root);
  const [selected] = selectedJobGroups(ws.data.projects);
  const rooms = selected.rooms;
  assert.deepEqual(rooms.map(r=>r.key), ['entry','den']);
  near(selected.purchasedMaterials,40);
  near(selected.consumables,10);
  for (const r of rooms) {
    near(r.purchasedMaterials,20);
    near(r.consumables,5);
    near(r.supplies,25);
    const [fit,delivery] = scopeCostGroups(r.items,job);
    assert.equal(fit.item.id, r.key+'-fit');
    assert.deepEqual(fit.children.map(c=>c.id),[r.key+'-boards']);
    near(fit.materials,24.4);
    near(fit.supplies,5);
    near(fit.labor,50);
    near(fit.netLabor,40);
    near(delivery.lumpSum,12);
    near(fit.total+delivery.total,r.price.likely);
    assert.equal(r.unassignedPurchases.length,0);
  }
  const alternate = job.rooms.find(r=>!r.project.selected);
  near(alternate.purchasedMaterials,40);
  near(alternate.consumables,10);
  near(selected.price.likely,rooms.reduce((n,r)=>n+r.price.likely,0));
});

test('orphan links, cycles and intact rootless legacy items retain all of their costs', () => {
  const root = setup(),job = jobOf(root);
  const entries = [{id:'a',costParentItemId:'b'}, {id:'b',costParentItemId:'a'},
    {id:'orphan',costParentItemId:'outside'}, {id:'self',costParentItemId:'self'}].map(it=>({...it,qty:1,likely:2}));
  const groups = scopeCostGroups(entries,job);
  assert.deepEqual(groups.map(g=>g.item.id),entries.map(it=>it.id));
  near(groups.reduce((n,g)=>n+g.lumpSum,0),8);
});

test('a shared package bought by an earlier job and a manual buy count charge exactly once', () => {
  const root = setup();
  const prior = { ...root, id:'earlier', items:[{ id:'sample', qty:1, supplyUse:{nails:10} }] };
  const second = ws.data.projects[1];
  second.items[0].qty = 1;
  root.job.supplies = { packages:{panel:3}, price:{panel:25} };
  ws.data.projects.unshift(prior);
  const earlier = jobOf(prior), job = jobOf(root);
  near(earlier.itemPurchases.sample[0].amount,10);
  const selected = selectedJobGroups(ws.data.projects).find(g=>g.root===root);
  near(selected.purchasedMaterials,75);
  near(selected.consumables,0);
  const nail = job.itemPurchases['entry-fit'].find(p=>p.id==='nails');
  near(nail.amount,0);
  near(nail.quantity,12);
  near(nail.carried,.12);
  const panel = job.itemPurchases['entry-boards'][0];
  near(panel.quantity,1);
  near(panel.packages,1);
  near(panel.amount,25);
});
