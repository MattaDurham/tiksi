// ESTIMATE: what a job costs, room by room, and how the price is built (job.js).
//
// Left: the projects (a top-level project with its rooms), ALL PROJECTS (the program against the
// budget cap) and who does the work.
// Middle: the job's price, then one table of its rooms (drawn trim and scope items), the price
// build-up with its settings, and bids received. Opening a room shows its walls as drawn with the
// boards each is cut from, its cut list and its labor. Right: whatever was clicked (a piece, a
// board, a labor task, a scope item), with where its numbers come from.
//
// Addresses: #/estimate?project=<id>, #/estimate?program, and the old #/budget (the program).

import {
  ws, touch, onChange, activeProperty, propertyProjects, projectById, escapeHtml, fmtLen, readMoney, uid, isoToday, fmtDate, subprojectsOf, itemPriced,
} from './store.js';
import { jobOf, jobAmounts, selectedJobGroups, scopeCostGroups, scopeEstimate, scopeHours, rootOf, setJobSetting, JOB_DEFAULTS, installers, installerById, addInstaller, removeInstaller, setInstallerTime, setJobWho, setRoomLabor, removeSupply, restoreSupply, setSupply, addSupply, renameSupply } from './job.js';
import { ensureBoardProducts, storeItems, productForKey, productForBoard, feetInches } from './job-products.js';
import { roomTakeoff, roomSchedule, stockLabel } from './room-takeoff.js';
import { ESTIMATE_DATA } from './estimate-data.js';
import { newItem, itemGroupRowsHtml, ITEM_HEAD, bindItemRow, removeItem, addMeasured, itemDetailHtml, bindItemDetail } from './scope-items.js';
import { setScopeTarget, whenModelBeside } from './model-focus.js';
import { alternativeGroup } from './program-tags.js';
import { bindSelection, selectionBox } from './program-selection.js';
import { elevationSvg, cutsHtml } from './trim-drawings.js';
import { catalogItem } from './trim-catalog.js';
import { keepRemoved } from './recovery.js';
import { takeoffState } from './source-revision.js';
import { costAreas, costAreaFor, repriceProject } from './scope-takeoff.js';
import { restoreProjectEdit } from './project-history.js';
import { showInModel, modelBeside } from './model-focus.js';
import { printSheet } from './print-sheet.js';
import { productPhoto } from './product-reference.js';
import { safeUrl } from './material-identity.js';
import { trimCutaway } from './trim-previews.js';
import { icon } from './icons.js';

const IN = 0.0254;
const esc = escapeHtml;
// Round compact cost columns. The selected total and individual purchases retain cents.
const fm = v => (v < 0 ? '-' : '') + '$' + Math.abs(Math.round(Number(v) || 0)).toLocaleString('en-US');
const m2 = v => '$' + (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hrs = v => (Math.round((Number(v) || 0) * 10) / 10).toFixed(1);
const pct = v => +(v * 100).toFixed(3) + '%';
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
const lenIn = inches => fmtLen(inches * IN);

let el = null, off = null, timer = null;
let capProblem = '';   // a cap typed that could not be read, and why; kept until a good one is typed
let hist = [], hpos = -1;
const purchaseEditors = new Set(); // keep an expanded order editor open after an input redraw
const open = new Set();          // rooms opened in the table
let lastRoom = '';               // the room opened last: where a thing measured in the model is added
let itemProblem = null;          // { id, text }: a price typed that could not be read, and why
let outlined = '';               // what the model beside the page last outlined (a project, room or item)

// What a project, a room or a scope item is linked to in the model: rooms, walls, openings, imported
// models, and drawn trim sections. With the model beside the page, opening one outlines these.
function linkedIds(projects, items) {
  const ids = [];
  for (const x of projects) {
    if (x.roomId) ids.push(x.roomId);
    for (const it of x.items || []) ids.push(...(it.elementIds || []));
  }
  for (const it of items || []) { const t = it.takeoff || {}; ids.push(...(t.faceIds || []), ...(t.objectKeys || []), ...(it.elementIds || [])); }
  return [...new Set(ids)];
}
// Outlined once per opening, not on every redraw.
function outline(key, ids) {
  if (!modelBeside() || outlined === key || !ids.length) return;
  outlined = key;
  showInModel(ids);
}
let shownJob = '', paintedKey = '', offBeside = null;
const LAST = 'tiksi.estimate.last.';

function target() {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  if (/^#\/budget/.test(location.hash) || q.has('program')) return { program: true };
  if (q.has('who')) return { who: q.get('who') };
  const projects = propertyProjects();
  const addressed = projects.find(p => p.id === q.get('project'));
  if (addressed) return { id: rootOf(addressed).id };
  const tops = projects.filter(p => !p.parentId);
  if (tops.some(alternativeGroup)) return { program: true };
  const selected = new Set(projects.filter(p => p.selected).map(p => p.parentId || p.id));
  let last = '';
  try { last = localStorage.getItem(LAST + (activeProperty() || {}).id) || ''; } catch { /* not kept */ }
  if (last === 'program') return { program: true };
  if (last && tops.some(p => p.id === last) && (!selected.size || selected.has(last))) return { id: last };
  const firstSelected = tops.find(p => selected.has(p.id));
  if (firstSelected) return { id: firstSelected.id };
  return tops.length ? { id: tops[0].id } : { none: true };
}
function go(t) {
  if (!t.who) try { localStorage.setItem(LAST + (activeProperty() || {}).id, t.program ? 'program' : t.id); } catch { /* fine */ }
  history.replaceState(null, '', t.who ? '#/estimate?who=' + encodeURIComponent(t.who) : t.program ? '#/estimate?program' : '#/estimate?project=' + encodeURIComponent(t.id));
  hist = []; hpos = -1; open.clear();
  render();
  el?.querySelector('.es-main')?.scrollTo(0, 0);
}

// A shared estimate address opens the task within its room, including grouped stock records.
function linkedScope() {
  const q = new URLSearchParams(location.hash.split('?')[1]);
  if (!q.has('item')) return null;
  hist = []; hpos = -1; open.clear();
  const addressed = projectById(q.get('project'));
  if (!addressed || addressed.propertyId !== activeProperty()?.id || target().id !== rootOf(addressed).id) return null;
  const job = jobOf(addressed), itemId = q.get('item');
  const part = [...job.rooms, {...job.other, key: 'other'}].find(p => p.items.some(it => it.id === itemId));
  if (!part) return null;
  const group = scopeCostGroups(part.items, job).find(g => g.item.id === itemId || g.children.some(it => it.id === itemId));
  if (!group) return null;
  open.add(part.key); lastRoom = part.key;
  hist = ['item:' + itemId]; hpos = 0;
  return {itemId, groupId: group.item.id};
}

export function mount(root) {
  el = root;
  // The model opened beside the page outlines the project shown.
  const focus = linkedScope();
  offBeside = whenModelBeside(() => { outlined = ''; shownJob = ''; render(true); });
  off = onChange(() => { clearTimeout(timer); timer = setTimeout(() => { if (el && !el.querySelector('.es :is(input:not([type=checkbox]),select,textarea):focus')) render(true); }, 150); });
  render();
  if (focus) {
    const group = el.querySelector(`[data-task-breakout="${CSS.escape(focus.groupId)}"]`);
    if (group) {
      group.open = true;
      if (focus.itemId !== focus.groupId && group.querySelector('details')) group.querySelector('details').open = true;
      el.querySelector(`tr[data-si="${CSS.escape(focus.groupId)}"]`)?.scrollIntoView({block: 'nearest'});
    }
  }
}
export function unmount() { closeMenu(); clearTimeout(timer); if (off) off(); off = null; if (offBeside) offBeside(); offBeside = null; el = null; capProblem = ''; itemProblem = null; outlined = ''; shownJob = ''; paintedKey = ''; setScopeTarget(null); }
export function undo() { if (restoreProjectEdit('undo')) render(true); }
export function redo() { if (restoreProjectEdit('redo')) render(true); }

// After a typed change: drawn once the cursor has moved on, so Tab lands in the next box.
const soon = () => setTimeout(() => render(true), 0);

function render(keep) {
  if (!el) return;
  // Typing on from one box to the next survives the redraw a change makes.
  const f = document.activeElement;
  let again = null;
  if (f && el.contains(f) && f.dataset) {
    const k = ['lq', 'le', 'wt', 'wf', 'siF', 'siMoney', 'jf'].find(x => f.dataset[x]);
    const attr = k && k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()), row = f.closest('tr[data-si]');
    if (k) again = (row ? `tr[data-si="${CSS.escape(row.dataset.si)}"] ` : '') + `[data-${attr}="${CSS.escape(f.dataset[k])}"]`;
  }
  if (again) queueMicrotask(() => { const n = el && el.querySelector(again); if (n) { n.focus(); if (n.select) n.select(); } });
  const t = target(), prop = activeProperty();
  const projects = propertyProjects(), tops = projects.filter(p => !p.parentId);
  const selection = selectedJobGroups(projects), amounts = jobAmounts(selection);
  const openCosts = [...el.querySelectorAll('[data-task-breakout][open]')].map(d => [d.dataset.taskBreakout, !!d.querySelector('details[open]')]);
  const scroll = keep ? el.querySelector('.es-main')?.scrollTop || 0 : 0;
  const partial = selection.some(j => j.root.unpricedRequiredProducts?.length);
  const nav = `<nav class="es-nav" aria-label="Projects">
      <a class="es-job ${t.program ? 'here' : ''}" href="#/estimate?program" data-program><span>Current selection${partial ? ' · subtotal' : ''}</span><span class="m">${m2(amounts.price.likely)}</span></a>
      <div class="gl">Projects</div>
      ${tops.map(p => { const j = jobOf(p); return `<div class="program-nav">${selectionBox(p)}<a class="es-job ${t.id === p.id ? 'here' : ''}" href="#/estimate?project=${encodeURIComponent(p.id)}" data-job="${esc(p.id)}"><span>${esc(p.name || 'Project')}${p.unpricedRequiredProducts?.length ? ' · subtotal' : ''}</span><span class="m">${j ? m2(j.price.likely) : ''}</span></a></div>`; }).join('')}
      ${prop ? '<button type="button" class="es-job es-add" data-new-job>+ New project</button>' : ''}
      <div class="gl">Who does the work</div>
      ${installers().map(x => `<a class="es-job ${t.who === x.id ? 'here' : ''}" href="#/estimate?who=${encodeURIComponent(x.id)}" data-who="${esc(x.id)}"><span>${esc(x.name)}</span><span class="m">${fm(x.rate)}/hr</span></a>`).join('')}
      <button type="button" class="es-job es-add" data-add-who>+ Add a carpenter or crew</button>
    </nav>`;
  el.innerHTML = `<div class="es">${nav}<main class="es-main"><div class="es-in" id="es-in"></div></main>
    <aside class="es-det" aria-label="Details"><div class="es-dbar"><button type="button" data-back aria-label="Back" disabled>‹</button><span class="crumb" id="es-crumb">Details</span><button type="button" data-close aria-label="Close">×</button></div><div class="es-dbody" id="es-dbody"></div></aside></div>`;
  el.querySelector('[data-program]').onclick = e => { e.preventDefault(); go({ program: true }); };
  el.querySelectorAll('[data-job]').forEach(a => a.onclick = e => { e.preventDefault(); go({ id: a.dataset.job }); });
  el.querySelectorAll('[data-who]').forEach(a => a.onclick = e => { e.preventDefault(); go({ who: a.dataset.who }); });
  el.querySelector('[data-new-job]')?.addEventListener('click', () => {
    const p = newJob(prop); touch(); go({ id: p.id });
    setTimeout(() => { const n = el?.querySelector('[data-jf="name"]'); if (n) { n.focus(); n.select(); } }, 0);
  });
  el.querySelector('[data-add-who]').onclick = () => { const x = addInstaller({ name: 'New carpenter' }); touch(); go({ who: x.id }); setTimeout(() => el?.querySelector('[data-wf="name"]')?.select(), 0); };
  el.querySelector('[data-back]').onclick = () => { if (hpos > 0) { hpos--; paint(); } };
  el.querySelector('[data-close]').onclick = () => { hist = []; hpos = -1; paint(); };
  const inner = el.querySelector('#es-in');
  if (!prop) inner.innerHTML = '<p class="note">Open or make a property first (FILE).</p>';
  else if (t.program) renderProgram(inner, prop, selection, amounts);
  else if (t.who) renderWho(inner, installerById(t.who));
  else if (t.id) renderJob(inner, jobOf(projectById(t.id)), prop, selection.find(j => j.root.id === t.id));
  else inner.innerHTML = '<header class="es-head"><h1>No projects yet</h1></header><p class="note">A project is one piece of work on this property: its rooms, what is done in each and what it costs. Start one with + NEW PROJECT on the left.</p>';
  bindSelection(el, () => render(true));
  el.querySelector('.es-main').scrollTop = scroll;
  for (const [id, edit] of openCosts) {
    const d = el.querySelector(`[data-task-breakout="${CSS.escape(id)}"]`);
    if (d) { d.open = true; if (edit && d.querySelector('details')) d.querySelector('details').open = true; }
  }
  paint();
}

// Length and installed panel area describe different surfaces. Keep both units visible.
function dimensions(takeoffs) {
  const lf = takeoffs.reduce((n, x) => n + x.trimLf, 0);
  const sf = takeoffs.reduce((n, x) => n + (x.areaSf || 0), 0);
  return [lf > 0 ? fmtQ(lf) + ' LF' : '', sf > 0 ? fmtQ(sf) + ' sf' : ''].filter(Boolean).join(' · ');
}
const netLabor = x => x.labor.likely - x.discount.likely;
const materialCost = x => x.materials - x.consumables;
const daysText = n => n > 0 && n < 0.01 ? '<0.01' : String(+n.toFixed(2));
function cutProduct(row) {
  if (row.nativeProduct) return link('product:' + row.nativeProduct, esc(row.name));
  if (!row.productId) return esc(row.name || '');
  const name = ws.data.products.find(x => x.id === row.productId)?.name || row.productId;
  const ref = `<a href="#/products?select=${encodeURIComponent(row.productId)}">${esc(name)}</a>`;
  return row.name && row.name !== name ? `${esc(row.name)} <small>${ref}</small>` : ref;
}
function stockList(stock) {
  return `<ul>${stock.map(row => `<li>${cutProduct(row)} · ${esc(stockLabel([row]))}${row.unitsPerPack > 1 ? ' × ' + fmtQ(row.unitsPerPack) + ' per pack' : ''}${row.lengthIn > 0 ? ' · ' + lenIn(row.lengthIn) : ''}${row.pricingStatus === 'unpriced-required' ? ' · required material price missing' : ''}</li>`).join('')}</ul>`;
}

// ---------- one job ----------
function renderJob(inner, job, prop, selected) {
  const s = job.settings, root = job.root, trim = job.trim && !job.trim.error ? job.trim : null;
  const days = job.schedule.days;
  const rows = job.rooms;   // every subproject is a row, priced or not yet
  const measures = rows.map(r => roomTakeoff(r, trim));
  const tk = takeoffState(root, prop);
  const partial = selected && job.tree.some(p => !p.selected);
  const showing = partial ? 'Partially included in the current selection'
    : selected ? 'Included in the current selection' : 'Option preview · outside the current selection';
  const head = `<header class="es-head"><div class="es-kicker">${esc(prop?.name || '')} · ${showing}</div><h1><textarea class="es-title" data-jf="name" rows="1" placeholder="Project name" aria-label="Project name">${esc(root.name || '')}</textarea></h1>
    <div class="es-acts"><label class="program-choice">${selectionBox(root)} In the program</label><select data-jf="status" aria-label="Status">${STATUSES.map(([k, l]) => `<option value="${k}" ${(root.status || 'idea') === k ? 'selected' : ''}>${l}</option>`).join('')}</select><a class="btn small" href="#/schedule?project=${encodeURIComponent(root.id)}">${icon('schedule')}SCHEDULE</a><a class="btn small" href="#/documents?job">${icon('print')}DOCUMENTS</a><button type="button" class="btn small ghost danger" data-del-job>DELETE</button></div>
    ${partial ? `<div class="es-note"><b>${m2(selected.price.likely)} in the current selection</b><span>${esc(selected.rooms.map(r => r.name).join(', ') || 'Project-wide work')}</span></div>` : ''}
    <textarea class="es-notes" data-jf="notes" rows="${root.notes ? 3 : 1}" placeholder="Notes: what the client asked for, what to check" aria-label="Project notes">${esc(root.notes || '')}</textarea>
    ${tk && !/^current/.test(tk) ? `<div class="es-note ${/stale|missing/.test(tk) ? 'bad' : ''}">Quantities measured from the model: ${esc(tk)}.</div>` : ''}</header>`;
  const missing = root.unpricedRequiredProducts || [];
  const productName = value => {
    const id = typeof value === 'string' ? value : value.productId || value.id;
    const record = ws.data.products?.find(p => p.id === id);
    return esc(record?.name || value.name || id || 'Required product');
  };
  const warn = [
    missing.length ? `<div class="es-note bad">Incomplete estimate. The subtotal excludes ${missing.map(productName).join(', ')}.</div>` : '',
    job.trim && job.trim.error ? `<div class="es-note bad">The drawn trim could not be worked out: ${esc(job.trim.error)}</div>` : '',
    job.covered.length ? `<div class="es-note">${plural(job.covered.length, 'scope item')} ${job.covered.length === 1 ? 'lists' : 'list'} only drawn trim of this project (boards written in by an earlier trim package). The drawing prices those boards now, so ${job.covered.length === 1 ? 'it is' : 'they are'} left out. <button class="btn small" data-remove-covered>REMOVE ${job.covered.length === 1 ? 'IT' : 'THEM'}</button></div>` : '',
  ].join('');
  // A number in the table opens, on the right, how it is worked out.
  const cell = (key, col, v) => v === '' ? '<td class="num note" aria-label="No recorded quantity">—</td>'  : `<td class="num lk" data-d="cell:${esc(key)}|${col}">${v}</td>`;
  const roomRow = (r, i) => {
    const m = measures[i], scheduled = roomSchedule(job.schedule, r.key);
    const activeCost = r.items.length || r.trim.length || r.materials > 0;
    return `<tr data-ctx="room|${esc(r.key)}" class="es-room ${open.has(r.key) ? 'open' : ''}" data-room="${esc(r.key)}" tabindex="0" aria-expanded="${open.has(r.key)}">
      <td>${r.project === root ? '' : selectionBox(r.project)}<span class="tw">${open.has(r.key) ? '▾' : '▸'}</span><b>${esc(r.name)}</b></td>
      ${cell(r.key, 'lf', dimensions([m]))}${cell(r.key, 'pieces', m.recorded ? m.pieces : '')}${cell(r.key, 'boards', esc(stockLabel(m.stock)))}${cell(r.key, 'materials', activeCost ? fm(materialCost(r)) : '')}${cell(r.key, 'supplies', activeCost ? fm(r.consumables) : '')}
      ${cell(r.key, 'hours', activeCost ? hrs(r.hours.likely) : '')}${cell(r.key, 'labor', activeCost ? fm(netLabor(r)) : '')}${cell(r.key, 'items', r.itemCost.high ? fm(r.itemCost.likely) : '')}
      ${cell(r.key, 'days', scheduled.rows.length ? esc(daysText(scheduled.days)) : '')}${cell(r.key, 'price', `<b>${m2(r.price.likely)}</b>`)}<td>${r.project !== root ? `<button type="button" class="row-del" data-del-room="${esc(r.project.id)}" title="Remove ${esc(r.name)}" aria-label="Remove ${esc(r.name)}">×</button>` : ''}</td></tr>
      ${open.has(r.key) ? `<tr class="es-open"><td colspan="12">${roomBody(job, r)}</td></tr>` : ''}`;
  };
  const projectDays = roomSchedule(job.schedule, 'other');
  const unpriced = job.other.items.filter(it => !itemPriced(it)).length;
  const otherRow = !job.other.items.length && !job.other.materials ? '' : `<tr class="es-room ${open.has('other') ? 'open' : ''}" data-room="other" tabindex="0"><td><span class="tw">${open.has('other') ? '▾' : '▸'}</span><b>Project-wide items</b></td><td colspan="3" class="note">${unpriced ? plural(unpriced, 'item') + ' without a price' : ''}</td>${cell('other', 'materials', fm(materialCost(job.other)))}${cell('other', 'supplies', fm(job.other.consumables))}${cell('other', 'hours', job.other.hours.likely ? hrs(job.other.hours.likely) : '')}${cell('other', 'labor', job.other.labor.likely ? fm(netLabor(job.other)) : '')}${cell('other', 'items', job.other.itemCost.high ? fm(job.other.itemCost.likely) : '')}${cell('other', 'days', projectDays.rows.length ? esc(daysText(projectDays.days)) : '')}${cell('other', 'price', `<b>${m2(job.other.price.likely)}</b>`)}<td></td></tr>
      ${open.has('other') ? `<tr class="es-open"><td colspan="12"><div class="es-roombody"><p class="note">Work for the whole project rather than one room: permits, protection, a dumpster, measuring and ordering.</p>${itemsTable(root, job.other.items, job)}</div></td></tr>` : ''}`;
  const table = `<section class="es-sec"><h2>Rooms</h2>
    <div class="es-tbl"><table class="es-t es-rooms"><thead><tr><th>Room</th><th class="num">Trim LF / panel sf</th><th class="num">Cut pieces</th><th class="num">Stock needed</th><th class="num">Materials</th><th class="num">Supplies</th><th class="num">Hours</th><th class="num">Net labor</th><th class="num">Lump sums</th><th class="num">Workdays</th><th class="num">${missing.length ? 'Subtotal' : 'Price'}</th><th></th></tr></thead>
    <tbody>${rows.map(roomRow).join('')}${otherRow}${rows.length || otherRow ? '' : '<tr><td colspan="12" class="note">No rooms yet: add one below, then draw its trim in MODEL or add its scope items here.</td></tr>'}</tbody>
    <tfoot><tr><td>Total</td>${cell('*', 'lf', dimensions(measures))}${cell('*', 'pieces', measures.some(x => x.recorded) ? measures.reduce((n, x) => n + x.pieces, 0) : '')}${cell('*', 'boards', esc(stockLabel(measures.flatMap(x => x.stock))))}${cell('*', 'materials', fm(materialCost(job)))}${cell('*', 'supplies', fm(job.consumables))}${cell('*', 'hours', hrs(job.hours.likely))}${cell('*', 'labor', fm(netLabor(job)))}${cell('*', 'items', fm(job.itemCost.likely))}${cell('*', 'days', days || '')}${cell('*', 'price', m2(job.price.likely))}<td></td></tr></tfoot></table></div>
    ${addRoomHtml(job, prop)}${job.other.items.length ? '' : `<p class="es-itemacts"><button type="button" class="btn small" data-add-item="${esc(root.id)}">+ PROJECT-WIDE ITEM</button> <span class="note">work for the whole project rather than one room: permits, protection, a dumpster</span></p>`}
    <p class="note">Open a room for its cuts and stock allocation. Materials are installed products. Supplies are consumables. Net labor includes the ${pct(s.discount)} discount. Open a price for tax and adjustments. Room workdays show elapsed scheduled time and can overlap.</p></section>`;
  const set = (key, label, value, unit, step) => `<label class="es-set"><span>${esc(label)}</span><span><input type="number" min="0" step="${step}" inputmode="decimal" data-set="${key}" value="${value}">${unit ? `<i>${unit}</i>` : ''}</span></label>`;
  const line = (label, v, k, sub, cls = '') => `<tr data-d="cost:${k}" class="lk ${cls}"><td>${esc(label)}${sub ? `<span class="note"> ${esc(sub)}</span>` : ''}</td><td class="num">${k === 'price' ? m2(v) : fm(v)}</td></tr>`;
  const build = `<section class="es-sec"><h2>How the price is built</h2>
    <div class="es-sets"><label class="es-set"><span>Who does it</span><span><select data-job-who aria-label="Who does the trim"><option value="">Published times</option>${installers().map(x => `<option value="${esc(x.id)}" ${s.who && s.who.id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></span></label>${s.who ? `<label class="es-set"><span>${esc(s.who.name)}'s rate</span><span><input type="number" min="0" step="1" inputmode="decimal" data-who-rate value="${s.who.rate}"><i>$/hr</i></span></label>` : set('laborRate', 'Carpenter rate', s.laborRate, '$/hr', 1)}${set('contingency', 'Contingency', +(s.contingency * 100).toFixed(2), '%', 1)}${set('markup', 'Overhead and profit', +(s.markup * 100).toFixed(2), '%', 1)}${set('discount', 'Labor discount', +(s.discount * 100).toFixed(2), '%', 1)}${set('taxRate', 'Tax on materials', +(s.taxRate * 100).toFixed(3), '%', 0.125)}${set('sparePerMoulding', 'Spare boards each', s.sparePerMoulding, '', 1)}<label class="es-set"><span>Price book area</span><span><select data-cost-area aria-label="Prices for this area">${costAreas().map(a => `<option value="${esc(a.id)}" ${a.id === costAreaFor(root, prop) ? 'selected' : ''}>${esc(a.label + (a.factor !== 1 ? ' ×' + a.factor : ''))}</option>`).join('')}</select></span></label></div>
    <div class="es-tbl"><table class="es-t es-build"><tbody>
      ${job.materials || job.hours.likely ? line('Materials', materialCost(job), 'materials', '') + line('Supplies', job.consumables, 'supplies', 'consumables') + line('Gross labor', job.labor.likely, 'labor', `${hrs(job.hours.likely)} hrs at ${fm(s.laborRate)}/hr${s.who ? ', ' + esc(s.who.name) : ''}`) : ''}
      ${job.itemCost.high ? line('Scope items', job.itemCost.likely, 'items', 'lump-sum installed prices') : ''}
      ${s.contingency ? line(`Contingency ${pct(s.contingency)}`, job.contingency.likely, 'contingency') : ''}
      ${s.markup ? line(`Overhead and profit ${pct(s.markup)}`, job.markup.likely, 'markup') : ''}
      ${line(`Discount ${pct(s.discount)} off labor`, -job.discount.likely, 'discount')}
      ${line(`Tax ${pct(s.taxRate)} on materials and supplies`, job.tax, 'tax')}
      ${line('Total', job.price.likely, 'price', '', 'tot')}</tbody></table></div></section>`;
  inner.innerHTML = head + warn + table + suppliesHtml(job) + build + bidsHtml(job);
  bindJob(inner, job);
  // Opening a project with the model beside the page outlines everything it is linked to.
  if (shownJob !== root.id) { shownJob = root.id; outline('job:' + root.id, linkedIds(job.tree)); }
  // A thing right-clicked in MODEL BESIDE is added to the room opened last, else to the project.
  const into = (lastRoom && open.has(lastRoom) && job.rooms.find(r => r.key === lastRoom && r.project !== root)) || null;
  const target = into ? into.project : root;
  setScopeTarget({ name: into ? into.name : (root.name || 'the project'), add: measured => {
    const it = addMeasured(target, measured); open.add(into ? into.key : 'other'); touch(); render(true);
    el?.querySelector(`tr[data-si="${CSS.escape(it.id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } });
  // The boards bought are PRODUCTS records (their store pages and prices); make any missing.
  if (trim && ensureBoardProducts(trim, prop)) touch();
}

function roomBody(job, r) {
  const t = job.trim;
  const names = new Set(r.trim.map(x => x.name));
  const walls = t && !t.error ? t.walls.filter(w => names.has(w.room)) : [];
  const wallsHtml = walls.map(w => {
    const boards = t.boards.filter(b => b.wall === w.id);
    let elev = '', cuts = '';
    try { elev = elevationSvg(w, t, { maxW: 560, maxH: 230, fluid: true }); } catch (e) { elev = `<p class="note">${esc(e.message)}</p>`; }
    try { cuts = boards.length ? cutsHtml(boards, w.id, t, { fluid: true }) : '<p class="note">Cut from boards drawn under another wall.</p>'; } catch (e) { cuts = `<p class="note">${esc(e.message)}</p>`; }
    return `<div class="es-wall"><h4>${esc(w.name)} <span class="note">${fmtLen(w.h1 - w.h0)} wide · ${plural(t.pieces.filter(p => p.wall === w.id).length, 'piece')}</span></h4><div class="es-elev">${elev}</div><div class="es-cuts">${cuts}</div></div>`;
  }).join('');
  const groups = t && !t.error ? t.groups.filter(g => names.has(g.room)) : [];
  const cut = groups.length ? `<h3>Cut list</h3><div class="es-tbl"><table class="es-t es-cut"><thead><tr><th>Piece</th><th>Wood</th><th class="num">Qty</th><th class="num">Length</th><th>Ends, left / right</th><th>From board</th></tr></thead><tbody>
    ${groups.map(g => `<tr data-d="piece:${esc(g.mark)}"><td><b>${esc(g.name)}</b> <span class="note">${esc(g.mark)}</span></td><td class="nw">${esc(g.size)}</td><td class="num">${g.qty}</td><td class="num"><b>${lenIn(g.lin)}</b></td><td>${esc(g.endL)} / ${esc(g.endR)}</td><td class="note">${esc([...new Set(t.pieces.filter(p => p.mark === g.mark).map(p => p.stick))].join(', '))}</td></tr>`).join('')}</tbody></table></div>` : '';
  const labor = r.trim.flatMap(x => x.labor || []);
  const who = job.settings.who;
  const k = esc(r.key);
  const shown = new Set(labor.map(l => l.task));
  const more = r.trim.length ? (ESTIMATE_DATA.labor.tasks || []).filter(x => !shown.has(x.id)) : [];
  const laborHtml = labor.length ? `<h3>Labor <span class="note">${who ? `${esc(who.name)}'s times` : 'published times'}; type over a quantity or a time to change it for this room</span></h3><div class="es-tbl"><table class="es-t es-labor"><thead><tr><th>Task</th><th class="num">Quantity</th><th></th><th class="num">Hrs each</th><th class="num">Hours</th><th></th></tr></thead><tbody>
    ${labor.map(l => { const set = l.qtySet || l.eachSet === 'room', off = l.qtySet && !(l.qty > 0); return `<tr data-lt="${esc(r.key)}|${esc(l.task)}" data-ctx="task|${esc(r.key)}|${esc(l.task)}" class="${set ? 'typed' : ''} ${off ? 'off' : ''}"><td data-d="task:${esc(l.task)}" class="lk">${esc(l.label)}</td>
      <td class="num"><input class="es-cell ${l.qtySet ? 'set' : ''}" type="number" min="0" step="any" inputmode="decimal" data-lq="${k}|${esc(l.task)}" value="${fmtQ(l.qty)}" aria-label="${esc(l.label)}: quantity" title="${l.qtySet ? 'Typed; the drawing counts ' + fmtQ(l.counted) : 'Counted from the drawing'}"></td><td class="unit">${esc(Math.abs(l.qty - 1) < 1e-9 ? l.unitOne || l.unit : l.unit)}</td>
      <td class="num"><input class="es-cell ${l.eachSet === 'room' ? 'set' : ''}" type="number" min="0" step="any" inputmode="decimal" data-le="${k}|${esc(l.task)}" value="${+l.rate.toFixed(4)}" aria-label="${esc(l.label)}: hours each" title="${l.eachSet === 'room' ? 'Typed for this room; ' + (who && who.each && who.each[l.task] != null ? esc(who.name) + "'s time is " + who.each[l.task] : 'the published time is ' + l.published) : l.eachSet === 'who' ? esc(who.name) + "'s time (published " + l.published + ')' : 'Published time'}"></td>
      <td class="num">${hrs(l.hours)}</td><td class="nw">${set ? `<button type="button" class="btn small ghost" data-lr="${k}|${esc(l.task)}" title="Back to the drawing's count and ${who ? esc(who.name) + "'s" : 'the published'} time">${off ? 'PUT BACK' : 'RESET'}</button>` : ''}${off ? '' : `<button type="button" class="row-del" data-task-del="${k}|${esc(l.task)}" title="Take ${esc(l.label)} out of this room" aria-label="Take ${esc(l.label)} out of this room">×</button>`}</td></tr>`; }).join('')}</tbody></table></div>
    ${more.length ? `<select class="es-addtask" data-addtask="${k}" aria-label="Add a task to this room"><option value="">+ Add a task the drawing does not count</option>${more.map(x => `<option value="${esc(x.id)}">${esc(x.label)} (${esc(x.unit)})</option>`).join('')}</select>` : ''}` : '';
  // Items belong to the room's subproject; a room whose trim the project holds directly has none
  // of its own (its items are the project-wide ones).
  const own = r.project !== job.root;
  const head = own ? `<div class="es-roomhead"><label>Name <input class="es-cell text" data-rf="name" data-room-of="${esc(r.project.id)}" value="${esc(r.project.name || '')}"></label>
    <label>Room in the model <select data-rf="roomId" data-room-of="${esc(r.project.id)}"><option value="">None</option>${(activeProperty()?.rooms || []).map(x => `<option value="${esc(x.id)}" ${r.project.roomId === x.id ? 'selected' : ''}>${esc(x.name || 'Room')}</option>`).join('')}</select></label>
    <button type="button" class="btn small ghost danger" data-del-room="${esc(r.project.id)}">REMOVE THIS ROOM</button></div>` : '';
  const drawnCosts = r.trim.length ? `<div class="es-drawn-costs"><b>Drawn trim</b>
    <span>Materials ${m2(r.boards + r.unassignedPurchases.filter(p => p.costType === 'material').reduce((n, p) => n + p.amount, 0))}</span>
    <span>Net labor ${m2(r.trimHours.likely * job.settings.laborRate * (1 - job.settings.discount))}</span>
    <span>Supplies ${m2(r.unassignedPurchases.filter(p => p.costType === 'supply').reduce((n, p) => n + p.amount, 0))}</span></div>` : '';
  const items = own ? `<h3>Scope items</h3>${itemsTable(r.project, r.items, job)}` : '';
  const m = roomTakeoff(r, t);
  const measuredCuts = m.lines.length ? `<details class="es-cut-detail"><summary>Cut list · ${plural(m.lines.reduce((n, row) => n + row.quantity, 0), 'piece')}</summary>${measuredTable(m.lines)}</details>` : '';
  const assignedStock = m.stock.length ? `<details class="es-cut-detail"><summary>Room stock · ${esc(stockLabel(m.stock))}</summary>${stockList(m.stock)}</details>` : '';
  return `<div class="es-roombody">${head}${drawnCosts}${measuredCuts}${assignedStock}${walls.length ? `<h3>Walls and the boards they are cut from</h3>${wallsHtml}` : ''}${m.hasNative ? cut : ''}${laborHtml}${items}</div>`;
}
function measuredTable(lines) {
  return `<div class="es-tbl"><table class="es-t es-cut"><thead><tr><th>Mark</th><th>Piece</th><th>Qty</th><th>Length</th><th>Width</th><th>Cut details</th></tr></thead><tbody>${lines.map(x => {
    const width = x.exposedWidthIn ?? x.ripWidthIn ?? x.widthIn;
    const ends = x.endTreatment || [x.endLeft, x.endRight].filter(Boolean).join(' / ');
    const stock = x.stockMark || x.stockBoard || (x.stockSheet != null ? 'Sheet ' + x.stockSheet : '');
    const origin = Number.isFinite(x.stockStartIn) ? ' at ' + lenIn(x.stockStartIn) :
      Number.isFinite(x.stockXIn) && Number.isFinite(x.stockYIn) ? ' at ' + lenIn(x.stockXIn) + ' × ' + lenIn(x.stockYIn) : '';
    const details = [stock ? stock + origin : '', ends, x.roughRipWidthIn ? 'Rough rip ' + lenIn(x.roughRipWidthIn) : '',
      x.blankLengthIn && x.blankWidthIn ? 'Blank ' + lenIn(x.blankLengthIn) + ' × ' + lenIn(x.blankWidthIn) : '',
      x.splice ? 'Splice ' + x.splice : ''].filter(Boolean).join(' · ');
    return `<tr><td>${esc(x.mark || '—')}</td><td>${cutProduct(x)}</td><td>${fmtQ(x.quantity)}</td><td>${x.lengthIn > 0 ? lenIn(x.lengthIn) : '—'}</td><td>${width > 0 ? lenIn(width) + (x.exposedWidthIn ? ' face' : '') : '—'}</td><td>${esc(details || '—')}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
const fmtQ = q => Math.abs(q - Math.round(q)) < 1e-9 ? String(Math.round(q)) : (Math.round(q * 10) / 10).toString();
const itemsTable = (project, items, job) => `${items.length ? `<div class="es-tbl"><table class="es-t es-items" data-items-of="${esc(project.id)}">${ITEM_HEAD}<tbody>
  ${scopeCostGroups(items, job).map(group => itemGroupRowsHtml(group, itemProblem, job.settings)).join('')}</tbody></table></div>` : ''}
  <p class="es-itemacts"><button type="button" class="btn small" data-add-item="${esc(project.id)}">+ ADD ITEM</button>${items.length ? '' : ' <span class="note">or right-click a room, wall, door or object in MODEL BESIDE to add it measured</span>'}</p>`;

function bidsHtml(job) {
  const root = job.root, bids = root.bids || [], labor = job.labor.likely;
  return `<section class="es-sec"><h2>Bids received</h2>
    <p class="note">What carpenters quote for the labor on the installer bid form (DOCUMENTS), beside the estimate's ${fm(labor)} for ${hrs(job.hours.likely)} hours.</p>
    ${bids.length ? `<div class="es-tbl"><table class="es-t"><thead><tr><th>Bidder</th><th>Date</th><th class="num">Hours</th><th class="num">Amount</th><th class="num">Against the estimate</th><th></th></tr></thead><tbody>
      ${bids.map(b => { const d = (Number(b.amount) || 0) - labor; return `<tr data-bid="${esc(b.id)}"><td><b>${esc(b.who)}</b>${b.scope ? `<span class="note"> ${esc(b.scope)}</span>` : ''}</td><td>${esc(b.date ? fmtDate(b.date) : '')}</td><td class="num">${b.hours ? hrs(b.hours) : ''}</td><td class="num">${fm(Number(b.amount) || 0)}</td><td class="num ${d > 0 ? 'over' : 'under'}">${labor ? (d >= 0 ? '+' : '−') + fm(Math.abs(d)) : ''}</td><td><button class="btn small ghost" data-del-bid="${esc(b.id)}">REMOVE</button></td></tr>`; }).join('')}</tbody></table></div>` : ''}
    <form class="es-bid" data-add-bid><input name="who" placeholder="Bidder" required aria-label="Bidder"><input name="hours" type="number" min="0" step="0.5" placeholder="Hours" aria-label="Hours"><input name="amount" placeholder="Amount" required aria-label="Amount"><input name="scope" placeholder="What it covers" aria-label="What it covers"><button class="btn small" type="submit">ADD BID</button></form></section>`;
}

const PCT = new Set(['contingency', 'markup', 'taxRate', 'discount']);
// Where a project stands.
const STATUSES = [['idea', 'Idea'], ['scoped', 'Scoped'], ['planned', 'Planned'], ['committed', 'Committed'], ['in-progress', 'In progress'], ['done', 'Done']];

function newJob(prop) {
  const p = { id: uid('proj'), name: 'New project', propertyId: prop.id, category: 'interior', status: 'idea', selected: true, startDate: '', notes: '', items: [], parentId: '', roomId: '', source: '' };
  ws.data.projects.push(p);
  return p;
}
// A room of a job is a subproject; it usually stands for a room in the model.
function addRoomHtml(job, prop) {
  const used = new Set(subprojectsOf(job.root).map(x => x.roomId).filter(Boolean));
  const free = (prop?.rooms || []).filter(r => !used.has(r.id));
  return `<p class="es-itemacts"><select data-add-room aria-label="Add a room to this project"><option value="">+ Add a room</option>${free.map(r => `<option value="${esc(r.id)}">${esc(r.name || 'Room')}</option>`).join('')}<option value="-">A room or area not in the model</option></select></p>`;
}
function bindJob(inner, job) {
  const root = job.root;
  inner.querySelectorAll('[data-room]').forEach(tr => {
    const toggle = () => {
      const k = tr.dataset.room;
      if (open.has(k)) open.delete(k);
      else {
        open.add(k); lastRoom = k;
        const r = job.rooms.find(x => x.key === k);
        if (r) outline('room:' + k, [...linkedIds(r.project !== root ? [r.project] : [], r.items), ...r.trim.flatMap(x => (job.trim.pieces || []).filter(q => q.room === x.name).map(q => q.section)).filter(Boolean)]);
        else if (k === 'other') outline('other:' + root.id, linkedIds([], job.other.items));
      }
      render(true);
    };
    tr.onclick = e => { if (e.target.closest('input,select,button')) return; if (!e.target.closest('[data-d]') || e.target.closest('td:first-child')) toggle(); };
    tr.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === tr) { e.preventDefault(); toggle(); } };
  });
  // The project itself: name, status, notes, price area, deleting it; its rooms.
  // The name wraps like a heading; Enter keeps it rather than starting a new line.
  inner.querySelector('textarea[data-jf="name"]').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } };
  inner.querySelectorAll('[data-jf]').forEach(i => i.onchange = () => { const f = i.dataset.jf; root[f] = f === 'name' ? (i.value.trim() || 'Project') : i.value; touch(); soon(); });
  inner.querySelector('[data-cost-area]')?.addEventListener('change', e => { root.costArea = e.target.value; for (const x of job.tree) repriceProject(x, root.costArea); touch(); soon(); });
  inner.querySelector('[data-del-job]').onclick = () => {
    const subs = subprojectsOf(root);
    if (!confirm(`Delete "${root.name}"${subs.length ? ` and its ${plural(subs.length, 'room')}` : ''}, with everything priced in it? REMOVED RECORDS (FILE) brings it back.`)) return;
    const gone = new Set([root.id, ...subs.map(x => x.id)]);
    keepRemoved(activeProperty(), 'projects', ws.data.projects.filter(x => gone.has(x.id)));
    ws.data.projects = ws.data.projects.filter(x => !gone.has(x.id));
    touch(); go(target());
  };
  inner.querySelector('[data-add-room]')?.addEventListener('change', e => {
    const v = e.target.value; if (!v) return;
    const r = v !== '-' && (activeProperty()?.rooms || []).find(x => x.id === v);
    const sub = { id: uid('proj'), name: r ? r.name || 'Room' : 'New room', propertyId: root.propertyId, parentId: root.id, roomId: r ? r.id : '', category: root.category || 'interior', status: root.status || 'idea', selected: root.selected !== false, startDate: '', notes: '', items: [], source: '' };
    ws.data.projects.push(sub); open.add(sub.id); lastRoom = sub.id; touch(); render(true);
    if (!r) setTimeout(() => { const n = el?.querySelector(`[data-rf="name"][data-room-of="${CSS.escape(sub.id)}"]`); if (n) { n.focus(); n.select(); } }, 0);
  });
  inner.querySelectorAll('[data-rf]').forEach(i => i.onchange = () => { const x = projectById(i.dataset.roomOf); if (!x) return; x[i.dataset.rf] = i.dataset.rf === 'name' ? (i.value.trim() || 'Room') : i.value; touch(); soon(); });
  inner.querySelectorAll('[data-del-room]').forEach(b => b.onclick = () => {
    const x = projectById(b.dataset.delRoom); if (!x) return;
    const trim = (activeProperty()?.trims || []).filter(t => t.projectId === x.id).length;
    if (!confirm(`Remove ${x.name} from this project${x.items.length ? `, with its ${plural(x.items.length, 'scope item')}` : ''}?${trim ? ` Its ${plural(trim, 'trim section')} stay in the model, no longer priced.` : ''} REMOVED RECORDS (FILE) brings it back.`)) return;
    keepRemoved(activeProperty(), 'projects', [x]);
    ws.data.projects = ws.data.projects.filter(y => y !== x);
    open.delete(x.id); touch(); render(true);
  });

  // Scope items: their rows, adding and removing.
  const redraw = problem => { itemProblem = problem || null; touch(); soon(); };
  inner.querySelectorAll('table[data-items-of]').forEach(tb => {
    const project = projectById(tb.dataset.itemsOf);
    tb.querySelectorAll('tr[data-si], [data-edit-si]').forEach(tr => { const it = (project.items || []).find(x => x.id === (tr.dataset.si || tr.dataset.editSi)); if (it) bindItemRow(tr, project, it, redraw); });
  });
  inner.querySelectorAll('[data-add-item]').forEach(b => b.onclick = () => {
    const project = projectById(b.dataset.addItem), it = newItem();
    project.items = [...(project.items || []), it]; if (project === root) open.add('other'); touch(); render(true);
    const n = el && el.querySelector(`tr[data-si="${CSS.escape(it.id)}"] [data-si-f="name"]`); if (n) { n.focus(); n.select(); }
  });
  inner.querySelectorAll('[data-si-del]').forEach(b => b.onclick = () => {
    const hit = job.tree.flatMap(x => (x.items || []).map(it => ({ x, it }))).find(y => y.it.id === b.dataset.siDel);
    if (!hit || !confirm(`Remove "${hit.it.name || 'this item'}"? REMOVED RECORDS brings it back.`)) return;
    removeItem(hit.x, hit.it, job.tree); touch(); render(true);
  });
  const lab = (sel, f) => inner.querySelectorAll(sel).forEach(i => i.onchange = () => {
    const [key, task] = i.dataset[f === 'qty' ? 'lq' : 'le'].split('|');
    if (i.value !== '' && !(Number(i.value) >= 0)) { render(true); return; }
    setRoomLabor(root, key, f, task, i.value === '' ? null : i.value); touch(); soon();
  });
  lab('[data-lq]', 'qty'); lab('[data-le]', 'each');
  inner.querySelectorAll('[data-task-del]').forEach(b => b.onclick = () => { const [key, task] = b.dataset.taskDel.split('|'); setRoomLabor(root, key, 'qty', task, 0); touch(); render(true); });
  bindSupplies(inner, job);
  bindMenu(inner, job);
  inner.querySelectorAll('[data-lr]').forEach(b => b.onclick = () => { const [key, task] = b.dataset.lr.split('|'); setRoomLabor(root, key, 'qty', task, null); setRoomLabor(root, key, 'each', task, null); touch(); render(true); });
  inner.querySelectorAll('[data-addtask]').forEach(sel => sel.onchange = () => { if (!sel.value) return; setRoomLabor(root, sel.dataset.addtask, 'qty', sel.value, 1); touch(); render(true); });
  inner.querySelector('[data-job-who]')?.addEventListener('change', e => { setJobWho(root, e.target.value); touch(); render(true); });
  inner.querySelector('[data-who-rate]')?.addEventListener('change', e => { const v = Number(e.target.value); if (!(v >= 0)) { render(true); return; } job.settings.who.rate = v; touch(); render(true); });
  inner.querySelectorAll('[data-set]').forEach(i => i.onchange = () => {
    const k = i.dataset.set, v = Number(i.value);
    if (!Number.isFinite(v) || v < 0) { i.value = PCT.has(k) ? +(JOB_DEFAULTS[k] * 100) : JOB_DEFAULTS[k]; return; }
    setJobSetting(root, k, PCT.has(k) ? v / 100 : v); touch(); soon();
  });
  inner.querySelector('[data-remove-covered]')?.addEventListener('click', () => {
    if (!confirm(`Remove ${plural(job.covered.length, 'scope item')} the drawing now prices? REMOVED RECORDS (FILE) brings them back.`)) return;
    const prop = activeProperty();
    for (const x of job.tree) {
      const gone = (x.items || []).filter(it => job.covered.some(c => c.item === it));
      if (!gone.length) continue;
      keepRemoved(prop, 'item', gone, x.id);
      x.items = x.items.filter(it => !gone.includes(it));
    }
    touch(); render(true);
  });
  const form = inner.querySelector('[data-add-bid]');
  form.onsubmit = e => {
    e.preventDefault();
    const f = new FormData(form), amount = readMoney(String(f.get('amount') || ''));
    if (Number.isNaN(amount.value)) { const a = form.querySelector('[name=amount]'); a.setCustomValidity(amount.error); a.reportValidity(); return; }
    root.bids = [...(root.bids || []), { id: uid('bid'), who: String(f.get('who')).trim(), date: isoToday(), hours: Number(f.get('hours')) || 0, amount: amount.value, scope: String(f.get('scope') || '').trim() }];
    touch(); render(true);
  };
  inner.querySelectorAll('[data-del-bid]').forEach(b => b.onclick = () => { root.bids = (root.bids || []).filter(x => x.id !== b.dataset.delBid); if (!root.bids.length) delete root.bids; touch(); render(true); });
  inner.addEventListener('click', e => {
    const a = e.target.closest('[data-d]');
    if (!a || e.target.closest('input,button:not([data-d]),select')) return;
    const key = a.dataset.d;
    if (hist[hpos] !== key) { hist = hist.slice(0, hpos + 1); hist.push(key); hpos = hist.length - 1; }
    paint();
  });
}

// ---------- the detail column ----------
function paint() {
  if (!el) return;
  const body = el.querySelector('#es-dbody'), key = hist[hpos], t = target();
  el.querySelector('[data-back]').disabled = hpos <= 0;
  el.querySelectorAll('.es-main .on').forEach(n => n.classList.remove('on', 'td-on'));
  const job = !t.program && !t.who && projectById(t.id) ? jobOf(projectById(t.id)) : null;
  const d = key ? detail(key, job) : null;
  el.querySelector('.es').classList.toggle('detail-open', !!d);
  if (paintedKey !== key) body.scrollTop = 0;
  el.querySelector('#es-crumb').textContent = d ? d.kind : 'Details';
  if (!d) {
    paintedKey = '';
    body.innerHTML = t.who ? '<p class="note">Click a task for where its published time comes from.</p>' : t.program ? '<p class="note">Tick projects into the program to compare them with the budget cap. Each price is the project\'s estimate.</p>'
      : '<p class="note">Click a room to open its walls, boards and cut list. Click any number, a piece, a board, a labor task, a scope item or a line of the price for how it is worked out; each answer links on down to what it is made of.</p>';
    return;
  }
  body.innerHTML = `<div class="d-title">${d.title}</div>${d.sub ? `<div class="d-sub">${d.sub}</div>` : ''}${d.html}${d.model ? `<p><button class="btn small" data-model>${icon('model')}SHOW IN THE MODEL</button></p>` : ''}`;
  body.querySelectorAll('[data-d]').forEach(a => a.onclick = () => { hist = hist.slice(0, hpos + 1); hist.push(a.dataset.d); hpos++; paint(); });
  body.querySelectorAll('[data-go-room]').forEach(a => a.onclick = e => { e.preventDefault(); goRoom(a.dataset.goRoom, a.dataset.goTask); });
  body.querySelectorAll('[data-go-who]').forEach(a => a.onclick = e => { e.preventDefault(); go({ who: a.dataset.goWho }); });
  if (key.startsWith('supply:')) { const editor = el.querySelector('[data-order-editor]'); if (editor) editor.open = true; }
  if (d.bind) d.bind(body);
  if (d.model && paintedKey !== key) outline('d:' + key, d.model);
  paintedKey = key;
  body.querySelector('[data-model]')?.addEventListener('click', () => { if (modelBeside()) showInModel(d.model, { frame: 'always' }); else document.getElementById('btn-beside')?.click(); });
  el.querySelectorAll(`.es-main [data-d="${CSS.escape(key)}"]`).forEach(n => n.classList.add(n instanceof SVGElement ? 'td-on' : 'on'));
  el.querySelectorAll(`.es-main .td-on`).forEach(n => n.classList.add('on'));
}
// ---------- who does the work ----------
function renderWho(inner, x) {
  if (!x) { inner.innerHTML = '<header class="es-head"><h1>Not on the list</h1></header><p class="note">That carpenter or crew was removed.</p>'; return; }
  const LAB = ESTIMATE_DATA.labor, tasks = LAB.tasks || [];
  const jobs = ws.data.projects.filter(p => !p.parentId && p.job && p.job.who === x.id);
  inner.innerHTML = `<header class="es-head"><div class="es-kicker">Who does the work</div><h1>${esc(x.name)}</h1></header>
    <section class="es-sec"><div class="es-sets">
      <label class="es-set"><span>Name</span><span><input type="text" data-wf="name" value="${esc(x.name)}"></span></label>
      <label class="es-set"><span>Trade</span><span><input type="text" data-wf="trade" value="${esc(x.trade || '')}"></span></label>
      <label class="es-set"><span>Rate</span><span><input type="number" min="0" step="1" inputmode="decimal" data-wf="rate" value="${x.rate}"><i>$/hr</i></span></label></div>
      <p class="note">${jobs.length ? 'Does ' + jobs.map(p => `<a href="#/estimate?project=${encodeURIComponent(p.id)}" data-job="${esc(p.id)}">${esc(p.name)}</a>`).join(', ') + '.' : 'Not on a job yet: choose them under "Who does it" in a project\'s price.'}</p></section>
    <section class="es-sec"><h2>Times per task</h2><p class="note">Hours for one unit of each task. Blank is the published time; type a time to use this person's own.</p>
    <div class="es-tbl"><table class="es-t es-labor"><thead><tr><th>Task</th><th>Per</th><th class="num">Published</th><th class="num">Range</th><th class="num">Their time</th><th></th></tr></thead><tbody>
      ${tasks.map(t => { const own = x.each && x.each[t.id] != null; return `<tr class="${own ? 'typed' : ''}"><td data-d="task:${esc(t.id)}" class="lk">${esc(t.label)}</td><td class="unit">${esc(t.unit_one || t.unit)}</td><td class="num">${t.hours}</td><td class="num note">${t.low ?? ''}–${t.high ?? ''}</td>
        <td class="num"><input class="es-cell ${own ? 'set' : ''}" type="number" min="0" step="any" inputmode="decimal" data-wt="${esc(t.id)}" value="${own ? x.each[t.id] : ''}" placeholder="${t.hours}" aria-label="${esc(t.label)}: ${esc(x.name)}'s hours each"></td>
        <td>${own ? `<button type="button" class="btn small ghost" data-wr="${esc(t.id)}">RESET</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div></section>
    <section class="es-sec"><button type="button" class="btn small danger" data-wdel>REMOVE ${esc(x.name.toUpperCase())}</button></section>`;
  inner.querySelectorAll('[data-wf]').forEach(i => i.onchange = () => {
    const f = i.dataset.wf;
    if (f === 'rate') { const v = Number(i.value); if (!(v >= 0)) { render(true); return; } x.rate = v; } else x[f] = i.value.trim().slice(0, 120) || (f === 'name' ? 'Carpenter' : '');
    touch(); soon();
  });
  inner.querySelectorAll('[data-wt]').forEach(i => i.onchange = () => { if (setInstallerTime(x, i.dataset.wt, i.value)) touch(); soon(); });
  inner.querySelectorAll('[data-wr]').forEach(b => b.onclick = () => { setInstallerTime(x, b.dataset.wr, null); touch(); render(true); });
  inner.querySelectorAll('[data-job]').forEach(a => a.onclick = e => { e.preventDefault(); go({ id: a.dataset.job }); });
  inner.querySelector('[data-wdel]').onclick = () => {
    if (!confirm(`Remove ${x.name}? ${jobs.length ? plural(jobs.length, 'job') + ' go back to the published times.' : ''}`)) return;
    removeInstaller(x.id); touch(); go(target().who ? { program: true } : target());
  };
  inner.addEventListener('click', e => {
    const a = e.target.closest('[data-d]'); if (!a) return;
    if (hist[hpos] !== a.dataset.d) { hist = hist.slice(0, hpos + 1); hist.push(a.dataset.d); hpos = hist.length - 1; }
    paint();
  });
}

const kv = rows => '<dl class="kv">' + rows.filter(r => r[1] !== '' && r[1] != null).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('') + '</dl>';
const link = (k, text) => `<a class="dl" data-d="${esc(k)}">${text}</a>`;
// Open a room in the table, bring it into view and mark one of its labor lines.
function goRoom(key, task) {
  open.add(key); render(true);
  const row = el && el.querySelector(`tr[data-room="${CSS.escape(key)}"]`);
  const line = task && el && el.querySelector(`tr[data-lt="${CSS.escape(key + '|' + task)}"]`);
  (line || row)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  if (line) { line.classList.add('flash'); setTimeout(() => line.classList.remove('flash'), 1600); }
}
const ext = (href, text) => href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${text} ↗</a>` : '';
// A moulding as bought: its store items (each a PRODUCTS record), what was read on the store pages.
function productDetail(pid, t, propertyId) {
  const c = (t && t.catalog[pid]) || catalogItem(pid) || {};
  const b = t && t.buy.find(x => x.pid === pid), sale = (t && t.sale[pid]) || {};
  const items = storeItems(pid).filter(it => !b || (it.how === 'foot' ? b.lines.some(l => l.how === 'foot') : b.lines.some(l => l.how !== 'foot' && it.lenIn != null && Math.abs(l.lenIn - it.lenIn) < 0.01)) || it.lenIn == null);
  const row = it => {
    const rec = productForKey(it.key, propertyId), n = b ? b.lines.filter(l => it.how === 'foot' ? l.how === 'foot' : l.how !== 'foot' && Math.abs(l.lenIn - (it.lenIn || 0)) < 0.01).reduce((a, l) => a + l.order, 0) : 0;
    const price = rec && Number(rec.price) > 0 ? Number(rec.price) : it.price;
    return `<li><b>${it.how === 'foot' ? 'Cut by the foot' : it.lenIn != null ? feetInches(it.lenIn) + ' board' : 'Each'}</b>, ${m2(price)}${it.how === 'foot' ? ' a foot' : ''}${n ? ` · ${n} bought` : ''}<br><span class="note">${esc(it.item)}${rec && rec.priceCheckedAt ? ` · price seen ${esc(fmtDate(String(rec.priceCheckedAt).slice(0, 10)))}` : ''}</span><br>${ext(safeUrl(rec?.priceSourceUrl || rec?.url) || it.url, esc(c.store || 'Store') + ' page')}${rec ? ` · <a href="#/products?select=${encodeURIComponent(rec.id)}">In PRODUCTS</a>` : ''}</li>`;
  };
  return { kind: 'Product', title: esc(c.short || pid), sub: esc([c.brand, c.model, c.store].filter(Boolean).join(' · ')),
    html: trimCutaway(c) + productPhoto(items.map(it => productForKey(it.key, propertyId)).find(r => r?.imageUrl)) + kv([['Product', esc(c.title || '')], ['Size', esc(c.size || '')], ['Material', esc([c.material, c.finish].filter(Boolean).join(', '))], ['How it is sold', esc((b && b.soldText) || '')]])
      + `<h4>Bought as</h4><ul>${items.map(row).join('')}</ul>`
      + (b ? `<p class="note">${b.order} pieces, ${m2(b.ext)}${b.lines.some(l => l.spare) ? `, ${plural(b.lines.reduce((a, l) => a + l.spare, 0), 'spare')} included` : ''}.</p>` : '')
      + `<h4>Evidence</h4><p class="note">${esc([c.evidence, sale.evidence, sale.foot_checked, c.notes].filter(Boolean).join(' '))}</p>` };
}
function detail(key, job) {
  const i = key.indexOf(':'), kind = key.slice(0, i), id = key.slice(i + 1), t = job && job.trim && !job.trim.error ? job.trim : null, s = job ? job.settings : null;
  if (kind === 'product') return productDetail(id, t, job?.root.propertyId);
  if (kind === 'task' && !job) {
    const task = [...(ESTIMATE_DATA.labor.tasks || []), ...(ESTIMATE_DATA.labor.tasks_extra || [])].find(x => x.id === id); if (!task) return null;
    return { kind: 'Labor', title: esc(task.label), sub: `${task.hours} hrs per ${esc(task.unit_one || task.unit)} (low ${task.low ?? task.hours}, high ${task.high ?? task.hours})`, html: `<h4>Where the time comes from</h4><p>${esc(task.basis || '')}</p><p class="note">${esc(task.source || '')}</p>` };
  }
  if (!job) return null;
  if (kind === 'piece' && t) {
    const g = t.groups.find(x => x.mark === id); if (!g) return null;
    const c = t.catalog[g.product] || catalogItem(g.product) || {};
    const boards = [...new Set(t.pieces.filter(p => p.mark === id).map(p => p.stick))].map(b => t.boards.find(x => x.id === b && x.room === g.room)).filter(Boolean);
    return { kind: 'Piece ' + id, title: esc(g.name), sub: `${esc(g.size)} ${esc(g.material || '')}`, html: kv([['Length', `<b>${lenIn(g.lin)}</b> long point`], ['How many', g.qty], ['Ends', `${esc(g.endL)} / ${esc(g.endR)}, left / right as you face the wall`], ['Moulding', `${link('product:' + g.product, esc(c.short || g.product))}<br><span class="note">${esc([c.brand, c.model, c.store].filter(Boolean).join(' · '))}</span>`], ['Room', esc(g.room)]])
      + (boards.length ? `<h4>Cut from</h4><ul>${boards.map(b => `<li>${link('stick:' + b.key, esc(b.id))}, ${b.kit ? 'kit' : lenIn(b.stockIn)} ${m2(b.price)}</li>`).join('')}</ul>` : ''), model: g.section ? [g.section] : null };
  }
  if (kind === 'stick' && t) {
    const b = t.boards.find(x => x.key === id); if (!b) return null;
    const { item, record } = productForBoard(b.product, b.stockIn, b.how, job.root.propertyId);
    let svg = ''; try { svg = cutsHtml([b], b.wall, t, { fluid: true, lmax: b.stockIn }); } catch { /* none */ }
    return { kind: 'Board', title: esc(b.id) + ' · ' + esc(b.room), sub: `${esc(b.short)}, ${b.kit ? 'kit rail' : lenIn(b.stockIn)}${b.how === 'foot' ? ', cut to length at the store' : ''}, ${m2(b.price)}`,
      html: trimCutaway(t.catalog[b.product]) + productPhoto(record) + `<div class="es-cuts">${svg}</div>` + kv([['Moulding', link('product:' + b.product, esc(b.short))], ['Bought as', item ? `${esc(item.item)}<br>${ext(safeUrl(record?.priceSourceUrl || record?.url) || item.url, 'Store page')}${record ? ` · <a href="#/products?select=${encodeURIComponent(record.id)}">In PRODUCTS</a>` : ''}` : ''], ['Left over', b.drop > 1 / 32 ? lenIn(b.drop) + (b.drop < 12 ? ' waste' : ' offcut') : 'nothing']]) + `<h4>Cuts, longest first</h4><ul>${b.cuts.map(c => `<li>${link('piece:' + c.mark, esc(c.mark))} ${esc(c.name)}: <b>${lenIn(c.lin)}</b></li>`).join('')}</ul>` };
  }
  if (kind === 'task' && t) {
    const task = t.labor.taskById[id]; if (!task) return null;
    const keyOf = name => (job.rooms.find(r => r.trim.some(x => x.name === name)) || {}).key || '';
    const lines = t.rooms.flatMap(r => (r.labor || []).filter(l => l.task === id).map(l => ({ room: r.name, key: keyOf(r.name), ...l })));
    const h = lines.reduce((n, l) => n + l.hours, 0), who = s.who, mine = who && who.each && who.each[id] != null;
    return { kind: 'Labor', title: esc(task.label), sub: `${mine ? `${who.each[id]} hrs per ${esc(task.unit_one || task.unit)}, ${esc(who.name)}'s time; published ` : ''}${task.hours} hrs per ${esc(task.unit_one || task.unit)} (low ${task.low ?? task.hours}, high ${task.high ?? task.hours})`,
      html: kv([['This project', `${hrs(h)} hrs, ${fm(h * s.laborRate)}`], ['Who', who ? `<a href="#/estimate?who=${encodeURIComponent(who.id)}" data-go-who="${esc(who.id)}">${esc(who.name)}</a>, ${fm(who.rate)}/hr` : `Published times, ${fm(s.laborRate)}/hr`]])
        + `<ul>${lines.map(l => `<li><a href="#" class="dl" data-go-room="${esc(l.key)}" data-go-task="${esc(id)}">${esc(l.room)}</a>: ${fmtQ(l.qty)} ${esc(Math.abs(l.qty - 1) < 1e-9 ? l.unitOne || l.unit : l.unit)} × ${+l.rate.toFixed(4)} → ${hrs(l.hours)} hrs${l.qtySet || l.eachSet === 'room' ? ' <span class="note">(typed)</span>' : ''}</li>`).join('')}</ul><h4>Where the published time comes from</h4><p>${esc(task.basis || '')}</p><p class="note">${esc(task.source || '')}</p>` };
  }
  if (kind === 'item') {
    const hit = job.tree.flatMap(x => (x.items || []).map(it => ({ x, it }))).find(y => y.it.id === id); if (!hit) return null;
    const { it, x } = hit, ids = linkedIds([], [it]);
    const group = scopeCostGroups(x.items, job).find(g => g.item.id === it.id) || scopeCostGroups([it], job)[0];
    return { kind: 'Scope item', title: esc(it.name || 'Item'),
      html: itemDetailHtml(x, it, job, group), bind: body => bindItemDetail(body, x, it, () => { touch(); render(true); }), model: ids.length ? ids : null };
  }
  if (kind === 'cell') return cellDetail(job, t, s, ...id.split('|'));
  if (kind === 'supplies') return suppliesDetail({supplies: job.supplyOrder.rows, totals: {supplies: job.supplyOrder.total}});
  if (kind === 'supply') {
    const row = job.supplyOrder.rows.find(x => x.id === id);
    if (!row) return null;
    if (t && !row.carried && !row.added && t.supplies.some(x => x.id === id && x.need === row.need && x.packages === row.packages))
      return supplyDetail(t, id);
    return { kind: 'Supply', title: esc(supplyName(row)), sub: esc(row.package || ''),
      html: '<h4>How many</h4>' + (t && row.per && row.per in t.house ? link('measure:' + row.per, esc(amountOf(row.per, t.house[row.per]))) : '') + kv([['Packages needed', fmtQ(row.demand)], ['Available from above', fmtQ(row.carried)],
        ['Packages to buy', row.packages], ['Cost', m2(row.ext)], ['Supplier', ext(row.url, esc(row.store || 'Product'))]])
        + `<p>${esc(row.basis || '')}</p>` };
  }
  if (kind === 'measure' && t) return measureDetail(job, t, id);
  if (kind === 'cost') return costDetail(job, t, s, id);
  return null;
}

// ---------- the supplies: the job's list, to change ----------
// Counted for the whole job from the drawing's measures (rule and evidence in the detail column),
// then changed here: a count or a price typed over the rule's, a supply taken off (put back under
// Removed), or one added by hand.
function suppliesHtml(job) {
  const rows = job.supplyOrder.rows.map(x => `<tr data-sup="${esc(x.id)}" data-ctx="supply|${esc(x.id)}" class="${x.packagesSet || x.priceSet ? 'typed' : ''}">
      <td>${x.added ? `<input class="es-cell text" data-sup-name="${esc(x.id)}" value="${esc(x.product || '')}" aria-label="Supply name">` : link('supply:' + x.id, esc(x.product || x.id))}${x.package ? `<span class="note"> ${esc(x.package)}</span>` : ''}</td>
      <td class="note">${esc(x.added ? 'added' : x.category)}${x.carried > 0 ? `<br><strong>${x.packages === 0 ? 'Included above' : 'Uses remainder from above'}</strong>` : ''}</td>
      <td class="num">${x.added ? `<input class="es-cell" type="number" min="0" step="any" data-sup-f="packages" value="${x.demand}" aria-label="Packages needed">` : +x.demand.toFixed(3)}</td>
      <td class="num">${x.added ? x.packages : `<input class="es-cell" type="number" min="0" step="1" data-sup-f="packages" value="${x.packages}" aria-label="${esc(x.product)}: how many">`}</td>
      <td class="num"><input class="es-cell ${x.priceSet ? 'set' : ''}" type="number" min="0" step="0.01" inputmode="decimal" data-sup-f="price" value="${(+x.price).toFixed(2)}" aria-label="${esc(x.product)}: price each" title="${x.priceSet ? 'Typed; the store price was ' + m2(x.listPrice) : 'Store price'}"></td>
      <td class="num">${m2(x.ext)}</td>
      <td class="nw">${x.packagesSet || x.priceSet ? `<button type="button" class="btn small ghost" data-sup-reset="${esc(x.id)}">RESET</button>` : ''}<button type="button" class="row-del" data-sup-del="${esc(x.id)}" title="Remove ${esc(x.product)}" aria-label="Remove ${esc(x.product)}">×</button></td></tr>`).join('');
  const gone = job.supplyOrder.removed;
  return `<section class="es-sec"><a class="es-shopping-link" href="#/documents?job&amp;doc=shopping">Open shopping list in Documents</a>
    <details class="es-purchase-editor" data-order-editor ${purchaseEditors.has(job.root.id) ? 'open' : ''}><summary>Edit purchase quantities and unit prices</summary>
    <div class="es-tbl"><table class="es-t es-sup"><thead><tr><th>Supply</th><th>Group</th><th class="num">Need (packages)</th><th class="num">Buy</th><th class="num">Price each</th><th class="num">Total</th><th></th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><td colspan="5">Total</td><td class="num">${m2(job.supplyOrder.total)}</td><td></td></tr></tfoot></table></div>
    <form class="es-itemacts es-supadd" data-sup-add><input name="product" placeholder="+ Add a supply" aria-label="New supply" required><input name="package" placeholder="Package size" aria-label="Package size"><input name="packages" type="number" min="0" step="any" value="1" aria-label="How many"><input name="price" type="number" min="0" step="0.01" placeholder="Price each" aria-label="Price each"><button type="submit" class="btn small">ADD</button></form>
    ${gone.length ? `<p class="note">Removed: ${gone.map(x => `${esc(x.product)} <button type="button" class="btn small ghost" data-sup-restore="${esc(x.id)}">PUT BACK</button>`).join(' · ')}</p>` : ''}
    </details></section>`;
}
function bindSupplies(inner, job) {
  const root = job.root;
  const editor = inner.querySelector('[data-order-editor]');
  editor.ontoggle = () => { if (editor.open) purchaseEditors.add(root.id); else purchaseEditors.delete(root.id); };
  editor.onfocusin = e => { if (e.target.closest('input')) editor.open = true; };
  inner.querySelectorAll('tr[data-sup]').forEach(tr => {
    const id = tr.dataset.sup;
    tr.querySelectorAll('[data-sup-f]').forEach(i => i.onchange = () => { if (setSupply(root, id, i.dataset.supF, i.value)) { touch(); soon(); } else render(true); });
  });
  inner.querySelectorAll('[data-sup-name]').forEach(i => i.onchange = () => { renameSupply(root, i.dataset.supName, i.value); touch(); soon(); });
  inner.querySelectorAll('[data-sup-del]').forEach(b => b.onclick = () => { removeSupply(root, b.dataset.supDel); touch(); render(true); });
  inner.querySelectorAll('[data-sup-reset]').forEach(b => b.onclick = () => { setSupply(root, b.dataset.supReset, 'packages', null); setSupply(root, b.dataset.supReset, 'price', null); touch(); render(true); });
  inner.querySelectorAll('[data-sup-restore]').forEach(b => b.onclick = () => { restoreSupply(root, b.dataset.supRestore); touch(); render(true); });
  const form = inner.querySelector('[data-sup-add]');
  if (form) form.onsubmit = e => { e.preventDefault(); const f = new FormData(form); addSupply(root, { product: f.get('product'), package: f.get('package'), packages: f.get('packages'), price: f.get('price') }); touch(); render(true); };
}

// ---------- right-click: remove (or put back) what the row is ----------
let menuEl = null;
function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
function bindMenu(inner, job) {
  const root = job.root;
  inner.oncontextmenu = e => {
    const row = e.target.closest('[data-ctx], tr[data-si], tr[data-bid]');
    if (!row || e.target.closest('input,textarea,select')) return;
    const [kind, a, b] = (row.dataset.ctx || (row.dataset.si ? 'item|' + row.dataset.si : '')).split('|');
    const items = [];
    if (kind === 'room') {
      const r = job.rooms.find(x => x.key === a);
      if (r && r.project !== root) items.push([`Remove ${r.name}`, () => inner.querySelector(`[data-del-room="${CSS.escape(r.project.id)}"]`)?.click()]);
      if (r) items.push([open.has(a) ? 'Close' : 'Open', () => { if (open.has(a)) open.delete(a); else open.add(a); render(true); }]);
    } else if (kind === 'task') {
      const rooms = job.rooms.filter(r => r.trim.some(x => (x.labor || []).some(l => l.task === b)));
      items.push(['Take out of this room', () => { setRoomLabor(root, a, 'qty', b, 0); touch(); render(true); }]);
      if (rooms.length > 1) items.push(['Take out of every room', () => { for (const r of rooms) setRoomLabor(root, r.key, 'qty', b, 0); touch(); render(true); }]);
      items.push(['Back to the count and time', () => { setRoomLabor(root, a, 'qty', b, null); setRoomLabor(root, a, 'each', b, null); touch(); render(true); }]);
    } else if (kind === 'supply') {
      items.push(['Remove from the job', () => { removeSupply(root, a); touch(); render(true); }]);
      items.push(['Back to its count and price', () => { setSupply(root, a, 'packages', null); setSupply(root, a, 'price', null); touch(); render(true); }]);
    } else if (kind === 'item') items.push(['Remove this item', () => row.querySelector('[data-si-del]')?.click()]);
    else if (row.dataset.bid) items.push(['Remove this bid', () => row.querySelector('[data-del-bid]')?.click()]);
    if (!items.length) return;
    e.preventDefault(); closeMenu();
    menuEl = document.createElement('div');
    menuEl.className = 'es-menu'; menuEl.setAttribute('role', 'menu');
    menuEl.innerHTML = items.map(([t], i) => `<button type="button" role="menuitem" data-i="${i}">${esc(t)}</button>`).join('');
    document.body.append(menuEl);
    const w = menuEl.offsetWidth, h = menuEl.offsetHeight;
    menuEl.style.left = Math.min(e.clientX, innerWidth - w - 8) + 'px'; menuEl.style.top = Math.min(e.clientY, innerHeight - h - 8) + 'px';
    menuEl.querySelectorAll('button').forEach(btn => btn.onclick = () => { const f = items[Number(btn.dataset.i)][1]; closeMenu(); f(); });
    menuEl.querySelector('button').focus();
    setTimeout(() => { addEventListener('pointerdown', ev => { if (menuEl && !menuEl.contains(ev.target)) closeMenu(); }, { once: true }); addEventListener('keydown', ev => { if (ev.key === 'Escape') closeMenu(); }, { once: true }); }, 0);
  };
}

// ---------- how each number is worked out ----------
// Every figure on the page opens here, and each answer links on down: a room's price to its boards,
// supplies, hours and labor; the supplies to each product, its rule and the measure of the drawing it
// is counted from; the hours to each task, its quantity and its time.
const FT = 0.3048;
const COLS = { lf: 'Trim length and panel area', pieces: 'Cut pieces', boards: 'Stock needed', supplies: 'Supplies', materials: 'Materials', hours: 'Hours', labor: 'Labor', items: 'Installed lump sums', days: 'Scheduled working days', price: 'Price' };
const roomLink = (r, col, text) => link(`cell:${r.key}|${col}`, text);
const ftOf = v => (Math.round(v * 10) / 10).toLocaleString('en-US') + ' ft';
const eq = (parts, total) => `<p class="d-eq">${parts.join(' ')} = <b>${total}</b></p>`;
// The rooms of the engine (by name) behind a room of the job.
const engineRooms = (job, r) => r.trim.map(x => x.name);
const supplyName = x => x.product || x.id;
// What a measure of the drawing is and how it is counted.
const MEASURES = {
  rooms: ['Rooms', 'rooms', 'Rooms with trim in this job; per-room supplies (tape, plastic, sponges, blades) are counted per room or once for the job.'],
  trim_lf: ['Trim', 'ft', 'Every drawn piece of trim, its length along the wall.'],
  base_lf: ['Baseboard', 'ft', 'Feet of baseboard drawn.'], chair_lf: ['Chair rail', 'ft', 'Feet of chair rail drawn.'],
  cap_lf: ['Wainscot cap', 'ft', 'Feet of cap drawn.'], rail_lf: ['Top and bottom rails', 'ft', 'Feet of flat rail board drawn (board and batten).'],
  batten_lf: ['Battens', 'ft', 'Feet of vertical batten drawn.'], panel_lf: ['Panel moulding', 'ft', 'Feet of panel moulding drawn, round every frame.'],
  caulk_lf: ['Caulk bead', 'ft', 'Each piece\'s length once per caulked edge: twice for chair rail, cap, panel moulding and battens (both edges), once for base (its top edge).'],
  face_sf: ['Painted face', 'sf', 'Each piece\'s face width plus its thickness, times its length: the area two coats of paint cover.'],
  adhesive_lf: ['Adhesive bead', 'ft', 'Feet of batten, rail and cap, which go on with construction adhesive as well as nails.'],
  glued_joints: ['Glued joints', 'joints', 'Outside corners plus scarf joints, each glued.'],
  frame_corners: ['Frame corners', 'corners', 'Four per panel frame.'], copes: ['Coped joints', 'copes', 'Inside corners where one piece is coped over the other.'],
  holes: ['Nail holes', 'holes', 'Every nail the nailing rules put in, each a hole to fill.'],
};
function nailsOf(m) {
  const out = {}, rules = (ESTIMATE_DATA.supplies || {}).nailing || {};
  for (const r of Object.values(rules)) out['nails_' + r.gun] = (out['nails_' + r.gun] || 0) + (m[r.per] || 0) * r.nails_per_lf + (r.per_corner ? (m.frame_corners || 0) * r.per_corner : 0);
  out.holes = Object.values(out).reduce((a, b) => a + b, 0);
  return out;
}
function measureOf(t, name, key) {
  const w = t.rooms.find(x => x.name === name); if (!w) return 0;
  const m = w.measures || {};
  return key in m && typeof m[key] === 'number' ? m[key] : (nailsOf(m)[key] || 0);
}
function measureLabel(key) {
  if (MEASURES[key]) return MEASURES[key];
  const gun = key.startsWith('nails_') ? key.slice(6) : '';
  const GUN = { n16: '16-gauge finish nails', b15: '15-gauge finish nails', b20: '18-gauge brads', p23: '23-gauge pins' };
  if (gun) { const rule = Object.entries((ESTIMATE_DATA.supplies || {}).nailing || {}).filter(([, r]) => r.gun === gun).map(([k, r]) => `${k.replace('_', ' ')} ${r.nails_per_lf} a foot${r.per_corner ? ` and ${r.per_corner} a frame corner` : ''}`); return [GUN[gun] || `Nails (${gun})`, 'nails', `Nails from the nailing rules: ${rule.join('; ')}.`]; }
  return [key, '', ''];
}
const qtyOf = (v, unit) => `${(Math.round(v * 10) / 10).toLocaleString('en-US')} ${unit}`;
// "180.4 ft of baseboard", "28 coped joints", "672 16-gauge finish nails".
const amountOf = (key, v) => { const [label, unit] = measureLabel(key); return unit === 'ft' || unit === 'sf' ? `${qtyOf(v, unit)} of ${label.toLowerCase()}` : `${Math.round(v).toLocaleString('en-US')} ${label.replace(/^[A-Z]/, c => c.toLowerCase())}`; };

function cellDetail(job, t, s, key, col) {
  const all = key === '*', r = all ? null : key === 'other' ? { key: 'other', name: 'Project-wide items', ...job.other, trim: [], items: job.other.items } : job.rooms.find(x => x.key === key);
  if (!all && !r) return null;
  const where = all ? 'The whole job' : esc(r.name), kind = COLS[col] || 'Number';
  const names = all ? null : new Set(engineRooms(job, r));
  const perRoom = (f, fmt) => `<h4>By room</h4><ul>${job.rooms.filter(x => f(x)).map(x => `<li>${roomLink(x, col, esc(x.name))}: ${fmt(f(x))}</li>`).join('')}</ul>`;
  if (['lf', 'pieces', 'boards'].includes(col)) {
    const rooms = all ? job.rooms : [r];
    const measured = rooms.map(room => ({room, takeoff: roomTakeoff(room, t)}));
    const hasCuts = measured.some(x => x.takeoff.lines.length || x.room.project?.scopeTakeoff);
    const byRoom = format => `<ul>${measured.map(({room, takeoff}) =>
      `<li>${roomLink(room, col, esc(room.name))} · ${esc(format(takeoff) || 'No recorded quantity')}</li>`).join('')}</ul>`;
    if (col === 'boards') {
      const stock = measured.flatMap(x => x.takeoff.stock);
      const ids = new Set(stock.map(x => x.supplyId).filter(Boolean));
      const order = job.supplyOrder.rows.filter(row => ids.has(row.id));
      const orderHtml = order.length ? `<h4>Project purchase order${job.supplyOrder.partial ? ' · selected rooms' : ''}</h4><ul>${order.map(row =>
        `<li>${link('supply:' + row.id, esc(supplyName(row)))} · ${row.packages} × ${esc(row.package || 'package')} at ${m2(row.price)} = ${m2(row.ext)}</li>`).join('')}</ul>` : '';
      const cuts = !all && t ? t.boards.filter(b => names.has(b.room)) : [];
      return {kind, title: esc(stockLabel(stock) || 'No stock quantity recorded'), sub: where,
        html: (all ? byRoom(m => stockLabel(m.stock)) : stockList(stock)) + orderHtml +
          (cuts.length ? `<h4>Boards and cuts</h4><ul>${cuts.map(b => `<li>${link('stick:' + b.key, esc(b.id))} · ${esc(b.short)}, ${b.kit ? 'kit' : lenIn(b.stockIn)}</li>`).join('')}</ul>` : '')};
    }
    if (hasCuts && col === 'lf') {
      return {kind, title: dimensions(measured.map(x => x.takeoff)) || 'No trim length or panel area recorded', sub: where,
        html: all ? byRoom(m => dimensions([m])) : `<p>Linear feet add the trim lengths. Panel area is the exposed wall face in square feet.</p>${measuredTable(measured[0].takeoff.lines.filter(x => x.kind === 'trim' || x.kind === 'panel'))}`};
    }
    if (hasCuts && col === 'pieces') {
      return {kind, title: plural(measured.reduce((n, x) => n + x.takeoff.pieces, 0), 'cut piece'), sub: where,
        html: all ? byRoom(m => m.recorded ? plural(m.pieces, 'piece') : '') : measuredTable(measured[0].takeoff.lines)};
    }
  }
  if (col === 'lf') {
    if (all) return { kind, title: `${Math.round(job.rooms.reduce((n, x) => n + x.trimLf, 0))} ft of trim`, sub: where, html: perRoom(x => x.trimLf, v => ftOf(v)) };
    const by = new Map();
    for (const p of (t && t.inputs && t.inputs.pieces) || []) if (names.has(p.room)) by.set(p.product, (by.get(p.product) || 0) + p.len / FT);
    return { kind, title: `${ftOf(r.trimLf)} of trim`, sub: where, html: `<p>Every piece drawn in the room, measured along the wall, by moulding:</p><ul>${[...by].map(([pid, lf]) => `<li>${link('product:' + pid, esc((t.catalog[pid] || {}).short || pid))}: ${ftOf(lf)}</li>`).join('')}</ul>` };
  }
  if (col === 'pieces') {
    if (all) return { kind, title: `${job.rooms.reduce((n, x) => n + x.pieces, 0)} pieces`, sub: where, html: perRoom(x => x.pieces, v => v + ' pieces') };
    const groups = t ? t.groups.filter(g => names.has(g.room)) : [];
    return { kind, title: `${r.pieces} pieces`, sub: where, html: `<p>Each piece cut for the room, by mark: how many and how long.</p><ul>${groups.map(g => `<li>${link('piece:' + g.mark, esc(g.mark))} ${esc(g.name)}: ${g.qty} × ${lenIn(g.lin)}</li>`).join('')}</ul>` };
  }
  if (col === 'materials' || col === 'supplies') {
    const materials = col === 'materials';
    const value = x => materials ? materialCost(x) : x.consumables;
    const x = all ? job : r;
    const body = all ? perRoom(value, m2) + (value(job.other) ? `<p>Project-wide · ${m2(value(job.other))}</p>` : '') :
      (materials && r.boards ? `<p>${roomLink(r, 'boards', 'Drawn boards')} · ${m2(r.boards)}</p>` : '') +
      `<ul>${scopeCostGroups(r.items, job).flatMap(task => {
        const cost = materials ? task.materials : task.supplies;
        return cost ? [`<li>${link('item:' + task.item.id, esc(task.item.name))} · ${m2(cost)}</li>`] : [];
      }).join('')}${(r.unassignedPurchases || []).filter(p => p.costType === (materials ? 'material' : 'supply')).map(p =>
        `<li>${job.supplyOrder.rows.some(row => row.id === p.id) ? link('supply:' + p.id, esc(p.product || p.id)) : esc(p.product || p.id)} · ${m2(p.amount)}</li>`).join('')}</ul>`;
    return {kind, title: m2(value(x)) + (materials ? ' in installed materials' : ' in consumable supplies'), sub: where,
      html: body + '<p><a class="es-shopping-link" href="#/documents?job&amp;doc=shopping">Open shopping list in Documents</a></p>'};
  }
  if (col === 'hours') {
    if (all) return { kind, title: hrs(job.hours.likely) + ' hrs', sub: where, html: `<p>Each room's hours, to a tenth of an hour.</p>${perRoom(x => x.hours.likely, v => hrs(v) + ' hrs')}` };
    const lines = (r.trim || []).flatMap(x => x.labor || []), sumH = lines.reduce((n, l) => n + l.hours, 0);
    return { kind, title: hrs(r.hours.likely) + ' hrs', sub: where,
      html: `<p>Each task's quantity, counted from the drawing, times its hours each${s.who ? ` (${esc(s.who.name)}'s where set)` : ''}. Typed numbers are marked.</p><ul>${lines.map(l => `<li>${link('task:' + l.task, esc(l.label))}: ${fmtQ(l.qty)} ${esc(Math.abs(l.qty - 1) < 1e-9 ? l.unitOne || l.unit : l.unit)} × ${+l.rate.toFixed(4)} = ${hrs(l.hours)}${l.qtySet || l.eachSet === 'room' ? ' <span class="note">(typed)</span>' : ''}</li>`).join('')}</ul><p class="note">${(Math.round(sumH * 100) / 100).toFixed(2)} hrs, quoted to a tenth: ${hrs(r.trimHours?.likely || 0)} hrs before scope items.</p><ul>${r.items.filter(it => scopeHours(it) > 0).map(it => `<li>${link('item:' + it.id, esc(it.name))}: ${hrs(scopeHours(it))} hrs</li>`).join('')}</ul>` };
  }
  if (col === 'labor') {
    const x = all ? job : r;
    return {kind, title: m2(netLabor(x)) + ' net labor', sub: where,
      html: eq([link(`cell:${key}|hours`, x.hours.likely.toLocaleString('en-US', {maximumFractionDigits: 6}) + ' hrs'), '×', m2(s.laborRate) + '/hr'], m2(x.labor.likely)) +
        eq([m2(x.labor.likely) + ' gross', '−', m2(x.discount.likely) + ' discount'], m2(netLabor(x))) + (all ? perRoom(netLabor, m2) : '')};
  }
  if (col === 'items') {
    const parts = all ? [...job.rooms, { key: 'other', name: 'Project-wide', items: job.other.items }] : [r];
    const its = parts.flatMap(x => x.items.filter(it => scopeEstimate(it, s).itemCost.high).map(it => ({ x, it })));
    return { kind, title: fm(all ? job.itemCost.likely : r.itemCost.likely) + ' in installed lump sums', sub: where,
      html: `<p>This column includes scope items priced as a single installed amount. Split-price items appear under materials and labor.</p>${its.length ? `<ul>${its.map(({ x, it }) => `<li>${link('item:' + it.id, esc(it.name || 'Item'))}${all ? ` <span class="note">${esc(x.name)}</span>` : ''}: ${fmtQ(it.qty ?? 1)} ${esc(it.unit || '')} = ${fm(scopeEstimate(it,s).price.likely)}</li>`).join('')}</ul>` : '<p class="note">None.</p>'}` };
  }
  if (col === 'days') {
    const schedule = job.schedule;
    const url = `<p><a href="#/schedule?project=${encodeURIComponent(job.root.id)}">Open schedule</a></p>`;
    if (all) return {kind, title: plural(schedule.days, 'working day'), sub: where, html:
      `<p>Time from the first scheduled task to the last, rounded up to a full workday for the job. Room spans may overlap.</p>${perRoom(x => roomSchedule(schedule, x.key).days, v => esc(daysText(v)) + ' working days')}${url}`};
    const span = roomSchedule(schedule, key);
    return {kind, title: esc(daysText(span.days)) + ' working days', sub: where,
      html: `<p>From the first scheduled task to the last task in this room.</p><ul>${span.rows.map(row =>
        `<li>${row.kind === 'item' ? link('item:' + row.id, esc(row.name)) : esc(row.name)} · ${esc(daysText(row.durationDays))} workdays</li>`).join('')}</ul>${url}`};
  }
  if (col === 'price') {
    const x = all ? job : r;
    const rows = [
      materialCost(x) ? [link(`cell:${key}|materials`, 'Materials'), materialCost(x)] : null,
      x.consumables ? [link(`cell:${key}|supplies`, 'Supplies'), x.consumables] : null,
      x.labor?.likely ? [link(`cell:${key}|labor`, 'Net labor'), netLabor(x)] : null,
      x.itemCost && x.itemCost.likely ? [link(`cell:${key}|items`, 'Scope items'), x.itemCost.likely] : null,
      x.contingency && x.contingency.likely ? [link('cost:contingency', `Contingency ${pct(s.contingency)}`), x.contingency.likely] : null,
      x.markup && x.markup.likely ? [link('cost:markup', `Overhead and profit ${pct(s.markup)}`), x.markup.likely] : null,
      x.tax ? [link('cost:tax', `Tax ${pct(s.taxRate)} on materials and supplies`), x.tax] : null,
    ].filter(Boolean);
    return { kind, title: m2(x.price.likely), sub: where, html: `<table class="es-t d-sum"><tbody>${rows.map(([l, v]) => `<tr><td>${l}</td><td class="num">${m2(v)}</td></tr>`).join('')}<tr class="tot"><td>${all ? 'Total' : 'Room total'}</td><td class="num">${m2(x.price.likely)}</td></tr></tbody></table>` };
  }
  return null;
}
function suppliesDetail(t) {
  const cats = [...new Set(t.supplies.map(x => x.category || 'Other'))];
  return { kind: 'Shopping list', title: m2(t.totals.supplies) + ' to purchase', sub: plural(t.supplies.length, 'product'),
    html: '<p>Store packages priced for the rooms included in this order. Each line opens the package size, price and source.</p>'
      + cats.map(c => `<h4>${esc(c.replace(/^[a-z]/, x => x.toUpperCase()))} <span class="note">${fm(t.supplies.filter(x => (x.category || 'Other') === c).reduce((n,x) => n+x.ext,0))}</span></h4><ul>${t.supplies.filter(x => (x.category || 'Other') === c).map(x => `<li>${link('supply:' + x.id, esc(supplyName(x)))}: ${x.packages} × ${m2(x.price)} = ${m2(x.ext)}</li>`).join('')}</ul>`).join('') };
}
function supplyDetail(t, id) {
  const x = t.supplies.find(y => y.id === id); if (!x) return null;
  const [, unit] = measureLabel(x.per), mn = x.min !== undefined ? x.min : 1;
  const base = t.house[x.per] || 0, u = x.unit || unit;
  const need = u === 'ft' || u === 'sf' ? qtyOf(x.need, u) : `${Math.ceil(x.need - 1e-9).toLocaleString('en-US')} ${u}`;
  return { kind: 'Supply', title: esc(supplyName(x)), sub: `${esc(x.package || '')}${x.store ? ' · ' + esc(x.store) : ''}${x.item_no ? ' · ' + esc(x.item_no) : ''}`,
    html: `<h4>How many</h4>${x.factor !== undefined && x.factor !== 1 ? eq([link('measure:' + x.per, esc(amountOf(x.per, base))), `× ${+x.factor.toFixed(4)}`], need) : `<p>${link('measure:' + x.per, esc(amountOf(x.per, base)))}</p>`}`
      + (x.per_package ? eq([`${need} ÷ ${x.per_package.toLocaleString('en-US')} a package, rounded up${mn > 1 ? `, at least ${mn}` : ''}`], plural(x.packages, 'package')) : `<p>${plural(x.packages, 'package')}.</p>`)
      + eq([`${x.packages} × ${m2(x.price)}`], m2(x.ext))
      + `<h4>Why this much</h4><p>${esc(x.basis || '')}</p>`
      + kv([['Price', `${m2(x.price)} ${esc(x.package ? 'for ' + x.package : '')}`], ['Seen', esc(x.seen ? fmtDate(x.seen) : '')], ['Store page', ext(x.url, esc(x.store || 'Store'))]]) };
}
function measureDetail(job, t, key) {
  const [, , how] = measureLabel(key);
  const total = key in t.house ? t.house[key] : 0;
  const uses = t.supplies.filter(x => x.per === key);
  return { kind: 'Measure', title: esc(amountOf(key, total)), sub: 'Counted from the drawing',
    html: `<p>${esc(how)}</p><h4>By room</h4><ul>${job.rooms.filter(r => r.trim.length).map(r => `<li>${link(`cell:${r.key}|lf`, esc(r.name))}: ${esc(amountOf(key, engineRooms(job, r).reduce((n, name) => n + measureOf(t, name, key), 0)))}</li>`).join('')}</ul>`
      + (uses.length ? `<h4>Supplies counted from it</h4><ul>${uses.map(x => `<li>${link('supply:' + x.id, esc(supplyName(x)))}</li>`).join('')}</ul>` : '') };
}
function costDetail(job, t, s, id) {
  const order = t ? t.buy.reduce((n, b) => n + b.order, 0) : 0;
  const d = {
    supplies: () => cellDetail(job, t, s, '*', 'supplies'),
    materials: () => ({ title: fm(materialCost(job)) + ' of installed materials', html: cellDetail(job, t, s, '*', 'materials').html }),
    labor: () => ({ title: fm(job.labor.likely) + ' of labor', html: eq([link('cell:*|hours', hrs(job.hours.likely) + ' hrs'), '×', `${fm(s.laborRate)}/hr`], fm(job.labor.likely)) }),
    items: () => ({ title: fm(job.itemCost.likely) + ' of scope items', html: `<p>${link('cell:*|items', 'Every scope item, room by room')}</p>` }),
    contingency: () => ({ title: fm(job.contingency.likely), html: eq([fm(job.cost.likely) + ' cost', '×', pct(s.contingency)], fm(job.contingency.likely)) + '<p class="note">For what the drawing cannot show: out-of-square walls, hidden conditions, a re-cut.</p>' }),
    markup: () => ({ title: fm(job.markup.likely), html: eq([fm(job.cost.likely + job.contingency.likely) + ' cost and contingency', '×', pct(s.markup)], fm(job.markup.likely)) }),
    discount: () => ({ title: fm(-job.discount.likely), html: eq([link('cost:labor', fm(job.labor.likely) + ' of labor'), '×', pct(s.discount)], fm(job.discount.likely)) + '<p>Applies to labor from drawn trim and to scope items with labor hours. Set the project’s labor discount above.</p>' }),
    tax: () => ({ title: fm(job.tax), html: eq([fm(job.materials) + ' in materials and supplies', '×', pct(s.taxRate)], fm(job.tax)) + '<p class="note">The taxable base includes installed materials and consumable supplies.</p>' }),
    price: () => ({ title: m2(job.price.likely), html: cellDetail(job, t, s, '*', 'price').html }),
    hours: () => ({ title: hrs(job.hours.likely) + ' hrs', html: `<p>${link('cell:*|hours', 'Room by room')}</p>` }),
    days: () => ({ title: plural(job.schedule.days, 'working day'), html: `<p>${link('cell:*|days', 'Room by room')}</p>` }),
    order: () => ({ title: `${order} boards`, html: `<p>${link('cell:*|boards', 'The boards, room by room')}</p>` }),
  }[id];
  if (!d) return null;
  const x = d();
  return { kind: 'The price', title: x.title, sub: esc({ materials: 'Materials', supplies: 'Consumable supplies', labor: 'Gross labor', items: 'Scope items', contingency: 'Contingency', markup: 'Overhead and profit', discount: 'Discount', tax: 'Tax', price: 'Total', hours: 'Carpenter hours', days: 'Working days', order: 'Boards to buy' }[id]), html: x.html };
}

// ---------- all projects: the program against the cap ----------
function renderProgram(inner, prop, selection, amounts) {
  const d = ws.data, cap = d.settings.budgetCap || 0;
  const tops = propertyProjects().filter(p => !p.parentId);
  const sel = amounts.price;
  const incomplete = selection.map(j => j.root).filter(p => p.unpricedRequiredProducts?.length);
  const scopeList = selection.map(job => {
    const names = job.rooms.map(r => r.name).filter(Boolean);
    return `<li><div><b>${esc(job.root.name || 'Project')}</b>${names.length ? '<small>' + names.map(esc).join(', ') + '</small>' : ''}</div><span>${m2(job.price.likely)}</span></li>`;
  }).join('');
  const warning = incomplete.length ? `<p class="es-note bad">Program subtotal excludes required materials for ${incomplete.map(p => esc(p.name)).join(', ')}.</p>` : '';
  const rows = tops.map(p => {
    const j = jobOf(p);
    return `<tr><td>${selectionBox(p)}</td>
      <td><a href="#/estimate?project=${encodeURIComponent(p.id)}" data-job="${esc(p.id)}"><b>${esc(p.name || 'Project')}</b></a>${p.unpricedRequiredProducts?.length ? ' · subtotal' : ''}</td><td>${esc((STATUSES.find(([k]) => k === p.status) || [0, p.status || ''])[1])}</td>
      <td class="num">${m2(j.price.low)}</td><td class="num"><b>${m2(j.price.likely)}</b></td><td class="num">${m2(j.price.high)}</td><td class="num">${j.schedule.days || ''}</td></tr>`;
  }).join('');
  const left = cap - sel.likely;
  const issue = prop.clientIssue;
  const relatedId = issue?.workingPropertyId || prop.proposalBaseline?.restoredPropertyId;
  const related = relatedId && d.properties.some(p => p.id === relatedId);
  const compare = !issue && '<a class="btn small" href="#/documents?job&amp;doc=changes">CHANGE LOG</a>';
  const relatedLink = related ? `<a class="btn small" data-related-property href="#/estimate?program&amp;property=${encodeURIComponent(relatedId)}">${issue ? 'OPEN WORKING PROJECT' : 'OPEN EMAILED PROJECT'}</a>` : '';
  const sentFile = issue?.documentId && prop.photos?.some(p => p.id === issue.documentId)
    ? `<a class="btn small" href="#/documents?file=${encodeURIComponent(issue.documentId)}">OPEN EMAILED PDF</a>` : '';
  const displayedCents = selection.reduce((sum, job) => sum + Math.round(job.price.likely * 100), 0);
  const rounding = Math.abs(displayedCents - Math.round(sel.likely * 100));
  inner.innerHTML = `<header class="es-head"><div class="es-kicker">${esc(prop.name)}</div><h1>Current selection</h1>
    ${issue?.date ? `<p>Client issue · ${esc(fmtDate(issue.date))}${issue.revision ? ' · Rev ' + esc(issue.revision) : ''}</p>` : ''}
    <div class="es-acts"><a class="btn small" href="#/documents">${icon('file')}DRAWINGS</a><a class="btn small" href="#/documents?job&amp;doc=summary">${icon('print')}PROJECT SUMMARY</a>${compare || ''}${relatedLink}${sentFile}<button class="btn small" id="print-report">${icon('print')}PRINT REPORT</button></div></header>
    <section class="es-sec" aria-label="Selected scope">${scopeList ? `<ul class="es-selection">${scopeList}<li><b>${incomplete.length ? 'Selected subtotal' : 'Selected total'}</b><strong>${m2(sel.likely)}</strong></li></ul>` : '<p>No projects selected. Check a project or room to include it.</p>'}
    ${rounding ? `<p class="note">The total uses unrounded project amounts. Rounding the projects individually gives a ${rounding}¢ difference.</p>` : ''}
    ${prop.programBrief ? `<div><h2>Client brief</h2><p>${esc(prop.programBrief)}</p></div>` : ''}${warning}</section>
    <section class="es-sec"><div class="es-sets"><label class="es-set"><span>Budget cap</span><span><input type="text" id="cap-input" value="${fm(cap)}" aria-label="Budget cap"></span><span id="cap-note" class="note ${capProblem ? 'bad' : ''}" ${capProblem ? 'role="alert"' : ''}>${capProblem ? esc(capProblem) : ''}</span></label></div></section>
    <section class="es-sec"><h2>Project options</h2><div class="es-tbl"><table class="es-t"><thead><tr><th></th><th>Project</th><th>Status</th><th class="num">Low</th><th class="num">Likely</th><th class="num">High</th><th class="num">Days</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="note">No projects.</td></tr>'}</tbody>
      <tfoot><tr><td></td><td>${incomplete.length ? 'Selected subtotal' : 'Selected total'}</td><td></td><td class="num">${m2(sel.low)}</td><td class="num" data-sel-total>${m2(sel.likely)}</td><td class="num">${m2(sel.high)}</td><td></td></tr>
      <tr class="${left < 0 ? 'over' : ''}"><td></td><td>${left < 0 ? 'Over the cap' : 'Left under the cap'}</td><td></td><td></td><td class="num ${left < 0 ? 'over' : 'under'}">${fm(Math.abs(left))}</td><td></td><td></td></tr></tfoot></table></div>
    <p class="note">Each option shows its price for all rooms. Checked rooms and project-wide work make up the selected total.</p></section>`;
  const capIn = inner.querySelector('#cap-input');
  inner.querySelector('[data-related-property]')?.addEventListener('click', () => {
    // Back from the linked version must reopen the property this estimate belongs to.
    history.replaceState(null, '', '#/estimate?program&property=' + encodeURIComponent(prop.id));
  });
  capIn.onchange = () => {
    const r = readMoney(capIn.value);
    if (Number.isNaN(r.value)) { capProblem = r.error + ' The cap is still ' + fm(cap) + '.'; render(true); return; }
    capProblem = ''; d.settings.budgetCap = r.value; touch(); render(true);
  };
  inner.querySelectorAll('[data-job]').forEach(a => a.onclick = e => { e.preventDefault(); go({ id: a.dataset.job }); });
  inner.querySelector('#print-report').onclick = () => printSheet(`<div class="sheet"><div class="sheet-page"><div class="s-head"><span class="s-brand">TIKSI</span><span class="s-doc">PROGRAM</span></div>
    <h1>${esc(prop.name)} · Current selection</h1>${warning}<p>${incomplete.length ? 'Selected subtotal' : 'Selected total'} ${m2(sel.likely)} (${m2(sel.low)} to ${m2(sel.high)}).</p>${scopeList ? `<ul>${scopeList}</ul>` : '<p>No projects selected.</p>'}<p>Budget cap ${fm(cap)}. ${left < 0 ? fm(-left) + ' over' : fm(left) + ' under'} the cap.</p>
    <table class="grid"><thead><tr><th>Project</th><th>In the program</th><th class="num">Low</th><th class="num">Likely</th><th class="num">High</th></tr></thead><tbody>
    ${tops.map(p => { const j = jobOf(p); return `<tr><td>${esc(p.name)}${p.unpricedRequiredProducts?.length ? ' · subtotal' : ''}</td><td>${j.tree.every(x => x.selected) ? 'Yes' : j.tree.some(x => x.selected) ? 'Partial' : 'No'}</td><td class="num">${m2(j.price.low)}</td><td class="num">${m2(j.price.likely)}</td><td class="num">${m2(j.price.high)}</td></tr>`; }).join('')}</tbody></table></div></div>`);
}
