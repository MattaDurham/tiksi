// Changing checked projects or rooms should reach the cover, scope, dates and issue validation
// without replacing the owner's drawings. All project and price records here are synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const vendor = new URL('../vendor/', import.meta.url).href;
registerHooks({ resolve(name, ctx, next) {
  if (name === 'three') return { url: vendor + 'three.module.min.js', shortCircuit: true };
  if (name.startsWith('three/addons/')) return { url: vendor + 'addons/' + name.slice(13), shortCircuit: true };
  return next(name, ctx);
} });
globalThis.indexedDB = { open() { throw Error('No IndexedDB in this test'); } };
globalThis.location ||= { hash: '' };
const { ws, emptyWorkspace, propertyTemplate } = await import('../js/store.js');
const { workingSetId, workingDrawingSet } = await import('../js/working-drawing-set.js');
const { useJobRules } = await import('../js/job.js');
const { sheetSvg } = await import('../js/sheet-compose.js');

function example() {
  const data = emptyWorkspace(), prop = propertyTemplate('Test house');
  data.properties = [prop];
  data.projects = [];
  data.settings.programStart = '2026-06-01';
  const project = (id, name, parentId = '') => {
    const p = { id, name, parentId, selected: true, propertyId: prop.id, items: [] };
    data.projects.push(p);
    return p;
  };
  const rail = project('ra', 'Two-board rail'), panel = project('pa', 'Panel alternative');
  const a = project('ra-a', 'Dining room', rail.id), b = project('ra-b', 'Front hall', rail.id);
  const other = project('pa-a', 'Dining room', panel.id);
  for (const [p, amount] of [[a, 152.64], [b, 214.11], [other, 306.52]]) {
    p.items = [{ id: 'it-' + p.id, name: 'Install ' + p.id, qty: 1, unit: 'ls', low: amount, likely: amount, high: amount, durationDays: 1, deps: [] }];
  }
  return { data, prop, rail, panel, a, b, other };
}
const sheetText = s => s.viewports.map(v => v.text || '').join('\n');

test('the same checked room and option prices reach the native cover, scope pages and schedule', () => {
  const { data, prop, panel, b, other } = example();
  ws.data = data;
  useJobRules();
  let set = workingDrawingSet(prop);
  assert.equal(set.id, workingSetId(prop));
  assert.equal(set.selectionPriceLabel, '$673.27');
  assert.match(sheetText(set.sheets[0]), /Two-board rail \+ Panel alternative/);
  assert.match(sheetText(set.sheets[0]), /\$459\.16/); // two selected assemblies in the same physical room
  assert.match(sheetText(set.sheets[0]), /\$214\.11/);
  assert.equal(set.issueWarnings.length, 0);
  for (const page of set.sheets) {
    const problems = [];
    sheetSvg(prop, set, page, new Map(), { data, index: set.sheets.indexOf(page), count: set.sheets.length, problem: m => problems.push(m) });
    assert.deepEqual(problems, [], page.number);
  }

  const candidate = structuredClone(data);
  candidate.projects.find(p => p.id === panel.id).selected = false;
  candidate.projects.find(p => p.id === b.id).selected = false;
  candidate.projects.find(p => p.id === other.id).selected = false;
  set = workingDrawingSet(candidate.properties[0], null, candidate);
  assert.equal(ws.data, data);
  assert.equal(set.selectionPriceLabel, '$152.64');
  assert.doesNotMatch(set.sheets.map(sheetText).join('\n'), /Panel alternative|Front hall/);
  assert.match(set.sheets.map(sheetText).join('\n'), /Install ra-a/);
  assert.equal(workingDrawingSet(prop).selectionPriceLabel, '$673.27');
  const ids = new Set(set.sheets.flatMap(s => s.viewports.map(v => v.id)));
  for (const v of set.sheets.flatMap(s => s.viewports)) if (v.targetViewportId) assert.ok(ids.has(v.targetViewportId));
  const index = set.sheets.filter(s => s.number.startsWith('G-002')).map(sheetText).join('\n');
  for (const s of set.sheets) assert.ok(index.includes(s.number), s.number);
});

test('an incomplete selection identifies the actual omitted product and suppresses payments; an empty selection can never be issued', () => {
  const { prop, data, rail } = example();
  ws.data = data;
  rail.unpricedRequiredProducts = ['sku-spec'];
  data.products.push({ id: 'sku-spec', name: 'Unpriced grooved liner' });
  prop.briefPhotoId = 'client-ref';
  prop.programBrief = 'Client prefers a two-piece rail with a narrow cap.';
  prop.briefPhotoCrop = [.05, .125, .9, .5];
  prop.photos = [{ id: prop.briefPhotoId, kind: 'photo', mime: 'image/png', name: 'Client photo', w: 1200, h: 1600 }];
  const archived = { id: workingSetId(prop), revisions: [{ n: 1, date: '2026-05-01', note: 'Previous issue' }],
    paper: 'arch-c', titleBlock: { drawnBy: 'Studio' } };
  const set = workingDrawingSet(prop, archived);
  assert.deepEqual(set.revisions, archived.revisions);
  assert.equal(set.paper, 'arch-c');
  assert.equal(set.titleBlock.drawnBy, 'Studio');
  assert.equal(set.selectionPriceLabel, '$673.27 · priced subtotal');
  assert.match(set.issueWarnings.join(' '), /Unpriced grooved liner/);
  const cover = sheetText(set.sheets[0]);
  assert.match(cover, /Subtotal of priced work/);
  assert.doesNotMatch(cover, /PAYMENTS/);
  assert.match(cover, /two-piece rail/);
  const photo = set.sheets[0].viewports.find(v => v.kind === 'image' && v.photoId === prop.briefPhotoId);
  assert.equal(photo.title, 'Client reference photograph');
  assert.deepEqual(photo.crop, prop.briefPhotoCrop);
  assert.ok(Math.abs(photo.w / photo.h - 1.35) < .00001);
  assert.ok(photo.h >= 3.8);
  for (const p of data.projects) p.selected = false;
  const empty = workingDrawingSet(prop, archived);
  assert.equal(empty.sheets.length, 1);
  assert.match(sheetText(empty.sheets[0]), /No projects selected/);
  assert.equal(empty.selectionPriceLabel, '');
  assert.ok(empty.issueWarnings.length);
});

test('each room heading and repeated heading stays on the page with its task rows', () => {
  const { data, prop, b, other, panel } = example();
  panel.selected = other.selected = false;
  const seed = b.items[0];
  b.items = Array.from({ length: 80 }, (_, i) => ({ ...seed, id: 'line-' + i, name: 'Scheduled installation ' + i }));
  ws.data = data;
  const pages = workingDrawingSet(prop).sheets.filter(s => s.number.startsWith('G-101'));
  assert.ok(pages.length >= 3);
  assert.ok(pages.some(s => sheetText(s).includes('Front hall · Two-board rail (continued)')));
  for (const page of pages) {
    const words = page.viewports.filter(v => v.kind === 'text');
    words.forEach((v, i) => {
      if (v.text !== 'SCOPE ITEM') return;
      assert.match(words[i - 1].text, /(?:Dining room|Front hall) · Two-board rail/);
      assert.match(words[i + 6].text, /(?:Install ra-a|Scheduled installation )/);
    });
    assert.ok(!/ · Two-board rail(?: \(continued\))?$/.test(words.at(-1).text), page.number);
  }
});
