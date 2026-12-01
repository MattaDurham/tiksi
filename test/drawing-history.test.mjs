import test from 'node:test';
import assert from 'node:assert/strict';
import { beginDrawingEdit, canRestoreDrawing, restoreDrawing } from '../js/drawing-history.js';
import { newSet, newViewport, normalizeViewport } from '../js/doc-sets.js';

test('undo and redo a set deletion at its original position, then branch with a new edit', () => {
  const a = newSet('First'), b = newSet('Second'), prop = { docSets: [a, b] };
  const finish = beginDrawingEdit(prop, a.id, { setId: a.id });
  prop.docSets.shift();
  finish({ setId: b.id });
  assert.deepEqual(restoreDrawing(prop, 'undo'), { setId: a.id });
  assert.deepEqual(prop.docSets, [a, b]);
  assert.deepEqual(restoreDrawing(prop, 'redo'), { setId: b.id });
  restoreDrawing(prop, 'undo');
  const rename = beginDrawingEdit(prop, a.id, {});
  prop.docSets[0].name = 'Revised';
  rename({});
  assert.equal(canRestoreDrawing(prop, 'redo'), false);
});

test('undo preserves issued PDFs and edits to other sets, and refuses a conflicting edit', () => {
  const a = newSet('First'), b = newSet('Second'), prop = { docSets: [a, b] };
  const finish = beginDrawingEdit(prop, a.id, {});
  a.sheets[0].title = 'Layout';
  finish({});
  a.revisions.push({ n: 1, documentId: 'issued' });
  b.name = 'Other editor';
  a.sheets[0].title = 'Shared edit';
  assert.equal(restoreDrawing(prop, 'undo'), null);
  assert.equal(a.sheets[0].title, 'Shared edit');
  a.sheets[0].title = 'Layout';
  restoreDrawing(prop, 'undo');
  assert.equal(prop.docSets[0].sheets[0].title, 'Plan');
  assert.deepEqual(prop.docSets[0].revisions, [{ n: 1, documentId: 'issued' }]);
  assert.equal(prop.docSets[1], b);
});

test('invalid crop bounds are ignored on load and valid crops survive image and 3D view normalization', () => {
  for (const kind of ['image', 'view3d']) {
    const v = newViewport(kind, { x: 1, y: 1, w: 3, h: 3 });
    assert.equal(v.crop, undefined);
    for (const crop of [[-1, 0, 1, 1], [0.5, 0.1, 0.6, 0.3], [0, 0, 0, 1], [0, 0, NaN, 1]]) {
      assert.equal(normalizeViewport({ ...v, crop }).crop, undefined);
    }
    const crop = [0.5, 0.1, 0.5, 0.7];
    assert.deepEqual(normalizeViewport({ ...v, crop }).crop, crop);
  }
});
