// DOCUMENTS > PROJECT DOCUMENTS: what a project prints, written from the job (job.js) so every figure is
// ESTIMATE's and every date SCHEDULE's.
//   TRIM PACKAGE  the book for the carpenter and the yard: summary, options, buy list, each room's
//                 walls with their boards, cut lists, installer bid form, price build-up, appendices
//                 (trim-package-doc.js)
//   SUMMARY and PROPOSAL share the client scope, project totals and payment schedule.
//   DETAILS retains the per-room project comparison, hours and schedule.
// Printed from the browser (PRINT, then Save as PDF for a PDF with real text).

import { ws, touch, onChange, activeProperty, propertyProjects, itemPriced, escapeHtml, fmtDate, isoToday } from './store.js';
import { jobOf, jobAmounts, trimForBook } from './job.js';
import { programSchedule, workday, wholeDays } from './program.js';
import { trimPackageHtml } from './trim-package-doc.js';
import { trimStyle } from './trims.js';
import { printSheet } from './print-sheet.js';
import { icon } from './icons.js';

const esc = escapeHtml;
const DOCS = [
  ['summary', 'Summary', 'Scope, totals and payment schedule'],
  ['proposal', 'Proposal', 'Client scope, price, terms and signature'],
  ['details', 'Details', 'Materials, hours and labor by room and project'],
  ['package', 'Trim package', 'Buy list, every wall with its boards, cut lists, the installer bid form and the price build-up'],
];
export const PROPOSAL_DEFAULTS = Object.freeze({
  deposit: 0.3, validDays: 30,
  included: 'Protection of floors and furniture in the rooms worked in, daily cleanup and removal of debris, caulking, filling and painting the new trim.',
  excluded: 'Wall repair or painting beyond the trim, moving furniture, and conditions hidden behind finished surfaces.',
});
let el = null, off = null, timer = null, docId = 'summary';

export function mount(root) {
  el = root;
  off = onChange(() => { clearTimeout(timer); timer = setTimeout(() => { if (el && !el.querySelector('.jd-side :focus')) render(); else paper(); }, 200); });
  render();
}
export function unmount() { clearTimeout(timer); if (off) off(); off = null; el = null; }

const termsOf = root => ({ ...PROPOSAL_DEFAULTS, ...(root.proposal || {}) });

export function selectedDocumentJobs(projects, start) {
  const groups = projects.filter(p => !p.parentId).flatMap(root => {
    const job = jobOf(root);
    const rooms = job.rooms.filter(r => r.project.selected);
    if (!root.selected && !job.tree.some(p => p.selected)) return [];
    const other = root.selected ? job.other : { items: [], ...jobAmounts([]) };
    return [{ ...job, rooms, other, ...jobAmounts([...rooms, other]) }];
  });
  if (!groups.length) return null;
  const { plans } = programSchedule(projects, start);
  const offset = plans.length ? Math.min(...plans.map(x => x.offset)) : 0;
  const begin = Math.floor(offset);
  const rows = [], sched = {};
  for (const plan of plans) {
    for (const row of plan.items) {
      const id = plan.p.id + '|' + row.id, times = plan.sched[row.id];
      rows.push({ ...row, id, name: (groups.length > 1 ? plan.p.name + ' · ' : '') + row.name });
      sched[id] = { es: plan.offset - begin + times.es, ef: plan.offset - begin + times.ef };
    }
  }
  const schedule = { rows, sched, days: wholeDays(Math.max(begin,...plans.map(p => p.finish)) - begin) };
  const commonTerm = (key, fallback) => {
    const value = groups[0].root.proposal?.[key];
    return value && groups.every(g => g.root.proposal?.[key] === value) ? value : fallback;
  };
  const root = groups.length === 1 ? groups[0].root : {
    name: 'Selected projects',
    proposal: { included: commonTerm('included', 'The work listed above.'), excluded: commonTerm('excluded', 'Work outside the scope listed above.') },
  };
  return { groups, root, settings: groups[0].settings, origin: workday(start, begin), schedule,
    ...jobAmounts(groups) };
}

function byRoom(selected) {
  const rooms = new Map();
  for (const [i, job] of selected.groups.entries()) {
    for (const r of [...job.rooms, { ...job.other, name: 'Project-wide work', general: true }]) {
      if (!r.items.length && !r.trim?.length) continue;
      const key = r.general ? 'general' : r.project.roomId ? 'room:' + r.project.roomId : 'name:' + r.name.trim().toLowerCase();
      if (!rooms.has(key)) rooms.set(key, { key, name: r.name, parts: selected.groups.map(() => []) });
      rooms.get(key).parts[i].push(r);
    }
  }
  return [...rooms.values()].sort((a,b) => Number(a.key === 'general') - Number(b.key === 'general'));
}
function currentSelection() {
  return selectedDocumentJobs(propertyProjects(), activeProperty()?.programStart || ws.data.settings.programStart || isoToday());
}
function docHtml(selection, prop, options) {
  if (docId === 'proposal') return proposalHtml(selection, prop);
  if (docId === 'summary') return summaryHtml(selection, prop);
  if (docId === 'details') return detailHtml(selection, prop, options);
  const books = selection.groups.flatMap(job => {
    const t = trimForBook(job.root, p => p.selected);
    return t ? [trimPackageHtml(t, { title: prop ? prop.name : job.root.name, propertyName: prop ? prop.name : '',
      date: isoToday(), design: job.root.name, status: 'For review: check lengths on site before ordering',
      business: ws.data.settings.business || null, pricesSeen: '' })] : [];
  });
  if (!books.length) return { html: '<p class="note">The selected projects have no drawn trim.</p>', css: '' };
  return { html: books.map(b => b.html).join('<div class="jd-book-break"></div>'),
    css: books[0].css + '@media print { .jd-book-break { break-before: page; } }' };
}

function selectionList(selected) {
  return selected.groups.map(job => {
    const rooms = job.tree.some(p => !p.selected) && job.rooms.length
      ? `<small>${job.rooms.map(r => esc(r.name)).join(', ')}</small>` : '';
    return `<li>${esc(job.root.name || 'Project')}${rooms}</li>`;
  }).join('');
}
function render() {
  if (!el) return;
  const selected = currentSelection();
  if (!selected) {
    el.innerHTML = '<div class="empty-state"><b>No projects selected</b><p>Choose the projects to include in Estimate or Schedule.</p><a href="#/estimate?program">Open Estimate</a></div>';
    return;
  }
  const root = selected.groups.length === 1 ? selected.root : null;
  const B = ws.data.settings.business || {}, T = termsOf(selected.root);
  const f = (scope, key, label, value, type = 'text') => `<label class="jd-f"><span>${esc(label)}</span>${type === 'textarea' ? `<textarea rows="3" data-${scope}="${key}">${esc(value || '')}</textarea>` : `<input type="${type}" data-${scope}="${key}" value="${esc(value ?? '')}">`}</label>`;
  el.innerHTML = `<div class="jd">
    <nav class="jd-list" aria-label="Project documents">
      <div class="jd-selection"><div class="gl">Current selection</div>
        <ul>${selectionList(selected)}</ul></div>
      ${DOCS.map(([id, title, what]) => `<button type="button" class="jd-doc ${id === docId ? 'here' : ''}" data-doc="${id}"><b>${esc(title)}</b><span>${esc(what)}</span></button>`).join('')}
      <a class="jd-doc" href="#/estimate?program"><b>Open Estimate</b><span>Change project selection</span></a>
    </nav>
    <main class="jd-stage"><div class="jd-bar"><b>${esc(DOCS.find(d => d[0] === docId)[1])}</b><span class="sp"></span><button class="btn primary small" data-print>${icon('print')}PRINT OR SAVE PDF</button></div><div class="jd-paper" id="jd-paper"></div></main>
    <aside class="jd-side" aria-label="What the documents say">
      <div class="gl">Your business</div>${f('biz', 'name', 'Name', B.name)}${f('biz', 'address', 'Address', B.address)}${f('biz', 'phone', 'Phone', B.phone)}${f('biz', 'email', 'Email', B.email, 'email')}${f('biz', 'license', 'License number', B.license)}
      ${root ? `<div class="gl">The proposal</div>${f('prop', 'client', 'Client', T.client)}${f('prop', 'deposit', 'Deposit %', Math.round(T.deposit * 100), 'number')}${f('prop', 'validDays', 'Good for, days', T.validDays, 'number')}
      ${f('prop', 'included', 'Included', T.included, 'textarea')}${f('prop', 'excluded', 'Not included', T.excluded, 'textarea')}` : ''}
    </aside></div>`;
  paper();
  el.querySelectorAll('[data-doc]').forEach(b => b.onclick = () => { docId = b.dataset.doc; render(); });
  el.querySelector('[data-print]').onclick = () => { const chosen = currentSelection(); if (!chosen) return render(); const d = docHtml(chosen, activeProperty(), { print: true }); printSheet(`<style>${d.css || ''}</style>${d.html}`); };
  el.querySelectorAll('[data-biz]').forEach(i => i.onchange = () => { ws.data.settings.business = { ...(ws.data.settings.business || {}), [i.dataset.biz]: i.value.trim() }; touch(); paper(); });
  el.querySelectorAll('[data-prop]').forEach(i => i.onchange = () => {
    const k = i.dataset.prop; let v = i.value;
    if (k === 'deposit') v = Math.min(100, Math.max(0, Number(v) || 0)) / 100;
    if (k === 'validDays') v = Math.max(1, Math.round(Number(v) || 30));
    const next = { ...(root.proposal || {}) };
    if (v === '' || v === PROPOSAL_DEFAULTS[k]) delete next[k]; else next[k] = v;
    if (Object.keys(next).length) root.proposal = next; else delete root.proposal;
    touch(); paper();
  });
}
function paper() {
  const box = el && el.querySelector('#jd-paper'), selected = currentSelection();
  if (!box) return;
  if (!selected) { render(); return; }
  el.querySelector('.jd-selection ul').innerHTML = selectionList(selected);
  try { const d = docHtml(selected, activeProperty()); box.innerHTML = `<style>${(d.css || '').replace(/@page[^{]*\{[^}]*(\{[^}]*\}[^}]*)*\}/g, '')}</style>${d.html}`; }
  catch (e) { console.error(e); box.innerHTML = `<p class="note" role="alert">This document could not be written (${esc(e.message)}).</p>`; }
}

// ---------- the proposal ----------
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
function workWords(job, room, includeUnpriced = false) {
  const description = room.project?.parentId && room.project.proposal?.description?.trim();
  if (description) return [description];
  const lines = [], t = job.trim && !job.trim.error ? job.trim : null;
  if (t && room.trim?.length) {
    const kinds = new Map();
    for (const s of t.sections.filter(x => x.projectId === room.project.id || (room.project === job.root && room.trim.some(r => r.name === (x.roomName || ''))))) {
      const st = trimStyle(s), c = t.catalog[s.product] || {};
      const k = (st ? st.label : 'Trim') + (c.short ? ', ' + c.short : '');
      kinds.set(k, (kinds.get(k) || 0) + 1);
    }
    if (!kinds.size) lines.push('Trim as drawn');
    for (const [k] of kinds) lines.push(k);
  }
  for (const it of room.items) if (includeUnpriced || itemPriced(it)) lines.push(it.name || 'Item');
  return lines;
}
function clientScope(job) {
  const groups = job.groups || [job];
  const areas = byRoom({ groups });
  const locations = new Map();
  for (const area of areas) {
    area.parts.forEach((parts, index) => {
      for (const room of parts) {
        const authored = room.project?.proposal?.scopeStatements;
        const words = Array.isArray(authored) && authored.length ? authored : workWords(groups[index], room, !!job.groups);
        for (const word of words) {
          const line = String(word).trim();
          if (!line) continue;
          if (!locations.has(line)) locations.set(line, new Set());
          locations.get(line).add(area.key);
        }
      }
    });
  }
  const paragraphs = new Map();
  for (const [line, keys] of locations) {
    const key = JSON.stringify([...keys]);
    if (!paragraphs.has(key)) paragraphs.set(key, { names: areas.filter(a => keys.has(a.key)).map(a => a.name), lines: [] });
    paragraphs.get(key).lines.push(/[.!?]$/.test(line) ? line : line + '.');
  }
  const list = new Intl.ListFormat('en-US', { type: 'conjunction' });
  return [...paragraphs.values()].map(p => `<section class="pp-area"><h3>${esc(list.format(p.names))}</h3><p>${esc(p.lines.join(' '))}</p></section>`).join('');
}

function clientDocument(job, prop, proposal) {
  const root = job.root, terms = termsOf(root), business = ws.data.settings.business || {};
  const start = job.origin || root.startDate || ws.data.settings.programStart || '';
  const days = job.schedule.days;
  const total = Math.round(job.price.likely * 100) / 100;
  const deposit = Math.round(total * terms.deposit * 100) / 100;
  const line = (label, value, cls = '') => `<tr class="${cls}"><td>${esc(label)}</td><td class="r">${cents(value)}</td></tr>`;
  const charges = [['Other work',job.itemCost.likely], ['Contingency',job.contingency.likely], ['Overhead and profit',job.markup.likely]];
  const title = proposal ? 'Proposal' : 'Estimate summary';
  const name = job.groups?.length > 1 ? prop?.name : root.name;
  const html = `<div class="pp"><section class="pp-page">
    <header class="pp-head"><div><b>${esc(business.name || '')}</b>${[business.address,business.phone,business.email,business.license && 'License ' + business.license].filter(Boolean).map(x => '<span>' + esc(x) + '</span>').join('')}</div><div class="pp-r"><span class="pp-kind">${title}</span><b>${esc(name || 'Project')}</b>${name !== prop?.name ? '<span>' + esc(prop?.name || '') + '</span>' : ''}<span>${esc(fmtDate(isoToday()))}</span></div></header>
    ${terms.client ? '<p>Prepared for ' + esc(terms.client) + '</p>' : ''}
    ${days ? `<p>${plural(days, 'working day')}${start ? ', ' + esc(fmtDate(workday(start,0))) + ' through ' + esc(fmtDate(workday(start,days-1))) : ''}.</p>` : ''}
    <h2>Scope of work</h2>${terms.included && terms.included !== 'The work listed above.' ? '<p>' + esc(terms.included) + '</p>' : ''}
    ${clientScope(job) || '<p>No work listed.</p>'}
    <h2>Exclusions</h2><p>${esc(terms.excluded)}</p>
    <h2>Project price</h2><table class="pp-t"><tbody>
    ${line('Materials before supplies', job.materials - job.consumables)}
    ${line('Materials and supplies combined', job.materials)}
    ${line('Labor before discount', job.labor.likely)}
    ${job.discount.likely ? line('Labor discount', Math.round(-job.discount.likely * 100) / 100) : ''}
    ${charges.filter(([,v]) => v).map(([label,v]) => line(label,v)).join('')}
    ${line(job.tax ? 'Project total (includes ' + cents(job.tax) + ' tax)' : 'Project total',total,'tot')}
    </tbody></table>
    <h2>Payment schedule</h2><table class="pp-t"><tbody>${line('On signing (' + pctOf(terms.deposit) + ')',deposit)}${line('On completion',total - deposit)}</tbody></table>
    ${proposal ? `<p class="pp-sm">We will check lengths on site before ordering. We will agree with you in writing on the scope and price of any change before starting that work. This proposal is valid for ${plural(terms.validDays,'day')}.</p><div class="pp-sign"><div><span></span>Client signature</div><div><span></span>Date</div><div><span></span>${esc(business.name || 'Contractor')}</div><div><span></span>Date</div></div>` : ''}
  </section></div>`;
  return { html, css: '' };
}

export function proposalHtml(job, prop) { return clientDocument(job, prop, true); }
export function summaryHtml(job, prop) { return clientDocument(job, prop, false); }
// ---------- the summary ----------
// The estimate in its simplest form: the figures are ESTIMATE's, to the cent, so the page and the
// paper agree. Hours are a tenth of an hour each room, and labor is those hours times the rate.
const displayHours = n => n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const cents = v => (v < -0.005 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pctOf = v => +(v * 100).toFixed(3) + '%';
export function detailHtml(job, prop, { print = false } = {}) {
  const root = job.root, s = job.settings, B = ws.data.settings.business || {};
  const standalone = !job.groups;
  const groups = job.groups || [job];
  const rooms = byRoom({ groups });
  const items = job.itemCost.likely;
  const groupColumns = print ? 2 : 3;
  const cells = part => {
    const money = n => part ? cents(n) : '—';
    return `<td class="r sm-col-start">${money(part?.materials)}</td>`
      + (print ? '' : `<td class="r">${part ? displayHours(part.hours.likely) : '—'}</td>`)
      + `<td class="r">${money(part?.labor.likely)}</td>`;
  };
  const hoursTitle = i => i === 0 ? 'Hours' : 'Additional hours';
  const comparison = [];
  for (let first = 0; first < groups.length; first += 3) {
    const slice = groups.slice(first, first + 3);
    const withTotal = groups.length > 1 && first + slice.length === groups.length;
    const subtotal = rooms.map(r => {
      const parts = r.parts.slice(first, first + 3);
      if (!withTotal && !parts.some(p => p.length)) return '';
      return `<tr><th scope="row">${esc(r.name)}</th>${parts.map(p => cells(p.length ? jobAmounts(p) : null)).join('')}${withTotal ? `<td class="r sm-room-total">${cents(jobAmounts(r.parts.flat()).price.likely)}</td>` : ''}</tr>`;
    }).join('');
    comparison.push(`<table class="sm-t sm-comparison">
      <colgroup class="sm-room-name"><col></colgroup>${slice.map(() => `<colgroup span="${groupColumns}"></colgroup>`).join('')}
      ${withTotal ? '<colgroup class="sm-total-column"><col></colgroup>' : ''}
      <thead>
      ${groups.length > 1 ? `<tr><th rowspan="2" scope="col">Room</th>${slice.map(g => `<th class="sm-group sm-col-start" scope="colgroup" colspan="${groupColumns}">${esc(g.root.name)}</th>`).join('')}${withTotal ? '<th class="r sm-room-total" rowspan="2" scope="col">Room total</th>' : ''}</tr>` : ''}
      <tr>${groups.length === 1 ? '<th scope="col">Room</th>' : ''}${slice.map((_, i) =>
        `<th class="r sm-col-start" scope="col">Materials</th>${print ? '' : `<th class="r" scope="col">${hoursTitle(first + i)}</th>`}<th class="r" scope="col">Labor</th>`).join('')}</tr>
      </thead><tbody>${subtotal}</tbody>
      <tfoot><tr><th scope="row">Project subtotal</th>${slice.map(cells).join('')}${withTotal ? `<td class="r sm-room-total">${cents(job.price.likely)}</td>` : ''}</tr></tfoot></table>`);
  }
  const line = (label, v, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="r">${cents(v)}</td></tr>`;
  const date = new Date(isoToday() + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const html = `<div class="sm${print ? ' sm-print' : ''}"><section class="sm-page">
    ${B.name ? `<div class="sm-biz">${esc(B.name)}</div>` : ''}<div class="sm-k">${esc(prop ? prop.name || '' : '')}</div><h1>${esc(print && groups.length > 1 ? 'Combined estimate' : root.name || 'Estimate')}</h1><div class="sm-sub">${print ? '' : 'Estimate · '}${esc(date)}</div>
    ${comparison.join('')}
    ${groups.length > 1 ? `<p class="sm-note sm-hours-note">${print ? '' : 'Additional hours are the estimated labor for each project shown beside the first. '}Labor is shown before discount. Room totals include discount and tax.</p>` : ''}
    <h2>Summary</h2>
    <table class="sm-t sm-sum"><tbody>
      ${line('Materials', job.materials)}${print ? '' : `<tr><td>Labor hours</td><td class="r">${displayHours(job.hours.likely)}</td></tr>`}${line('Labor before discount', job.labor.likely)}
      ${job.itemCost.likely ? line('Other work', job.itemCost.likely) : ''}
      ${job.contingency.likely ? line(standalone || groups.every(g => g.settings.contingency === s.contingency) ? `Contingency (${pctOf(s.contingency)})` : 'Contingency', job.contingency.likely) : ''}
      ${job.markup.likely ? line(standalone || groups.every(g => g.settings.markup === s.markup) ? `Overhead and profit (${pctOf(s.markup)})` : 'Overhead and profit', job.markup.likely) : ''}
      ${job.discount.likely ? line(standalone || groups.every(g => g.settings.discount === s.discount) ? `Discount (${pctOf(s.discount)} off labor)` : 'Discount', -job.discount.likely) : ''}
      ${line(groups.every(g => g.settings.taxRate === s.taxRate) ? `Tax (${pctOf(s.taxRate)} on materials)` : 'Tax on materials', job.tax)}
      ${line('Total', job.price.likely, 'tot')}</tbody></table>
    ${scheduleHtml(job)}
    <p class="sm-note">${print ? 'Labor uses each project’s rate.' : "Labor uses each project's hours and rate."}${groups.every(g => g.settings.laborRate === s.laborRate) ? ' The rate is ' + cents(s.laborRate).replace(/\.00$/, '') + ' per hour.' : ''}${items ? ' Other work carries an installed price.' : ''}</p>
  </section></div>`;
  const css = `@page { size: letter ${groups.length > 2 ? 'landscape' : 'portrait'}; margin: 0.6in 0.55in; }
.sm { font: 11pt/1.45 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #1a1a1a; background: #fff; }
.sm-page { max-width: ${groups.length > 2 ? '9.8in' : '7.4in'}; margin: 0 auto; padding: 0.4in 0; }
.sm-biz { font-weight: 600; margin-bottom: 14px; } .sm-k { font-size: 9pt; letter-spacing: .12em; text-transform: uppercase; color: #8a5a1c; }
.sm h1 { font-size: 18pt; margin: 4px 0 2px; color: #1a1a1a; } .sm-sub { color: #555; margin-bottom: 26px; }
.sm-t { width: 100%; border-collapse: collapse; } .sm-t th, .sm-t td { padding: 7px 8px; border-bottom: 1px solid #ddd; text-align: left; color: #1a1a1a; }
.sm-t th { font-size: 8.2pt; text-transform: uppercase; letter-spacing: .06em; color: #555; border-bottom: 1.5px solid #1a1a1a; }
.sm-t tr { break-inside: avoid; } .sm-t .r { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; } .sm-t th.r { white-space: normal; } .sm-t tfoot td { font-weight: 600; border-top: 1.5px solid #1a1a1a; border-bottom: 0; }
.sm-comparison { margin-bottom: 12px; } .sm-comparison th[scope=row] { font-family: inherit; color: #222; text-transform: none; letter-spacing: 0; font-size: 10pt; font-weight: 500; border-bottom: 1px solid #ddd; } .sm-comparison .sm-group { text-align: center; } .sm-comparison :is(.sm-col-start, .sm-room-total) { border-left: 1px solid #ddd; } .sm-note.sm-hours-note { margin-top: 5px; }
.sm-print .sm-room-name { width: 28%; }
.sm-print .sm-total-column { width: 16%; }
.sm-print .sm-comparison thead th { background: #f3f2ee; border-bottom: 1px solid #aeaca6; }
.sm-print .sm-comparison thead th.sm-group { padding-block: 9px; background: #eae8e1; color: #252722; font-size: 10pt; text-transform: none; letter-spacing: 0; }
.sm-print .sm-comparison :is(.sm-col-start, .sm-room-total) { border-left-color: #b7b5ae; }
.sm-print .sm-comparison .sm-room-total { background: #f5f5f2; font-weight: 600; }
.sm-print .sm-comparison tfoot > tr > * { background: #f3f2ee; font-weight: 700; border-top: 1px solid #aeaca6; border-bottom: 0; }
.sm-print .sm-comparison thead, .sm-print .sm-comparison tfoot, .sm-print .sm-room-total { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.sm h2 { font-size: 12pt; margin: 34px 0 8px; color: #1a1a1a; } .sm-sum { width: 55%; margin-left: auto; } .sm-sum td { border-bottom: 1px solid #eee; }
.sm-sum tr.tot td { font-weight: 700; font-size: 12.5pt; border-top: 1.5px solid #1a1a1a; border-bottom: 0; }
.sm-note { color: #666; font-size: 9pt; margin-top: 28px; }
@media print { .sm-page { padding: 0; } .sm-t th, .sm-t td { padding: 5px 6px; } .sm h2 { margin: 22px 0 6px; } .sm-sub { margin-bottom: 16px; } .sm-sched { margin-top: 22px; } .sm-note { margin-top: 16px; } }
.sm-sched { margin-top: 34px; } .sm-sched .sm-when { color: #555; margin: -2px 0 10px; }
.sm-g { display: grid; grid-template-columns: 1.9in 0.45in minmax(0, 1fr); align-items: center; font-size: 9.5pt; }
.sm-g > div { padding: 5px 0; border-bottom: 1px solid #eee; } .sm-g .sm-gh { border-bottom: 1.5px solid #1a1a1a; font-size: 8pt; text-transform: uppercase; letter-spacing: .06em; color: #555; }
.sm-g .r { text-align: right; padding-right: 10px; font-variant-numeric: tabular-nums; }
.sm-track { position: relative; height: 16px; padding: 0 !important; margin: 5px 0; }
.sm-axis { position: relative; height: 26px; }
.sm-axis span { position: absolute; top: 0; font-size: 7.5pt; line-height: 1.15; color: #555; padding-left: 3px; border-left: 1px solid #ccc; height: 100%; white-space: nowrap; }
.sm-axis span.wk { border-left-color: #1a1a1a; color: #1a1a1a; font-weight: 600; }
.sm-col { position: absolute; top: -5px; bottom: -5px; border-left: 1px solid #eee; } .sm-col.wk { border-left-color: #bbb; }
.sm-bar { position: absolute; top: 0; height: 100%; background: #c98a2e; border-radius: 3px; color: #fff; font-size: 7.5pt; font-weight: 600; line-height: 16px; padding-left: 4px; overflow: hidden; white-space: nowrap; box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sm-bar.item { background: #4a6478; }`;
  return { html, css };
}

// The schedule at a glance, for the summary: each line of the job (a room's trim, a scope item with
// days) across its working days, Monday to Friday, from the project's start date, as SCHEDULE has it.
function scheduleHtml(job) {
  const sched = job.schedule, rows = sched.rows.filter(r => sched.sched[r.id]);
  if (!rows.length || !sched.days) return '';
  const root = job.root, origin = job.origin || root.startDate || ws.data.settings.programStart || isoToday();
  const cols = Math.max(sched.days, 1), pctOf = n => (n / cols * 100).toFixed(3) + '%';
  const day = n => new Date(workday(origin, n) + 'T12:00:00');
  const short = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const every = cols <= 10;   // a label on every day while they fit, else on Mondays
  let axis = '', grid = '';
  for (let n = 0; n < cols; n++) {
    const d = day(n), mon = d.getDay() === 1 || n === 0;
    if (every || mon) axis += `<span class="${mon ? 'wk' : ''}" style="left:${pctOf(n)}">${esc(short(d))}<br>${esc(d.toLocaleDateString('en-US', { weekday: 'short' }))}</span>`;
    grid += `<span class="sm-col ${mon ? 'wk' : ''}" style="left:${pctOf(n)}"></span>`;
  }
  const line = r => {
    const s = sched.sched[r.id], label = r.kind === 'trim' ? r.name : (r.room ? r.room.name + ': ' : '') + r.name;
    return `<div>${esc(label)}</div><div class="r">${+r.durationDays.toFixed(2)}</div><div class="sm-track">${grid}<span class="sm-bar ${r.kind === 'trim' ? '' : 'item'}" style="left:${pctOf(s.es)};width:${pctOf(s.ef - s.es)}">${s.ef - s.es >= 1 ? esc(short(day(Math.floor(s.es + 1e-9)))) : ''}</span></div>`;
  };
  const fmtLong = d => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  return `<section class="sm-sched"><h2>Schedule</h2><p class="sm-when">${esc(fmtLong(day(0)))} to ${esc(fmtLong(day(cols - 1)))} · ${plural(cols, 'working day')}, Monday to Friday</p>
    <div class="sm-g"><div class="sm-gh">Work</div><div class="sm-gh r">Days</div><div class="sm-gh sm-axis">${axis}</div>${rows.map(line).join('')}</div></section>`;
}
