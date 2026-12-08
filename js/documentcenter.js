// DOCUMENTS: drawing sets laid out on sheets, like SketchUp's LayOut beside the model. A set has
// sheets; a sheet has viewports (plans cut at a height, sections, elevations, 3D views, photos or
// document pages, schedules and text) placed on paper at a drawing scale. Model views render from
// the current model whenever it changes, so the sheets stay live. Saved PDFs of a set become
// documents of the property, listed with the rest of its saved documents.

import {
  ws, touch, onChange, onSharedArriving, activeProperty, escapeHtml as esc, fmtLen, parseLen, isoToday, levelHeight, activeLevel,
  localDrawingBaseline, commitLocalDrawingIssue, deleteFile, deleteThumb,
} from './store.js';
import { icon } from './icons.js';
import { touchDevice } from './render-quality.js';
import { openedWords } from './open-words.js';
export { openedWords };
import { diskWorkspace } from './disk-workspace.js';
import {
  PAPERS, SCALES, STYLES, KINDS, SCHEDULE_SOURCES, ELEVATION_SIDES, paperOf, drawingArea, fitScale, nextScale, scaleLabel,
  newSet, newSheet, newViewport, nextSheetNumber, numberViewports, normalizeViewport, lineFrame, lineThrough, elevationLine,
  worldSpan, planCalloutIds, planCallouts, drawingTarget,
} from './doc-sets.js';
import { renderViewport, geometrySignature, tagSignature, modelBounds3d, releaseRenderer } from './sheet-render.js';
import { programForTag } from './program-tags.js';
import { programProjects } from './program.js';
import { tagShown, UNTAGGED_LABEL, OVERRIDE_UNTAGGED } from './tags.js';
import { beginDrawingEdit, canRestoreDrawing, restoreDrawing } from './drawing-history.js';
import { chooseCrop, cropPicture } from './drawing-crop.js';
import { sheetSvg } from './sheet-compose.js';
import { modelBounds } from './geometry.js';
import { planeOf } from './section-planes.js';
import { isPictureRef } from './picture-assets.js';
import { photoBytes } from './photos-store.js';
import { renderPdfPage, addDocumentFromFile, stageDocument } from './documents.js';
import { drawingInputs, captureDrawing, drawingProblems, proposalSnapshotHash, recordSentProposal } from './drawing-issue.js';
import { resolveProposalBaseline } from './proposal-changes.js';
import { workingDrawingSet, workingSetId, withProposalAppendix } from './working-drawing-set.js';
import { drawingPdf } from './drawing-pdf.js';
import { duplicateOpeningMarks, openingMarkWasIssued, replaceDuplicateOpeningMark, openingSchedule } from './opening-schedule.js';
import { sameJson } from './workspace-merge.js';
import { sha256 } from './sha256.js';
import { working } from './work-in-progress.js';
import { safeUrl } from './material-identity.js';
import { lastCameraView } from './viewer3d.js';

const PT = 72;
const EXPORT_DPI = 150; // raster viewports; the sheet and its annotation stay vector
let exporting = false;

let el = null, prop = null, workingSet = null, appendixPreview = null;
let setId = '', sheetId = '', selectedId = '', adjustId = '';
let viewing = null;               // { kind: 'doc', id, page } | null: a saved document open in the middle
let zoom = 0;                     // px per point; 0 = fit
let offChange = null;
let images = new Map();           // vpId -> { href, key, error }
const cache = new Map();          // render key -> { href } (screen renders)
let queue = Promise.resolve(), queued = new Set();
let redrawTimer = null, status = '';

const findSet = id => (workingSet?.id === id ? workingSet : prop?.docSets?.find(s => s.id === id)) || null;
const curSet = () => findSet(setId);
function visibleSet() {
  const authored = curSet();
  if (!authored?.includeProposalAppendix) return authored;
  if (appendixPreview?.source !== authored) {
    appendixPreview = { source: authored, set: withProposalAppendix(prop, authored, ws.data) };
  }
  return appendixPreview.set;
}
const showingWorking = () => !!workingSet && !viewing && setId === workingSet.id;
const setChoices = () => workingSet ? [workingSet, ...prop.docSets.filter(s => s.id !== workingSet.id)] : prop.docSets;
const drawingDate = set => set === workingSet ? isoToday() : set.revisions.at(-1)?.date || isoToday();
const needsImage = v => !['text', 'schedule', 'fabrication'].includes(v.kind) && (v.kind !== 'plan' || v.layers.model);
const curSheet = () => curSet()?.sheets.find(s => s.id === sheetId) || visibleSet()?.sheets.find(s => s.id === sheetId) || null;
const viewingGeneratedSheet = () => showingWorking() || !!curSheet()?.proposalAppendix;
const curDoc = () => viewing && (prop.photos || []).find(d => d.id === viewing.id);
let thumbObserver, thumbCache = new Map(), thumbQueue = Promise.resolve();
const curVp = () => curSheet()?.viewports.find(v => v.id === selectedId) || null;
const allVps = () => (curSet()?.sheets || []).flatMap(s => s.viewports);

let cancelDrag = null, zoomTimer = null;
onSharedArriving(ids => { if (prop && ids.has(prop.id)) cancelDrag?.(); });
const selection = () => ({ setId, sheetId, selectedId });
function beginEdit(id = setId) {
  const owner = prop, record = beginDrawingEdit(owner, id, selection());
  return group => {
    if (owner !== activeProperty()) return;
    record(selection(), group);
    appendixPreview = null;
    touch();
  };
}
function updateHistoryButtons() {
  for (const button of el?.querySelectorAll('[data-drawing-history]') || []) {
    button.disabled = exporting || !canRestoreDrawing(prop, button.dataset.drawingHistory);
  }
}
function restoreEdit(direction) {
  if (viewingGeneratedSheet() || viewing || exporting || cancelDrag) return;
  const at = restoreDrawing(prop, direction);
  if (!at) return;
  appendixPreview = null;
  setId = at.setId; sheetId = at.sheetId; selectedId = at.selectedId; adjustId = '';
  if (!curSet()) setId = setChoices()[0]?.id || '';
  if (!curSheet()) sheetId = curSet()?.sheets[0]?.id || '';
  if (!curVp()) selectedId = '';
  touch(); render();
}
function refreshWorkingSet() {
  appendixPreview = null;
  const id = workingSetId(prop);
  const saved = prop.docSets.find(s => s.id === id);
  workingSet = saved || programProjects(prop, ws.data).length
    ? workingDrawingSet(prop, saved, ws.data) : null;
}
function openWorking(keepStatus = false) {
  if (!workingSet) return;
  setId = workingSet.id; sheetId = workingSet.sheets[0]?.id || '';
  viewing = null; selectedId = ''; adjustId = ''; zoom = 0;
  if (!keepStatus) status = '';
}
export function mount(root) {
  el = root;
  const previousProperty = prop?.id;
  prop = activeProperty();
  if (!prop) { el.innerHTML = '<div class="empty-state"><b>No property</b>Create or open a property first.</div>'; return; }
  prop.docSets = prop.docSets || [];
  refreshWorkingSet();
  if (workingSet) openWorking(previousProperty === prop.id);
  else if (previousProperty !== prop.id) { setId = ''; sheetId = ''; viewing = null; zoom = 0; status = ''; }
  if (!curSet()) { setId = prop.docSets[0]?.id || ''; sheetId = ''; selectedId = ''; }
  if (!curSheet()) sheetId = curSet()?.sheets[0]?.id || '';
  const query = new URLSearchParams(location.hash.split('?')[1] || '');
  const requested = query.get('file');
  const original = requested || prop.clientIssue?.documentId;
  const pdf = original && prop.photos?.find(p => p.id === original && p.mime === 'application/pdf');
  if (pdf) {
    const page = requested ? Number(query.get('page')) : 1;
    viewing = { kind: 'doc', id: original, page: Number.isInteger(page) && page >= 1 && page <= pdf.pageCount ? page : 1 };
    selectedId = ''; adjustId = '';
  }
  render();
  offChange = onChange(() => {
    if (!el) return;
    clearTimeout(redrawTimer);
    updateHistoryButtons();
    redrawTimer = setTimeout(() => {
      if (!el) return;
      thumbCache = new Map();
      const previous = workingSet;
      const wasGenerated = !viewing && viewingGeneratedSheet();
      refreshWorkingSet();
      if (!previous && workingSet && !curSet() && !viewing) openWorking();
      if (!curSheet()) sheetId = curSet()?.sheets[0]?.id || '';
      if (!viewing && (wasGenerated || viewingGeneratedSheet())) { renderInspector(); renderToolbar(); }
      drawSheet(); renderLists();
    }, 120);
  });
  window.addEventListener('keydown', onKey);
}

export function unmount() {
  cancelDrag?.();
  clearTimeout(zoomTimer);
  if (offChange) offChange();
  offChange = null;
  window.removeEventListener('keydown', onKey);
  clearTimeout(redrawTimer);
  thumbObserver?.disconnect(); thumbCache = new Map();
  el = null; adjustId = '';
  releaseRenderer();
  cache.clear(); images = new Map();
}

export function sharedChange() {
  const next = activeProperty();
  if (!el || !next || next.id !== prop?.id) return false;
  prop = next;
  clearTimeout(redrawTimer);
  thumbCache = new Map();
  refreshWorkingSet();
  if (!curSet()) setId = setChoices()[0]?.id || '';
  if (!curSheet()) sheetId = curSet()?.sheets[0]?.id || '';
  if (viewing && !curDoc()) viewing = null;
  if (!curVp()) { selectedId = ''; adjustId = ''; }
  render();
  return true;
}

// ---------- layout ----------

function render() {
  el.innerHTML = `<div class="dc-layout">
    <aside class="dc-side">
      <div class="dc-picker-head">
        <div class="dc-h"><span class="kicker">DRAWING SETS</span><button class="btn small" data-new-set>${icon('plus', { size: 11 })}NEW SET</button></div>
        <button class="dc-row dc-choice dc-trigger" popovertarget="dc-picker" data-picker title="Choose a drawing set or saved file"></button>
        <div id="dc-picker" class="dc-picker" popover aria-label="Drawing sets and files">
          <div class="dc-subh">DRAWING SETS</div><div data-sets></div>
          <div class="dc-h"><span class="dc-subh">SAVED FILES</span><label class="btn small" title="Add a PDF or image">ADD FILE<input type="file" accept="application/pdf,image/*" data-add-doc></label></div>
          <div data-saved></div>
        </div>
      </div>
      <div class="dc-side-scroll"><section data-sheets-box><div class="dc-h"><span class="kicker">SHEETS</span><button class="btn small" data-new-sheet>${icon('plus', { size: 11 })}ADD SHEET</button></div><nav data-sheets aria-label="Sheet navigation"></nav></section></div>
    </aside>
    <main class="dc-main">
      <div class="dc-toolbar" data-toolbar></div>
      <div class="dc-stage" data-stage tabindex="0" role="region" aria-label="Drawing viewer" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"></div>
      <div class="dc-status" data-status role="status"></div>
    </main>
    <aside class="dc-inspector" data-inspector></aside>
  </div>`;
  el.querySelector('[data-new-set]').onclick = () => {
    const s = newSet(prop.name ? prop.name + ' drawings' : 'Drawing set');
    const finish = beginEdit(s.id);
    prop.docSets.push(s); setId = s.id; sheetId = s.sheets[0].id; selectedId = ''; viewing = null;
    finish(); render();
  };
  el.querySelector('[data-new-sheet]').onclick = () => addSheet();
  el.querySelector('[data-add-doc]').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try { const d = await addDocumentFromFile(prop, f); selectedId = ''; adjustId = ''; viewing = { kind: 'doc', id: d.id, page: 1 }; render(); }
    catch (err) { setStatus('Could not add ' + f.name + ': ' + err.message); }
  };
  const picker = el.querySelector('#dc-picker');
  picker.addEventListener('beforetoggle', e => {
    if (e.newState !== 'open') return;
    const rect = el.querySelector('[data-picker]').getBoundingClientRect();
    picker.style.left = Math.max(8, Math.min(rect.left, innerWidth - Math.min(420, innerWidth - 16) - 8)) + 'px';
    picker.style.top = (rect.bottom + 4) + 'px';
  });
  bindPageScroll(el.querySelector('[data-stage]'));
  picker.addEventListener('keydown', e => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    const choices = [...picker.querySelectorAll('button, input')];
    const from = choices.indexOf(document.activeElement);
    e.preventDefault();
    choices[(from + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length]?.focus();
  });
  renderLists();
  renderToolbar();
  if (viewing) renderViewer(); else drawSheet(true);
  renderInspector();
}

// Render only visible thumbnails. A closed picker and the rest of a long PDF do no rendering work.
function observeThumbs() {
  thumbObserver?.disconnect();
  thumbObserver = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      thumbObserver.unobserve(target);
      const cache = thumbCache;
      thumbQueue = thumbQueue.then(async () => {
        if (exporting || !target.isConnected || cache !== thumbCache) return;
        const { thumbSheet, thumbSet, thumbDoc, thumbPage } = target.dataset;
        const key = JSON.stringify([thumbSet, thumbSheet, thumbDoc, thumbPage]);
        let href = cache.get(key);
        if (!href) {
          if (thumbDoc) {
            const doc = prop.photos.find(d => d.id === thumbDoc);
            if (doc?.mime === 'application/pdf') {
              const page = await renderPdfPage(thumbDoc, Number(thumbPage), 160);
              href = page.canvas.toDataURL('image/jpeg', 0.8);
            } else href = await imageHref({ kind: 'image', photoId: thumbDoc }, 160, 160);
          } else {
            const set = thumbSet === setId ? visibleSet() : findSet(thumbSet);
            const sheet = set?.sheets.find(s => s.id === thumbSheet);
            if (!sheet) return;
            const pics = new Map(), paper = paperOf(set), scale = 160 / Math.max(paper.w, paper.h);
            for (const v of sheet.viewports) {
              if (!needsImage(v)) continue;
              if (exporting || !target.isConnected || cache !== thumbCache) return;
              pics.set(v.id, { href: await imageHref(v, Math.max(1, Math.round(v.w * scale)), Math.max(1, Math.round(v.h * scale))) });
            }
            const svg = sheetSvg(prop, set, sheet, pics, { index: set.sheets.indexOf(sheet), count: set.sheets.length,
              date: sheet.proposalAppendix ? isoToday() : drawingDate(set), working: set === workingSet || sheet.proposalAppendix });
            href = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
          }
          cache.set(key, href);
          if (cache.size > 150) cache.delete(cache.keys().next().value);
        }
        if (target.isConnected) target.src = href;
      }).catch(() => { target.title = 'Preview unavailable'; });
    }
  });
  el.querySelectorAll('[data-thumb-sheet], [data-thumb-doc]').forEach(img => thumbObserver.observe(img));
}

function sheetThumb(set, sh) {
  return sh ? `<img class="dc-thumb" alt="" data-thumb-set="${esc(set.id)}" data-thumb-sheet="${esc(sh.id)}">` : '';
}
function docThumb(d, page = 1) {
  if (d.thumb && !isPictureRef(d.thumb) && (d.mime !== 'application/pdf' || page === (d.page || 1))) return `<img class="dc-thumb" alt="" src="${esc(d.thumb)}">`;
  return `<img class="dc-thumb" alt="" data-thumb-doc="${esc(d.id)}" data-thumb-page="${page}">`;
}
function choice(thumb, name, meta = '') {
  return `${thumb}<span class="dc-choice-text"><b>${esc(name)}</b>${meta ? `<small>${esc(meta)}</small>` : ''}</span>`;
}
const fileLabel = d => d.documentLabel || d.name;
const fileDate = (d, rev) => d.documentDate || rev?.date || String(d.createdAt || '').slice(0, 10);
function renderLists() {
  if (!el) return;
  const sets = setChoices(), set = curSet(), doc = curDoc();
  const docs = (prop.photos || []).filter(d => d.kind === 'document').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const setChoice = s => {
    const latest = s.revisions.at(-1);
    const meta = s === workingSet ? ['Current estimate', s.selectionPriceLabel]
      : ['Saved layout', s.sheets.length + (s.includeProposalAppendix ? ' authored' : '') + (s.sheets.length === 1 ? ' sheet' : ' sheets'), latest && 'rev ' + latest.n, latest?.date];
    return choice(sheetThumb(s, s.sheets[0]), s.name, meta.filter(Boolean).join(' · '));
  };
  const revisions = new Map(sets.flatMap(s => s.revisions.map(r => [r.documentId, r])));
  const fileMeta = d => [d.mime === 'application/pdf' ? 'Saved PDF' : 'Saved file', fileDate(d, revisions.get(d.id))].filter(Boolean).join(' · ');
  el.querySelector('[data-picker]').innerHTML = (doc ? choice(docThumb(doc), fileLabel(doc), fileMeta(doc)) : set ? setChoice(set) : choice('', 'Choose a set or file')) + '<span aria-hidden="true">▾</span>';
  el.querySelector('[data-sets]').innerHTML = sets.map(s => `<button class="dc-row dc-choice ${s === set && !viewing ? 'active' : ''}" data-set="${esc(s.id)}">${setChoice(s)}</button>`).join('') || '<p class="dc-empty">No drawing sets yet.</p>';
  el.querySelector('[data-saved]').innerHTML = docs.map(d => `<button class="dc-row dc-choice ${doc === d ? 'active' : ''}" data-doc="${esc(d.id)}">${choice(docThumb(d), fileLabel(d), fileMeta(d) + (d.pageCount > 1 ? ' · ' + d.pageCount + ' pages' : ''))}</button>`).join('') || '<p class="dc-empty">No saved files yet.</p>';
  el.querySelectorAll('[data-set], [data-doc]').forEach(b => b.onclick = () => {
    if (b.dataset.set) {
      setId = b.dataset.set; sheetId = curSet().sheets[0]?.id || ''; viewing = null;
    } else viewing = { kind: 'doc', id: b.dataset.doc, page: 1 };
    selectedId = ''; adjustId = ''; zoom = 0; status = ''; render(); el.querySelector('[data-picker]').focus();
  });
  el.querySelector('[data-sheets-box]').hidden = !set && !doc;
  el.querySelector('[data-new-sheet]').hidden = !!doc || showingWorking();
  const sheets = el.querySelector('[data-sheets]');
  if (doc) {
    const revision = revisions.get(doc.id);
    sheets.innerHTML = Array.from({ length: doc.pageCount || 1 }, (_, i) => {
      const number = revision?.sheets?.[i]?.number;
      return `<div class="dc-sheet-row"><button class="dc-row dc-choice" data-index="${i}">${choice(docThumb(doc, i + 1), number || 'Page ' + (i + 1), number ? 'Page ' + (i + 1) : '')}</button></div>`;
    }).join('');
  } else if (set) {
    sheets.innerHTML = visibleSet().sheets.map((sh, i) => `<div class="dc-sheet-row">
        <button class="dc-row dc-choice" data-index="${i}" data-sheet="${esc(sh.id)}">${choice(sheetThumb(set, sh), sh.number, sh.title + ' · ' + sh.viewports.length + (sh.viewports.length === 1 ? ' view' : ' views'))}</button>
        ${showingWorking() || sh.proposalAppendix ? '' : `<span class="dc-row-tools">
          <button class="icon-btn" data-sheet-up="${i}" title="Move up" ${i ? '' : 'disabled'}>▲</button>
          <button class="icon-btn" data-sheet-down="${i}" title="Move down" ${i < set.sheets.length - 1 ? '' : 'disabled'}>▼</button>
        </span>`}</div>`).join('') || '<p class="dc-empty">No sheets.</p>';
    const move = (i, d) => { const finish = beginEdit(); const a = set.sheets; [a[i], a[i + d]] = [a[i + d], a[i]]; numberViewports(set); finish(); renderLists(); drawSheet(); };
    sheets.querySelectorAll('[data-sheet-up]').forEach(b => b.onclick = () => move(+b.dataset.sheetUp, -1));
    sheets.querySelectorAll('[data-sheet-down]').forEach(b => b.onclick = () => move(+b.dataset.sheetDown, 1));
  }
  sheets.querySelectorAll('[data-index]').forEach(b => b.onclick = () => showPage(+b.dataset.index));
  markPage();
  observeThumbs();
}

function pageIndex() {
  return viewing ? viewing.page - 1 : visibleSet()?.sheets.findIndex(s => s.id === sheetId) ?? -1;
}
function markPage() {
  const current = pageIndex();
  for (const b of el.querySelectorAll('[data-index]')) {
    const active = +b.dataset.index === current;
    b.setAttribute('aria-current', active ? 'page' : 'false');
    b.parentElement.classList.toggle('active', active);
  }
}
function showPage(index) {
  const count = viewing ? curDoc()?.pageCount || 1 : visibleSet()?.sheets.length || 0;
  if (index < 0 || index >= count) return;
  selectedId = ''; adjustId = '';
  if (viewing) { viewing.page = index + 1; viewing.detailId = ''; renderViewer(); }
  else { sheetId = visibleSet().sheets[index].id; drawSheet(true); renderToolbar(); }
  const stage = el.querySelector('[data-stage]');
  stage.scrollTop = 0;
  markPage(); renderInspector();
  const side = el.querySelector('.dc-side-scroll');
  const row = side.querySelector('[aria-current="page"]').getBoundingClientRect(), list = side.getBoundingClientRect();
  if (row.top < list.top) side.scrollTop += row.top - list.top;
  else if (row.bottom > list.bottom) side.scrollTop += row.bottom - list.bottom;
}

// Ordinary scroll pans an enlarged page. One gesture past its edge turns one page.
function bindPageScroll(stage) {
  const atEdge = direction => direction > 0
    ? stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 1 : stage.scrollTop <= 1;
  let lastWheel = -Infinity, turned = false, travel = 0;
  stage.addEventListener('wheel', e => {
    if (cancelDrag) { e.preventDefault(); return; }
    if (e.shiftKey && !e.ctrlKey && !viewing && curSheet() && !e.defaultPrevented) {
      e.preventDefault();
      const delta = (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1);
      zoomSheet(Math.exp(-Math.max(-300, Math.min(300, delta)) * 0.002), e.clientX, e.clientY);
      return;
    }
    if (adjustId || e.defaultPrevented || e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    const now = performance.now(), direction = Math.sign(e.deltaY);
    if (now - lastWheel > 180 || (travel && Math.sign(travel) !== direction)) { turned = false; travel = 0; }
    lastWheel = now;
    if (turned) { e.preventDefault(); return; }
    if (!atEdge(direction)) { travel = 0; return; }
    e.preventDefault();
    travel += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1);
    if (Math.abs(travel) >= 32) { turned = true; showPage(pageIndex() + direction); }
  }, { passive: false });
  let start;
  stage.addEventListener('touchstart', e => {
    const t = e.touches[0];
    start = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, bottom: atEdge(1), top: atEdge(-1) } : null;
  }, { passive: true });
  stage.addEventListener('touchend', e => {
    if (!start || e.touches.length) return;
    const t = e.changedTouches[0], dy = start.y - t.clientY;
    if (Math.abs(dy) > 48 && Math.abs(dy) > Math.abs(start.x - t.clientX) && (dy > 0 ? start.bottom : start.top)) showPage(pageIndex() + Math.sign(dy));
    start = null;
  }, { passive: true });
}

function renderToolbar() {
  const bar = el.querySelector('[data-toolbar]');
  const set = curSet();
  const backToWorking = workingSet && !showingWorking()
    ? '<button class="btn small" data-current-drawings>OPEN CURRENT DRAWINGS</button>' : '';
  const bindCurrent = () => bar.querySelector('[data-current-drawings]')?.addEventListener('click', () => { openWorking(); render(); });
  if (viewing) {
    const authored = !workingSet || set !== workingSet;
    bar.innerHTML = `${backToWorking}${authored ? '<button class="btn small" data-back>◀ BACK TO SHEETS</button>' : ''}<span class="dc-sp"></span>
      ${authored ? `<button class="btn small" data-place ${curSheet() && !curSheet().proposalAppendix ? '' : 'disabled title="Open an editable sheet first"'}>PLACE ON SHEET</button>` : ''}
      <button class="btn small" data-download-doc>DOWNLOAD</button>`;
    bar.querySelector('[data-back]')?.addEventListener('click', () => { viewing = null; render(); });
    bar.querySelector('[data-place]')?.addEventListener('click', () => { const id = viewing.id, page = viewing.page; viewing = null; addViewport('image', { photoId: id, page }); render(); });
    bindCurrent();
    bar.querySelector('[data-download-doc]').onclick = downloadDoc;
    return;
  }
  const historyButtons = touchDevice() ? '' : ['undo', 'redo'].map(dir =>
    `<button class="btn small" data-drawing-history="${dir}" title="${dir === 'undo' ? 'Undo (Cmd/Ctrl+Z)' : 'Redo (Cmd/Ctrl+Shift+Z or Ctrl+Y)'}">${icon(dir, { size: 12 })}${dir.toUpperCase()}</button>`).join('');
  const bindHistory = () => {
    bar.querySelectorAll('[data-drawing-history]').forEach(b => b.onclick = () => restoreEdit(b.dataset.drawingHistory));
    updateHistoryButtons();
  };
  if (!set) { bar.innerHTML = historyButtons + '<span class="dc-hint">Start a drawing set with NEW SET, or open a saved document.</span>'; bindHistory(); return; }
  // Laying out a sheet takes a mouse (drag, double-click, the wheel, keys): on a touch device the
  // sheets are for looking at, and PDFs are made on the Mac.
  if (touchDevice()) {
    bar.innerHTML = `${backToWorking}<span class="dc-hint" data-touch-viewer>${showingWorking() ? 'Working drawings follow the selection in Estimate.' : 'Arrange sheets and save PDFs on the Mac. Here you can look at the sheets and open saved documents.'}</span><span class="dc-sp"></span>
      <button class="btn small" data-zoom="-1" aria-label="Zoom out">−</button><button class="btn small" data-zoom="0">FIT</button><button class="btn small" data-zoom="1" aria-label="Zoom in">+</button>`;
    bindZoom(bar); bindCurrent();
    return;
  }
  const add = Object.entries({ plan: 'PLAN', section: 'SECTION', elevation: 'ELEVATION', view3d: '3D VIEW', image: 'PHOTO OR PAGE', schedule: 'SCHEDULE', text: 'TEXT' })
    .map(([k, l]) => `<button class="btn small" data-add="${k}" title="Add a ${esc(KINDS[k].toLowerCase())} to this sheet">${l}</button>`).join('');
  const tools = viewingGeneratedSheet() ? '<a class="btn small" href="#/estimate?program">CHANGE SELECTION IN ESTIMATE</a>'
    : backToWorking + historyButtons + '<span class="dc-add-label">ADD</span>' + add;
  bar.innerHTML = `${tools}<span class="dc-sp"></span>
    <button class="btn small" data-zoom="-1" title="Zoom out (Shift + scroll down)">−</button><button class="btn small" data-zoom="0" title="Fit the sheet">FIT</button><button class="btn small" data-zoom="1" title="Zoom in (Shift + scroll up)">+</button>
    ${viewingGeneratedSheet() ? '' : '<button class="btn small" data-refresh title="Render every view on this sheet again">REFRESH</button>'}
    <button class="btn small" data-pdf title="Download a draft without recording a revision">DOWNLOAD DRAFT PDF</button>
    <button class="btn small primary" data-save title="Save this set as a PDF in the property's documents, as the next revision">SAVE PDF TO PROJECT</button>`;
  bar.querySelectorAll('[data-add]').forEach(b => b.onclick = () => addViewport(b.dataset.add));
  bindHistory(); bindZoom(bar); bindCurrent();
  bar.querySelector('[data-refresh]')?.addEventListener('click', () => { cache.clear(); images = new Map(); drawSheet(true); });
  bar.querySelector('[data-pdf]').onclick = () => working(exportPdf(false));
  bar.querySelector('[data-save]').onclick = () => working(exportPdf(true));
  if (exporting) bar.querySelectorAll('button').forEach(b => b.disabled = true);
}

function setStatus(t) { status = t; const s = el?.querySelector('[data-status]'); if (s) s.textContent = t; }

// ---------- sets, sheets and viewports ----------

function addSheet() {
  const set = curSet();
  if (!set || set === workingSet) return;
  const finish = beginEdit();
  const sh = newSheet(nextSheetNumber(set.sheets), 'Sheet ' + (set.sheets.length + 1));
  set.sheets.push(sh); sheetId = sh.id; selectedId = ''; viewing = null;
  finish(); render();
}

// Plan bounds of what is drawn: the traced plan, or the models when nothing is traced.
async function planBox() {
  const traced = (prop.walls || []).length || (prop.rooms || []).length;
  if (traced) return modelBounds(prop);
  const b = await modelBounds3d(prop);
  if (!isFinite(b.min.x)) return { minX: -5, minY: -5, maxX: 5, maxY: 5 };
  return { minX: b.min.x, minY: b.min.z, maxX: b.max.x, maxY: b.max.z };
}

// A free spot for a new viewport: half the drawing area, stepping down and across.
function freeBox(kind) {
  const set = curSet(), area = drawingArea(set);
  const n = curSheet().viewports.length;
  const w = kind === 'text' ? 3 : kind === 'schedule' ? Math.min(6, area.w - 0.6) : Math.min(area.w / 2 - 0.4, 7);
  const h = kind === 'text' ? 2 : kind === 'schedule' ? 2.5 : Math.min(area.h / 2 - 0.6, 4.5);
  const col = n % 2, row = Math.floor(n / 2) % 2;
  return { x: area.x + 0.3 + col * (area.w / 2), y: area.y + 0.3 + row * (area.h / 2), w, h };
}

async function addViewport(kind, extra = {}) {
  const sheet = curSheet();
  if (!sheet || viewingGeneratedSheet()) return;
  const box = freeBox(kind);
  const b = ['plan', 'section', 'elevation', 'view3d'].includes(kind) ? await planBox() : null;
  if (curSheet() !== sheet || viewing || !el) return;
  const finish = beginEdit();
  const lvl = activeLevel(prop) || prop.levels[0];
  let v;
  if (kind === 'plan') {
    const scale = fitScale(b.maxX - b.minX + 1.5, b.maxY - b.minY + 1.5, box.w, box.h);
    v = newViewport('plan', box, { title: (lvl?.name || 'Floor') + ' plan', levelId: lvl?.id || '', cut: 1.2, center: [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2], scale });
  } else if (kind === 'section' || kind === 'elevation') {
    const line = kind === 'section' ? lineThrough(b, 'x') : elevationLine(b, 'bottom');
    const top = Math.max(...prop.levels.map(l => l.elevation + levelHeight(prop, l.id)));
    const low = Math.min(...prop.levels.map(l => l.elevation));
    const L = Math.hypot(line[2] - line[0], line[3] - line[1]);
    const scale = fitScale(L, top - low + 1, box.w, box.h);
    const n = allVps().filter(x => x.kind === kind).length + 1;
    v = newViewport(kind, box, { title: kind === 'section' ? 'Section ' + n : 'Elevation, ' + ELEVATION_SIDES.bottom.toLowerCase(), line, center: [0, (top + low) / 2], scale, side: 'bottom' });
  } else if (kind === 'view3d') {
    const from = lastCameraView(prop.id);
    let camera;
    if (from) camera = { position: from.position, target: from.target, fov: from.fov };
    else {
      const cx = (b.minX + b.maxX) / 2, cz = (b.minY + b.maxY) / 2, r = Math.max(b.maxX - b.minX, b.maxY - b.minY, 3);
      camera = { position: [cx + r * 0.9, r * 0.8, cz + r * 1.1], target: [cx, 1, cz], fov: 45 };
    }
    v = newViewport('view3d', box, { title: '3D view', camera, style: 'shaded-lines' });
  } else if (kind === 'image') {
    const first = (prop.photos || []).find(p => p.kind === 'document') || (prop.photos || [])[0];
    const id = extra.photoId || first?.id || '';
    const ph = (prop.photos || []).find(p => p.id === id);
    v = newViewport('image', box, { title: ph ? ph.name.replace(/\.[a-z0-9]+$/i, '') : 'Photo', photoId: id, page: extra.page || 1, ...extra });
  } else if (kind === 'schedule') {
    v = newViewport('schedule', box, { title: SCHEDULE_SOURCES.openings, source: 'openings' });
  } else {
    v = newViewport('text', box, { title: 'Notes', text: 'GENERAL NOTES\n1. Field-verify every dimension before ordering or cutting.\n2. ' });
  }
  if (v.kind === 'plan') v.callouts = planCalloutIds(curSet(), v);
  if (v.kind === 'section') for (const sh of curSet().sheets) for (const plan of sh.viewports) {
    if (plan.kind === 'plan') plan.callouts = [...planCalloutIds(curSet(), plan), v.id];
  }
  sheet.viewports.push(v);
  numberViewports(curSet());
  selectedId = v.id; adjustId = '';
  finish(); drawSheet(); renderInspector(); renderLists();
}

// ---------- the sheet on screen ----------

function bindZoom(bar) {
  bar.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => {
    const direction = Number(b.dataset.zoom);
    zoomSheet(direction === 0 ? 0 : direction > 0 ? 1.25 : 0.8);
  });
}

function zoomSheet(factor, clientX, clientY) {
  const stage = el.querySelector('[data-stage]'), sheet = stage.querySelector('.dc-paper');
  if (!sheet || cancelDrag) return;
  const old = sheet.getBoundingClientRect(), frame = stage.getBoundingClientRect();
  const x = clientX ?? frame.left + stage.clientWidth / 2;
  const y = clientY ?? frame.top + stage.clientHeight / 2;
  zoom = factor ? Math.min(8, Math.max(0.1, (zoom || fitZoom()) * factor)) : 0;
  const p = paperOf(curSet()), scale = zoom || fitZoom();
  sheet.style.width = Math.round(p.w * PT * scale) + 'px';
  sheet.style.height = Math.round(p.h * PT * scale) + 'px';
  const next = sheet.getBoundingClientRect();
  stage.scrollLeft += next.left + (x - old.left) * next.width / old.width - x;
  stage.scrollTop += next.top + (y - old.top) * next.height / old.height - y;
  clearTimeout(zoomTimer);
  zoomTimer = setTimeout(drawSheet, 100);
}
function fitZoom() {
  const stage = el.querySelector('[data-stage]');
  const p = paperOf(curSet());
  return Math.max(0.2, Math.min((stage.clientWidth - 48) / (p.w * PT), (stage.clientHeight - 48) / (p.h * PT)));
}

// Model renders this sheet needs, in screen pixels, keyed by what they depend on. `geo` is the
// model's fingerprint (geometryKey), worked out once per redraw rather than once per view.
function geometryKey() { const geo = geometrySignature(prop); return geo.length + ':' + hash(geo); }
function renderKey(v, px, py, geo = geometryKey()) {
  const base = { kind: v.kind, w: v.w, h: v.h, style: v.style, px, py, crop: v.crop };
  if (v.kind === 'image') return JSON.stringify({ ...base, photoId: v.photoId, page: v.page });
  const params = v.kind === 'plan' ? { levelId: v.levelId, cut: v.cut, center: v.center, scale: v.scale, model: v.layers.model }
    : v.kind === 'view3d' ? { camera: v.camera, cut: v.cut, cutawayScope: v.cutawayScope } : { line: v.line, flip: v.flip, center: v.center, scale: v.scale,
      clip: v.clip, depth: v.depth, limitToLine: v.limitToLine };
  const tags = tagSignature(prop, v);
  return geo + ':' + hash(tags) + JSON.stringify({ ...base, ...params });
}
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

function drawSheet(refit) {
  if (!el || viewing) return;
  const stage = el.querySelector('[data-stage]');
  const set = visibleSet(), sheet = curSheet();
  if (!set || !sheet) { stage.innerHTML = `<div class="dc-blank">${set ? 'Add a sheet to this set.' : 'No drawing set open.'}</div>`; return; }
  const z = zoom || fitZoom();
  const p = paperOf(set);
  const dpr = window.devicePixelRatio || 1;
  let geo;
  for (const v of sheet.viewports) {
    if (!needsImage(v)) continue;
    const density = Math.min(PT * z * dpr, 2400 / Math.max(v.w, v.h));
    const px = Math.max(1, Math.round(v.w * density)), py = Math.max(1, Math.round(v.h * density));
    const key = renderKey(v, px, py, geo ??= geometryKey());
    const hit = cache.get(key);
    if (hit) images.set(v.id, { ...hit, key });
    else {
      if (images.get(v.id)?.key !== key) images.delete(v.id);
      enqueue(v, key, px, py);
    }
  }
  const svg = sheetSvg(prop, set, sheet, images, { screen: true, zoom: z, selectedId, adjustId, index: set.sheets.indexOf(sheet), count: set.sheets.length,
    date: sheet.proposalAppendix ? isoToday() : drawingDate(set), working: viewingGeneratedSheet() });
  const keepScroll = stage.querySelector('.dc-paper') ? [stage.scrollLeft, stage.scrollTop] : null;
  stage.innerHTML = `<div class="dc-paper" style="width:${Math.round(p.w * PT * z)}px;height:${Math.round(p.h * PT * z)}px">${svg}</div>`;
  const svgEl = stage.querySelector('svg');
  svgEl.setAttribute('width', '100%'); svgEl.setAttribute('height', '100%');
  if (keepScroll && !refit) { stage.scrollLeft = keepScroll[0]; stage.scrollTop = keepScroll[1]; }
  bindSheet(svgEl);
  setStatus(status);
}

function enqueue(v, key, px, py) {
  if (queued.has(key)) return;
  queued.add(key);
  const id = v.id;
  queue = queue.then(async () => {
    if (!el) return;
    const cur = allVps().find(x => x.id === id);
    if (!cur || renderKey(cur, px, py) !== key) return;   // changed or gone since it was queued
    try {
      const href = await imageHref(cur, px, py);
      cache.set(key, { href });
      while (cache.size > 80) cache.delete(cache.keys().next().value);
      if (el) { images.set(id, { href, key }); scheduleRedraw(); }
    } catch (e) {
      console.error('drawing view failed', e);
      images.set(id, { href: '', key, error: 'This view could not be rendered: ' + (e.message || e) });
      scheduleRedraw();
    }
  }).finally(() => queued.delete(key));
}

let redrawRaf = 0;
function scheduleRedraw() { if (!redrawRaf) redrawRaf = requestAnimationFrame(() => { redrawRaf = 0; drawSheet(); }); }

// A data URL for one viewport's picture at px x py: a model render, a photo, or a document page.
async function imageHref(v, px, py, type = 'image/png', drawing) {
  const source = drawing?.property || prop;
  if (v.kind === 'image') {
    const ph = (source.photos || []).find(p => p.id === v.photoId);
    if (!ph) return '';
    const buf = drawing ? drawing.bytes.get(ph.id) : await photoBytes(ph.id);
    if (!buf) {
      if (!v.crop || !ph.thumb) return ph.thumb || '';
      const image = new Image();
      image.src = ph.thumb;
      await image.decode();
      return cropPicture(image, v.crop, px, py);
    }
    if (ph.mime === 'application/pdf') {
      const id = drawing ? ph.id + ':' + drawing.context.materials.textureSource.hashes[ph.id] : ph.id;
      const longPx = Math.max(px, py);
      const resolution = v.crop ? Math.min(4096, longPx / Math.min(v.crop[2], v.crop[3])) : longPx;
      const r = await renderPdfPage(id, v.page, resolution, buf);
      if (drawing && v.page !== r.page) throw new Error('That page is no longer in the source document.');
      return v.crop ? cropPicture(r.canvas, v.crop, px, py) : r.canvas.toDataURL('image/jpeg', 0.9);
    }
    const bmp = await createImageBitmap(new Blob([buf], { type: ph.mime || 'image/jpeg' }), { imageOrientation: 'from-image' });
    try {
      return cropPicture(bmp, v.crop, px, py);
    } finally { if (bmp.close) bmp.close(); }
  }
  const boost = v.crop ? Math.min(1 / Math.min(v.crop[2], v.crop[3]), 4096 / Math.max(px, py)) : 1;
  const canvas = await renderViewport(source, v, px * boost, py * boost, drawing?.context);
  if (v.crop && canvas) return cropPicture(canvas, v.crop, px, py, type);
  return canvas ? canvas.toDataURL(type, 0.92) : '';
}

// ---------- pointer: select, move, resize, adjust ----------

function bindSheet(svg) {
  const follow = e => {
    const marker = e.target.closest('[data-callout]');
    const hit = viewingGeneratedSheet() && e.target.closest('[data-vp]');
    if ((!marker && !hit) || (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ')) return;
    const target = drawingTarget(visibleSet(), marker?.dataset.callout || hit?.dataset.vp);
    if (!target?.sheet) return;
    e.preventDefault();
    if (sheetId === target.sheet.id && viewingGeneratedSheet()) {
      selectedId = target.view.id; adjustId = '';
      const keyboard = e.type === 'keydown';
      drawSheet(); renderInspector();
      if (keyboard) el.querySelector('[data-showing-detail]')?.focus();
    } else {
      sheetId = target.sheet.id; selectedId = target.view.id; adjustId = '';
      render();
    }
  };
  svg.addEventListener('click', follow);
  svg.addEventListener('keydown', follow);
  // On a touch device the sheet is a viewer (renderToolbar): nothing on it moves under a finger.
  if (touchDevice() || viewingGeneratedSheet()) return;
  // The sheet is redrawn while dragging (selecting a view redraws it too), so always measure
  // against the drawing that is on screen now.
  const toPaper = e => {
    const live = el?.querySelector('.dc-paper svg') || svg;
    const m = live.getScreenCTM().inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x / PT, p.y / PT];
  };
  const snap = x => Math.round(x * 8) / 8;
  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0 || cancelDrag || e.target.closest('[data-callout]')) return;
    el.querySelector('[data-stage]').focus({ preventScroll: true });
    const handle = e.target.closest('[data-handle]');
    const hit = e.target.closest('[data-vp]');
    if (!hit && !handle) {
      if (selectedId || adjustId) { selectedId = ''; adjustId = ''; drawSheet(); renderInspector(); }
      return;
    }
    const id = (handle || hit).dataset.handle || (handle || hit).dataset.vp;
    const v = curSheet().viewports.find(x => x.id === id);
    if (!v) return;
    if (selectedId !== id) { selectedId = id; adjustId = ''; drawSheet(); renderInspector(); }
    let finish;
    const start = toPaper(e), orig = { x: v.x, y: v.y, w: v.w, h: v.h, center: v.center && [...v.center], camera: v.camera && JSON.parse(JSON.stringify(v.camera)) };
    const mode = handle ? 'resize' : adjustId === id ? 'adjust' : 'move';
    let moved = false;
    e.preventDefault();
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      const [x, y] = toPaper(ev);
      const dx = x - start[0], dy = y - start[1];
      if (!moved && Math.hypot(dx, dy) < 0.03) return;
      if (!moved) finish = beginEdit();
      moved = true;
      if (mode === 'move') { v.x = snap(orig.x + dx); v.y = snap(orig.y + dy); }
      else if (mode === 'resize') {
        const edge = handle.dataset.edge, size = value => Math.min(48, Math.max(0.5, snap(value)));
        if (edge.includes('e')) v.w = size(orig.w + dx);
        if (edge.includes('s')) v.h = size(orig.h + dy);
        if (edge.includes('w')) { v.w = size(orig.w - dx); v.x = orig.x + orig.w - v.w; }
        if (edge.includes('n')) { v.h = size(orig.h - dy); v.y = orig.y + orig.h - v.h; }
      }
      else adjustDrag(v, orig, dx, dy, ev.shiftKey);
      // Moving or resizing only places the drawing on screen until the drag ends; a view being
      // adjusted shows new content, so it is redrawn, at most once a frame.
      if (mode === 'adjust') scheduleRedraw(); else placeDragged(v);
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      cancelDrag = null;
    };
    const cancel = ev => {
      if (ev?.pointerId != null && ev.pointerId !== e.pointerId) return;
      cleanup();
      if (!moved) return;
      for (const [k, value] of Object.entries(orig)) if (value !== undefined) v[k] = value;
      drawSheet(); renderInspector();
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      cleanup();
      if (moved) { finish(); drawSheet(); renderInspector(); }
    };
    cancelDrag = cancel;
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
  svg.addEventListener('dblclick', e => {
    const hit = e.target.closest('[data-vp]');
    if (!hit) return;
    const v = curSheet().viewports.find(x => x.id === hit.dataset.vp);
    if (!v || !['plan', 'section', 'elevation', 'view3d'].includes(v.kind)) return;
    selectedId = v.id; adjustId = adjustId === v.id ? '' : v.id;
    setStatus(adjustId ? (v.kind === 'view3d' ? 'Adjusting the camera: drag to orbit, Shift-drag to pan, scroll to move in. Esc or double-click to finish.' : 'Adjusting the view: drag to pan, scroll to change the scale. Esc or double-click to finish.') : '');
    drawSheet(); renderInspector();
  });
  svg.addEventListener('wheel', e => {
    const v = curVp();
    if (!v || adjustId !== v.id || e.shiftKey || e.ctrlKey || !e.deltaY || cancelDrag) return;
    const finish = beginEdit();
    e.preventDefault();
    if (v.kind === 'view3d') {
      const c = v.camera, f = e.deltaY > 0 ? 1.12 : 1 / 1.12;
      c.position = c.target.map((t, i) => t + (c.position[i] - t) * f);
    } else v.scale = nextScale(v.scale, e.deltaY > 0 ? 1 : -1);
    drawSheet(); finish('wheel-' + v.id); renderInspector();
  }, { passive: false });
}

// A view being moved or resized, shown where it now is without rebuilding the sheet: its group
// and the selection frame over it are translated and, for a resize, stretched from the size they
// were drawn at (a finished render can redraw the sheet mid-drag).
function placeDragged(v) {
  const live = el?.querySelector('.dc-paper svg');
  if (!live) return;
  const place = (node, drawn) => {
    const w = parseFloat(drawn?.getAttribute('width')) || v.w * PT, h = parseFloat(drawn?.getAttribute('height')) || v.h * PT;
    const stretch = Math.abs(w - v.w * PT) > 1e-6 || Math.abs(h - v.h * PT) > 1e-6;
    node.setAttribute('transform', `translate(${v.x * PT} ${v.y * PT})` + (stretch ? ` scale(${v.w * PT / w} ${v.h * PT / h})` : ''));
  };
  const group = [...live.querySelectorAll('[data-vp-group]')].find(g => g.dataset.vpGroup === v.id);
  if (group) place(group, group.querySelector('clipPath rect'));
  const hit = [...live.querySelectorAll('[data-vp]')].find(r => r.dataset.vp === v.id);
  if (hit && hit.parentNode !== group) place(hit.parentNode, hit);
}


// Dragging inside a viewport being adjusted: pan an orthographic view, orbit (or pan) a camera.
function adjustDrag(v, orig, dx, dy, shift) {
  if (v.kind === 'view3d') {
    const c = v.camera, o = orig.camera;
    const off = o.position.map((p, i) => p - o.target[i]);
    const r = Math.hypot(...off);
    if (shift) {
      // Pan in the view plane, a paper inch moving the camera about a tenth of its distance.
      const yaw = Math.atan2(off[0], off[2]);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const k = r * 0.25;
      const move = [-dx * k * rx, dy * k, -dx * k * rz];
      c.target = o.target.map((t, i) => t + move[i]);
      c.position = o.position.map((p, i) => p + move[i]);
      return;
    }
    let yaw = Math.atan2(off[0], off[2]) - dx * 0.9;
    let pitch = Math.asin(Math.max(-1, Math.min(1, off[1] / r))) + dy * 0.6;
    pitch = Math.max(-1.45, Math.min(1.45, pitch));
    c.position = [o.target[0] + r * Math.cos(pitch) * Math.sin(yaw), o.target[1] + r * Math.sin(pitch), o.target[2] + r * Math.cos(pitch) * Math.cos(yaw)];
    c.target = [...o.target];
    return;
  }
  const mPerIn = worldSpan(1, v.scale);
  if (v.kind === 'plan') { v.center = [orig.center[0] - dx * mPerIn, orig.center[1] - dy * mPerIn]; return; }
  // Section or elevation: screen right is the look direction crossed with up, (-n.y, n.x) in plan.
  const f = lineFrame(v);
  const rightAlongU = -f.ny * f.ux + f.nx * f.uy;
  v.center = [orig.center[0] - dx * mPerIn * rightAlongU, orig.center[1] + dy * mPerIn];
}

function onKey(e) {
  if (!el || e.defaultPrevented || e.altKey ||
      e.target.closest?.('input, textarea, select, [contenteditable], [role="dialog"], dialog') ||
      (e.target !== document.body && !el.contains(e.target) && !e.target.closest?.('[data-view="documents"], .doc-parts [data-part="drawings"]')) || el.querySelector('#dc-picker:popover-open')) return;
  if (!viewing && !touchDevice() && (e.ctrlKey || e.metaKey)) {
    const key = e.key.toLowerCase();
    if (key === 'z' || (e.ctrlKey && key === 'y')) {
      e.preventDefault();
      restoreEdit(e.shiftKey || key === 'y' ? 'redo' : 'undo');
    }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (cancelDrag) { if (e.key === 'Escape') { e.preventDefault(); cancelDrag(); } return; }
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (step && !adjustId) { e.preventDefault(); showPage(pageIndex() + step); return; }
  if (e.key === 'Escape' && adjustId) { adjustId = ''; setStatus(''); drawSheet(); renderInspector(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && curVp() && !adjustId && !viewingGeneratedSheet()) { e.preventDefault(); deleteViewport(); }
}

function deleteViewport() {
  const sheet = curSheet(), v = curVp();
  if (!v || !confirm('Remove "' + v.title + '" from this sheet?')) return;
  const finish = beginEdit();
  sheet.viewports = sheet.viewports.filter(x => x !== v);
  numberViewports(curSet());
  selectedId = ''; adjustId = '';
  finish(); drawSheet(); renderInspector(); renderLists();
}

// ---------- inspector ----------

const opt = (val, label, cur) => `<option value="${esc(String(val))}" ${String(val) === String(cur) ? 'selected' : ''}>${esc(label)}</option>`;
const field = (label, html, hint = '') => `<div class="field"><label>${esc(label)}${hint ? ` <span class="faint">${esc(hint)}</span>` : ''}</label>${html}</div>`;
const detailHtml = ({title, sheet, text}) => `<section aria-label="Drawing details">
  <h3 class="kicker" tabindex="-1" data-showing-detail>DRAWING DETAIL</h3>
  <p><b>${esc(title)}</b></p><p class="faint">${esc(sheet)}</p>
  ${text ? text.split('\n').map(line => `<p class="dc-notes">${esc(line)}</p>`).join('') : ''}
</section>`;
const revisionList = set => set.revisions.length ? `<ul class="dc-revs">${set.revisions.slice().reverse().map(r => `<li><b>${r.n}</b> ${esc(r.date)} ${esc(r.note)} ${(prop.photos || []).some(p => p.id === r.documentId) ? `<button class="link-btn" data-open-rev="${esc(r.documentId)}">open</button>` : '<span class="faint">(PDF removed)</span>'}</li>`).join('')}</ul>` : '<p class="faint">None yet. SAVE PDF TO PROJECT saves revision 1.</p>';
function bindRevisions(host) {
  host.querySelectorAll('[data-open-rev]').forEach(b => b.onclick = () => {
    selectedId = ''; adjustId = ''; viewing = { kind: 'doc', id: b.dataset.openRev, page: 1 }; render();
  });
}

function renderInspector() {
  const host = el?.querySelector('[data-inspector]');
  if (!host) return;
  const set = curSet(), sheet = curSheet(), v = curVp();
  if (viewing) { host.innerHTML = docInspector(); bindDocInspector(host); return; }
  if (v && viewingGeneratedSheet()) {
    const position = v.number && v.showTitle ? v.number + '/' + sheet.number : sheet.number;
    const scale = ['plan','section','elevation'].includes(v.kind) ? 'Scale ' + scaleLabel(v.scale) : '';
    host.innerHTML = detailHtml({title:v.title,sheet:[position,scale].filter(Boolean).join(' · '),text:v.text});
    return;
  }
  if (sheet?.proposalAppendix) {
    const snapshot = visibleSet().proposalSnapshot;
    host.innerHTML = `<h3 class="kicker">PROPOSAL APPENDIX</h3><p><b>${esc(sheet.number)} · ${esc(sheet.title)}</b></p>
      <p>${snapshot ? esc(snapshot.projects.map(p => p.name).join(' + ')) : 'No estimate scope selected'}</p>
      <p class="dc-notes">This page follows the selection in Estimate and is included with the authored drawing sheets when you save or download the PDF.</p>
      <a class="btn small" href="#/documents?job&amp;doc=changes">OPEN CHANGE LOG</a>`;
    return;
  }
  if (showingWorking()) {
    const basis = resolveProposalBaseline(prop);
    const openBasis = basis?.documentId && prop.photos.some(p => p.id === basis.documentId);
    host.innerHTML = `<h3 class="kicker">CURRENT ESTIMATE SELECTION</h3><p><b>${esc(set.selectionLabel)}</b></p>
      ${set.selectionPriceLabel ? `<p class="dc-current-price">${esc(set.selectionPriceLabel)}</p>` : ''}
      <p class="dc-notes">These sheets update when the selected projects, rooms, products or quantities change.</p>
      <nav class="dc-checks" aria-label="Current selection">
        <a class="btn small" href="#/estimate?program">OPEN ESTIMATE</a>
        <a class="btn small" href="#/documents?job&amp;doc=summary">PROJECT SUMMARY</a>
        <a class="btn small" href="#/documents?job&amp;doc=shopping">SHOPPING LIST</a>
        <a class="btn small" href="#/documents?job&amp;doc=cuts">CUT LIST BY STOCK PIECE</a>
      </nav>
      <h3 class="kicker">PROPOSAL CHANGE LOG</h3>
      ${basis ? `<p>${basis.kind === 'sent' ? 'Last proposal sent' : 'Previous saved issue'} · ${esc(basis.date)}<br>${esc(basis.label)}</p>
        ${openBasis ? `<button class="link-btn" data-open-rev="${esc(basis.documentId)}">Open comparison PDF</button>` : ''}` : '<p class="faint">The first saved proposal starts the comparison history.</p>'}
      <a class="btn small" href="#/documents?job&amp;doc=changes">OPEN CHANGE LOG</a>
      <h3 class="kicker">SAVED ISSUES</h3>${revisionList(set)}`;
    bindRevisions(host); return;
  }
  if (!set) { host.innerHTML = `<div class="dc-insp-empty"><b>Documents</b><p>A drawing set is a stack of sheets. Each sheet holds views of the model at a drawing scale (plans, sections, elevations and 3D views), plus photos, document pages, schedules and notes.</p><p>The views stay live: change the model and they redraw. SAVE PDF TO PROJECT keeps a dated copy as the next revision.</p></div>`; return; }
  if (v) { host.innerHTML = vpInspector(v); bindVpInspector(host, v); return; }
  const duplicates = duplicateOpeningMarks(prop);
  const location = duplicates.length ? new Map(openingSchedule(prop).map(r => [r.id, r.sides.map(s => s.name).join(' / ')])) : new Map();
  const markRepairs = duplicates.flatMap(([mark, ids]) => ids.map(id =>
    `<div class="dc-mark-fix"><span>${esc(mark + ' · ' + (location.get(id) || 'Removed opening') + ' · ' + id)}</span>
      ${openingMarkWasIssued(prop, id, mark) ? '<span class="faint">Issued mark</span>' : `<button type="button" class="btn small" data-replace-mark="${esc(id)}">ASSIGN NEW MARK</button>`}</div>`)).join('');
  const latest = set.revisions.at(-1);
  const appendix = set.includeProposalAppendix && visibleSet().sheets.find(sh => sh.proposalAppendix);
  host.innerHTML = `${workingSet ? `<h3 class="kicker">SAVED DRAWING LAYOUT</h3><p class="dc-notes">This layout keeps its authored scope and price notes.${latest ? ' Last issued ' + esc(latest.date) + ' as revision ' + latest.n + '.' : ''}</p>` : ''}
    ${appendix ? `<p class="dc-notes">The current Estimate selection is included in the proposal appendix, starting on ${esc(appendix.number)}.</p>` : ''}<h3 class="kicker">SHEET</h3>
    ${field('Number', `<input type="text" data-sheet-f="number" value="${esc(sheet ? sheet.number : '')}">`)}
    ${field('Title', `<input type="text" data-sheet-f="title" value="${esc(sheet ? sheet.title : '')}">`)}
    ${sheet ? `<button class="btn small" data-del-sheet ${set.sheets.length > 1 ? '' : 'disabled title="A set keeps at least one sheet"'}>DELETE SHEET</button>` : ''}
    <h3 class="kicker" style="margin-top:18px">DRAWING SET</h3>
    ${field('Name', `<input type="text" data-set-f="name" value="${esc(set.name)}">`)}
    <div class="field-row">${field('Paper', `<select data-set-f="paper">${PAPERS.map(p => opt(p.id, p.label, set.paper)).join('')}</select>`)}
    ${field('Orientation', `<select data-set-f="orientation">${opt('landscape', 'Landscape', set.orientation)}${opt('portrait', 'Portrait', set.orientation)}</select>`)}</div>
    ${field('Client', `<input type="text" data-tb="client" value="${esc(set.titleBlock.client)}">`)}
    ${field('Drawn by', `<input type="text" data-tb="drawnBy" value="${esc(set.titleBlock.drawnBy)}">`)}
    ${field('Title block notes', `<textarea data-tb="notes" rows="3">${esc(set.titleBlock.notes)}</textarea>`)}
    ${markRepairs ? `<h3 class="kicker">DUPLICATE OPENING MARKS</h3>${markRepairs}` : ''}
    ${field('Next issue note', `<input type="text" maxlength="300" data-issue-note value="${esc(set.issueNote || '')}" placeholder="Issued">`)}
    <h3 class="kicker" style="margin-top:18px">REVISIONS</h3>
    ${revisionList(set)}
    <button class="btn small" data-del-set style="margin-top:14px">DELETE SET</button>`;
  host.querySelectorAll('[data-sheet-f]').forEach(i => i.onchange = () => { const finish = beginEdit(); sheet[i.dataset.sheetF] = i.value.trim() || sheet[i.dataset.sheetF]; finish(); renderLists(); drawSheet(); });
  host.querySelectorAll('[data-set-f]').forEach(i => i.onchange = () => { const finish = beginEdit(); set[i.dataset.setF] = i.value; finish(); renderLists(); zoom = 0; drawSheet(true); });
  host.querySelectorAll('[data-tb]').forEach(i => i.onchange = () => { const finish = beginEdit(); set.titleBlock[i.dataset.tb] = i.value; finish(); drawSheet(); });
  host.querySelectorAll('[data-replace-mark]').forEach(b => b.onclick = () => {
    const mark = replaceDuplicateOpeningMark(prop, b.dataset.replaceMark);
    if (mark) { touch(); renderInspector(); drawSheet(); setStatus('Assigned opening mark ' + mark + '.'); }
  });
  host.querySelector('[data-issue-note]').onchange = e => { const finish = beginEdit(); set.issueNote = e.target.value.trim(); finish(); };
  bindRevisions(host);
  host.querySelector('[data-del-sheet]')?.addEventListener('click', () => {
    if (!confirm('Delete sheet ' + sheet.number + ' and its views?')) return;
    const finish = beginEdit();
    set.sheets = set.sheets.filter(s => s !== sheet); numberViewports(set);
    sheetId = set.sheets[0]?.id || ''; finish(); render();
  });
  host.querySelector('[data-del-set]').onclick = () => {
    if (!confirm('Delete the drawing set "' + set.name + '"? Its saved PDFs will still be available in the drawing set dropdown.')) return;
    const finish = beginEdit();
    prop.docSets = prop.docSets.filter(s => s !== set); setId = setChoices()[0]?.id || ''; sheetId = curSet()?.sheets[0]?.id || '';
    finish(); render();
  };
}

function vpInspector(v) {
  const levels = prop.levels || [];
  const scaleSel = `<select data-f="scale">${SCALES.map(s => opt(s.ratio, s.label, v.scale)).join('')}${SCALES.some(s => s.ratio === v.scale) ? '' : opt(v.scale, scaleLabel(v.scale), v.scale)}</select>`;
  const styleSel = `<select data-f="style">${STYLES.map(s => opt(s.id, s.label, v.style)).join('')}</select>`;
  let kind = '';
  if (v.kind === 'plan') {
    const selected = planCallouts(curSet(), v);
    const available = allVps().filter(o => o.kind === 'section').map(o => ({ id: o.id, ...drawingTarget(curSet(), o.id) }));
    const targets = [...available, ...selected.filter(t => !t.view)];
    const callouts = targets.map(t => `<label><input type="checkbox" data-target="${esc(t.id)}" ${selected.some(x => x.id === t.id) ? 'checked' : ''}> ${esc(t.view ? (t.label ? t.label + ' · ' : 'Unnumbered · ') + t.view.title : 'Missing section · ' + t.id)}</label>`).join('');
    kind = `${field('Level', `<select data-f="levelId">${levels.map(l => opt(l.id, l.name, v.levelId || levels[0]?.id)).join('')}</select>`)}
      <div class="field-row">${field('Cut height', `<input type="text" data-len="cut" value="${esc(fmtLen(v.cut))}">`, 'above the floor')}${field('Scale', scaleSel)}</div>
      ${field('Model style', styleSel)}
      <div class="dc-checks"><label><input type="checkbox" data-layer="model" ${v.layers.model ? 'checked' : ''}> Model</label>
      <label><input type="checkbox" data-layer="dims" ${v.layers.dims ? 'checked' : ''}> Wall dimensions</label>
      <label><input type="checkbox" data-layer="rooms" ${v.layers.rooms ? 'checked' : ''}> Room names and areas</label>
      <label><input type="checkbox" data-layer="numbers" ${v.layers.numbers ? 'checked' : ''}> Door and window numbers</label></div>
      ${callouts ? `<h3 class="kicker">SECTION CALLOUTS</h3><div class="dc-checks">${callouts}</div>` : ''}
      <button class="btn small" data-fit>FIT TO PLAN</button>`;
  } else if (v.kind === 'section' || v.kind === 'elevation') {
    const walls = (prop.walls || []);
    kind = `<div class="field-row">${field('Scale', scaleSel)}${field('Style', styleSel)}</div>
      ${v.kind === 'elevation' ? field('Side', `<select data-side>${Object.entries(ELEVATION_SIDES).map(([k, l]) => opt(k, l, v.side || '')).join('')}</select>`)
        : field('Cut line', `<select data-preset><option value="">Choose a line…</option>${opt('x', 'Across the plan, left to right', '')}${opt('y', 'Across the plan, top to bottom', '')}${walls.length ? `<optgroup label="Interior elevation of a wall">${walls.map((w, i) => opt('wall:' + w.id, 'Wall ' + (i + 1) + ' (' + fmtLen(Math.hypot(w.bx - w.ax, w.by - w.ay)) + ')', '')).join('')}</optgroup>` : ''}</select>`)}
      <button class="btn small" data-flip>LOOK THE OTHER WAY</button>
      ${v.kind === 'section' ? field('Show beyond the cut', `<input type="text" data-len="depth" value="${v.depth ? esc(fmtLen(v.depth)) : ''}" placeholder="everything">`, 'blank shows everything') : ''}
      <p class="faint dc-line">Line from (${fmtLen(v.line[0])}, ${fmtLen(v.line[1])}) to (${fmtLen(v.line[2])}, ${fmtLen(v.line[3])}) in plan. Plans in this set can reference this cut.</p>
      <button class="btn small" data-fit>FIT</button>`;
  } else if (v.kind === 'view3d') {
    const positions = prop.photoPositions || [];
    kind = `${field('Style', styleSel)}
      ${field('Lens', `<input type="range" min="15" max="90" step="1" data-fov value="${v.camera.fov}"> <span class="faint">${Math.round(v.camera.fov)}°</span>`)}
      <div class="dc-btn-grid">
        <button class="btn small" data-cam="last" ${lastCameraView(prop.id) ? '' : 'disabled title="Open MODEL, frame a view, then come back"'}>USE THE 3D VIEW'S CAMERA</button>
        ${['ne', 'nw', 'se', 'sw'].map(k => `<button class="btn small" data-cam="${k}">FROM ${k.toUpperCase()} CORNER</button>`).join('')}
      </div>
      ${(prop.savedViews || []).length ? field('Saved view', `<select data-saved-view><option value="">Choose…</option>${prop.savedViews.map(sv => opt(sv.id, sv.name, '')).join('')}</select>`, 'its camera and tags') : ''}
      ${positions.length ? field('Photo position', `<select data-pos><option value="">Choose…</option>${positions.filter(p => p.view).map(p => opt(p.id, '#' + p.number + ' ' + (p.name || ''), '')).join('')}</select>`) : ''}
      <p class="faint">Double-click the view on the sheet to orbit it with the mouse.</p>`;
  } else if (v.kind === 'image') {
    const items = (prop.photos || []);
    const ph = items.find(p => p.id === v.photoId);
    kind = `${field('Photo or document', `<select data-f="photoId">${items.map(p => opt(p.id, (p.kind === 'document' ? 'Document: ' : 'Photo: ') + p.name, v.photoId)).join('')}</select>`)}
      ${ph && ph.pageCount > 1 ? field('Page', `<input type="number" min="1" max="${ph.pageCount}" data-num="page" value="${v.page}">`, 'of ' + ph.pageCount) : ''}`;
  } else if (v.kind === 'schedule') {
    const projects = ws.data.projects.filter(p => p.propertyId === prop.id);
    kind = `${field('List', `<select data-f="source">${Object.entries(SCHEDULE_SOURCES).map(([k, l]) => opt(k, l, v.source)).join('')}</select>`)}
      ${v.source === 'items' ? field('Project', `<select data-f="projectId"><option value="">Choose…</option>${projects.map(p => opt(p.id, (p.parentId ? '· ' : '') + p.name, v.projectId)).join('')}</select>`) : ''}
      ${v.source === 'openings' || v.source === 'rooms' ? field('Level', `<select data-f="levelId">${opt('', 'All levels', v.levelId)}${levels.map(l => opt(l.id, l.name, v.levelId)).join('')}</select>`) : ''}`;
  } else if (v.kind === 'text') {
    kind = `${field('Text', `<textarea data-f="text" rows="9">${esc(v.text)}</textarea>`)}
      ${field('Size', `<input type="number" min="5" max="72" step="0.5" data-num="fontSize" value="${v.fontSize}">`, 'points')}`;
  }
  return `<h3 class="kicker">${esc(KINDS[v.kind].toUpperCase())}${v.number ? ' ' + v.number : ''}</h3>
    ${adjustId === v.id ? '<p class="dc-adjusting">Adjusting on the sheet. Esc to finish.</p>' : ''}
    ${field('Title', `<input type="text" data-f="title" value="${esc(v.title)}">`)}
    <label class="dc-check"><input type="checkbox" data-bool="showTitle" ${v.showTitle ? 'checked' : ''}> Drawing label under the view</label>
    ${kind}
    ${['image', 'view3d'].includes(v.kind) ? '<button class="btn small" data-crop>CROP IMAGE</button>' : ''}
    ${v.tags ? vpTagsHtml(v) : ''}
    <h3 class="kicker" style="margin-top:16px">ON THE SHEET <span class="faint">inches</span></h3>
    <div class="field-row4">${['x', 'y', 'w', 'h'].map(k => field(k.toUpperCase(), `<input type="number" step="0.125" data-num="${k}" value="${v[k]}">`)).join('')}</div>
    ${curSet().sheets.length > 1 ? field('Move to sheet', `<select data-move-view><option value="">Choose…</option>${curSet().sheets.filter(s => s !== curSheet()).map(s => opt(s.id, s.number + ' · ' + s.title, '')).join('')}</select>`) : ''}
    <div class="dc-btn-row"><button class="btn small" data-dup>DUPLICATE</button><button class="btn small" data-del>REMOVE</button></div>`;
}

// This view's tags, as in a LayOut scene: each follows the model (MODEL's TAGS) unless set here.
function vpTagsHtml(v) {
  const rows = [...(prop.tags || []).filter(t => !programForTag(prop, t.id)).map(t => [t.id, t.name, tagShown(prop, t.id)]), [OVERRIDE_UNTAGGED, UNTAGGED_LABEL, prop.tagUntaggedVisible !== false]];
  const cur = id => typeof v.tags[id] === 'boolean' ? (v.tags[id] ? 'show' : 'hide') : '';
  return `<h3 class="kicker" style="margin-top:16px">TAGS <span class="faint">this view</span></h3>
    <div class="dc-tags">${rows.map(([id, name, shown]) => `<label class="dc-tag-row"><span title="${esc(name)}">${esc(name)}</span><select data-vtag="${esc(id)}">${opt('', 'As the model (' + (shown ? 'shown' : 'hidden') + ')', cur(id))}${opt('show', 'Shown', cur(id))}${opt('hide', 'Hidden', cur(id))}</select></label>`).join('')}</div>
    ${Object.keys(v.tags).length ? '<button class="btn small" data-vtag-reset>FOLLOW THE MODEL FOR EVERY TAG</button>' : ''}`;
}

function bindVpInspector(host, v) {
  const edit = () => {
    const finish = beginEdit();
    return (rerenderInspector = false, group) => { finish(group); drawSheet(); if (rerenderInspector) renderInspector(); };
  };
  host.querySelector('[data-crop]')?.addEventListener('click', () => {
    const source = structuredClone(v);
    const scale = 1000 / Math.max(v.w, v.h);
    chooseCrop(el, v.crop, () => imageHref({ ...source, crop: undefined }, v.w * scale, v.h * scale), crop => {
      if (curVp() !== v || !sameJson(source, v)) return;
      const changed = edit();
      if (crop) v.crop = crop; else delete v.crop;
      changed(true);
    });
  });
  host.querySelectorAll('[data-vtag]').forEach(i => i.onchange = () => {
    const changed = edit();
    const id = i.dataset.vtag;
    if (i.value) v.tags[id] = i.value === 'show'; else delete v.tags[id];
    changed(true);
  });
  host.querySelector('[data-vtag-reset]')?.addEventListener('click', () => { const changed = edit(); v.tags = {}; changed(true); });
  // A MODEL saved view: its camera, and its tags as this view's own (as a LayOut viewport takes a scene).
  host.querySelector('[data-saved-view]')?.addEventListener('change', e => {
    const sv = (prop.savedViews || []).find(x => x.id === e.target.value);
    if (!sv) return;
    // A parallel view stays parallel, and its section cut stays cut (a standard plan or
    // cut-open elevation, standard-views.js, comes onto the sheet as MODEL shows it).
    const changed = edit();
    v.camera = { position: sv.camera.position.slice(), target: sv.camera.target.slice(), fov: sv.camera.fov, ...(sv.camera.parallel ? { parallel: true } : {}) };
    const s = sv.section || {}, plane = s.on && ((s.planes || []).find(p => p.id === s.active) || (s.planes || [])[0]);
    if (plane) { const { n, d } = planeOf(plane); v.cut = { normal: n, d }; } else delete v.cut;
    v.tags = { ...sv.tags };
    v.title = sv.name;
    renderLists();
    changed(true);
  });
  host.querySelectorAll('[data-f]').forEach(i => i.onchange = () => {
    const changed = edit();
    const k = i.dataset.f;
    v[k] = k === 'scale' ? Number(i.value) : i.value;
    if (k === 'source') v.title = SCHEDULE_SOURCES[v.source];
    if (k === 'photoId') { delete v.crop; v.page = 1; const ph = prop.photos.find(p => p.id === v.photoId); if (ph) v.title = ph.name.replace(/\.[a-z0-9]+$/i, ''); }
    if (k === 'title') renderLists();
    changed(['source', 'photoId', 'scale'].includes(k));
  });
  host.querySelectorAll('[data-num]').forEach(i => i.onchange = () => {
    const n = i.valueAsNumber, key = i.dataset.num;
    if (!Number.isFinite(n)) { i.value = v[key]; return; }
    const changed = edit();
    if (key === 'page' && n !== v.page) delete v.crop;
    v[key] = n;
    Object.assign(v, normalizeViewport(v));
    i.value = v[key];
    changed();
  });
  host.querySelectorAll('[data-bool]').forEach(i => i.onchange = () => { const changed = edit(); v[i.dataset.bool] = i.checked; numberViewports(curSet()); changed(); });
  host.querySelectorAll('[data-len]').forEach(i => i.onchange = () => {
    const changed = edit();
    const k = i.dataset.len;
    if (k === 'depth' && !i.value.trim()) { v.depth = 0; changed(true); return; }
    const m = parseLen(i.value, 'feet');
    if (Number.isFinite(m) && m > 0) { v[k] = m; changed(true); } else i.value = v[k] ? fmtLen(v[k]) : '';
  });
  host.querySelectorAll('[data-target]').forEach(i => i.onchange = () => {
    const changed = edit();
    const ids = new Set(planCalloutIds(curSet(), v));
    if (i.checked) ids.add(i.dataset.target); else ids.delete(i.dataset.target);
    v.callouts = [...ids]; changed();
  });
  host.querySelector('[data-move-view]')?.addEventListener('change', e => {
    const source = curSheet(), target = curSet().sheets.find(s => s.id === e.target.value);
    if (!target || target === source) return;
    const changed = edit();
    source.viewports = source.viewports.filter(o => o.id !== v.id);
    target.viewports.push(v);
    numberViewports(curSet());
    sheetId = target.id; adjustId = ''; changed(); render();
  });
  host.querySelectorAll('[data-layer]').forEach(i => i.onchange = () => { const changed = edit(); v.layers[i.dataset.layer] = i.checked; changed(); });
  host.querySelector('[data-fit]')?.addEventListener('click', async () => {
    const b = await planBox();
    if (curVp() !== v) return;
    const changed = edit();
    if (v.kind === 'plan') { v.center = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2]; v.scale = fitScale(b.maxX - b.minX + 1.5, b.maxY - b.minY + 1.5, v.w, v.h); }
    else {
      const f = lineFrame(v);
      const top = Math.max(...prop.levels.map(l => l.elevation + levelHeight(prop, l.id))), low = Math.min(...prop.levels.map(l => l.elevation));
      const along = [[b.minX, b.minY], [b.maxX, b.minY], [b.minX, b.maxY], [b.maxX, b.maxY]].map(([x, y]) => (x - f.mx) * f.ux + (y - f.my) * f.uy);
      const lo = Math.min(...along), hi = Math.max(...along);
      v.center = [(lo + hi) / 2, (top + low) / 2];
      v.scale = fitScale(hi - lo + 1, top - low + 1, v.w, v.h);
    }
    changed(true);
  });
  host.querySelector('[data-flip]')?.addEventListener('click', () => { const changed = edit(); v.flip = !v.flip; changed(true); });
  host.querySelector('[data-side]')?.addEventListener('change', async e => {
    const b = await planBox();
    if (curVp() !== v) return;
    const changed = edit();
    v.side = e.target.value; v.line = elevationLine(b, v.side); v.flip = false; v.center = [0, v.center[1]];
    v.title = 'Elevation, ' + ELEVATION_SIDES[v.side].toLowerCase(); changed(true);
  });
  host.querySelector('[data-preset]')?.addEventListener('change', async e => {
    const val = e.target.value;
    if (!val) return;
    const bounds = val.startsWith('wall:') ? null : await planBox();
    if (curVp() !== v) return;
    const changed = edit();
    if (val.startsWith('wall:')) {
      // Interior elevation: a cut a little in front of the wall's positive face, looking at it.
      const w = prop.walls.find(x => x.id === val.slice(5));
      const L = Math.hypot(w.bx - w.ax, w.by - w.ay), ux = (w.bx - w.ax) / L, uy = (w.by - w.ay) / L;
      const nx = -uy, ny = ux, off = (w.thickness || 0.12) / 2 + 0.9;
      // Which side is inside: the side with a room point; otherwise the positive side.
      const probe = (s) => (prop.rooms || []).some(r => inside(r.pts, (w.ax + w.bx) / 2 + nx * s * 0.3, (w.ay + w.by) / 2 + ny * s * 0.3));
      const s = probe(1) ? 1 : probe(-1) ? -1 : 1;
      // Line runs so that its right-hand look direction points back at the wall.
      const ax = w.ax + nx * off * s, ay = w.ay + ny * off * s, bx = w.bx + nx * off * s, by = w.by + ny * off * s;
      v.line = s > 0 ? [bx, by, ax, ay] : [ax, ay, bx, by];
      v.flip = false; v.depth = off + 0.4;
      v.wallId = w.id;
      v.title = 'Interior elevation, wall ' + (prop.walls.indexOf(w) + 1);
    } else {
      v.line = lineThrough(bounds, val); v.flip = false; v.depth = 0; v.wallId = '';
    }
    v.center = [0, v.center[1]];
    changed(true);
  });
  host.querySelector('[data-fov]')?.addEventListener('input', e => { const changed = edit(); v.camera.fov = Number(e.target.value); changed(false, 'lens-' + v.id); });
  host.querySelectorAll('[data-cam]').forEach(b => b.onclick = async () => {
    const bb = b.dataset.cam === 'last' ? null : await planBox();
    if (curVp() !== v) return;
    const changed = edit();
    if (b.dataset.cam === 'last') { const c = lastCameraView(prop.id); if (c) v.camera = { position: [...c.position], target: [...c.target], fov: c.fov }; changed(true); return; }
    const cx = (bb.minX + bb.maxX) / 2, cz = (bb.minY + bb.maxY) / 2, r = Math.max(bb.maxX - bb.minX, bb.maxY - bb.minY, 3) * 1.15;
    const sx = b.dataset.cam.includes('e') ? 1 : -1, sz = b.dataset.cam.startsWith('s') ? 1 : -1;
    v.camera = { position: [cx + sx * r, r * 0.85, cz + sz * r], target: [cx, 1, cz], fov: v.camera.fov || 45 };
    changed(true);
  });
  host.querySelector('[data-pos]')?.addEventListener('change', e => {
    const p = (prop.photoPositions || []).find(x => x.id === e.target.value);
    const changed = edit();
    if (p && p.view) { v.camera = { position: [...p.view.position], target: [...p.view.target], fov: p.view.fov }; v.title = 'Position ' + p.number + (p.name ? ', ' + p.name : ''); changed(true); }
  });
  host.querySelector('[data-dup]').onclick = () => {
    const changed = edit();
    const copy = normalizeViewport({ ...JSON.parse(JSON.stringify(v)), id: undefined, x: v.x + 0.25, y: v.y + 0.25 });
    curSheet().viewports.push(copy); numberViewports(curSet()); selectedId = copy.id; changed(true);
  };
  host.querySelector('[data-del]').onclick = deleteViewport;
}

function inside(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// ---------- saved documents ----------

function renderViewer() {
  const stage = el.querySelector('[data-stage]');
  const d = (prop.photos || []).find(p => p.id === viewing.id);
  if (!d) { viewing = null; render(); return; }
  stage.innerHTML = `<div class="dc-viewer"><div class="dc-viewer-page" data-page>Loading…</div></div>`;
  const host = stage.querySelector('[data-page]');
  const w = Math.min(2400, Math.round((stage.clientWidth - 60) * (window.devicePixelRatio || 1)));
  const at = viewing.page;
  (async () => {
    let href = '', links = [];
    if (d.mime === 'application/pdf') {
      const issue = prop.docSets.some(set => set.revisions.some(r => r.documentId === d.id));
      const rendered = await renderPdfPage(d.id, at, w, undefined, issue);
      href = rendered.canvas.toDataURL('image/jpeg', 0.9);
      links = rendered.links;
    } else {
      const buf = await photoBytes(d.id);
      href = buf ? URL.createObjectURL(new Blob([buf], { type: d.mime })) : d.thumb;
    }
    if (!el || viewing?.id !== d.id || viewing.page !== at || !host.isConnected) return;
    const details = new Map((pdfRevision(d.id)?.r.drawingDetails || []).map(item => [item.id,item]));
    const hotspots = links.map(l => {
      const style = `left:${100 * l.x}%;top:${100 * l.y}%;width:${100 * l.w}%;height:${100 * l.h}%`;
      if (l.url) {
        const label = esc('Open ' + new URL(l.url).hostname);
        return `<a class="dc-pdf-link" style="${style}" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" aria-label="${label}" title="${label}"></a>`;
      }
      const detail = details.get(l.targetId);
      const label = detail ? 'Show ' + detail.title : 'Open page ' + l.page;
      return `<button type="button" class="dc-pdf-link" style="${style}" data-pdf-page="${l.page}" data-pdf-detail="${esc(detail?.id || '')}" aria-label="${esc(label)}" title="${esc(label)}"></button>`;
    });
    host.innerHTML = `<div class="dc-pdf-paper"><img src="${esc(href)}" alt="${esc(fileLabel(d))}">${hotspots.join('')}</div>`;
    host.querySelectorAll('[data-pdf-page]').forEach(b => b.onclick = () => {
      if (Number(b.dataset.pdfPage) !== viewing.page) showPage(Number(b.dataset.pdfPage) - 1);
      viewing.detailId = b.dataset.pdfDetail;
      renderInspector();
    });
  })().catch(e => { host.textContent = 'This document could not be shown: ' + e.message; });
}

const pdfRevision = id => prop.docSets.flatMap(s => s.revisions.map(r => ({s,r}))).find(({r}) => r.documentId === id);

function docInspector() {
  const d = (prop.photos || []).find(p => p.id === viewing.id);
  if (!d) return '';
  const rev = pdfRevision(d.id);
  const detail = viewing.detailId && rev?.r.drawingDetails?.find(item => item.id === viewing.detailId);
  const sent = prop.proposalBaseline;
  const isLastSent = sent?.kind === 'sent' && sent.documentId === d.id;
  const delivery = isLastSent ? sent : prop.proposalSentHistory?.find(r => r?.kind === 'sent' && r.documentId === d.id);
  const original = d.id === prop.clientIssue?.documentId ? prop.clientIssue : null;
  const sourceUrl = safeUrl(original?.sourceUrl || delivery?.sourceUrl);
  const markSent = d.mime === 'application/pdf' && !prop.clientIssue;
  return `${detail ? detailHtml(detail) : ''}<h3 class="kicker">SAVED DOCUMENT</h3>
    <p><b>${esc(fileLabel(d))}</b></p>
    <p class="faint">${[d.mime === 'application/pdf' ? 'PDF' : 'Image', d.pageCount > 1 && d.pageCount + ' pages', fileDate(d, rev?.r)].filter(Boolean).map(esc).join(' · ')}</p>
    ${rev ? `<p class="faint">Revision ${rev.r.n} of the drawing set "${esc(rev.s.name)}".</p>` : ''}
    ${rev?.r.sourceHash ? `<details class="dc-issue-info"><summary>Issue record</summary>
      ${Number.isInteger(rev.r.sourceRevision) ? `<p>Source workspace revision ${rev.r.sourceRevision}</p>` : ''}
      <p>Source fingerprint <code>${esc(rev.r.sourceHash)}</code></p>
      <p>PDF checksum <code>${esc(rev.r.pdfHash)}</code></p>
      ${rev.r.proposalSnapshotHash ? `<p>${rev.r.proposalSnapshotAuthority === 'issued-proposal-appendix' ? 'Proposal appendix estimate' : 'Selected estimate'} fingerprint <code>${esc(rev.r.proposalSnapshotHash)}</code></p>` : ''}
      ${rev.r.comparedTo ? `<p>Compared with ${rev.r.comparedTo.kind === 'sent' ? 'last proposal sent' : 'previous saved issue'} · ${esc(rev.r.comparedTo.label)} · ${esc(rev.r.comparedTo.date)}</p>` : ''}
      <p>Sheets ${esc((rev.r.sheets || []).map(sh => sh.number).join(', '))}</p></details>` : ''}
    ${original ? `<p><b>Original proposal sent to the client</b>${original.date ? ' · ' + esc(original.date) : ''}</p>
      ${original.pdfHash ? `<details class="dc-issue-info"><summary>Original PDF checksum</summary><code>${esc(original.pdfHash)}</code></details>` : ''}` : ''}
    ${delivery ? `<p><b>${isLastSent ? 'Last proposal sent' : 'Sent to client'}</b> · ${esc(delivery.date)}</p>` : ''}
    ${sourceUrl ? `<p><a href="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer">Open delivery record</a></p>` : ''}
    ${markSent ? `<details${delivery ? '' : ' open'}><summary>${delivery ? 'Edit client delivery' : 'Record client delivery'}</summary>
      <label class="field">Date sent to client<input type="date" required data-sent-date value="${esc(delivery?.date || isoToday())}"></label>
      <button class="btn small" data-mark-sent>Record as last proposal sent</button>
      <p class="faint" data-sent-status role="status"></p></details>` : ''}
    ${d.pageCount > 1 ? `<div class="dc-pager"><button class="btn small" data-page="-1" ${viewing.page > 1 ? '' : 'disabled'}>◀</button><span>Page ${viewing.page} of ${d.pageCount}</span><button class="btn small" data-page="1" ${viewing.page < d.pageCount ? '' : 'disabled'}>▶</button></div>` : ''}
    ${d.notes ? `<p class="dc-notes">${esc(d.notes)}</p>` : ''}
    ${workingSet ? '<p class="dc-notes">This file keeps the contents it had when saved. Open current drawings for the selected estimate.</p>' : '<p class="faint">PLACE ON SHEET puts this page on the open sheet. It also shows in PHOTOS, where it can be pinned in the 3D model.</p>'}`;
}

function bindDocInspector(host) {
  host.querySelectorAll('[data-page]').forEach(b => b.onclick = () => { showPage(pageIndex() + Number(b.dataset.page)); });
  const button = host.querySelector('[data-mark-sent]');
  if (button) button.onclick = async () => {
    const input = host.querySelector('[data-sent-date]');
    if (!input.reportValidity()) return;
    const owner = prop, documentId = viewing.id, date = input.value;
    button.disabled = true;
    const status = host.querySelector('[data-sent-status]');
    status.textContent = 'Checking the saved PDF…';
    try {
      const baseline = !diskWorkspace && localDrawingBaseline(owner.id, workingSetId(owner));
      const change = await recordSentProposal(owner, documentId, date);
      if (diskWorkspace) await diskWorkspace.commitDrawingIssue(change);
      else await commitLocalDrawingIssue(baseline, data => { change.verify(data); return change.attach(data); });
      if (el && prop?.id === owner.id && viewing?.id === documentId) { refreshWorkingSet(); renderInspector(); renderLists(); }
    } catch (error) { status.textContent = error.message || String(error); button.disabled = false; }
  };
}

async function downloadDoc() {
  const d = (prop.photos || []).find(p => p.id === viewing.id);
  const buf = d && await photoBytes(d.id);
  if (!buf) { setStatus('The file of this document is not on this computer.'); return; }
  download(new Blob([buf], { type: d.mime }), d.name);
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- PDF ----------

async function exportPdf(saveToProject) {
  const setIdAtStart = curSet()?.id, propertyId = prop?.id;
  if (!setIdAtStart || exporting) return;
  exporting = true; renderToolbar();
  let staged, issue;
  try {
    setStatus('Checking drawing inputs…');
    if (saveToProject && diskWorkspace) await diskWorkspace.sync();
    const sourceRevision = saveToProject ? diskWorkspace?.savedRevision : undefined;
    const localBaseline = saveToProject && !diskWorkspace ? localDrawingBaseline(propertyId, setIdAtStart) : null;
    const drawing = await captureDrawing(ws.data, propertyId, setIdAtStart);
    const { set, sourceHash } = drawing;
    const date = isoToday();
    if (saveToProject) {
      const n = Math.max(0, ...set.revisions.map(r => r.n)) + 1;
      const fromSelection = set.id === workingSetId(drawing.property);
      const note = fromSelection ? [set.selectionLabel, set.selectionPriceLabel].filter(Boolean).join(' · ').slice(0, 300) : set.issueNote || 'Issued';
      const rev = { n, date, note, documentId: '', sourceHash,
        ...(sourceRevision >= 0 ? { sourceRevision } : {}),
        sheets: set.sheets.map(sh => ({ id: sh.id, number: sh.number, title: sh.title })),
        ...(set.approvedLayout ? { approvedLayout: structuredClone(set.approvedLayout) } : {}),
        openingMarks: Object.fromEntries(openingSchedule(drawing.property).map(r => [r.id, r.number])) };
      const targets = new Set(set.sheets.flatMap(sh => sh.viewports.flatMap(v =>
        [v.targetViewportId,...(v.marks || []).map(m => m.targetViewportId)]).filter(Boolean)));
      rev.drawingDetails = set.sheets.flatMap(sh => sh.viewports
        .filter(v => v.showTitle || (v.kind === 'text' && targets.has(v.id)))
        .map(v => ({id:v.id,title:v.title.slice(0,160),sheet:sh.number,text:(v.text || '').slice(0,1600)}))).slice(0,4000);
      set.revisions.push(rev);
      const findings = drawingProblems(drawing);
      if (findings.length) throw new Error(findings.join('\n'));
      if (fromSelection && !set.proposalSnapshot) throw new Error('The selected estimate could not be captured. Reopen the working drawings.');
      if (set.proposalSnapshot && (fromSelection || set.includeProposalAppendix)) {
        rev.proposalSnapshot = structuredClone(set.proposalSnapshot);
        rev.proposalSnapshotHash = await proposalSnapshotHash(rev.proposalSnapshot);
        rev.proposalSnapshotAuthority = fromSelection ? 'issued-working-selection' : 'issued-proposal-appendix';
        rev.issuedAt = new Date().toISOString();
      }
      if (set.comparedTo) rev.comparedTo = structuredClone(set.comparedTo);
      const name = set.name + ' - rev ' + n + ' - ' + date + '.pdf';
      const bytes = await setPdf(drawing, { date, progress: k => setStatus('Rendering sheet ' + k + ' of ' + set.sheets.length + ' for revision ' + n + '…') });
      rev.pdfHash = await sha256(bytes.buffer);
      for (const photo of drawing.property.photos.filter(p => p.file && drawing.bytes.has(p.id))) {
        const current = await photoBytes(photo.id);
        if (!current || await sha256(current) !== drawing.context.materials.textureSource.hashes[photo.id]) {
          throw new Error(photo.name + ' changed during export. Check the set again.');
        }
      }
      staged = await stageDocument(new File([bytes], name, { type: 'application/pdf' }));
      if (fromSelection) {
        staged.documentLabel = (set.approvedLayout ? [date, 'Drawing issue', 'Rev ' + n, set.approvedLayout.title]
          : [set.selectionLabel, set.selectionPriceLabel, 'Rev ' + n]).filter(Boolean).join(' · ');
        staged.documentDate = date;
      }
      staged.notes = 'Drawing set "' + set.name + '", revision ' + n + ', issued ' + date + ' (' + set.sheets.length + ' sheets). ' + rev.note;
      rev.documentId = staged.id;
      const verify = data => {
        if (!sameJson(drawing.baseline, drawingInputs(data, propertyId, setIdAtStart))) {
          throw new Error('The drawing inputs or latest issue changed during export. Check the set and try again.');
        }
      };
      const records = data => {
        const property = data.properties.find(p => p.id === propertyId);
        return { property, target: property?.docSets.find(s => s.id === setIdAtStart) };
      };
      issue = {
        verify,
        attach(data) {
          const { property, target: existing } = records(data);
          if (!property || (!existing && !fromSelection)) throw new Error('The drawing set is no longer in the project.');
          // Keep issued revisions only. The working sheets always come from the current selection.
          const target = existing || { id: set.id, name: set.name, paper: set.paper, orientation: set.orientation,
            titleBlock: { client: '', drawnBy: '', notes: '' }, issueNote: '', sheets: [], revisions: [] };
          if (!existing) property.docSets.push(target);
          target.revisions.push(rev); property.photos.push(staged);
          return () => { target.revisions.pop(); property.photos.pop(); if (!existing) property.docSets.pop(); };
        },
        present(data) {
          const { property, target } = records(data);
          return target?.revisions.some(r => r.documentId === staged.id && r.pdfHash === rev.pdfHash &&
            r.sourceHash === rev.sourceHash && r.proposalSnapshotHash === rev.proposalSnapshotHash && r.proposalSnapshotAuthority === rev.proposalSnapshotAuthority &&
            sameJson(r.proposalSnapshot, rev.proposalSnapshot) && sameJson(r.comparedTo, rev.comparedTo)) &&
            property.photos.some(p => p.id === staged.id);
        },
      };
      if (diskWorkspace) await diskWorkspace.commitDrawingIssue(issue);
      else await commitLocalDrawingIssue(localBaseline, data => { verify(data); return issue.attach(data); });
      setStatus('Saved ' + name + ' to this property’s documents.');
      if (el) { refreshWorkingSet(); renderLists(); renderInspector(); drawSheet(); }
    } else {
      const bytes = await setPdf(drawing, { date, draft: true, progress: n => setStatus('Rendering draft sheet ' + n + ' of ' + set.sheets.length + '…') });
      download(new Blob([bytes], { type: 'application/pdf' }), set.name + ' - draft - ' + date + '.pdf');
      setStatus('Draft PDF downloaded.');
    }
  } catch (e) {
    if (staged && !issue?.present(ws.data)) await Promise.allSettled([deleteFile(staged.id), deleteThumb(staged.id)]);
    setStatus('The PDF could not be made.\n' + (e.message || e));
  } finally {
    exporting = false;
    if (el) { renderToolbar(); observeThumbs(); }
  }
}

async function setPdf(drawing, { date, draft = false, progress }) {
  const { property, set, schedules } = drawing;
  const paper = paperOf(set);
  async function* pages() {
    for (const [index, sheet] of set.sheets.entries()) {
      progress(index + 1);
      const imgs = new Map(), links = [];
      for (const v of sheet.viewports) {
        if (!needsImage(v)) continue;
        const px = Math.round(v.w * EXPORT_DPI), py = Math.round(v.h * EXPORT_DPI);
        try {
          const href = await imageHref(v, px, py, 'image/jpeg', drawing);
          if (!href || href === 'data:,') throw new Error('The view did not render.');
          imgs.set(v.id, { href });
        } catch (error) {
          const message = 'Could not render ' + v.title + ' · ' + error.message;
          if (!draft) throw new Error(sheet.number + ' · ' + message);
          imgs.set(v.id, { error: message });
        }
      }
      const svg = sheetSvg(property, set, sheet, imgs, { data: schedules, index, count: set.sheets.length, date, links, draft,
        working: draft && set.id === workingSetId(property) });
      yield { svg, links, number: sheet.number,
        drawings: sheet.viewports.map(v => ({ id: v.id, x: v.x * PT, y: v.y * PT })) };
    }
  }
  if (!set.sheets.length) throw new Error('Add a sheet to export.');
  return drawingPdf({ title: property.name + ' - ' + set.name + (draft ? ' - Draft' : ''), date, size: [paper.w * PT, paper.h * PT], pages: pages() });
}
