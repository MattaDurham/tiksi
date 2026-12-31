import test from 'node:test';
import assert from 'node:assert/strict';
import { indexServiceRuns } from '../js/service-runs.js';

const path = [[1, 0, 0], [1, 1, 2]];
const supply = { id: 'main', path, trace: ['main'], state: 'observed', photoIds: ['p'] };
const branch = { id: 'tap', path, trace: ['main','tap'], keys: ['fixture:sink','node:k#0/1'], photoIds: ['q','p','gone'] };
test('both imported parts and native fixtures resolve whole runs with source photos', () => {
  const data = { serviceRuns: [supply, branch, { ...branch, id: 'waste', trace: ['waste'] }], photos: [{id:'p'},{id:'q'}] };
  const before = JSON.stringify(data);
  const index = indexServiceRuns(data);
  const choices = index.byKey.get('fixture:sink');
  assert.deepEqual(choices, index.byKey.get('node:k#0/1'));
  assert.deepEqual(choices.map(c => c.id), ['tap', 'waste']);
  assert.deepEqual(choices[0].segments.map(s => [s.id, s.observed]), [['main',true],['tap',false]]);
  assert.deepEqual(choices[0].photos, ['q','p']);
  assert.equal(JSON.stringify(data), before);
});
test('absent data, duplicate ids, bad geometry and broken links cannot invent a trace', () => {
  for (const serviceRuns of [undefined, {}, [null], [branch], [supply,supply,branch],
    [branch, {...supply,path:[[0,1,2],[0,NaN,0]]}], [{...branch,trace:[]}], [{...branch,trace:['tap','gone']}]]) {
    assert.equal(indexServiceRuns({serviceRuns}), null);
  }
});
test('a shared pipe highlights just the section between takeoffs', () => {
  const main = {...supply, path: [...path, [3,1,2]]};
  const partial = {...branch, spans: { main: [1,2] }};
  const invalid = {...partial, id: 'bad', trace: ['main','bad'], spans: { main: [1,5] }};
  const { runs } = indexServiceRuns({serviceRuns:[main,partial,invalid]});
  assert.equal(runs.length, 2);
  assert.deepEqual(runs[1].segments[0].path, main.path.slice(1));
  assert.equal(runs[0].segments[0].path.length, 3);
});
