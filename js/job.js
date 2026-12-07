// A job: a top-level project with its subprojects, worked out once and read by every page.
//
// What it costs: each room's drawn trim (boards, supplies and carpenter hours, worked out from the
// trim sections as MODEL draws them, by trim-estimate.js) and scope items, then the project's
// contingency, markup (overhead and profit) and sales tax on the materials bought. A room is a
// subproject (a room's trim and fixes), or a room whose drawn trim belongs to the project itself.
//
// How long: working days (Monday to Friday). One carpenter does the trim, room after room in the
// order the subprojects are listed; scope items with days run on their own unless they are set to
// start after something (another item, or a room's trim).
//
// Nothing here is stored except the project's settings (project.job on the top-level project).
// Change the drawing and the job follows. A scope item whose model elements are all drawn trim
// sections of the same job was written by an older trim package for those boards: it is counted
// by the drawing now, so it is listed as covered and left out of the money and the days.

import {
  ws, onChange, onWorkspaceReplace, projectById, itemTotals, itemsTotals, setProjectRules,
  levelOfWall, wallsOn, roomsOn, openingsOn, wallHeightOf,
} from './store.js';
import { trimDesign } from './trim-design.js';
import { trimPieces, estimateTrim } from './trim-estimate.js';
import { cpm } from './program.js';
import { distributePurchase } from './task-purchases.js';
import { allocateSupply, purchaseEvidence } from './supply-order.js';
import { ESTIMATE_DATA } from './estimate-data.js';
import { boardPrices } from './job-products.js';

export const JOB_DEFAULTS = Object.freeze({
  laborRate: 85,          // $ an hour for the carpenter
  contingency: 0,         // fraction of the cost, for what the drawing cannot show
  markup: 0,              // overhead and profit, a fraction of cost + contingency
  taxRate: 0,             // sales tax on the trim boards and supplies bought
  discount: 0,            // fraction off the labor
  sparePerMoulding: 1,    // spare boards of each moulding for the house
});
const LIMITS = { laborRate: [0, 1000], contingency: [0, 1], markup: [0, 3], taxRate: [0, 0.25], discount: [0, 1], sparePerMoulding: [0, 10] };

export const rootOf = p => (p && p.parentId && projectById(p.parentId)) || p || null;
export const treeOf = root => root ? [root, ...ws.data.projects.filter(x => x.parentId === root.id)] : [];

export function jobSettings(p, data = ws.data) {
  const root = data.projects.find(x => x.id === p?.parentId) || p, own = root?.job || {};
  const out = { ...JOB_DEFAULTS };
  for (const k of Object.keys(JOB_DEFAULTS)) {
    const v = Number(own[k]);
    if (own[k] != null && own[k] !== '' && Number.isFinite(v)) out[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v));
  }
  // Who does the work: their hourly rate and their own times per task replace the job's rate and
  // the published times.
  out.who = data.settings?.installers?.find(x => x.id === own.who) || null;
  if (out.who && Number.isFinite(Number(out.who.rate))) out.laborRate = Math.min(LIMITS.laborRate[1], Math.max(0, Number(out.who.rate)));
  return out;
}

// ---------- who does the work ----------
// Installers are kept with the workspace (settings.installers): { id, name, trade, rate ($ an hour),
// each: { task: hours each } } where a task's time is their own; the rest are the published times.
export const installers = () => (ws.data.settings && Array.isArray(ws.data.settings.installers)) ? ws.data.settings.installers : [];
export const installerById = id => installers().find(x => x.id === id) || null;
export function addInstaller(fields = {}) {
  ws.data.settings.installers = installers().slice();
  const x = { id: fields.id || 'inst-' + Math.random().toString(36).slice(2, 10), name: String(fields.name || 'Carpenter').slice(0, 120), trade: String(fields.trade || 'Carpenter').slice(0, 60),
    rate: Number.isFinite(Number(fields.rate)) ? Number(fields.rate) : JOB_DEFAULTS.laborRate, each: { ...(fields.each || {}) } };
  ws.data.settings.installers.push(x);
  return x;
}
export function removeInstaller(id) {
  ws.data.settings.installers = installers().filter(x => x.id !== id);
  for (const p of ws.data.projects) if (p.job && p.job.who === id) { const next = { ...p.job }; delete next.who; if (Object.keys(next).length) p.job = next; else delete p.job; }
}
// One of an installer's times (hours each); null or '' goes back to the published time.
export function setInstallerTime(x, task, value) {
  const each = { ...(x.each || {}) };
  if (value == null || value === '') delete each[task];
  else { const v = Number(value); if (!Number.isFinite(v) || v < 0) return false; each[task] = v; }
  x.each = each;
  return true;
}
// The job's installer (an id; '' for the published times at the job's own rate).
export function setJobWho(p, id) {
  const root = rootOf(p);
  if (!root || (id && !installerById(id))) return false;
  const next = { ...(root.job || {}) };
  if (id) next.who = id; else delete next.who;
  if (Object.keys(next).length) root.job = next; else delete root.job;
  return true;
}

// A room's typed quantities and times (field 'qty' or 'each'), kept on the top-level project by the
// room's key (its subproject's id, or 'room:<name>'), beside its days; null or '' goes back to the
// count or the rate.
export function setRoomLabor(p, roomKey, field, task, value) {
  const root = rootOf(p);
  if (!root || !['qty', 'each'].includes(field) || !task) return false;
  let v = null;
  if (value != null && value !== '') { v = Number(value); if (!Number.isFinite(v) || v < 0) return false; }
  return editRoom(root, roomKey, room => { room[field] = { ...(room[field] || {}) }; if (v == null) delete room[field][task]; else room[field][task] = v; });
}
// Fit a room's work into a number of whole working days: every working task's time (all but the
// per-day setup and cleanup) is multiplied by one factor, so the working hours fill exactly those
// days at 6 productive hours a day, and the new times are written as the room's own times, where
// ESTIMATE and SCHEDULE show them. Nothing is pinned: change a time later and the days follow.
// Returns the factor, or 0 when the room has no working hours to scale or the days are not a whole
// number of at least 1. A days field left from before (job.labor[room].days) is cleared.
export const DAY_HOURS = 6;
export function fitRoomToDays(p, roomKey, value) {
  const root = rootOf(p), days = Number(value);
  if (!root || !Number.isInteger(days) || days < 1) return 0;
  const room = jobOf(root).rooms.find(r => r.key === roomKey);
  const work = room ? room.trim.flatMap(x => x.labor || []).filter(l => l.per !== 'room_days' && l.qty > 0 && l.rate > 0) : [];
  const now = work.reduce((n, l) => n + l.qty * l.rate, 0);
  if (!(now > 0)) return 0;
  const factor = days * DAY_HOURS / now;
  // A hair under the days, so the count rounds up to them and not past them.
  for (const l of work) setRoomLabor(root, roomKey, 'each', l.task, +(l.rate * factor * (1 - 1e-9)).toPrecision(12));
  editRoom(root, roomKey, x => { delete x.days; });
  return factor;
}
function editRoom(root, roomKey, change) {
  const labor = { ...((root.job && root.job.labor) || {}) };
  const room = { ...(labor[roomKey] || {}) };
  change(room);
  for (const f of ['qty', 'each']) if (room[f] && !Object.keys(room[f]).length) delete room[f];
  if (Object.keys(room).length) labor[roomKey] = room; else delete labor[roomKey];
  const next = { ...(root.job || {}) };
  if (Object.keys(labor).length) next.labor = labor; else delete next.labor;
  if (Object.keys(next).length) root.job = next; else delete root.job;
  return true;
}
// One setting on the top-level project; a default is not stored. False for an unknown key or a non-number.
export function setJobSetting(p, key, value) {
  const root = rootOf(p), v = Number(value);
  if (!root || !(key in JOB_DEFAULTS) || value === '' || !Number.isFinite(v)) return false;
  const next = { ...(root.job || {}) };
  if (Math.abs(v - JOB_DEFAULTS[key]) < 1e-12) delete next[key];
  else next[key] = Math.min(LIMITS[key][1], Math.max(LIMITS[key][0], v));
  if (Object.keys(next).length) root.job = next; else delete root.job;
  return true;
}

// ---------- the drawn trim of a job ----------

const propOf = root => (root && ws.data.properties.find(x => x.id === root.propertyId)) || null;
export function designFor(prop) {
  const memo = new Map();
  const once = (k, f) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };
  return trimDesign({ prop, projects: ws.data.projects || [], levelOf: w => levelOfWall(prop, w).id,
    wallsOn: l => once('w' + l, () => wallsOn(prop, l)), roomsOn: l => once('r' + l, () => roomsOn(prop, l)),
    openingsOn: l => once('o' + l, () => openingsOn(prop, l)), heightOf: w => wallHeightOf(prop, w) });
}

// Worked out again only after a change (any edit, a merge, another workspace).
let rev = 0;
onChange(() => { rev++; });
onWorkspaceReplace(() => { rev++; });
const trimMemo = new Map(), jobMemo = new Map();

// The trim estimate of a job's drawn sections, or null when it has none.
export function trimOf(p, include, scenario) {
  const root = rootOf(p), prop = scenario?.property || propOf(root);
  const memo = scenario?.trims || trimMemo;
  if (!root || !prop || !(prop.trims || []).length) return null;
  const s = jobSettings(root);
  const ids = new Set(treeOf(root).filter(x => !include || include(x)).map(x => x.id));
  const key = [rev, s.laborRate, s.sparePerMoulding, JSON.stringify(root.job || {}), [...ids].join(',')].join('|');
  const hit = memo.get(root.id);
  if (hit && hit.key === key && hit.data === ws.data) return hit.value;
  const sections = (prop.trims || []).filter(t => t.projectId && ids.has(t.projectId));
  let value = null;
  if (sections.length) {
    try {
      const { pieces, faces } = trimPieces({ prop, projects: ws.data.projects, design: designFor(prop), boardSwap: scenario?.boardSwap, include: t => t.projectId && ids.has(t.projectId) });
      if (pieces.length) {
        // Rooms in the order their subprojects are listed, then any other room the trim is in.
        const names = [];
        for (const x of treeOf(root)) {
          const r = x.roomId && (prop.rooms || []).find(y => y.id === x.roomId);
          if (r && pieces.some(q => q.roomId === r.id)) names.push(r.name || 'Room');
        }
        for (const q of pieces) if (!names.includes(q.room)) names.push(q.room);
        // Each room's typed quantities and times, by the room's key (as jobOf finds the room).
        const typed = (root.job && root.job.labor) || {}, rooms = {};
        for (const name of names) {
          const owners = new Set(pieces.filter(q => q.room === name).map(q => q.project).filter(Boolean));
          const owner = owners.size === 1 && [...owners][0] !== root.id ? [...owners][0] : 'room:' + name;
          if (typed[owner]) rooms[name] = typed[owner];
        }
        const inputs = { pieces, faces, rooms: names.map(name => ({ name })) };
        const stock = boardPrices(prop);
        value = estimateTrim({ ...inputs, settings: { laborRate: s.laborRate, contingency: 0, sparePerMoulding: s.sparePerMoulding,
          labor: { each: (s.who && s.who.each) || {}, rooms }, stock: stock.stock, priceOverrides: stock.priceOverrides, supplies: (root.job && root.job.supplies) || null } });
        value.labor.who = s.who;
        value.inputs = inputs;
        value.sectionIds = sections.map(t => t.id);
        value.sections = sections;
      }
    } catch (e) {
      console.error('trim estimate', e);
      value = { error: String(e && e.message || e), sectionIds: sections.map(t => t.id), sections };
    }
  }
  memo.set(root.id, { key, data: ws.data, value });
  return value;
}

// The trim estimate as the trim package prints it: the job's contingency included, so the book's
// total is ESTIMATE's cost of the trim plus contingency (overhead, profit and tax are the client's
// price, on the proposal).
export function trimForBook(p, include) {
  const t = trimOf(p, include), s = jobSettings(p);
  if (!t || t.error) return null;
  return estimateTrim({ ...t.inputs, settings: { ...t.settings, laborRate: s.laborRate, contingency: s.contingency, sparePerMoulding: s.sparePerMoulding } });
}

export function coveredBy(it, trimIds) {
  const els = (it.elementIds || []).filter(Boolean);
  return els.length > 0 && !!trimIds && els.every(id => trimIds.has(id));
}

// ---------- money ----------

const add3 = (a, b) => ({ low: a.low + b.low, likely: a.likely + b.likely, high: a.high + b.high });
const zero3 = () => ({ low: 0, likely: 0, high: 0 });
const one3 = v => ({ low: v, likely: v, high: v });
const mul3 = (a, f) => ({ low: a.low * f, likely: a.likely * f, high: a.high * f });

// A cost and its markups: contingency on the cost, markup on cost + contingency, the discount off the
// labor only, then tax on the materials as bought.
function priced(cost, materials, s, labor = zero3()) {
  const contingency = mul3(cost, s.contingency);
  const markup = mul3(add3(cost, contingency), s.markup);
  const discount = mul3(labor, s.discount);
  const tax = materials * s.taxRate;
  return { cost, contingency, markup, discount, tax, price: add3(add3(add3(cost, contingency), markup), add3(mul3(discount, -1), one3(tax))) };
}
// Hours are quoted to a tenth, and labor is those hours times the rate, so a printed room checks.
const tenth3 = h => ({ low: Math.round(h.low * 10) / 10, likely: Math.round(h.likely * 10) / 10, high: Math.round(h.high * 10) / 10 });

// Hours of labor lines at the rates' low, typical and high figures.
function hoursOf(lines, taskById) {
  const h = zero3();
  for (const l of lines || []) {
    const t = (taskById && taskById[l.task]) || {};
    const rate = Number(l.rate != null ? l.rate : t.hours) || 0;
    h.likely += l.hours;
    h.low += l.qty * (l.eachSet || t.low == null ? rate : t.low);
    h.high += l.qty * (l.eachSet || t.high == null ? rate : t.high);
  }
  return h;
}

// Existing installed prices remain lump sums. A measured or manual item can carry separate
// materials and hours per unit, both priced by the same rules as drawn trim.
export const hasItemBreakdown = it => Number.isFinite(it.materialsEach) || Number.isFinite(it.hoursEach);
export const PRODUCTIVE_HOURS_PER_DAY = 6;
const nonnegative = value => Math.max(0, Number(value) || 0);
function sharesPrep(it) {
  return !!it.sharedPrepWith && !!projectById(it.sharedPrepWith)?.selected;
}
export function scopeHours(it) {
  if (sharesPrep(it)) return 0;
  return hasItemBreakdown(it) ? nonnegative(it.standalonePrep?.hoursEach ?? it.hoursEach) * (it.qty ?? 1) : null;
}
export function scopeDays(it) {
  return it.durationFromHours || it.durationDays == null ? (scopeHours(it) || 0) / PRODUCTIVE_HOURS_PER_DAY : nonnegative(it.durationDays);
}
export function scopeEstimate(it, s) {
  const split = hasItemBreakdown(it);
  const materials = split && !sharesPrep(it) ? nonnegative((it.standalonePrep?.materialsEach ?? it.materialsEach) - (it.packageAllowanceEach || 0)) * (it.qty ?? 1) : 0;
  const hours = scopeHours(it) || 0;
  const labor = one3(hours * s.laborRate);
  const itemCost = split ? zero3() : itemTotals(it);
  return { materials, hours, labor: labor.likely, itemCost,
    ...priced(add3(one3(materials), add3(labor, itemCost)), materials, s, labor) };
}
function scopeCosts(items, s) {
  const scope = { materials: 0, hours: zero3(), labor: zero3(), itemCost: zero3() };
  for (const it of items) {
    const q = scopeEstimate(it, s);
    scope.materials += q.materials;
    scope.hours = add3(scope.hours, one3(q.hours));
    scope.labor = add3(scope.labor, one3(q.labor));
    scope.itemCost = add3(scope.itemCost, q.itemCost);
  }
  return scope;
}
// Only an explicit relationship inside this room groups an item under another task.
// Dangling, self-referential and cyclic links leave the original items individually usable.
export function scopeCostGroups(items, job) {
  const byId = new Map(items.map(it => [it.id, it]));
  const groups = new Map();
  for (const item of items) {
    const visited = new Set([item.id]);
    let owner = item;
    while (owner.costParentItemId && byId.has(owner.costParentItemId)) {
      const next = byId.get(owner.costParentItemId);
      if (visited.has(next.id)) { owner = item; break; }
      visited.add(next.id);
      owner = next;
    }
    if (!groups.has(owner)) groups.set(owner, []);
    if (item !== owner) groups.get(owner).push(item);
  }
  return items.filter(it => groups.has(it)).map(item => {
    const children = groups.get(item), members = [item, ...children];
    const purchases = members.flatMap(it => job.itemPurchases?.[it.id] || []);
    const scope = scopeCosts(members, job.settings);
    const materials = scope.materials + purchases.reduce((sum, p) => sum + (p.costType === 'material' ? p.amount : 0), 0);
    const supplies = purchases.reduce((sum, p) => sum + (p.costType === 'supply' ? p.amount : 0), 0);
    const labor = scope.labor.likely, lumpSum = scope.itemCost.likely;
    const charges = priced(one3(materials + supplies + labor + lumpSum), materials + supplies, job.settings, scope.labor);
    return { item, children, purchases, materials, supplies, hours: scope.hours.likely, labor,
      netLabor: labor - charges.discount.likely, lumpSum, markup: charges.markup.likely,
      contingency: charges.contingency.likely, tax: charges.tax, total: charges.price.likely };
  });
}
const sumOf = (parts, k) => parts.reduce((t, x) => add3(t, x[k]), zero3());
export function jobAmounts(parts) {
  return {
    materials: parts.reduce((n, r) => n + r.materials, 0),
    purchasedMaterials: parts.reduce((n, r) => n + (r.purchasedMaterials || 0), 0),
    consumables: parts.reduce((n, r) => n + (r.consumables || 0), 0),
    hours: sumOf(parts, 'hours'), labor: sumOf(parts, 'labor'), itemCost: sumOf(parts, 'itemCost'),
    cost: sumOf(parts, 'cost'), contingency: sumOf(parts, 'contingency'), markup: sumOf(parts, 'markup'),
    discount: sumOf(parts, 'discount'), price: sumOf(parts, 'price'),
    tax: parts.reduce((n, x) => n + x.tax, 0),
  };
}

// Scope-only jobs use the same catalogue and package sizes as the drawn trim.
function supplyRows(root, trim, tree) {
  const options = root.job?.supplies || {};
  const rows = new Map((trim?.supplies || []).filter(x => !x.added || tree.includes(root)).map(x => [x.id, { ...x }]));
  const removed = [...(trim?.removedSupplies || [])];
  const uses = new Map();
  for (const project of tree) for (const item of project.items || []) {
    for (const [id, each] of Object.entries(item.supplyUse || {})) {
      const need = Number(each) * (item.qty ?? 1);
      if (need > 0) uses.set(id, (uses.get(id) || 0) + need);
    }
  }
  for (const [id, need] of uses) {
    const def = ESTIMATE_DATA.supplies.items.find(x => x.id === id) || root.job?.supplyCatalog?.find(x => x.id === id);
    if (!def) continue;
    const row = rows.get(id) || { ...def, need: 0, listPrice: def.price };
    row.need += need;
    row.counted = Math.max(def.min ?? 1, Math.ceil(row.need / (def.per_package || 1) - 1e-9));
    row.packagesSet = options.packages?.[id] != null;
    row.priceSet = options.price?.[id] != null;
    row.packages = Number(options.packages?.[id] ?? row.counted);
    row.price = Number(options.price?.[id] ?? def.price);
    if (options.removed?.includes(id)) { if (!removed.some(x => x.id === id)) removed.push(row); }
    else rows.set(id, row);
  }
  if (!trim && tree.includes(root)) for (const a of options.added || []) {
    const count = Number(a.packages ?? 1), price = Number(a.price || 0);
    rows.set(a.id, { ...a, added: true, need: count, counted: Math.ceil(count), packages: Math.ceil(count), price, listPrice: price });
  }
  return { rows: [...rows.values()], removed };
}

function jobSupplyOrder(root, trim, tree, scenario) {
  const stock = new Map();
  if (tree.some(x => x.selected)) for (const prior of ws.data.projects) {
    if (prior.id === root.id) break;
    if (prior.parentId || prior.propertyId !== root.propertyId) continue;
    const selected = treeOf(prior).filter(x => x.selected);
    if (!selected.length) continue;
    const draw = trimOf(prior, x => x.selected, scenario);
    for (const row of supplyRows(prior, draw, selected).rows) allocateSupply(row, stock);
  }
  const { rows, removed } = supplyRows(root, trim, tree);
  const evidence = root.job?.supplyPriceEvidence || {};
  return { rows: rows.map(row => purchaseEvidence(allocateSupply(row, stock), evidence[row.id])), removed };
}

// The whole job. Rooms: [{ key, name, project, trim: [estimate rooms], items, materials, supplies,
// hours, labor, items$, cost, days, ...priced }]; other: the top-level project's own items.
export function jobOf(p, scenario) {
  const root = rootOf(p);
  if (!root) return null;
  const s = jobSettings(root);
  const trim = trimOf(root, null, scenario);
  const memo = scenario?.jobs || jobMemo;
  const key = [rev, ws.data, JSON.stringify(root.job || {})].join('|');
  const hit = memo.get(root.id);
  if (hit && hit.key === key && hit.data === ws.data && hit.trim === trim) return hit.value;

  const tree = treeOf(root);
  const okTrim = trim && !trim.error ? trim : null;
  const trimIds = new Set(okTrim ? okTrim.sectionIds : []);
  const covered = [];
  const own = x => (x.items || []).filter(it => { if (coveredBy(it, trimIds)) { covered.push({ project: x, item: it }); return false; } return true; });
  const rooms = tree.slice(1).map(x => ({ key: x.id, name: x.name || 'Subproject', project: x, trim: [], items: own(x) }));
  const otherItems = own(root);
  if (okTrim) {
    for (const r of okTrim.rooms) {
      const owners = new Set(okTrim.pieces.filter(q => q.room === r.name).map(q => q.project).filter(Boolean));
      const owner = owners.size === 1 ? [...owners][0] : root.id;
      let room = rooms.find(x => x.key === owner);
      if (!room) { room = { key: 'room:' + r.name, name: r.name, project: root, trim: [], items: [] }; rooms.push(room); }
      room.trim.push(r);
    }
  }
  const partitions = [tree.filter(p => p.selected), tree.filter(p => !p.selected)].filter(group => group.length);
  const itemPurchases = Object.create(null);
  const accounts = new Map();
  const account = key => {
    if (!accounts.has(key)) accounts.set(key, { purchasedMaterials: 0, consumables: 0, unassignedPurchases: [] });
    return accounts.get(key);
  };
  let order;
  for (const group of partitions) {
    const draw = group.length === tree.length ? okTrim : trimOf(root, x => group.includes(x), scenario);
    const groupOrder = jobSupplyOrder(root, draw, group, scenario);
    order ||= groupOrder;
    const parts = rooms.filter(r => group.includes(r.project)).map(r => ({ key: r.key, items: r.items, trim: r.trim }));
    if (group.includes(root)) parts.push({ key: root.id, items: otherItems, trim: [] });
    for (const row of groupOrder.rows) {
      const drawnNeed = draw?.supplies?.find(s => s.id === row.id)?.need || 0;
      for (const { key, itemId, purchase } of distributePurchase(row, parts, drawnNeed, draw?.house?.trim_lf, root.id)) {
        const roomAccount = account(key);
        if (purchase.costType === 'material') roomAccount.purchasedMaterials += purchase.amount;
        else roomAccount.consumables += purchase.amount;
        if (itemId) (itemPurchases[itemId] ||= []).push(purchase);
        else roomAccount.unassignedPurchases.push(purchase);
      }
    }
  }
  const taskById = okTrim && okTrim.labor && okTrim.labor.taskById;
  for (const room of rooms) {
    // The boards bought for the room, as the buy list orders them: its own boards, and the spares
    // of each moulding on the room that buys the most of it (the engine's per-room order share).
    const names = new Set(room.trim.map(r => r.name));
    room.boards = okTrim ? Object.values(okTrim.alloc || {}).filter(a => names.has(a.room)).reduce((n, a) => n + a.qty * a.price, 0) : 0;
    Object.assign(room, account(room.key));
    room.supplies = room.purchasedMaterials + room.consumables;
    const scope = scopeCosts(room.items, s);
    room.materials = room.boards + room.supplies + scope.materials;
    room.scopeMaterials = scope.materials;
    room.trimHours = tenth3(room.trim.reduce((h, r) => add3(h, hoursOf(r.labor, taskById)), zero3()));
    room.hours = add3(room.trimHours, scope.hours);
    room.labor = mul3(room.hours, s.laborRate);
    room.itemCost = scope.itemCost;
    room.days = room.trim.reduce((n, r) => n + (r.days || 0), 0);
    room.pieces = room.trim.reduce((n, r) => n + (r.pieces || 0), 0);
    room.trimLf = room.trim.reduce((n, r) => n + (r.trimLf || 0), 0);
    room.storePieces = room.trim.reduce((n, r) => n + Object.values(r.sticks || {}).reduce((a, b) => a + b, 0), 0);
    Object.assign(room, priced(add3(add3(one3(room.materials), room.labor), room.itemCost), room.materials, s, room.labor));
  }
  const other = { items: otherItems, ...scopeCosts(otherItems, s) };
  Object.assign(other, account(root.id));
  other.supplies = other.purchasedMaterials + other.consumables;
  other.materials += other.supplies;
  Object.assign(other, priced(add3(one3(other.materials), add3(other.labor, other.itemCost)), other.materials, s, other.labor));
  const job = {
    root, settings: s, trim, tree, rooms, other, covered, itemPurchases,
    boards: rooms.reduce((n, r) => n + r.boards, 0),
    supplies: rooms.reduce((n, room) => n + room.supplies, other.supplies), supplyOrder: { ...order, total: order.rows.reduce((n, row) => n + row.ext, 0), partial: partitions.length > 1 },
    ...jobAmounts([...rooms, other]),
  };
  job.schedule = jobSchedule(job);
  memo.set(root.id, { key, data: ws.data, trim, value: job });
  return job;
}

// ---------- days ----------

// The job's work in working days: each room's trim, one after another (one carpenter), and every
// scope item with days. A row: { id, name, kind: 'trim'|'item', room, project, durationDays, deps,
// crew, item? }. `include` narrows to the projects in the program.
export function jobSchedule(job, include = () => true) {
  const rows = [];
  let prev = (job.root.job && job.root.job.trimAfter) || '';
  for (const room of job.rooms) {
    if (!room.days || !include(room.project)) continue;
    const id = 'trim:' + room.key;
    rows.push({ id, name: room.name, kind: 'trim', room, project: room.project, durationDays: room.days, deps: prev ? [prev] : [], crew: 'Carpenter',
      hours: room.trimHours.likely });
    prev = id;
  }
  const add = (project, items, room) => {
    if (!include(project)) return;
    for (const it of items) {
      const durationDays = scopeDays(it);
      if (durationDays > 0) rows.push({ id: it.id, name: it.name || 'Item', kind: 'item', item: it, project, room,
        durationDays, deps: it.deps || [], crew: it.crew || '', hours: scopeHours(it) });
    }
  };
  add(job.root, job.other.items);
  for (const room of job.rooms) if (room.project !== job.root) add(room.project, room.items, room);
  const { sched, end, cyclic } = cpm(rows);
  return { rows: rows.filter(r => sched[r.id]), sched, days: Math.ceil(end - 1e-9), cyclic };
}

// ---------- every page's rule ----------

// What one project of the job costs on its own (a subproject: its room; the top-level project: its
// own items and the rooms whose trim it holds directly).
export function projectShare(p) {
  const job = jobOf(p);
  if (!job) return itemsTotals(p);
  if (p.id === job.root.id) return job.rooms.filter(r => r.project === p).reduce((t, r) => add3(t, r.price), job.other.price);
  const room = job.rooms.find(r => r.project === p);
  return room ? room.price : itemsTotals(p);
}

// store.js's project rules: projectTotals is the project's share of its job; the program schedule
// lays a job out as one (projectWork of the top-level project gives all its rows).
export function useJobRules() {
  setProjectRules({
    cost: p => {
      const root = rootOf(p);
      if (!root) return null;
      return projectShare(p);
    },
    work: (p, include) => {
      const root = rootOf(p);
      if (!root || root !== p) return null;
      return jobSchedule(jobOf(root), include).rows;
    },
  });
}

// ---------- the job's supplies ----------
// Changes to the supplies counted for the job, kept on the top-level project as job.supplies:
// { removed: [id], packages: { id: n }, price: { id: $ }, added: [{ id, product, category, package, packages, price }] }.
function editSupplies(p, change) {
  const root = rootOf(p); if (!root) return false;
  const cur = (root.job && root.job.supplies) || {};
  const next = { removed: [...(cur.removed || [])], packages: { ...(cur.packages || {}) }, price: { ...(cur.price || {}) }, added: (cur.added || []).map(a => ({ ...a })) };
  if (change(next) === false) return false;
  for (const k of ['packages', 'price']) if (!Object.keys(next[k]).length) delete next[k];
  for (const k of ['removed', 'added']) if (!next[k].length) delete next[k];
  const job = { ...(root.job || {}) };
  if (Object.keys(next).length) job.supplies = next; else delete job.supplies;
  if (Object.keys(job).length) root.job = job; else delete root.job;
  return true;
}
const amount = v => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : NaN; };
// Take a supply off the job (an added one is deleted; a counted one is kept to put back).
export const removeSupply = (p, id) => editSupplies(p, x => {
  if (x.added.some(a => a.id === id)) { x.added = x.added.filter(a => a.id !== id); return; }
  if (!x.removed.includes(id)) x.removed.push(id);
});
export const restoreSupply = (p, id) => editSupplies(p, x => { x.removed = x.removed.filter(r => r !== id); });
// A supply's packages or price each ('packages' | 'price'); null or '' goes back to the rule's.
export const setSupply = (p, id, field, value) => editSupplies(p, x => {
  const v = amount(value); if (Number.isNaN(v) || !['packages', 'price'].includes(field)) return false;
  const a = x.added.find(y => y.id === id);
  if (a) { a[field] = v ?? (field === 'packages' ? 1 : 0); return; }
  if (v == null) delete x[field][id]; else x[field][id] = v;
});
export const addSupply = (p, fields = {}) => {
  const id = 'sup-' + Math.random().toString(36).slice(2, 9);
  return editSupplies(p, x => { x.added.push({ id, product: String(fields.product || 'New supply').slice(0, 200), category: 'added', package: String(fields.package || ''), packages: amount(fields.packages) ?? 1, price: amount(fields.price) ?? 0 }); }) ? id : null;
};
export const renameSupply = (p, id, product) => editSupplies(p, x => { const a = x.added.find(y => y.id === id); if (!a) return false; a.product = String(product || '').trim().slice(0, 200) || 'Supply'; });

export function selectedJobGroups(projects, scenario) {
  return projects.filter(p => !p.parentId).flatMap(root => {
    const job = jobOf(root, scenario);
    const rooms = job.rooms.filter(r => r.project.selected);
    if (!root.selected && !job.tree.some(p => p.selected)) return [];
    const other = root.selected ? job.other : { items: [], ...jobAmounts([]) };
    return [{ ...job, rooms, other, ...jobAmounts([...rooms, other]) }];
  });
}
