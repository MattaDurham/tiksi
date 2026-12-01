// The program: a property's selected projects, totalled as ESTIMATE's ALL PROJECTS shows them and laid out
// as SCHEDULE draws them. ESTIMATE, SCHEDULE and the one-pager all read these functions, so
// the cost and the span a client sees are the ones on those pages. Pure data, no DOM.
//
// Selected means pr.selected is set: a project without the flag is parked, as ALL PROJECTS shows
// it. Subprojects are projects of their own (with a parentId) and count when selected.

import { roomSequence } from './room-sequence.js';
import { projectTotals, projectWork, itemPriced } from './store.js';

// The projects of a property as ESTIMATE and SCHEDULE list them: the property's own, and any
// whose property is missing from the workspace (they show under every property).
export function programProjects(prop, data) {
  const d = data || { properties: [], projects: [] };
  const known = new Set((d.properties || []).map(x => x.id));
  return (d.projects || []).filter(pr => pr && ((prop && pr.propertyId === prop.id) || !known.has(pr.propertyId)));
}
export const selectedProjects = projects => (projects || []).filter(pr => pr && pr.selected);

// Low, likely and high of the selected projects, and how many of their items carry a price.
export function programTotals(projects) {
  const t = { low: 0, likely: 0, high: 0, priced: 0 };
  for (const pr of selectedProjects(projects)) {
    const x = projectTotals(pr);
    t.low += x.low; t.likely += x.likely; t.high += x.high;
    t.priced += (pr.items || []).filter(itemPriced).length;
  }
  return t;
}

// ---------- working days ----------
// Work is counted in working days, Monday to Friday: a 5-day job started on a Thursday ends the
// next Wednesday. (Holidays are not known; a crew's days off are its own.)
const isoOf = dt => dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
const dateOf = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const weekend = dt => dt.getDay() === 0 || dt.getDay() === 6;
// The working day `n` working days after `start` (n = 0: start itself, or the Monday after a weekend).
export function workday(start, n) {
  const dt = dateOf(start);
  while (weekend(dt)) dt.setDate(dt.getDate() + 1);
  for (let left = Math.max(0, Math.floor(n)); left > 0;) { dt.setDate(dt.getDate() + 1); if (!weekend(dt)) left--; }
  return isoOf(dt);
}
// Working days from `start` up to (not counting) `date`: where work beginning on `date` sits.
export function workdaysBetween(start, date) {
  if (!start || !date) return 0;
  let a = dateOf(workday(start, 0)), b = dateOf(date), n = 0, sign = 1;
  if (b < a) { [a, b] = [b, a]; sign = -1; }
  while (weekend(b)) b.setDate(b.getDate() + 1);
  for (const dt = new Date(a); dt < b; dt.setDate(dt.getDate() + 1)) if (!weekend(dt)) n++;
  return sign * n;
}

// Whole working days for a span that may end part-way through a day (half-day items): a job that
// ends at day 2.5 takes 3 days. The small allowance keeps float noise (0.1 + 0.2) from adding a day.
export const wholeDays = span => span > 0 ? Math.ceil(span - 1e-9) : 0;

// The last working day with work on it, for a span of `span` working days from `start` (ISO
// date): a one-day job that starts Tuesday Nov 10 ends Nov 10. '' when there is no work.
export const lastWorkDay = (start, span) => start && wholeDays(span) > 0 ? workday(start, wholeDays(span) - 1) : '';

// The selected projects laid out from `start` (ISO date), in working days. A top-level project and
// its subprojects are one job, laid out together (job.js: the carpenter's rooms one after another,
// items by their dependencies); jobs run side by side, each from its own start date when that is
// later, or after the job it is set to follow (project.after). `days` is the program's span in
// working days and `lastDay` the last working day with work on it.
export function programSchedule(projects, start) {
  const all = projects || [];
  const sel = new Set(selectedProjects(all).map(p => p.id));
  const byId = new Map(all.map(p => [p.id, p]));
  const tops = all.filter(p => !p.parentId || !byId.has(p.parentId));
  const include = x => sel.has(x.id);
  let plans = tops.map(p => {
    const subs = all.filter(x => x.parentId === p.id);
    if (!include(p) && !subs.some(include)) return null;
    let items = projectWork(p, include);
    if (!items) items = [p, ...subs].filter(include).flatMap(x => (x.items || []).map(it => ({ ...it, project: x })));
    items = items.filter(i => (Number(i.durationDays) || 0) > 0);
    if (!items.length) return null;
    const { sched, end, cyclic } = cpm(items);
    const lag = p.startDate && start ? workdaysBetween(start, p.startDate) : 0;
    return { p, items, offset: Math.max(0, lag), sched, end, cyclic };
  }).filter(Boolean);
  const settings = plans[0]?.p.job?.roomSequence;
  if (settings && plans.every(x => JSON.stringify(x.p.job?.roomSequence) === JSON.stringify(settings) && !x.p.after && !x.offset)) {
    const sequence = roomSequence(plans, start, settings);
    if (sequence) return { ...sequence, days: wholeDays(sequence.end), lastDay: lastWorkDay(start, sequence.end) };
  }
  // A job set to follow another starts when that one ends (in list order; a loop is ignored).
  const done = new Map();
  const finish = (x, seen = new Set()) => {
    if (done.has(x.p.id)) return done.get(x.p.id);
    const after = x.p.after && plans.find(y => y.p.id === x.p.after);
    if (after && !seen.has(after.p.id)) { seen.add(x.p.id); x.offset = Math.max(x.offset, finish(after, seen)); }
    x.finish = x.offset + x.end; done.set(x.p.id, x.finish);
    return x.finish;
  };
  for (const x of plans) finish(x);
  const days = wholeDays(Math.max(0, ...plans.map(x => x.finish)));
  return { plans, days, lastDay: lastWorkDay(start, days) };
}

// ---------- critical path (CPM) ----------
export function cpm(items) {
  // items: [{id, durationDays, deps[]}] -> map id -> {es, ef, ls, lf, slack, critical}
  const sched = Object.create(null), byId = Object.create(null);
  const list = items.filter(i => Number.isFinite(Number(i.durationDays)) && Number(i.durationDays) > 0);
  for (const it of list) byId[it.id] = it;

  // Deduplicate edges, and ignore dependencies outside this project and budget-only items.
  const indeg = Object.create(null), succs = Object.create(null), predecessors = Object.create(null);
  for (const it of list) {
    const deps = [...new Set(it.deps || [])].filter(d => Object.hasOwn(byId, d));
    predecessors[it.id] = deps;
    indeg[it.id] = deps.length;
    for (const d of deps) (succs[d] ||= []).push(it.id);
  }
  const queue = list.filter(i => !indeg[i.id]).map(i => i.id);
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const s of succs[id] || []) if (--indeg[s] === 0) queue.push(s);
  }
  const cyclic = order.length < list.length;
  if (cyclic) for (const it of list) if (!order.includes(it.id)) order.push(it.id);

  // In a cycle, use only predecessors already scheduled. Rebuild the successor graph from
  // those accepted edges so the backward pass never reads an unfinished successor's LS.
  const acceptedSuccs = Object.create(null);
  for (const id of order) {
    const deps = predecessors[id].filter(d => Object.hasOwn(sched, d));
    for (const dep of deps) (acceptedSuccs[dep] ||= []).push(id);
    const es = deps.length ? Math.max(...deps.map(d => sched[d].ef)) : 0;
    sched[id] = { es, ef: es + Number(byId[id].durationDays) };
  }
  const end = Math.max(0, ...Object.values(sched).map(s => s.ef));
  for (const id of [...order].reverse()) {
    const ss = acceptedSuccs[id] || [];
    const lf = ss.length ? Math.min(...ss.map(s => sched[s].ls)) : end;
    sched[id].lf = lf;
    sched[id].ls = lf - Number(byId[id].durationDays);
    sched[id].slack = sched[id].ls - sched[id].es;
    sched[id].critical = sched[id].slack < 0.001;
  }
  return { sched, end, cyclic };
}
