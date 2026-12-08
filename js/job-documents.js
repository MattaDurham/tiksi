// DOCUMENTS > PROJECT DOCUMENTS: what a project prints, written from the job (job.js) so every figure is
// ESTIMATE's and every date SCHEDULE's.
//   TRIM PACKAGE  the book for the carpenter and the yard: summary, options, buy list, each room's
//                 walls with their boards, cut lists, installer bid form, price build-up, appendices
//                 (trim-package-doc.js)
//   SUMMARY       one page for the client: each room's materials, hours and labor, then the
//                 materials, labor, discount, tax and total
//   PROPOSAL      one page for the client: the work room by room, the price, the dates, payments,
//                 what is and is not included, and a place to sign
// Printed from the browser (PRINT, then Save as PDF for a PDF with real text).

import { ws, touch, onChange, activeProperty, propertyProjects, itemPriced, escapeHtml, fmtMoney, fmtDate, isoToday } from './store.js';
import { jobAmounts, trimForBook } from './job.js';
import { selectedDocumentJobs, selectedDocumentRooms } from './document-selection.js';
export { selectedDocumentJobs, selectedDocumentRooms };
import { workday } from './program.js';
import { trimPackageHtml } from './trim-package-doc.js';
import { trimStyle } from './trims.js';
import { shoppingDocument, shoppingRows } from './shopping-document.js';
import { stockCutDocument } from './stock-cut-document.js';
import { proposalChangeContent, proposalChangeDocument } from './proposal-change-document.js';
import { issuedReview, writtenComparison, mountReviewPanel } from './proposal-review.js';
import { resolveProposalBaseline } from './proposal-changes.js';
import { safeUrl } from './material-identity.js';
import { scopeTakeoffDocument, missingProductNotice } from './scope-takeoff-document.js';
import { printSheet } from './print-sheet.js';
import { icon } from './icons.js';

const esc = escapeHtml;
const DOCS = [
  ['summary', 'Summary', 'Materials, hours and labor by room and project'],
  ['changes', 'Change log', 'Compare the previous proposal with the current selection'],
  ['shopping', 'Shopping list', 'Whole boards, sheets and supply packages to purchase'],
  ['cuts', 'Cut list', 'Cut marks, dimensions and offcuts for each stock board or sheet'],
  ['package', 'Trim package', 'Buy list, every wall with its boards, cut lists, the installer bid form and the price build-up'],
  ['proposal', 'Proposal', 'Combined scope, price, dates and signature'],
];
export const PROPOSAL_DEFAULTS = Object.freeze({
  deposit: 0.3, validDays: 30,
  included: 'Protection of floors and furniture in the rooms worked in, daily cleanup and removal of debris, caulking, filling and painting the new trim.',
  excluded: 'Wall repair or painting beyond the trim, moving furniture, and conditions hidden behind finished surfaces.',
});
let el = null, off = null, timer = null, docId = 'summary';
const reviewState = {};

export function mount(root) {
  el = root;
  const wanted = new URLSearchParams(location.hash.split('?')[1]).get('doc');
  if (DOCS.some(([id]) => id === wanted)) docId = wanted;
  off = onChange(() => { clearTimeout(timer); timer = setTimeout(() => { if (el && (docId === 'changes' || !el.querySelector('.jd-side :focus'))) render(); else paper(); }, 200); });
  render();
}
export function unmount() { clearTimeout(timer); if (off) off(); off = null; el = null; }

const termsOf = root => ({ ...PROPOSAL_DEFAULTS, ...(root.proposal || {}) });

function currentSelection() {
  return selectedDocumentJobs(propertyProjects(), activeProperty()?.programStart || ws.data.settings.programStart || isoToday());
}
function docHtml(selection, prop, options) {
  if (docId === 'changes') {
    const content = proposalChangeContent(prop, selection), review = issuedReview(prop);
    const written = writtenComparison(review, prop, content, !!options?.print);
    return { ...proposalChangeDocument(content, { ...options, interactive: !options?.print, written }), content, review };
  }
  if (docId === 'proposal') {
    const proposal = proposalHtml(selection, prop);
    if (!prop) return proposal;
    const changeLog = proposalChangeContent(prop, selection);
    if (!changeLog.baseline || changeLog.snapshot.incomplete) return proposal;
    const appendix = proposalChangeDocument(changeLog, { print: options?.print, appendix: true });
    return { html: proposal.html + appendix.html, css: [proposal.css, appendix.css].join('\n') };
  }
  if (docId === 'summary') return summaryHtml(selection, prop, options);
  const notice = missingProductNotice(selection.groups, ws.data.products || []);
  if (docId === 'shopping') {
    return shoppingDocument(shoppingRows(selection.groups, job => trimForBook(job.root, p => p.selected)), notice);
  }
  if (docId === 'cuts') {
    const query = new URLSearchParams(location.hash.split('?')[1]);
    return stockCutDocument(selection.groups, ws.data.products || [], { projectId: query.get('project'), supplyId: query.get('supply') });
  }
  const books = selection.groups.flatMap(job => {
    const t = trimForBook(job.root, p => p.selected);
    const book = t ? trimPackageHtml(t, { title: prop ? prop.name : job.root.name, propertyName: prop ? prop.name : '',
      date: isoToday(), design: job.root.name, status: 'For review: check lengths on site before ordering',
      business: ws.data.settings.business || null, pricesSeen: '' }) : null;
    return [book, scopeTakeoffDocument(job, ws.data.products || [])].filter(Boolean);
  });
  if (!books.length) return { html: '<p class="note">The selected projects have no drawn trim.</p>', css: '' };
  return { html: notice + books.map(b => b.html).join('<div class="jd-book-break"></div>'),
    css: [...new Set(books.map(b => b.css))].join('\n') + '@media print { .jd-book-break { break-before: page; } }' };
}

function selectionList(selected) {
  if (!selected) return '<li>No projects selected</li>';
  return selected.groups.map(job => {
    const rooms = job.tree.some(p => !p.selected) && job.rooms.length
      ? `<small>${job.rooms.map(r => esc(r.name)).join(', ')}</small>` : '';
    return `<li>${esc(job.root.name || 'Project')}${rooms}</li>`;
  }).join('');
}

function comparisonSource(property) {
  const basis = property && resolveProposalBaseline(property);
  if (!basis) return '<div class="gl">Comparison source</div><p class="jd-f">The first saved proposal will appear here.</p>';
  const pdf = property.photos?.some(file => file.id === basis.documentId && file.mime === 'application/pdf');
  const source = safeUrl(basis.sourceUrl);
  const when = basis.date && /^\d{4}-\d\d-\d\d/.test(basis.date) ? fmtDate(basis.date.slice(0, 10)) : '';
  return `<div class="gl">${basis.kind === 'sent' ? 'Last proposal sent' : 'Previous saved issue'}</div>
    <b>${esc(basis.label)}</b>${when ? '<span class="jd-f">' + esc(when) + '</span>' : ''}
    ${pdf ? '<a class="jd-doc" href="#/documents?file=' + encodeURIComponent(basis.documentId) + '"><b>Open earlier PDF</b></a>' : ''}
    ${source ? '<a class="jd-doc" href="' + esc(source) + '" target="_blank" rel="noopener noreferrer"><b>Open source record</b></a>' : ''}`;
}

function render() {
  if (!el) return;
  const previous = docId === 'changes' && el.querySelector('.jd-comparison');
  const keepPlace = previous && previous.dataset.reviewProperty === activeProperty()?.id;
  const scroll = keepPlace && [previous.querySelector('.jd-paper').scrollTop, previous.querySelector('.jd-side').scrollTop];
  const search = keepPlace && document.activeElement?.matches('[data-review-search]') ? document.activeElement.selectionStart : null;
  const folded = keepPlace && new Map([...previous.querySelectorAll('.pc-document details, .pr-detail details')].map(d => [d.querySelector('summary')?.textContent, d.open]));
  const selected = currentSelection();
  if (!selected && docId !== 'changes') {
    el.innerHTML = '<div class="empty-state"><b>No projects selected</b><p>Choose the projects to include in Estimate or Schedule.</p><a href="#/estimate?program">Open Estimate</a><a href="#/documents?job&amp;doc=changes">Open change log</a></div>';
    return;
  }
  const root = selected?.groups.length === 1 ? selected.root : null;
  const B = ws.data.settings.business || {}, T = root ? termsOf(root) : PROPOSAL_DEFAULTS;
  const f = (scope, key, label, value, type = 'text') => `<label class="jd-f"><span>${esc(label)}</span>${type === 'textarea' ? `<textarea rows="3" data-${scope}="${key}">${esc(value || '')}</textarea>` : `<input type="${type}" data-${scope}="${key}" value="${esc(value ?? '')}">`}</label>`;
  el.innerHTML = `<div class="jd${docId === 'changes' ? ' jd-comparison' : ''}" data-review-property="${esc(activeProperty()?.id || '')}">
    <nav class="jd-list" aria-label="Project documents">
      <div class="jd-selection"><div class="gl">Current selection</div>
        <ul>${selectionList(selected)}</ul></div>
      ${DOCS.map(([id, title, what]) => `<button type="button" class="jd-doc ${id === docId ? 'here' : ''}" data-doc="${id}"><b>${esc(title)}</b><span>${esc(what)}</span></button>`).join('')}
      <a class="jd-doc" href="#/estimate?program"><b>Open Estimate</b><span>Change project selection</span></a>
    </nav>
    <main class="jd-stage"><div class="jd-bar"><b>${esc(DOCS.find(d => d[0] === docId)[1])}</b><span class="sp"></span>${docId === 'changes' ? '<button type="button" class="btn small pr-mobile" data-review-show>Explore comparison</button>' : ''}<button class="btn primary small" data-print>${icon('print')}PRINT OR SAVE PDF</button></div><div class="jd-paper" id="jd-paper"></div></main>
    <aside class="jd-side" ${docId === 'changes' ? 'data-review-side' : ''} aria-label="${docId === 'changes' ? 'Explore comparison' : 'Document details'}">
      ${docId === 'changes' ? '<button type="button" class="btn small pr-mobile" data-review-hide>Return to change log</button><div data-review-host></div><div class="pr-basis">'+comparisonSource(activeProperty())+'</div>' : `
      <div class="gl">Your business</div>${f('biz', 'name', 'Name', B.name)}${f('biz', 'address', 'Address', B.address)}${f('biz', 'phone', 'Phone', B.phone)}${f('biz', 'email', 'Email', B.email, 'email')}${f('biz', 'license', 'License number', B.license)}
      ${root ? `<div class="gl">The proposal</div>${f('prop', 'client', 'Client', T.client)}${f('prop', 'deposit', 'Deposit %', Math.round(T.deposit * 100), 'number')}${f('prop', 'validDays', 'Good for, days', T.validDays, 'number')}
      ${f('prop', 'included', 'Included', T.included, 'textarea')}${f('prop', 'excluded', 'Not included', T.excluded, 'textarea')}` : ''}`}
    </aside></div>`;
  paper();
  if (keepPlace) {
    el.querySelectorAll('.pc-document details, .pr-detail details').forEach(d => {
      const key = d.querySelector('summary')?.textContent;
      if (folded.has(key)) d.open = folded.get(key);
    });
    if (search !== null) {
      const input = el.querySelector('[data-review-search]');
      input?.focus({preventScroll:true});
      input?.setSelectionRange(search,search);
    }
    el.querySelector('.jd-paper').scrollTop = scroll[0];
    el.querySelector('.jd-side').scrollTop = scroll[1];
  }
  el.querySelectorAll('[data-doc]').forEach(b => b.onclick = () => { docId = b.dataset.doc; history.replaceState(null, '', '#/documents?job&doc=' + docId); render(); });
  el.querySelector('[data-print]').onclick = () => { const chosen = currentSelection(); if (!chosen && docId !== 'changes') return render(); const d = docHtml(chosen, activeProperty(), { print: true }); printSheet(`<style>${d.css || ''}</style>${d.html}`); };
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
  if (!selected && docId !== 'changes') { render(); return; }
  el.querySelector('.jd-selection ul').innerHTML = selectionList(selected);
  try {
    const property = activeProperty(), d = docHtml(selected, property);
    box.innerHTML = `<style>${(d.css || '').replace(/@page[^{]*\{[^}]*(\{[^}]*\}[^}]*)*\}/g, '')}</style>${d.html}`;
    if (d.content && property) mountReviewPanel(el.querySelector('.jd'), property, d.content, d.review, reviewState);
  }
  catch (e) { console.error(e); box.innerHTML = `<p class="note" role="alert">This document could not be written (${esc(e.message)}).</p>`; }
}

// ---------- the proposal ----------
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
function workWords(job, room, includeUnpriced = false) {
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
export function proposalHtml(job, prop) {
  const notice = missingProductNotice(job.groups || [job], ws.data.products || []);
  if (notice) return { html: notice + '<p>A fixed-price proposal requires a price for each required product.</p>', css: '' };
  const root = job.root, T = termsOf(root), B = ws.data.settings.business || {};
  const start = job.origin || root.startDate || ws.data.settings.programStart || '';
  const days = job.schedule.days, price = Math.round(job.price.likely * 100) / 100;
  const rooms = (job.rooms || []).filter(r => Math.round(r.price.likely) > 0);
  const work = job.groups ? selectedDocumentRooms(job).map(r => {
    const parts = r.parts.flat();
    const scope = r.parts.map((parts,i) => parts.length
      ? `<p>${job.groups.length > 1 ? '<b>' + esc(job.groups[i].root.name) + '</b> · ' : ''}${esc(parts.flatMap(p => workWords(job.groups[i],p,true)).join(', '))}</p>` : '').join('');
    return `<tr><td><b>${esc(r.name)}</b><div class="pp-sm">${scope}</div></td><td class="r">${cents(jobAmounts(parts).price.likely)}</td></tr>`;
  }).join('') : rooms.map(r => `<tr><td><b>${esc(r.name)}</b><div class="pp-sm">${esc(workWords(job, r).join('; '))}</div></td><td class="r">${fmtMoney(Math.round(r.price.likely))}</td></tr>`).join('')
    + (Math.round(job.other.price.likely) > 0 ? `<tr><td><b>General</b><div class="pp-sm">${esc(job.other.items.filter(i => (i.likely || i.high || 0) > 0).map(i => i.name).join('; '))}</div></td><td class="r">${fmtMoney(Math.round(job.other.price.likely))}</td></tr>` : '');
  const deposit = Math.round(price * T.deposit * 100) / 100;
  const amount = job.groups ? cents : fmtMoney;
  const html = `<div class="pp"><section class="pp-page">
    <header class="pp-head"><div><b>${esc(B.name || '')}</b>${[B.address, B.phone, B.email, B.license ? 'License ' + B.license : ''].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('')}</div>
      <div class="pp-r"><span class="pp-kind">Proposal</span><b>${esc(root.name || 'Project')}</b><span>${esc(prop ? prop.name || '' : '')}</span><span>${esc(fmtDate(isoToday()))}</span></div></header>
    <p class="pp-lede">${T.client ? 'For ' + esc(T.client) + '. ' : ''}We propose to do the work below for <b>${amount(price)}</b>${days ? `, in ${plural(days, 'working day')}${start ? `, ${esc(fmtDate(workday(start, 0)))} to ${esc(fmtDate(workday(start, days - 1)))}` : ''}` : ''}.</p>
    ${job.groups?.length > 1 ? `<p class="pp-sm">Selected projects: ${job.groups.map(j => esc(j.root.name)).join(', ')}</p>` : ''}
    <h2>The work</h2><table class="pp-t"><tbody>${work || '<tr><td>Nothing in the scope yet.</td><td></td></tr>'}<tr class="tot"><td>Total</td><td class="r">${amount(price)}</td></tr></tbody></table>
    <h2>Payments</h2><table class="pp-t"><tbody><tr><td>On signing (${Math.round(T.deposit * 100)}%)</td><td class="r">${amount(deposit)}</td></tr><tr><td>On completion</td><td class="r">${amount(price - deposit)}</td></tr></tbody></table>
    <h2>Included</h2><p>${esc(T.included)}</p><h2>Not included</h2><p>${esc(T.excluded)}</p>
    <p class="pp-sm">Lengths are checked on site before ordering. Any change to the work is agreed in writing, with its price, before it starts. This proposal is good for ${plural(T.validDays, 'day')}.</p>
    <div class="pp-sign"><div><span></span>Client signature</div><div><span></span>Date</div><div><span></span>${esc(B.name || 'Contractor')}</div><div><span></span>Date</div></div>
  </section></div>`;
  return { html, css: '' };
}

// ---------- the summary ----------
// The estimate in its simplest form: the figures are ESTIMATE's, to the cent, so the page and the
// paper agree. Hours are a tenth of an hour each room, and labor is those hours times the rate.
const displayHours = n => n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const cents = v => (v < -0.005 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pctOf = v => +(v * 100).toFixed(3) + '%';
export function summaryHtml(job, prop, { print = false } = {}) {
  const root = job.root, s = job.settings, B = ws.data.settings.business || {};
  const standalone = !job.groups;
  const groups = job.groups || [job];
  const rooms = selectedDocumentRooms({ groups });
  const items = job.itemCost.likely;
  const groupColumns = print ? 2 : 3;
  const cells = part => {
    const money = n => part ? cents(n) : '—';
    return `<td class="r sm-col-start">${money(part?.materials)}</td>`
      + (print ? '' : `<td class="r">${part ? displayHours(part.hours.likely) : '—'}</td>`)
      + `<td class="r">${money(part?.labor.likely)}</td>`;
  };
  const hoursTitle = i => i === 0 ? 'Hours' : 'Additional hours';
  const notice = missingProductNotice(groups, ws.data.products || []);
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
        `<th class="r sm-col-start" scope="col">Materials and supplies</th>${print ? '' : `<th class="r" scope="col">${hoursTitle(first + i)}</th>`}<th class="r" scope="col">Labor</th>`).join('')}</tr>
      </thead><tbody>${subtotal}</tbody>
      <tfoot><tr><th scope="row">Project subtotal</th>${slice.map(cells).join('')}${withTotal ? `<td class="r sm-room-total">${cents(job.price.likely)}</td>` : ''}</tr></tfoot></table>`);
  }
  const line = (label, v, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="r">${cents(v)}</td></tr>`;
  const date = new Date(isoToday() + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const html = `<div class="sm${print ? ' sm-print' : ''}"><section class="sm-page">
    ${B.name ? `<div class="sm-biz">${esc(B.name)}</div>` : ''}<div class="sm-k">${esc(prop ? prop.name || '' : '')}</div><h1>${esc(print && groups.length > 1 ? 'Combined estimate' : root.name || 'Estimate')}</h1><div class="sm-sub">${print ? '' : 'Estimate · '}${esc(date)}</div>
    ${notice}${comparison.join('')}
    ${groups.length > 1 ? `<p class="sm-note sm-hours-note">${print ? '' : 'Additional hours are the estimated labor for each project shown beside the first. '}Labor is shown before discount. Room totals include discount and tax.</p>` : ''}
    <h2>Summary</h2>
    <table class="sm-t sm-sum"><tbody>
      ${line('Materials', job.materials - (job.consumables || 0))}${line('Supplies', job.consumables || 0)}${print ? '' : `<tr><td>Labor hours</td><td class="r">${displayHours(job.hours.likely)}</td></tr>`}${line('Labor before discount', job.labor.likely)}
      ${job.itemCost.likely ? line('Other work', job.itemCost.likely) : ''}
      ${job.contingency.likely ? line(standalone || groups.every(g => g.settings.contingency === s.contingency) ? `Contingency (${pctOf(s.contingency)})` : 'Contingency', job.contingency.likely) : ''}
      ${job.markup.likely ? line(standalone || groups.every(g => g.settings.markup === s.markup) ? `Overhead and profit (${pctOf(s.markup)})` : 'Overhead and profit', job.markup.likely) : ''}
      ${job.discount.likely ? line(standalone || groups.every(g => g.settings.discount === s.discount) ? `Discount (${pctOf(s.discount)} off labor)` : 'Discount', -job.discount.likely) : ''}
      ${line(groups.every(g => g.settings.taxRate === s.taxRate) ? `Tax (${pctOf(s.taxRate)} on materials)` : 'Tax on materials', job.tax)}
      ${line(notice ? 'Subtotal of priced work' : 'Total', job.price.likely, 'tot')}</tbody></table>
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
