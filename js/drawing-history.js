// Drawing edits belong to the open property. Store only the edited set and the editor selection.
import { sameJson } from './workspace-merge.js';

const books = new WeakMap();
function drawingHistory(prop) {
  if (!books.has(prop)) books.set(prop, { undo: [], redo: [] });
  return books.get(prop);
}

const findSet = (prop, id) => prop.docSets.find(s => s.id === id);
export function beginDrawingEdit(prop, id, selection) {
  const current = findSet(prop, id);
  const before = structuredClone(current);
  const index = prop.docSets.indexOf(current);
  return (nextSelection, group) => {
    const after = structuredClone(findSet(prop, id));
    if (sameJson(before, after)) return;
    const book = drawingHistory(prop), last = book.undo.at(-1), time = performance.now();
    if (group && last?.group === group && last.id === id && time - last.time < 350 && sameJson(last.after, before)) {
      Object.assign(last, { after, nextSelection, time });
    } else {
      book.undo.push({ id, before, after, selection, nextSelection, group, time, index: index < 0 ? prop.docSets.findIndex(s => s.id === id) : index });
      if (book.undo.length > 60) book.undo.shift();
    }
    book.redo.length = 0;
  };
}

export function canRestoreDrawing(prop, direction) {
  const entry = drawingHistory(prop)[direction].at(-1);
  if (!entry) return false;
  const current = findSet(prop, entry.id);
  const [base, target] = direction === 'undo' ? [entry.after, entry.before] : [entry.before, entry.after];
  // A PDF issued since a layout edit keeps its revision. Deleting the set itself also
  // requires its issue record to match. A newer layout from another device blocks restoration.
  return sameJson(base && target && current ? { ...current, revisions: base.revisions } : current, base);
}

export function restoreDrawing(prop, direction) {
  if (!canRestoreDrawing(prop, direction)) return null;
  const book = drawingHistory(prop), entry = book[direction].pop();
  book[direction === 'undo' ? 'redo' : 'undo'].push(entry);
  entry.group = null;
  const target = structuredClone(direction === 'undo' ? entry.before : entry.after);
  const index = prop.docSets.findIndex(s => s.id === entry.id);
  if (index < 0) prop.docSets.splice(Math.min(entry.index, prop.docSets.length), 0, target);
  else if (!target) prop.docSets.splice(index, 1);
  else { target.revisions = prop.docSets[index].revisions; prop.docSets[index] = target; }
  return direction === 'undo' ? entry.selection : entry.nextSelection;
}
