import assert from 'node:assert/strict';
import test from 'node:test';
import { allocateSupply } from '../js/supply-order.js';
import { roomSequence } from '../js/room-sequence.js';

test('buy only the deficit after consuming leftovers in project order', () => {
  const tube = need => ({id:'adhesive', need, per_package:1, counted:Math.ceil(need), price:5});
  const order = needs => {
    const stock = new Map();
    return needs.map(n => allocateSupply(tube(n), stock));
  };
  assert.deepEqual(order([1, .5]).map(x => x.packages), [1, 1]);
  const shared = order([1.25, .5, .5]);
  assert.deepEqual(shared.map(x => x.packages), [2, 0, 1]);
  assert.deepEqual(shared.map(x => x.carried), [0, .5, .25]);
  assert.deepEqual(order([.5]).map(x => x.packages), [1]);
  const stock = new Map();
  allocateSupply(tube(1.25), stock);
  assert.equal(allocateSupply({...tube(.5), id:'other-adhesive'}, stock).packages,1);
});

test('one installer fills drying time in a second room and counts the weekend toward recoat', () => {
  const settings = {hoursPerDay:8, recoatHours:16, touchDryHours:6, primerDryHours:.75, fillDryHours:2};
  const project = {id:'job', name:'Finish'};
  const items = ['A','B'].map(name => ({
    id:name, kind:'item', project:{id:name,roomId:name}, room:{name}, hours:6,
    item:{phaseShares:[0,0,.5,0,.25,.25,0]}
  }));
  const s = roomSequence([{p:project,items}],'2026-12-04',settings);
  assert.ok(s.end > 1 && s.end < 3);
  let end=0;
  for (const t of s.timeline) {
    assert.ok(t.es >= end - 1e-8);
    end=t.ef;
  }
  assert.ok(Math.abs(s.timeline.reduce((n,x)=>n+x.row.hours,0)-12)<1e-8);
  for (const name of ['A','B']) {
    const first=s.timeline.find(x=>x.name===name && x.row.phase===5);
    const second=s.timeline.find(x=>x.name===name && x.row.phase===6);
    assert.ok(second.es>=Math.floor(first.ef)+1);
  }
  assert.ok(s.timeline.at(-1).critical);
});

test('installation follows room-specific work order across projects, preserving one crew and finish phases', () => {
  const settings = {hoursPerDay:8, recoatHours:16, touchDryHours:6, primerDryHours:.75, fillDryHours:2};
  const room = {id:'hall', name:'Hall', roomId:'hall'};
  const stage = (id, installOrder, installName, phaseShares = [0,0,1]) => ({
    id, name:id, kind:'item', project:room, room, hours:2, item:{installOrder, installName, phaseShares}
  });
  const plans = [
    {p:{id:'rail', job:{installOrder:50}}, items:[
      stage('cap',60,'Fasten cap',[0,0,.5,0,.25,.25]),
      stage('base',undefined,'Fit base'), stage('shop',10,'Shop prime')
    ]},
    {p:{id:'panel'}, items:[stage('field',30,'Fit panels'),stage('back',20,'Fasten backing')]}
  ];
  const work = roomSequence(plans, '2026-12-08', settings).timeline;
  assert.deepEqual(work.filter(t => t.row.phase === 2).map(t => t.row.name),
    ['Shop prime', 'Fasten backing', 'Fit panels', 'Fit base', 'Fasten cap']);
  assert.equal(work[0].es, 0);
  assert.ok(work.every((t,i) => !i || t.es + 1e-8 >= work[i-1].ef));
  assert.ok(Math.abs(work.reduce((n,t)=>n+t.row.hours,0) - 10) < 1e-8);
  assert.ok(work.at(-1).row.phase === 6);
});

test('prescribed room batches retain finish stages and complete before the next batch starts', () => {
  const batch=['Bed A','Bed B'];
  const options={hoursPerDay:8, recoatHours:16, touchDryHours:6, primerDryHours:.75, fillDryHours:2, benchCoat:true,
    roomBatches:[batch,['Hall'],['Living']]};
  const items=['Living','Hall',...batch].map(name=>({id:name,kind:'item',
    project:{id:name,roomId:name},room:{name},hours:6,item:{phaseShares:[0,0,.5,0,.25,.25,0]}}));
  const work=roomSequence([{p:{id:'job'},items}],'2026-12-08',options).timeline;
  assert.deepEqual([...new Set(work.map(x=>x.name))].slice(0,2).sort(),batch);
  const bounds=names=>work.filter(x=>names.includes(x.name));
  for (const [before,after] of [[batch,['Hall']],[['Hall'],['Living']]]) {
    assert.ok(Math.max(...bounds(before).map(x=>x.ef))<=Math.min(...bounds(after).map(x=>x.es)));
  }
  assert.equal(work.at(-1).name,'Living');
});
