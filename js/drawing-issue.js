// A drawing issue uses a private copy of everything its sheets can read. The revision history
// is captured separately from drawing inputs, so adding an issue does not change its own hash.
import { projectSlice, getFile } from './store.js';
import { paperOf, planCallouts, viewportProblems } from './doc-sets.js';
import { duplicateOpeningMarks } from './opening-schedule.js';
import { photoBytes } from './photos-store.js';
import { sha256 } from './sha256.js';
import { syncProgramTags } from './program-tags.js';
import { sheetSvg } from './sheet-compose.js';
import { workingDrawingSet, workingSetId, withProposalAppendix } from './working-drawing-set.js';
import { sameJson } from './workspace-merge.js';

// JSON objects can be re-ordered by a project-file writer. Arrays retain their printed order.
export function proposalSnapshotHash(snapshot) {
  const json = JSON.stringify(snapshot, (_, value) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]));
    }
    return value;
  });
  return sha256(new TextEncoder().encode(json).buffer);
}

// This action records an owner's confirmation against a particular saved file. It runs
// through the same optimistic save and final on-disk confirmation as a new drawing issue.
export async function recordSentProposal(property, documentId, date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) throw new Error('Enter the date the proposal was sent.');
  const source = p => ({
    pdf: p?.photos?.find(d => d.id === documentId && d.mime === 'application/pdf'),
    revision: p?.docSets?.flatMap(s => s.revisions).find(r => r.documentId === documentId),
    current: p?.proposalBaseline, history: p?.proposalSentHistory,
  });
  const identity = ({ pdf, revision, current, history }) => ({
    file: pdf && { id: pdf.id, name: pdf.name, documentLabel: pdf.documentLabel, mime: pdf.mime, file: pdf.file, original: pdf.original },
    revision, current, history,
  });
  const info = source(property), before = structuredClone(identity(info));
  if (!info.pdf) throw new Error('Open a saved proposal PDF.');
  const bytes = await photoBytes(documentId);
  if (!bytes) throw new Error('The saved PDF could not be read.');
  const pdfHash = await sha256(bytes);
  const { revision, current } = info;
  const history = Array.isArray(info.history) ? info.history : [];
  const known = [current, ...history].filter(r => r?.documentId === documentId);
  if ((revision?.pdfHash && revision.pdfHash !== pdfHash) || known.some(r => r.pdfHash && r.pdfHash !== pdfHash)) {
    throw new Error('The PDF differs from the recorded issue. Open the original proposal.');
  }
  if (revision?.proposalSnapshotHash && (!revision.proposalSnapshot ||
      await proposalSnapshotHash(revision.proposalSnapshot) !== revision.proposalSnapshotHash)) {
    throw new Error('The saved estimate differs from its issued revision.');
  }
  const previous = known.find(r => r.pdfHash === pdfHash);
  const record = { ...previous, kind: 'sent', label: previous?.label || info.pdf.documentLabel || info.pdf.name, date, documentId, pdfHash };
  // Retain any imported historical breakdown and its original source when switching documents.
  const records = history.filter(r => r && !(r.documentId === documentId && r.pdfHash === pdfHash));
  if (current?.kind === 'sent' && current.documentId !== documentId) {
    const index = records.findIndex(r => r.documentId === current.documentId && r.pdfHash === current.pdfHash);
    if (index < 0) records.push(current); else records[index] = current;
  }
  records.push(record);
  // An older delivery can be entered later. For same-day deliveries the explicit
  // "last sent" action establishes their order, with the most recently confirmed last.
  const latest = records.reduce((best, entry) => entry.kind === 'sent' && entry.date >= best.date ? entry : best, record);
  const prior = records.filter(entry => entry !== latest);
  const find = data => data.properties.find(p => p.id === property.id);
  return {
    verify(data) {
      if (!sameJson(before, identity(source(find(data))))) throw new Error('The proposal record changed. Reopen the saved PDF and check it again.');
    },
    attach(data) {
      const target = find(data);
      if (!target) throw new Error('The property is no longer available.');
      const saved = target.proposalBaseline, oldHistory = target.proposalSentHistory;
      target.proposalBaseline = structuredClone(latest);
      if (oldHistory || prior.length) target.proposalSentHistory = structuredClone(prior);
      return () => {
        if (saved) target.proposalBaseline = saved; else delete target.proposalBaseline;
        if (oldHistory) target.proposalSentHistory = oldHistory; else delete target.proposalSentHistory;
      };
    },
    present(data) {
      const target = find(data);
      return sameJson(target?.proposalBaseline, latest) && sameJson(target?.proposalSentHistory || [], prior);
    },
  };
}

export function drawingInputs(data, propertyId, setId) {
  const slice = projectSlice(propertyId, data);
  const current = slice?.properties[0];
  if (!current) return null;
  const saved = current.docSets?.find(s => s.id === setId);
  let set = saved;
  if (setId === workingSetId(current)) set = workingDrawingSet(current, saved, data);
  else if (saved?.includeProposalAppendix) set = withProposalAppendix(current, saved, data);
  if (!set) return null;
  const keys = ['id', 'name', 'address', 'wallHeight', 'walls', 'openings', 'openingMarks', 'rooms', 'fixtures', 'trims',
    'tagOf', 'tags', 'tagDefaults', 'tagUntaggedVisible', 'programTags', 'hidden', 'phaseOf', 'phaseShown'];
  const property = Object.fromEntries(keys.map(key => [key, current[key]]));
  property.levels = current.levels.map(({ plan, ...level }) => level);
  const views = set.sheets.flatMap(s => s.viewports);
  const model = views.some(v => ['section', 'elevation', 'view3d'].includes(v.kind) || v.kind === 'plan' && v.layers.model);
  property.scans = model ? (current.scans || []).filter(s => s.kind === 'mesh' && s.visible !== false) : [];

  const materials = new Set(['mat-trim', 'mat-ceiling']);
  for (const wall of property.walls) {
    for (const k of ['material', 'materialIn', 'materialPos', 'materialNeg', 'materialEndA', 'materialEndB']) materials.add(wall[k]);
    for (const paint of Array.isArray(wall.paint) ? wall.paint : []) materials.add(paint.material);
  }
  for (const record of [...property.rooms, ...(property.fixtures || []), ...(property.trims || [])]) {
    for (const k of ['material', 'ceilingMaterial', 'bodyMaterial']) materials.add(record[k]);
  }
  for (const o of property.openings) {
    materials.add(o.trimMaterial);
    materials.add(o.detail?.door?.leafMaterial ?? o.profile?.leafMaterial);
  }
  for (const scan of property.scans) for (const id of Object.values(scan.materialBindings || {})) materials.add(id);
  for (const mat of slice.materials) materials.add(mat.id);
  const records = data.materials.filter(m => materials.has(m.id));
  const photoIds = new Set(views.filter(v => v.kind === 'image').map(v => v.photoId));
  if (model) for (const m of records) if (m.pattern === 'photo' && m.photoId) photoIds.add(m.photoId);
  property.photos = current.photos.filter(p => photoIds.has(p.id)).map(p => ({
    id: p.id, name: p.name, mime: p.mime, file: p.file, original: p.original, pageCount: p.pageCount,
  }));
  const { units, inchPrecision, mmPrecision, installers } = data.settings;
  const schedules = { settings: { units, inchPrecision, mmPrecision, installers }, projects: slice.projects, products: slice.products, materials: records };
  return { property, set: { ...set, revisions: [] }, history: set.revisions, schedules, photoIds: [...photoIds] };
}

export async function captureDrawing(data, propertyId, setId) {
  const drawing = structuredClone(drawingInputs(data, propertyId, setId));
  if (!drawing) throw new Error('This drawing set is no longer in the project.');
  const { property, photoIds, schedules, history, set } = drawing;
  const baseline = structuredClone(drawing);
  syncProgramTags({ properties: [property], projects: schedules.projects });
  set.revisions = [...history];
  const bytes = new Map(), hashes = {}, meshes = new Map();
  for (const id of photoIds) {
    if (!id || !property.photos.some(p => p.id === id)) continue;
    const buffer = await photoBytes(id);
    if (!buffer) continue; // Missing placed originals are reported on their owning sheet.
    bytes.set(id, buffer);
    hashes[id] = await sha256(buffer);
  }
  for (const scan of property.scans) {
    const record = await getFile(scan.id);
    if (!record?.buffer) continue;
    meshes.set(scan.id, record.buffer);
    hashes[scan.id] = await sha256(record.buffer);
  }
  const materialLookup = id => schedules.materials.find(m => m.id === id);
  const { history: _, ...source } = baseline;
  const sourceHash = await sha256(new TextEncoder().encode(JSON.stringify([source, hashes])).buffer);
  return { ...drawing, baseline, bytes, sourceHash, context: { key: sourceHash, meshes,
    materials: { materialLookup, textureSource: { bytes, hashes } } } };
}

export function drawingProblems(drawing) {
  const { property, set, schedules } = drawing;
  const problems = [...(set.issueWarnings || [])];
  const warn = (s, v, message) => problems.push([s?.number, v?.title, message].filter(Boolean).join(' · '));
  if (!set.sheets.length) warn(null, null, 'Add a sheet before issuing the set.');
  for (const [mark, ids] of duplicateOpeningMarks(property)) warn(null, null, 'Opening mark ' + mark + ' is assigned more than once (' + ids.join(', ') + ').');
  const numbers = new Set(), ids = new Set(), paper = paperOf(set);
  const missingTexture = schedules.materials.find(m => m.pattern === 'photo' && drawing.photoIds.includes(m.photoId) && !drawing.bytes.has(m.photoId));
  for (const [index, sh] of set.sheets.entries()) {
    const key = sh.number.trim().toUpperCase();
    if (!key) warn(sh, null, 'Give the sheet a number.');
    else if (numbers.has(key)) warn(sh, null, 'Sheet number is used more than once.');
    numbers.add(key);
    for (const v of sh.viewports) {
      if (ids.has(v.id)) warn(sh, v, 'Drawing ID is used more than once.');
      ids.add(v.id);
      if (v.x < 0 || v.y < 0 || v.x + v.w > paper.w || v.y + v.h > paper.h) warn(sh, v, 'Move or resize the viewport to fit on its sheet.');
      const model = ['section', 'elevation', 'view3d'].includes(v.kind) || v.kind === 'plan' && v.layers.model;
      if (model) {
        for (const scan of property.scans) if (!drawing.context.meshes.has(scan.id)) warn(sh, v, 'Missing model ' + scan.name + '.');
        if (missingTexture) warn(sh, v, 'Missing photo for material ' + missingTexture.name + '.');
      }
      const warning = viewportProblems(property, v);
      if (warning) warn(sh, v, warning);
      if (v.kind === 'image') {
        const photo = property.photos.find(p => p.id === v.photoId);
        if (photo && !drawing.bytes.has(photo.id)) warn(sh, v, 'Original image or PDF is missing.');
        if (photo?.pageCount && v.page > photo.pageCount) warn(sh, v, 'That page is no longer in the source document.');
      }
      if (v.kind === 'section' && v.wallId && !property.walls.some(w => w.id === v.wallId)) warn(sh, v, 'Its source wall was deleted.');
      if (v.kind === 'schedule' && v.levelId && !property.levels.some(l => l.id === v.levelId)) warn(sh, v, 'Its schedule level was deleted.');
      if (v.kind === 'schedule' && v.source === 'items' && !schedules.projects.some(p => p.id === v.projectId)) warn(sh, v, 'Choose a scope project.');
      if (v.kind === 'plan') for (const target of planCallouts(set, v)) {
        if (target.view?.kind !== 'section' || !target.label) {
          warn(sh, v, 'Section callout needs a numbered drawing · ' + (target.view?.title || target.id));
        }
      }
    }
    sheetSvg(property, set, sh, new Map(), { data: schedules, index, count: set.sheets.length,
      problem: (message, v) => warn(sh, v, message) });
  }
  return [...new Set(problems)];
}
