import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineFrame, normalizeSet, numberViewports, planCallouts } from '../js/doc-sets.js';
import { workingModelSheets } from '../js/working-model-sheets.js';

const wall = (id, ax, ay, bx, by) => ({ id, level: 'main', ax, ay, bx, by, thickness: 0.1, height: 2.5 });
const prop = {
  id: 'test-property', levels: [{ id: 'main', name: 'Ground floor', elevation: 1.4, height: 2.5 }],
  walls: [wall('top', 0, 0, 4, 0), wall('shared', 4, 0, 4, 3), wall('bottom', 4, 3, 0, 3), wall('outside', 0, 3, 0, 0),
    wall('top2', 4, 0, 8, 0), wall('right', 8, 0, 8, 3), wall('bottom2', 8, 3, 4, 3)],
  rooms: [
    { id: 'west', level: 'main', name: 'Study', pts: [[0, 0], [4, 0], [4, 3], [0, 3]] },
    { id: 'east', level: 'main', name: 'Library', pts: [[4, 0], [8, 0], [8, 3], [4, 3]] },
  ],
  openings: [], trims: [{ id: 'drawn-moulding', wallId: 'outside' }],
  docSets: [{ id: 'published', sheets: [{ number: 'A-209', viewports: [
    { kind: 'section', wallId: 'shared', title: 'E08 Archived design', line: [3.5, 3, 3.5, 0], tags: { 'old-option': true } },
  ] }] }],
};

const chosen = (name, rooms) => ({ groups: [{ root: { name }, rooms, other: { items: [] } }] });
const selectedRoom = (roomId, lines) => ({ project: { roomId, scopeTakeoff: { lines } } });
const geometry = sheets => sheets.flatMap(s => s.viewports.filter(v => v.kind === 'section'));

test('room and option changes regenerate the locator, correct wall side, dimensions and option label', () => {
  const trim = workingModelSheets(prop, chosen('Slim rail', [selectedRoom('west', [
    { sourceSection: 'drawn-moulding', wall: 'W1' }, { wallId: 'shared', wall: 'W2' },
  ])]));
  const panels = workingModelSheets(prop, chosen('Panel boards', [selectedRoom('east', [{ wallId: 'shared', wall: 'W3' }])]));
  const roomText = sheets => sheets.flatMap(s => s.viewports.filter(v => v.kind === 'text').map(v => v.text)).join(' ');
  assert.match(roomText(trim), /Slim rail/);
  assert.doesNotMatch(roomText(trim), /Library|Panel boards|Archived design/);
  assert.match(roomText(panels), /Library/);
  assert.match(roomText(panels), /Panel boards/);
  assert.doesNotMatch(roomText(panels), /Study|Slim rail|Archived design/);
  const fromWest = geometry(trim).find(v => v.wallId === 'shared'), fromEast = geometry(panels)[0];
  assert.match(fromWest.title, /E08 · W2/);
  assert.ok(trim.some(s => s.number === 'A-209'));
  assert.match(fromEast.title, /W3/);
  assert.doesNotMatch(fromEast.title, /E08/);
  assert.ok(lineFrame(fromWest).nx > 0.99 && lineFrame(fromEast).nx < -0.99);
  assert.equal(fromWest.center[1], 2.65);
  assert.equal(geometry(trim).length, 2);
  assert.equal(geometry(panels).length, 1);
  for (const v of panels.flatMap(s => s.viewports).filter(v => v.tags)) assert.deepEqual(v.tags, {});
});

test('drawing ids and callouts survive native normalization, and an empty selection yields no room drawings', () => {
  const job = chosen('Woodwork', [selectedRoom('west', [{ wallId: 'shared' }]), selectedRoom('east', [{ wallId: 'shared' }])]);
  const input = structuredClone(prop);
  const initial = workingModelSheets(prop, job);
  assert.deepEqual(initial, workingModelSheets(prop, job));
  const set = normalizeSet({ sheets: initial });
  numberViewports(set);
  const ids = set.sheets.flatMap(s => s.viewports.map(v => v.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const sheet of set.sheets) for (const locator of sheet.viewports.filter(v => v.kind === 'plan')) {
    for (const link of planCallouts(set, locator)) {
      assert.equal(link.sheet.id, sheet.id);
      assert.equal(link.view.kind, 'section');
      assert.ok(link.label);
    }
  }
  assert.deepEqual(workingModelSheets(prop, null), []);
  assert.deepEqual(workingModelSheets(prop, chosen('Off-site work', [])), []);
  assert.deepEqual(prop, input);
});

test('a room locator links to its checked wall and rake details and only the current cut marks appear', () => {
  const source = structuredClone(prop);
  source.docSets[0].sheets.push({ number: 'A-501', title: 'Stair return', viewports: [
    { kind: 'section', title: 'Raked joint', x: 1, y: 1, w: 5, h: 3, line: [1, 1, 1, 2],
      depth: .4, scale: 24, center: [0, 2], tags: { 'old-option': true } },
    { kind: 'text', text: 'Older panel design' },
  ] });
  const job = chosen('Two board rail', [selectedRoom('west', [{ mark: 'R4', name: 'Raked cap', lengthIn: 42, detailSheet: 'A-501' },
    { mark: 'B5', wallId: 'shared' }])]);
  const sheets = workingModelSheets(source, job), locator = sheets.find(s => s.number === 'A-101');
  const rake = sheets.find(s => s.number === 'A-501');
  assert.match(rake.viewports.map(v => v.text || '').join(' '), /R4.*3'-6"/);
  assert.doesNotMatch(rake.viewports.map(v => v.text || '').join(' '), /Older panel design/);
  assert.deepEqual(rake.viewports.find(v => v.kind === 'section').tags, {});
  assert.deepEqual(locator.viewports.find(v => v.kind === 'plan').highlightRoomIds, ['west']);
  assert.ok(locator.viewports.some(v => v.text === 'A-501' && v.targetViewportId === rake.viewports[0].id));
  assert.ok(geometry(sheets).filter(v => v.wallId).every(v => v.limitToLine === true));
  const withoutRail = workingModelSheets(source, chosen('Panel boards', [selectedRoom('west', [{ wallId: 'shared' }])]));
  assert.ok(withoutRail.every(s => s.number !== 'A-501'));
});
