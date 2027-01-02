// The working drawings are a view of the property program. Only their recorded issues persist.
// Every price, room, order and schedule here uses the same selected job as Project Documents.
import { ws, isoToday, fmtDate } from './store.js';
import { programProjects, workday } from './program.js';
import { selectedDocumentJobs, selectedDocumentRooms, PROPOSAL_DEFAULTS } from './job-documents.js';
import { jobAmounts, scopeCostGroups } from './job.js';
import { roomTakeoff } from './room-takeoff.js';
import { drawingArea, numberViewports, normalizeViewport } from './doc-sets.js';
import { workingModelSheets } from './working-model-sheets.js';
import { workingFabricationSheets } from './working-fabrication-sheets.js';
import { proposalChangeContent } from './proposal-change-document.js';
import { approvedCover, addApprovedRoomPricing } from './approved-drawing-cover.js';
import { approvedOptionsSheet } from './approved-drawing-options.js';
import { approvedLocatorSheet, approvedRoomScheduleSheet } from './approved-drawing-locator.js';
import { approvedElevationSheets } from './approved-drawing-elevations.js';
import { approvedFabricationSheets } from './approved-drawing-fabrication.js';

const money = n => Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const quantity = n => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const X = .78, RIGHT = 13.7, BOTTOM = 10.18;
const pageNumber = (first, i) => i ? first + '.' + (i + 1) : first;
const priceName = warnings => warnings.length ? 'Subtotal of priced work' : 'Total after discount and tax';
export const workingSetId = property => 'working-' + property.id;

function sheet(number, title) {
  return { id: 'work-sheet-' + number, number, title, viewports: [] };
}

// Use native text boxes with deterministic drawing IDs so index destinations survive reopening.
function text(page, value, x, y, w, h, size = 10, target) {
  const v = { id: page.id + '-v' + (page.viewports.length + 1), kind: 'text', title: '',
    text: String(value), x, y, w, h, fontSize: size, showTitle: false, number: 0 };
  if (target) v.targetViewportId = target;
  page.viewports.push(v);
  return v;
}

function wrap(value, w, size) {
  const limit = Math.max(1, Math.floor(w * 72 / (size * .52)));
  return String(value ?? '').split('\n').flatMap(paragraph => {
    const lines = [];
    let current = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (current && current.length + 1 + word.length > limit) { lines.push(current); current = ''; }
      current += (current ? ' ' : '') + word;
    }
    return [...lines, current];
  });
}

// A row grows for its longest cell. A single-line box stays short enough to leave every
// row's index link independently clickable.
function row(page, values, edges, y, size = 9.5, target, band, alignNumbers = true) {
  const cells = values.map((v, i) => wrap(v, edges[i + 1] - edges[i] - .13, size));
  const max = Math.max(...cells.map(c => c.length));
  const h = (size + (max - 1) * size * 1.3 + 1) / 72;
  const width = edges.at(-1) - edges[0];
  if (band) page.viewports.push({ id: page.id + '-band' + page.viewports.length, kind: 'fabrication', x: edges[0] - .04,
    y: y - .035, w: width, h: h + .075, showTitle: false, title: '', marks: [
      { kind: 'rect', x: 0, y: 0, w: width * 72, h: (h + .07) * 72, color: band },
    ] });
  cells.forEach((c, i) => {
    const v = text(page, c.join('\n'), edges[i], y, edges[i + 1] - edges[i] - .11, h, size, target);
    if (i > 0 && (alignNumbers === 'columns' || (alignNumbers && /^(?:[+−$\d-]|—$)/.test(String(values[i]))))) v.textAlign = 'right';
  });
  return y + h + .095;
}

function pageFlow(first, title, { left = X, right = RIGHT, top = .76, bottom = BOTTOM, prefix = 'work-sheet-' } = {}) {
  const pages = [];
  const bodyTop = top + .73;
  let page, y;
  function next() {
    page = sheet(pageNumber(first, pages.length), title);
    page.id = prefix + page.number;
    pages.push(page);
    text(page, title, left, top, right - left, .48, 20);
    y = bodyTop;
  }
  next();
  return {
    pages,
    gap(n = .17) { y += n; },
    reserve(height) { if (y > bodyTop && y + height > bottom) next(); },
    line(value, size = 10, gap = .07, target) {
      const lines = wrap(value, right - left, size);
      const advance = size * 1.3 / 72;
      while (lines.length) {
        if (y + advance > bottom) next();
        const take = Math.max(1, Math.floor((bottom - y) / advance));
        const slice = lines.splice(0, take);
        text(page, slice.join('\n'), left, y, right - left, slice.length * advance, size, target);
        y += slice.length * advance + gap;
      }
    },
    table(headers, rows, edges, { size = 9.5, links = [], heading = '', continuation = heading, alignNumbers = true } = {}) {
      const height = (values, font) => {
        const lines = Math.max(...values.map((v, j) => wrap(v, edges[j + 1] - edges[j] - .13, font).length));
        return (font + (lines - 1) * font * 1.3 + 1) / 72 + .095;
      };
      const headingHeight = value => value ? wrap(value, right - left, 12).length * 12 * 1.3 / 72 + .07 : 0;
      const headerHeight = height(headers, 8) + .04;
      const start = value => {
        if (value) this.line(value, 12);
        y = row(page, headers, edges, y, 8, null, 'light', alignNumbers) + .04;
      };
      this.reserve(headingHeight(heading) + headerHeight + (rows.length ? height(rows[0], size) : 0));
      start(heading);
      rows.forEach((values, i) => {
        if (y + height(values, size) > bottom) {
          next();
          start(continuation ? continuation + ' (continued)' : '');
        }
        y = row(page, values, edges, y, size, links[i], null, alignNumbers);
      });
    },
  };
}

function priceRows(job, warnings) {
  const rows = [
    ['Installed materials', job.materials - job.consumables],
    ['Consumable supplies', job.consumables],
    ['Gross labor', job.labor.likely],
  ];
  if (job.discount.likely) rows.push(['Labor discount', -job.discount.likely]);
  if (job.itemCost.likely) rows.push(['Installed-price work', job.itemCost.likely]);
  if (job.contingency.likely) rows.push(['Contingency', job.contingency.likely]);
  if (job.markup.likely) rows.push(['Overhead and profit', job.markup.likely]);
  rows.push(['Sales tax on materials and supplies', job.tax], [priceName(warnings), job.price.likely]);
  return rows.map(([label, value]) => [label, money(value)]);
}

function requiredPrices(job, products) {
  return job.groups.flatMap(g => (g.root.unpricedRequiredProducts || []).map(id =>
    g.root.name + ' · ' + (products.find(p => p.id === id)?.name || id)));
}

function referencePhoto(property, job) {
  const rooms = job.groups.flatMap(g => g.rooms), photos = property.photos || [];
  const ids = new Set(rooms.flatMap(r => r.project.scopeTakeoff?.source?.photoIds || []));
  const usable = p => p.kind === 'photo' && p.source !== 'rendering' && (!p.mime || p.mime.startsWith('image/'));
  const reference = photos.find(p => p.id === property.briefPhotoId && p.mime?.startsWith('image/'));
  if (reference) return reference;
  const linked = [...ids].map(id => photos.find(p => p.id === id)).find(p => p && usable(p));
  if (linked) return linked;
  const roomIds = new Set(rooms.map(r => r.project.roomId).filter(Boolean));
  return photos.find(p => usable(p) && roomIds.has(p.roomId));
}

function scopePages(job, warnings, brief) {
  const flow = pageFlow('G-101', 'Selected scope and room pricing');
  if (brief) { flow.line('CLIENT REFERENCE', 9); flow.line(brief); flow.gap(); }
  for (const group of job.groups) {
    const terms = group.root.proposal || {};
    const included = terms.included || terms.description || (terms.scopeStatements || []).join(' ');
    const groupMissing = warnings.filter(w => w.startsWith(group.root.name + ' · '));
    const paragraphs = [included, terms.excluded && 'Exclusions. ' + terms.excluded,
      groupMissing.length ? 'Required products excluded from this subtotal. ' + groupMissing.join(' / ') : ''].filter(Boolean);
    // Keep the project heading, its scope and the first priced room together when they fit on a sheet.
    const paragraphHeight = paragraphs.reduce((n, v) => n + wrap(v, RIGHT - X, 10).length * 13 / 72 + .07, 0);
    flow.reserve(wrap(group.root.name, RIGHT - X, 16).length * 20.8 / 72 + paragraphHeight + 1.1);
    flow.line(group.root.name, 16);
    for (const paragraph of paragraphs) flow.line(paragraph);
    const parts = [...group.rooms];
    if (group.other.items.length || group.other.price.likely) parts.push({ ...group.other, name: 'Project-wide work' });
    flow.gap();
    flow.table(['ROOM OR WORK AREA','MATERIALS','SUPPLIES','HOURS','NET LABOR','PRICE WITH TAX'],
      parts.map(part => [part.name, money(part.materials - part.consumables), money(part.consumables),
        quantity(part.hours.likely), money(part.labor.likely - part.discount.likely), money(part.price.likely)]),
      [X, 4.52, 6.32, 8.02, 9.46, 11.54, RIGHT], { continuation: group.root.name + ' · room pricing' });
    flow.line((groupMissing.length ? 'Subtotal of priced work' : 'Project total') + '   ' + money(group.price.likely), 12);
    for (const part of parts) {
      const tasks = scopeCostGroups(part.items, group);
      if (!tasks.length) continue;
      flow.gap();
      flow.table(['SCOPE ITEM','QUANTITY','MATERIALS','SUPPLIES','NET LABOR','LINE TOTAL'],
        tasks.map(t => [t.item.name, quantity(t.item.qty ?? 1) + ' ' + (t.item.unit || 'ea'),
          t.materials ? money(t.materials) : '—', t.supplies ? money(t.supplies) : '—', t.netLabor ? money(t.netLabor) : '—',
          t.total || t.purchases.length ? money(t.total) : '—']),
        [X, 6.1, 7.63, 9.12, 10.58, 12.08, RIGHT], { size: 8.8, heading: part.name + ' · ' + group.root.name });
    }
    flow.gap(.28);
  }
  return flow.pages;
}

function schedulePages(job) {
  const flow = pageFlow('G-201', 'Work schedule');
  const days = job.schedule.days;
  if (!days) { flow.line('No working days have been scheduled for this selection.'); return flow.pages; }
  flow.line(fmtDate(job.origin) + ' to ' + fmtDate(workday(job.origin, days - 1)) + ' · ' + days + ' working ' + (days === 1 ? 'day' : 'days'), 13);
  const rows = job.schedule.rows.filter(r => job.schedule.sched[r.id]).map(r => {
    const time = job.schedule.sched[r.id];
    return [r.room?.name || 'Project-wide', r.name, fmtDate(workday(job.origin, Math.floor(time.es + 1e-9))),
      fmtDate(workday(job.origin, Math.max(Math.floor(time.es), Math.ceil(time.ef - 1e-9) - 1))), quantity(r.durationDays)];
  });
  flow.table(['WORK AREA','SCHEDULED WORK','START','FINISH','WORKDAYS'], rows, [X, 3.28, 8.43, 10.38, 12.35, RIGHT]);
  return flow.pages;
}

function indexPages(content, first = 'G-002') {
  const flow = pageFlow(first, 'Drawing index');
  flow.table(['SHEET','DRAWING'], content.map(sh => [sh.number, sh.title]), [X, 2.3, RIGHT],
    { links: content.map(sh => sh.viewports[0]?.id) });
  return flow.pages;
}

function changePages(content, first = 'G-003', layout = {}) {
  const { left = X, right = RIGHT, top = .76, bottom = BOTTOM } = layout;
  const flow = pageFlow(first, content.baseline ? 'Proposal change log' : 'Current proposal summary', layout);
  if (content.prior) flow.line(content.prior, 11);
  flow.line(content.current, 11);
  if (content.summary) { flow.gap(.12); flow.line(content.summary, 13); }
  for (const note of content.notes) flow.line(note, 9.5);
  for (const group of content.sections) {
    flow.gap();
    const edges = [left];
    for (const width of group.widths) edges.push(edges.at(-1) + (right - left) * width);
    const size = right - left < 8 ? 8.7 : 9.5;
    const maxLines = Math.max(1, Math.min(22, Math.floor((bottom - top - 2) * 72 / (size * 1.3))));
    // Very long owner-authored scope text can span several sheets. Carry its cells
    // together so an earlier description never drifts beside the next change.
    const rows = group.rows.flatMap(values => {
      const lines = values.map((value, i) => wrap(value, edges[i + 1] - edges[i] - .13, size));
      const count = Math.ceil(Math.max(...lines.map(cell => cell.length)) / maxLines);
      if (count <= 1) return [values];
      return Array.from({ length: count }, (_, i) => lines.map((cell, col) =>
        cell.slice(i * maxLines, (i + 1) * maxLines).join('\n') || (col === 0 ? 'Continued' : '')));
    });
    const alignNumbers = group.headers.includes('Why it changed') || group.headers.includes('Record') ? false : 'columns';
    flow.table(group.headers, rows, edges, { heading: group.title, size, alignNumbers });
    if (group.note) flow.line(group.note, 9);
  }
  flow.pages.forEach((page, i, pages) => {
    const previous = pages[i - 1], next = pages[i + 1];
    const linkWidth = Math.min(3, (right - left) / 2);
    if (previous) text(page, 'Back to ' + previous.number, left, bottom + .1, linkWidth, .15, 8, previous.viewports[0].id);
    if (next) text(page, 'Continue on ' + next.number, right - linkWidth, bottom + .1, linkWidth, .15, 8, next.viewports[0].id);
  });
  return flow.pages;
}

function coverContents(cover, property, job, warnings, rooms, scope, schedule, otherSheets, changes) {
  text(cover, 'CURRENT SELECTION', X, .72, 6.6, .27, 10);
  const label = job.groups.map(g => g.root.name).join(' + ');
  const labelSize = 17, labelLines = wrap(label, 6.55, labelSize);
  const title = labelLines.length <= 2 ? label : job.groups.length + ' selected projects';
  text(cover, title, X, 1.04, 6.6, .64, labelSize);
  text(cover, money(job.price.likely), X, 1.81, 6.55, .5, 24);
  text(cover, priceName(warnings), X, 2.31, 6.55, .34, 10.5);
  const photo = referencePhoto(property, job);
  const brief = String(property.programBrief || '').trim();
  if (photo) {
    const client = photo.id === property.briefPhotoId;
    const view = normalizeViewport({ id: 'work-cover-photo', kind: 'image', title: client ? 'Client reference photograph' : 'Project reference photograph',
      showTitle: true, photoId: photo.id, x: 7.48, y: .70, w: 6.2, h: 3.8, crop: client ? property.briefPhotoCrop : null });
    // Size the native viewport to the displayed crop. Its drawing mark lines up with the photograph.
    if (photo.w > 0 && photo.h > 0) {
      const aspect = photo.w * (view.crop?.[2] || 1) / (photo.h * (view.crop?.[3] || 1));
      const width = Math.min(view.w, view.h * aspect), height = width / aspect;
      view.x += (view.w - width) / 2;
      view.w = width; view.h = height;
    }
    cover.viewports.push(view);
  } else {
    text(cover, 'SCHEDULE', 7.65, .84, 5.95, .35, 10);
    text(cover, job.schedule.days ? fmtDate(job.origin) + ' to ' + fmtDate(workday(job.origin, job.schedule.days - 1)) :
      'No dates scheduled', 7.65, 1.3, 5.95, .8, 16);
  }
  const measures = job.groups.flatMap(g => g.rooms.map(r => roomTakeoff(r, g.trim)));
  const takeoff = field => measures.reduce((sum, r) => sum + (r[field] || 0), 0);
  const fieldSummary = [[takeoff('trimLf'), 'LF of trim'], [takeoff('areaSf'), 'sq ft of panels'], [takeoff('pieces'), 'cut pieces']]
    .filter(([n]) => n > 0).map(([n, unit]) => quantity(n) + ' ' + unit).join(' · ');
  const scopeText = job.groups.map(g => g.root.proposal?.description || g.root.proposal?.scopeStatements?.[0] ||
    g.root.proposal?.included || '').filter(Boolean).map(description => description.split(/(?<=[.!?])\s+/)[0]).join(' ');
  const info = warnings.length ? 'Required product prices missing. ' + warnings.join(' / ') : fieldSummary;
  const intro = [info, scopeText].filter(Boolean).join('\n');
  const briefText = wrap(brief, 6.54, 9.3).length <= 4 ? brief : 'See the client reference on ' + scope[0].number + '.';
  const maxIntro = brief ? 4 : 8;
  let overview = intro;
  if (wrap(intro, 6.54, 10).length > maxIntro) {
    const lead = wrap(info, 6.54, 10).length <= maxIntro - 1 ? info : 'Required product prices appear on ' + scope[0].number + '.';
    overview = [lead, 'Scope and exclusions are on ' + scope[0].number + '.'].filter(Boolean).join('\n');
  }
  const introHeight = wrap(overview, 6.54, 10).length * 13 / 72;
  if (overview) text(cover, overview, X, 2.68, 6.55, introHeight, 10, scope[0].viewports[0].id);
  if (brief) {
    const top = 2.68 + introHeight + .19;
    text(cover, 'CLIENT DESIGN DIRECTION', X, top, 6.55, .2, 8.8);
    text(cover, briefText, X, top + .24, 6.55, .72, 9.3, scope[0].viewports[0].id);
  }
  text(cover, 'SELECTED WORK BY ROOM', X, 4.96, 11.8, .26, 11);
  let y = 5.32;
  const compare = job.groups.length > 1 && job.groups.length <= 3;
  let edges, headers;
  if (compare) {
    edges = [X, 4.29, ...job.groups.map((_, i) => 4.29 + (i + 1) * (11.82 - 4.29) / job.groups.length), RIGHT];
    headers = ['ROOM', ...job.groups.map(g => g.root.name), warnings.length ? 'PRICED SUBTOTAL' : 'ROOM TOTAL'];
  } else {
    headers = ['ROOM', 'MATERIALS','SUPPLIES','HOURS','NET LABOR', warnings.length ? 'PRICED SUBTOTAL' : 'ROOM TOTAL'];
    edges = [X, 4.3, 6.11, 7.93, 9.18, 11.52, RIGHT];
  }
  y = row(cover, headers, edges, y, 8, null, 'alternate') + .055;
  let shown = 0;
  for (const r of rooms) {
    const a = jobAmounts(r.parts.flat());
    const cells = compare ? [r.name, ...r.parts.map(parts => parts.length ? money(jobAmounts(parts).price.likely) : '—'), money(a.price.likely)] :
      [r.name, money(a.materials - a.consumables), money(a.consumables), quantity(a.hours.likely), money(a.labor.likely - a.discount.likely), money(a.price.likely)];
    const lines = Math.max(...cells.map((v, i) => wrap(v, edges[i + 1] - edges[i] - .13, 9.5).length));
    if (y + lines * .175 > 7.12) break;
    y = row(cover, cells, edges, y, 9.5, null, shown % 2 === 0 ? 'light' : null);
    shown++;
  }
  if (shown < rooms.length) text(cover, 'All ' + rooms.length + ' work areas appear on ' + scope[0].number + '.', X, 7.16, 12, .22, 8.5, scope[0].viewports[0].id);
  text(cover, 'PRICE SUMMARY', X, 7.55, 6.55, .31, 11);
  y = 7.94;
  for (const cells of priceRows(job, warnings)) y = row(cover, cells, [X, 5.27, 7.4], y, 9.4, null, cells[0] === priceName(warnings) ? 'alternate' : null);
  text(cover, 'LABOR AND SCHEDULE', 7.75, 7.55, 5.6, .31, 11);
  text(cover, quantity(job.hours.likely) + ' labor hours\n' + job.schedule.days + ' scheduled working days',
    7.75, 7.94, 5.6, .6, 11, schedule[0].viewports[0].id);
  if (!warnings.length) {
    const frac = job.root.proposal?.deposit ?? PROPOSAL_DEFAULTS.deposit;
    const total = Math.round(job.price.likely * 100), deposit = Math.round(total * frac);
    text(cover, 'PAYMENTS', 7.75, 8.54, 5.6, .28, 10);
    row(cover, ['On signing (' + quantity(frac * 100) + '%)', money(deposit / 100)], [7.75, 11.28, RIGHT], 8.94, 9.4);
    row(cover, ['On completion', money((total - deposit) / 100)], [7.75, 11.28, RIGHT], 9.22, 9.4);
  }
  return [{ title: 'Complete drawing index', number: 'G-002', target: 'work-sheet-G-002-v1' },
    ...[...changes.slice(0, 1), scope[0], schedule[0], ...otherSheets.filter((sh, i, all) => !i || sh.number.split('-')[0] !== all[i - 1].number.split('-')[0])]
      .map(sh => ({ ...sh, target: sh.viewports[0]?.id }))];
}

function resizeSet(set, directory) {
  const area = drawingArea(set), ratio = Math.min(area.w / 13.5, area.h / 10);
  if (ratio !== 1) for (const sh of set.sheets) for (const v of sh.viewports) {
    v.x = area.x + (v.x - .5) * ratio; v.y = area.y + (v.y - .5) * ratio;
    v.w *= ratio; v.h *= ratio;
    if (v.fontSize) v.fontSize *= ratio;
    if (v.scale) v.scale /= ratio;
    for (const mark of v.marks || []) for (const key of ['x','y','w','h','size','linkWidth']) {
      if (Number.isFinite(mark[key])) mark[key] *= ratio;
    }
  }
  if (!directory.length) return;
  // The native title block reserves its upper portion for the address/author and its foot for issues.
  // In compact papers the complete index has its own sheet and remains in the sheet chooser.
  if (area.h < 9) return;
  const x = area.x + area.w + .11, page = set.sheets[0];
  text(page, 'DRAWING INDEX', x, 4.1, 2.25, .25, 8);
  let y = 4.5;
  for (const entry of directory) {
    const label = entry.number + '   ' + entry.title;
    const lines = wrap(label, 2.24, 7.4);
    if (y + lines.length * .14 > area.h - 2.75) break;
    text(page, label, x, y, 2.24, .14 * lines.length + .02, 7.4, entry.target);
    y += lines.length * .14 + .10;
  }
}

function changeReferences(content) {
  const b = content.baseline;
  return { proposalSnapshot: content.snapshot, comparedTo: b ? { kind:b.kind, label:b.label, date:b.date,
    documentId:b.documentId, pdfHash:b.pdfHash, ...(content.retainedScope ? {retainedScope:content.retainedScope} : {}) } : null };
}

function selectedJob(property, data) {
  return selectedDocumentJobs(programProjects(property, data), property.programStart || data.settings.programStart || isoToday());
}

// Keep the issued numbering of surviving details when supplemental drawings are added.
function numberApprovedDetails(set, template) {
  const previous = new Map(template.sheets.flatMap(s => s.viewports.filter(v => v.showTitle && v.number > 0).map(v => [v.id, v.number])));
  let next = Math.max(0, ...previous.values());
  for (const sh of set.sheets) for (const v of sh.viewports) {
    v.number = v.showTitle && v.kind !== 'text' ? previous.get(v.id) || ++next : 0;
  }
}

function useApprovedFormat(set, property, job, format, scope, schedule, changes, warnings) {
  const source = property.docSets?.find(s => s.id === format.templateSetId);
  if (!source?.sheets?.length) return false;
  const template = { ...format, sheets: source.sheets };
  const models = approvedElevationSheets(property, job, template);
  const detail = workingFabricationSheets(property, job);
  const shop = approvedFabricationSheets(property, job, template, detail);
  const options = approvedOptionsSheet(property, job, template);
  const locator = approvedLocatorSheet(property, job, template, models);
  const roomSchedule = approvedRoomScheduleSheet(property,job,template,models);
  const rooms = selectedDocumentRooms(job);
  if (roomSchedule && roomSchedule.number === template.cover?.roomPricingSheet) addApprovedRoomPricing(roomSchedule,job,rooms,template.cover,warnings);
  const core = [options,locator,roomSchedule,...models,...shop].filter(Boolean);
  // Preserve the sequence of the approved set. A continuation follows the base sheet.
  const pages = new Map(source.sheets.map((s,i) => [s.number,i]));
  const order = n => pages.get(n.split('.')[0]) ?? Infinity;
  core.sort((a,b) => order(a.number) - order(b.number) || a.number.localeCompare(b.number, 'en', {numeric:true}));
  set.name = format.name || source.name;
  set.paper = source.paper;
  set.orientation = source.orientation;
  set.titleBlock = { ...set.titleBlock, ...source.titleBlock, ...format.titleBlock };
  const coverTarget = {number:'G-001', title:'Project summary and drawing index', viewports:[{id:'work-sheet-G-001-v1'}]};
  let directory = [];
  // G-002 belongs to the options. Keep the full clickable index in its own supplement.
  for (;;) {
    const index = indexPages([coverTarget,...core,...changes,...directory,...scope,...schedule,...detail], 'G-004');
    if (index.length === directory.length) { directory = index; break; }
    directory = index;
  }
  const rest = [...core,...changes,...directory,...scope,...schedule,...detail];
  const cover = approvedCover(property,job,template,rooms,warnings,rest);
  set.approvedLayout = { id:source.id, documentId:format.sourceDocumentId, pdfHash:format.sourcePdfHash,
    revision:format.sourceRevision, title:cover.viewports.find(v => v.title === 'Set title')?.text || set.name };
  // The cover supplies its own stable target for links in the complete index.
  for (const v of directory[0]?.viewports || []) {
    if (v.targetViewportId === coverTarget.viewports[0].id) v.targetViewportId = cover.viewports[0]?.id;
  }
  set.sheets = [cover,...rest];
  numberApprovedDetails(set,template);
  return true;
}

function compose(property, sourceSet, data) {
  const id = workingSetId(property), saved = sourceSet?.id === id ? sourceSet : null;
  const job = selectedJob(property, data);
  const cover = sheet('G-001', 'Current selection and estimate');
  const set = { id, name: 'Current selection drawings', paper: saved?.paper || 'tabloid', orientation: saved?.orientation || 'landscape',
    titleBlock: { client: saved?.titleBlock?.client || job?.root.proposal?.client || '',
      drawnBy: saved?.titleBlock?.drawnBy || data.settings.business?.name || '', notes: saved?.titleBlock?.notes || '' },
    issueNote: saved?.issueNote || '', revisions: saved?.revisions || [], sheets: [cover], issueWarnings: [],
    selectionLabel: 'No projects selected', selectionPriceLabel: '' };
  if (!job) {
    set.issueWarnings = ['Select at least one project or room in Estimate before issuing working drawings.'];
    text(cover, 'No projects selected', X, .88, RIGHT - X, .66, 22);
    text(cover, 'Choose the work to include in Estimate. Its rooms, price and drawings will appear here.', X, 1.83, 11.8, .8, 12);
    resizeSet(set, []);
    return set;
  }
  const warnings = requiredPrices(job, data.products || []);
  set.selectionLabel = job.groups.map(g => g.root.name).join(' + ');
  set.selectionPriceLabel = money(job.price.likely) + (warnings.length ? ' · priced subtotal' : '');
  set.issueWarnings = warnings.map(w => 'The priced subtotal excludes ' + w + '.');
  const scope = scopePages(job, warnings, property.programBrief), schedule = schedulePages(job);
  const content = proposalChangeContent(property, job);
  Object.assign(set, changeReferences(content));
  const changes = content.baseline ? changePages(content) : [];
  if (property.workingDrawingFormat?.version === 1) {
    if (useApprovedFormat(set,property,job,property.workingDrawingFormat,scope,schedule,changes,warnings)) return set;
    set.issueWarnings.push('The approved layout is missing. Restore its drawing set before issuing.');
  }
  const otherSheets = [...workingModelSheets(property, job), ...workingFabricationSheets(property, job)];
  const directory = coverContents(cover, property, job, warnings, selectedDocumentRooms(job), scope, schedule, otherSheets, changes);
  const contents = [cover, ...changes, ...scope, ...schedule, ...otherSheets];
  let index = [];
  // The index lists its continuation pages as well. Page numbering stays stable as the order grows.
  for (;;) {
    const updated = indexPages([cover, ...index, ...contents.slice(1)]);
    if (updated.length === index.length) { index = updated; break; }
    index = updated;
  }
  set.sheets = [cover, ...index, ...contents.slice(1)];
  resizeSet(set, directory);
  numberViewports(set);
  return set;
}

function inWorkspace(data, build) {
  // The shared estimate engine reads ws.data synchronously. During issue verification it must
  // read the explicitly supplied candidate workspace, including its product catalogue and rates.
  const previous = ws.data;
  try {
    ws.data = data;
    return build();
  } finally {
    ws.data = previous;
  }
}

export function workingDrawingSet(property, sourceSet = null, data = ws.data) {
  return inWorkspace(data, () => compose(property, sourceSet, data));
}

// An authored set keeps its own sheets and drawing geometry. Its client appendix is
// materialized for the current selection and frozen with the rest of the issue.
export function withProposalAppendix(property, set, data = ws.data) {
  return inWorkspace(data, () => {
    const content = proposalChangeContent(property, selectedJob(property, data));
    const authored = set.sheets.filter(page => !page.proposalAppendix);
    if (!content.snapshot && !content.baseline) return authored.length === set.sheets.length ? set :
      { ...set, ...changeReferences(content), sheets: authored };
    if (!content.snapshot) content.notes = ['This drawing issue has no selected estimate.'];
    if (!content.baseline) content.notes = [];
    const occupied = new Set(authored.map(page => String(page.number || '').trim().toUpperCase().split('.')[0]));
    const numbers = n => 'G-' + String(n).padStart(3, '0');
    let n = 3;
    while (occupied.has(numbers(n))) n++;
    const first = numbers(n);
    const ids = new Set(authored.flatMap(page => [page.id, ...page.viewports.map(v => v.id)]));
    let prefix = 'proposal-' + set.id + '-';
    while ([...ids].some(id => String(id).startsWith(prefix + first))) prefix += 'a-';
    const area = drawingArea(set);
    const pages = changePages(content, first, { prefix, left:area.x + .27, right:area.x + area.w - .27,
      top:area.y + .25, bottom:area.y + area.h - .34 });
    for (const page of pages) page.proposalAppendix = true;
    numberViewports({ sheets: pages });
    return { ...set, ...changeReferences(content), sheets: [...authored, ...pages] };
  });
}
