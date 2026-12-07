// Compare two issued presentations of the job. A sent PDF can supply just the
// figures it printed. Its missing data must never be reconstructed at today's prices.
import { jobAmounts, scopeCostGroups, trimForBook } from './job.js';
import { selectedDocumentRooms } from './document-selection.js';
import { shoppingRows } from './shopping-document.js';
import { lastWorkDay } from './program.js';
import { ws } from './store.js';

const decimal = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 2 });
const money = n => Number.isFinite(n) ? Number(decimal.format(n)) : null;
const number = n => Number.isFinite(n) ? n : null;
const word = value => typeof value === 'string' ? value : '';
const qty = n => Number.isFinite(n) ? Number(n.toFixed(6)) : null;
const difference = (before, after, round = money) => before == null || after == null ? null : round(after - before);

function amounts(job) {
  return {
    materialsAndSupplies: money(job.materials), materials: money(job.materials - job.consumables),
    supplies: money(job.consumables), grossLabor: money(job.labor.likely), discount: money(job.discount.likely),
    netLabor: money(job.labor.likely - job.discount.likely), lumpSums: money(job.itemCost.likely),
    contingency: money(job.contingency.likely), markup: money(job.markup.likely), tax: money(job.tax),
    total: money(job.price.likely), hours: qty(job.hours.likely),
  };
}

function projectRoomId(room) {
  return room.project.roomId || 'name:' + room.name.trim().toLowerCase();
}

function projectRecord(group) {
  const p = group.root, terms = p.proposal || {}, s = group.settings;
  return { id:p.id, name:p.name || 'Project', description:word(terms.description),
    included:word(terms.included), excluded:word(terms.excluded), scope:[...(terms.scopeStatements || [])],
    roomIds:group.rooms.map(projectRoomId).sort(), amounts:amounts(group),
    pricing:{ laborRate:number(s.laborRate), discount:number(s.discount), taxRate:number(s.taxRate),
      contingency:number(s.contingency), markup:number(s.markup) },
    deposit:number(terms.deposit), validDays:number(terms.validDays) };
}

function taskRecords(groups) {
  const tasks = new Map();
  const add = (project, id, name, quantity, unit, hours) => {
    const key = JSON.stringify([project.id, id, unit]);
    if (!tasks.has(key)) tasks.set(key, {id:key, project:project.name, name, unit, quantity:0, hours:0});
    const task = tasks.get(key);
    task.quantity += quantity;
    task.hours += hours;
  };
  for (const group of groups) {
    for (const part of [...group.rooms, group.other]) {
      for (const task of scopeCostGroups(part.items, group)) {
        const it = task.item;
        // A stock-only item is already itemized in the purchasing section.
        if (!task.hours && !task.lumpSum) continue;
        const name = it.name || 'Scope item', unit = it.unit || 'each';
        add(group.root, it.taskId || name, name, it.qty ?? 1, unit, task.hours);
      }
      for (const room of part.trim || []) for (const row of room.labor || []) {
        const task = group.trim?.labor?.taskById?.[row.task];
        add(group.root, row.task, task?.label || row.label || row.task, row.qty, task?.unit || row.unit || 'each', row.hours);
      }
    }
  }
  return [...tasks.values()].map(t => ({...t, quantity:qty(t.quantity), hours:qty(t.hours)}));
}

function productRecords(groups, catalogue, propertyId) {
  const owned = catalogue.filter(p => !p.propertyIds?.length || p.propertyIds.includes(propertyId))
    .sort((a,b) => Number(!!a.propertyIds?.length) - Number(!!b.propertyIds?.length));
  const products = new Map(), byId = new Map(owned.map(p => [p.id, p]));
  const byUrl = new Map(owned.filter(p => p.url).map(p => [p.url, p]));
  const sources = new Map(groups.map(g => [g.root.id, new Map((g.supplyOrder?.rows || []).map(row => [row.id, row]))]));
  const rows = shoppingRows(groups, group => trimForBook(group.root, p => p.selected));
  for (const row of rows) {
    const use = row.uses[0], supply = sources.get(use.id)?.get(use.supply);
    const identity = byId.get(row.productId) || byId.get(row.id) || byUrl.get(row.url);
    const productId = identity?.id || row.productId || row.id, unit = row.package || 'each';
    const id = JSON.stringify([identity?.id || row.productId || row.url || row.supplyKey || row.id, unit]);
    if (!products.has(id)) products.set(id, {id, name:row.name, unit, quantity:0, cost:0,
      productId, brand:word(identity?.brand || supply?.brand), model:word(identity?.model || supply?.model), offers:[]});
    const p = products.get(id);
    p.quantity += row.buy; p.cost += row.extension;
    p.offers.push({price:money(row.price), quantity:row.buy, url:word(row.url), store:word(row.store), date:word(row.date)});
  }
  return [...products.values()].map(p => ({...p, cost:money(p.cost)}));
}

export function proposalSnapshot(property, job, {title, date = '', source = '', products = ws.data?.products || []} = {}) {
  const groups = job?.groups || [];
  const rooms = job ? selectedDocumentRooms(job).map(room => ({
    id:room.key.startsWith('room:') ? room.key.slice(5) : room.key, name:room.name,
    amounts:amounts(jobAmounts(room.parts.flat())),
  })) : [];
  const missing = [...new Set(groups.flatMap(g => g.root.unpricedRequiredProducts || []))];
  const days = job?.schedule?.days ?? 0, start = job?.origin || '';
  return {version:1, title:title || property.name || 'Current proposal', date, source,
    amounts:{...amounts(job || jobAmounts([])), days}, projects:groups.map(projectRecord), rooms,
    tasks:taskRecords(groups), products:productRecords(groups, products, property.id),
    schedule:{start, end:lastWorkDay(start, days)}, incomplete:!!missing.length, missing };
}

const fields = [
  ['materialsAndSupplies','Materials and supplies'], ['materials','Installed materials'], ['supplies','Consumable supplies'],
  ['hours','Labor hours','hours'], ['grossLabor','Labor before discount'], ['discount','Labor discount'],
  ['netLabor','Labor after discount'], ['lumpSums','Installed-price work'], ['contingency','Contingency'],
  ['markup','Overhead and profit'], ['tax','Sales tax'], ['days','Scheduled workdays','days'], ['total','Proposal total'],
];
const documentTotals = ['materialsAndSupplies','netLabor','lumpSums','contingency','markup','tax'];

function financialRows(before, after) {
  return fields.flatMap(([key, label, unit = 'money']) => {
    const a = money(before.amounts?.[key]), b = money(after.amounts?.[key]);
    if (a == null && b == null) return [];
    if (['lumpSums','contingency','markup'].includes(key) && !a && !b) return [];
    return [{key,label,unit,before:a,after:b,change:difference(a,b)}];
  });
}

// A project can be renamed, and a partial-room selection can change within the same option.
// Record membership by ID and keep the names that appeared in each issue.
function scopeChanges(before, after) {
  if (!Array.isArray(before.projects) || !Array.isArray(after.projects)) return [];
  const old = new Map(before.projects.map(p => [p.id,p])), now = new Map(after.projects.map(p => [p.id,p]));
  const rows = [];
  for (const id of new Set([...old.keys(), ...now.keys()])) {
    const a = old.get(id), b = now.get(id), subject = (b || a).name;
    if (!a || !b) {
      rows.push({subject, projectId:id, selectionChange:true, before:a?.name || 'Outside scope', after:b?.name || 'Outside scope',
        reason:a ? 'Removed from the selected work.' : 'Added to the selected work.', source:''});
      continue;
    }
    for (const [key, label] of [['name','Project name'],['description','Description'],['included','Included work'],['excluded','Exclusions']]) {
      if (!(key in a) || !(key in b) || a[key] === b[key]) continue;
      rows.push({subject:label + ' · ' + subject, before:a[key] || 'Unspecified', after:b[key] || 'Unspecified', reason:'', source:''});
    }
    if (Array.isArray(a.scope) && Array.isArray(b.scope) && a.scope.join('\n') !== b.scope.join('\n')) {
      rows.push({subject:'Scope · ' + subject, before:a.scope.join(' ') || 'Unspecified', after:b.scope.join(' ') || 'Unspecified', reason:'',source:''});
    }
    if (Array.isArray(a.roomIds) && Array.isArray(b.roomIds)) {
      const oldRooms = new Set(a.roomIds), newRooms = new Set(b.roomIds);
      for (const roomId of new Set([...oldRooms,...newRooms])) {
        if (oldRooms.has(roomId) === newRooms.has(roomId)) continue;
        const room = [...(before.rooms || []), ...(after.rooms || [])].find(r => r.id === roomId);
        rows.push({subject:subject + ' · ' + (room?.name || roomId),
          before:oldRooms.has(roomId) ? 'Included' : 'Outside scope', after:newRooms.has(roomId) ? 'Included' : 'Outside scope',
          reason:'Room selection changed.',source:''});
      }
    }
    const rates = [['laborRate','Hourly labor rate',false],['discount','Labor discount',true],['taxRate','Sales tax rate',true],
      ['contingency','Contingency',true],['markup','Overhead and profit',true]];
    for (const [key,label,percent] of rates) {
      const x = number(a.pricing?.[key]), y = number(b.pricing?.[key]);
      if (x == null || y == null || x === y) continue;
      const format = n => percent ? (Math.round(n*100000)/1000) + '%' : '$' + money(n).toFixed(2) + '/hr';
      rows.push({subject:subject + ' · ' + label,before:format(x),after:format(y),reason:'Estimate setting changed.',source:''});
    }
    for (const [key,label] of [['deposit','Deposit'],['validDays','Proposal validity']]) {
      if (!(key in a) || !(key in b) || a[key] === b[key]) continue;
      const format = n => n == null ? 'Standard terms' : key === 'deposit' ? qty(n*100) + '%' : n + ' days';
      rows.push({subject:subject + ' · ' + label,before:format(a[key]),after:format(b[key]),reason:'Proposal terms changed.',source:''});
    }
  }
  if (before.schedule && after.schedule && (before.schedule.start !== after.schedule.start || before.schedule.end !== after.schedule.end)) {
    const span = s => [s.start,s.end].filter(Boolean).join(' to ') || 'Unscheduled';
    rows.push({subject:'Work dates',before:span(before.schedule),after:span(after.schedule),reason:'Scheduled dates changed.',source:''});
  }
  return rows;
}

function compareRecords(before, after, make, key = x => x.id) {
  // Omitted from an imported PDF means unknown. An explicit empty array means none.
  if (!Array.isArray(before) || !Array.isArray(after)) return [];
  const old = new Map(before.map(x => [key(x),x])), now = new Map(after.map(x => [key(x),x]));
  return [...new Set([...old.keys(),...now.keys()])].flatMap(id => {
    const a = old.get(id), b = now.get(id), row = make(a,b);
    return row ? [{id:(b || a).id,name:(b || a).name,...row}] : [];
  });
}

function purchaseUnit(unit) {
  return word(unit).trim().toLowerCase().replace(/^(\d+)'\s*-\s*0"\s+board$/, '$1 ft board');
}

function orderPrices(product) {
  const prices = new Map();
  for (const offer of product.offers || []) prices.set(offer.price,(prices.get(offer.price) || 0) + offer.quantity);
  return [...prices].sort(([a],[b]) => a-b);
}

function purchaseKeys(before, after) {
  const physical = p => p.productId ? JSON.stringify([p.productId,purchaseUnit(p.unit)]) : p.id;
  const duplicates = new Set();
  for (const version of [before,after]) {
    const seen = new Set();
    for (const item of version || []) {
      const key = physical(item);
      if (seen.has(key)) duplicates.add(key);
      seen.add(key);
    }
  }
  return item => duplicates.has(physical(item)) ? item.id : physical(item);
}

// Explain changes to recorded labor using the task's measured quantity and total hours.
// Six-decimal stored quantities can give an unchanged per-unit time tiny differences.
function laborReason(a, b) {
  if (!a) return 'This task was added to the work.';
  if (!b) return 'This task was removed from the work.';
  if (![a.quantity,b.quantity,a.hours,b.hours].every(Number.isFinite) || !a.quantity || !b.quantity) return '';
  const oldRate = a.hours / a.quantity, newRate = b.hours / b.quantity;
  const ratesDiffer = Math.abs(newRate - oldRate) > 0.00001;
  const quantitiesDiffer = a.quantity !== b.quantity;
  if (!ratesDiffer && !quantitiesDiffer) return '';
  const count = n => Number(n.toFixed(3)).toLocaleString('en-US',{maximumFractionDigits:3});
  const minutes = n => count(n * 60) + ' min per ' + b.unit;
  const reasons = [];
  if (quantitiesDiffer) reasons.push('The quantity changed from ' + count(a.quantity) + ' to ' + count(b.quantity) + ' (' + b.unit + ').');
  if (ratesDiffer) reasons.push('The estimated time changed from ' + minutes(oldRate) + ' to ' + minutes(newRate) + '.');
  else if (newRate) reasons.push('The estimate still uses ' + minutes(newRate) + '.');
  return reasons.join(' ');
}

function scopeBasis(snap, legacy = false) {
  // An update to supplier locations or the last checked date does not change the specification,
  // quantity or cost behind a documented reason. Older signatures used the full offer record.
  const sorted = rows => [...(rows || [])].sort((a,b) => a.id.localeCompare(b.id));
  let purchases = sorted(snap.products);
  if (!legacy) {
    purchases = purchases.map(p => {
      return {id:p.productId || p.id, name:p.name, model:p.model, brand:p.brand, unit:purchaseUnit(p.unit),
        quantity:p.quantity, cost:p.cost, prices:orderPrices(p)};
    }).sort((a,b) => a.id.localeCompare(b.id) || a.unit.localeCompare(b.unit));
  }
  const input = JSON.stringify([snap.amounts, sorted(snap.projects), sorted(snap.rooms), sorted(snap.tasks),
    purchases, snap.schedule, snap.incomplete, snap.missing]);
  let hash = 14695981039346656037n;
  for (let i = 0; i < input.length; i++) hash = BigInt.asUintN(64,(hash ^ BigInt(input.charCodeAt(i))) * 1099511628211n);
  return (legacy ? 'v1-' : 'v2-') + hash.toString(16);
}

export function bindComparisonNotes(notes, snapshot) {
  const basis = scopeBasis(snapshot);
  return (notes || []).map(note => ({...note,basis}));
}

export function compareProposals(before, after, notes = []) {
  const financial = financialRows(before,after);
  const scope = scopeChanges(before,after);
  if (notes.length) {
    const basis = scopeBasis(after);
    const priorBasis = notes.some(n => n.basis?.startsWith('v1-')) ? scopeBasis(after,true) : '';
    scope.unshift(...notes.filter(n => n.basis && (n.basis === basis || n.basis === priorBasis)).map(({subject,before,after,reason,source,projectIds,coveredProjectIds}) =>
      ({subject,before,after,reason,source,documented:true,projectIds,coveredProjectIds})));
  }
  const roomChanges = compareRecords(before.rooms,after.rooms,(a,b) => {
    const x = a ? money(a.amounts?.total) : 0, y = b ? money(b.amounts?.total) : 0, change = difference(x,y);
    return change || !a || !b || a.name !== b.name ? {unit:'money',before:x,after:y,change} : null;
  });
  const productChanges = compareRecords(before.products,after.products,(a,b) => {
    const x = a ? qty(a.quantity) : 0, y = b ? qty(b.quantity) : 0, change = difference(x,y,qty);
    const beforeCost = a ? money(a.cost) : 0, afterCost = b ? money(b.cost) : 0, costChange = difference(beforeCost,afterCost);
    if (a && b && !change && !costChange && a.name === b.name && a.model === b.model && a.brand === b.brand &&
        JSON.stringify(orderPrices(a)) === JSON.stringify(orderPrices(b))) return null;
    return {unit:(b || a).unit,before:x,after:y,change,beforeCost,afterCost,costChange, beforeOffers:a?.offers,afterOffers:b?.offers};
  }, purchaseKeys(before.products,after.products));
  const taskChanges = compareRecords(before.tasks,after.tasks,(a,b) => {
    const x = a ? qty(a.hours) : 0, y = b ? qty(b.hours) : 0, change = difference(x,y,qty);
    const beforeQuantity = a ? qty(a.quantity) : 0, afterQuantity = b ? qty(b.quantity) : 0;
    if (a && b && !change && beforeQuantity === afterQuantity && a.name === b.name) return null;
    return {unit:'hours',before:x,after:y,change,beforeQuantity,afterQuantity,
      quantityUnit:(b || a).unit,project:(b || a).project,reason:laborReason(a,b)};
  });
  const totalChange = financial.find(r => r.key === 'total')?.change ?? null;
  const components = financial.filter(r => documentTotals.includes(r.key) && r.change != null);
  const explainedChange = components.length ? money(components.reduce((sum,r) => sum + r.change,0)) : null;
  const remainder = difference(explainedChange,totalChange);
  return {before, after, financial, scope, roomChanges, productChanges, taskChanges,
    reconciliation:{totalChange,explainedChange,remainder},
    changed:financial.some(r => r.change != null && r.change !== 0) || !!(scope.length || roomChanges.length || productChanges.length || taskChanges.length) || !!before.incomplete !== !!after.incomplete};
}

// An approved omission uses the earlier issue's quantities and prices. The original
// snapshot remains the delivery record and applies again if that work is selected.
export function retainedProposalScope(baseline, current) {
  const rule = baseline?.comparisonScope, sent = baseline?.snapshot, kept = rule?.snapshot;
  if (baseline?.kind !== 'sent' || !baseline.pdfHash || rule?.sourcePdfHash !== baseline.pdfHash ||
      kept?.version !== 1 || !Array.isArray(kept.projects) || !Array.isArray(sent?.projects) ||
      !Array.isArray(rule.excludedProjectIds) || !rule.excludedProjectIds.length) return null;
  const ids = new Set(rule.excludedProjectIds), retainedIds = new Set(kept.projects.map(p => p.id));
  if (current.projects.some(p => ids.has(p.id))) return null;
  const removed = sent.projects.filter(p => ids.has(p.id));
  if (removed.length !== ids.size || retainedIds.size !== kept.projects.length || retainedIds.size + ids.size !== sent.projects.length ||
      sent.projects.some(p => retainedIds.has(p.id) === ids.has(p.id)) ||
      !removed.every(p => Number.isFinite(p.amounts?.total))) return null;
  const sentTotal = money(sent.amounts?.total), credit = money(removed.reduce((sum,p) => sum + money(p.amounts.total),0));
  const earlier = difference(credit,sentTotal);
  if (earlier == null || !Number.isFinite(kept.amounts?.total) || money(kept.amounts.total) !== earlier) return null;
  return {snapshot:kept, sentTotal, credit, earlier, excludedProjectIds:[...ids], names:removed.map(p => p.name)};
}

// Only a stored "sent" record can establish the last proposal the client received.
// A prepared revision may still be useful as a comparison until a sent basis exists.
export function resolveProposalBaseline(property) {
  const sent = property.proposalBaseline?.kind === 'sent' ? property.proposalBaseline : null;
  const sets = property.docSets || [];
  let prior;
  if (sent) {
    prior = sets.flatMap(set => set.revisions || []).find(r => sent.documentId && sent.pdfHash &&
      r.documentId === sent.documentId && r.pdfHash === sent.pdfHash);
  } else {
    const prepared = sets.flatMap(set => (set.revisions || []).filter(r => set.id === 'working-' + property.id ||
      (r.proposalSnapshotAuthority === 'issued-proposal-appendix' && r.proposalSnapshot?.version === 1)));
    const timestamp = r => r.issuedAt || r.date || '';
    prior = prepared.sort((a,b) => timestamp(b).localeCompare(timestamp(a)) || b.n - a.n)[0];
  }
  if (!sent && !prior) return null;
  const snapshot = sent?.snapshot ?? prior?.proposalSnapshot;
  return {kind:sent ? 'sent' : 'saved', label:sent ? (sent.label || 'Last sent proposal') : 'Saved drawing revision ' + prior.n,
    date:sent?.date || prior?.date || '', documentId:sent?.documentId || prior?.documentId || '',
    pdfHash:sent?.pdfHash || prior?.pdfHash || '', sourceUrl:sent?.sourceUrl || '',
    snapshot:snapshot?.version === 1 ? snapshot : null, changeNotes:Array.isArray(sent?.changeNotes) ? sent.changeNotes : [],
    ...(sent?.comparisonScope ? {comparisonScope:sent.comparisonScope} : {})};
}
