// Both the native drawing and the printable client document use these rows, including
// the source's precision and any amounts the earlier proposal did not break out.
import { escapeHtml, fmtDate, isoToday, ws } from './store.js';
import { compareProposals, proposalSnapshot, resolveProposalBaseline, retainedProposalScope } from './proposal-changes.js';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const quantity = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const join = (...parts) => parts.filter(Boolean).join(' · ');
const dated = date => /^\d{4}-\d\d-\d\d/.test(date || '') ? fmtDate(date.slice(0, 10)) : '';
const unavailable = 'Not itemized';

function figure(amount, unit, signed = false) {
  if (!Number.isFinite(amount)) return signed ? '—' : unavailable;
  const value = unit === 'money' ? currency.format(Math.abs(amount)) : quantity.format(Math.abs(amount));
  const sign = amount < 0 ? '−' : signed && amount > 0 ? '+' : '';
  return sign + value + ({ hours: ' hr', days: Math.abs(amount) === 1 ? ' day' : ' days' }[unit] || '');
}

function section(title, headers, widths, rows, detail = false) {
  return { title, headers, widths, rows, detail };
}

function priceSection(title, financial, keys, incomplete) {
  const rows = keys.map(key => financial.find(row => row.key === key)).filter(Boolean);
  return section(title, ['Item', 'Earlier proposal', 'Current selection', 'Change'], [.37, .21, .21, .21],
    rows.map(row => [row.key === 'total' && incomplete ? 'Subtotal of priced work' : row.label,
      figure(row.before, row.unit), figure(row.after, row.unit), figure(row.change, row.unit, true)]));
}

function packageCell(qty, unit, cost, offers) {
  const count = Number.isFinite(qty) ? quantity.format(qty) + (unit ? ' × ' + unit : '') : '';
  const terms = [...new Set((offers || []).map(offer => join(offer.store,
    Number.isFinite(offer.price) ? currency.format(offer.price) + ' each' : '')).filter(Boolean))];
  return [join(count, Number.isFinite(cost) ? currency.format(cost) + ' total' : ''), ...terms].filter(Boolean).join('\n') || unavailable;
}

function taskCell(qty, unit, hours) {
  return join(Number.isFinite(qty) && unit ? quantity.format(qty) + ' ' + unit : '',
    Number.isFinite(hours) ? figure(hours, 'hours') : '') || unavailable;
}

function sourceCitation(value) {
  // Printed copies identify the source document or sheet. Account links and local paths
  // stay in the saved evidence record in the workspace.
  return String(value || '').split(/;\s*|\n/).filter(part =>
    part.trim() && !/(?:\w+:\/\/|(?:^|\s)(?:~?\/|[A-Z]:\\)|\S+@\S+)/i.test(part)).join(' · ');
}

export function proposalChangeContent(property, job) {
  property ||= { name: job?.root.name || 'Project' };
  const snapshot = job ? proposalSnapshot(property, job, { date: isoToday(), products: ws.data.products || [] }) : null;
  return changeContentForSnapshot(property, snapshot);
}

export function changeContentForSnapshot(property, snapshot) {
  const baseline = resolveProposalBaseline(property);
  const priorLabel = baseline?.kind === 'sent' ? 'Last proposal sent' : 'Previous saved issue';
  const prior = baseline ? join(priorLabel, baseline.label, dated(baseline.date)) : '';
  const current = snapshot ? join('Current estimate', dated(snapshot.date),
    snapshot.projects.map(project => project.name).join(' + ')) : 'No projects selected';
  const content = { property: property.name, baseline, snapshot, prior, current, sections: [], notes: [] };
  if (!baseline) content.notes.push('There is no earlier proposal on record for this property. The first saved issue establishes a comparison for the next set.');
  if (!snapshot) {
    if (baseline) content.notes.push('Select the projects or rooms in Estimate to compare them with the earlier proposal.');
    return content;
  }
  if (!baseline?.snapshot) {
    if (baseline) content.notes.push('The earlier PDF is on record. Its itemized figures are unavailable for comparison.');
    content.summary = (snapshot.incomplete ? 'The current subtotal of priced work is ' : 'The current proposal total is ') + figure(snapshot.amounts.total, 'money') + '.';
    content.sections.push(section('Current selected work', ['Project', 'Materials and supplies', 'Net labor', snapshot.incomplete ? 'Priced subtotal' : 'Total'],
      [.40, .22, .19, .19], snapshot.projects.map(project => [project.name, figure(project.amounts.materialsAndSupplies, 'money'),
        figure(project.amounts.netLabor, 'money'), figure(project.amounts.total, 'money')])));
    return content;
  }
  const retained = retainedProposalScope(baseline, snapshot);
  const earlier = retained?.snapshot || baseline.snapshot;
  let notes = baseline.changeNotes || [];
  if (retained) {
    content.retainedScope = {excludedProjectIds:retained.excludedProjectIds, sentTotal:retained.sentTotal,
      excludedTotal:retained.credit, earlierTotal:retained.earlier};
    content.notes.push('The emailed proposal totaled ' + figure(retained.sentTotal, 'money') + '. The client declined ' +
      retained.names.join(', ') + ' (' + figure(retained.credit, 'money') + '), leaving ' + figure(retained.earlier, 'money') + ' of earlier work for comparison.');
    notes = notes.filter(n => !n.coveredProjectIds?.length || !n.coveredProjectIds.every(id => retained.excludedProjectIds.includes(id)));
  }
  const changes = compareProposals(earlier, snapshot, notes);
  const incomplete = !!(snapshot.incomplete || earlier.incomplete);
  if (incomplete) content.notes.push('A selection has required products without a verified price. Its amount covers the priced work only.');
  const total = changes.financial.find(row => row.key === 'total');
  if (total && !incomplete && Number.isFinite(total.change)) {
    const subject = retained ? 'The price of the retained work' : 'The proposal';
    content.summary = total.change === 0 ? subject + ' is unchanged at ' + figure(total.after, 'money') + '.' :
      subject + ' ' + (total.change > 0 ? 'increases' : 'decreases') + ' by ' + figure(Math.abs(total.change), 'money') +
      ', from ' + figure(total.before, 'money') + ' to ' + figure(total.after, 'money') + '.';
  }
  const costKeys = ['total', 'materialsAndSupplies', 'netLabor', 'tax'];
  for (const key of ['lumpSums', 'contingency', 'markup']) {
    if (changes.financial.some(row => row.key === key && (row.before || row.after))) costKeys.push(key);
  }
  content.sections.push(priceSection('Price comparison', changes.financial, costKeys, incomplete));
  const documented = changes.scope.filter(row => row.documented);
  const covered = new Set(documented.flatMap(row => row.coveredProjectIds || []));
  const scoped = changes.scope.filter(row => !(row.selectionChange && covered.has(row.projectId)))
    .map(row => [row.subject || 'Scope', row.before || '—', row.after || '—', row.reason || '—']);
  const scopeTable = (title, rows) => section(title, ['Work', 'Earlier proposal', 'Current selection', 'Why it changed'],
    [.16, .25, .25, .34], rows);
  const leadCount = Math.min(documented.length || scoped.length, 6);
  if (leadCount) content.sections.push(scopeTable('What changed', scoped.slice(0, leadCount)));
  const labor = priceSection('Labor and schedule', changes.financial, ['hours', 'grossLabor', 'discount', 'days'], false);
  if (labor.rows.length) content.sections.push(labor);
  if (scoped.length > leadCount) content.sections.push(scopeTable('Other scope changes', scoped.slice(leadCount)));
  const storedMaterials = changes.financial.filter(row => ['materials', 'supplies'].includes(row.key));
  if (storedMaterials.some(row => row.before != null || row.after != null)) {
    const split = priceSection('Materials and supplies breakdown', storedMaterials, ['materials', 'supplies'], false);
    if (storedMaterials.some(row => row.before == null) && Number.isFinite(earlier.amounts?.materialsAndSupplies)) {
      split.note = 'The earlier proposal combined materials and supplies in one amount.';
    }
    content.sections.push(split);
  }
  if (changes.roomChanges.length) content.sections.push(section('Room price changes',
    ['Room', 'Earlier proposal', 'Current selection', 'Change'], [.37, .21, .21, .21],
    changes.roomChanges.map(row => [row.name, figure(row.before, 'money'), figure(row.after, 'money'), figure(row.change, 'money', true)])));
  if (changes.productChanges.length) content.sections.push(section('Purchased product changes',
    ['Product', 'Earlier quantity and cost', 'Current quantity and cost', 'Cost change'], [.37, .23, .23, .17],
    changes.productChanges.map(row => [row.name, packageCell(row.before, row.unit, row.beforeCost, row.beforeOffers),
      packageCell(row.after, row.unit, row.afterCost, row.afterOffers), figure(row.costChange, 'money', true)]), true));
  if (changes.taskChanges.length) content.sections.push(section('Installation labor by task',
    ['Work', 'Earlier quantity and hours', 'Current quantity and hours', 'Hours change'], [.37, .23, .23, .17],
    changes.taskChanges.map(row => [[join(row.project, row.name), row.reason].filter(Boolean).join('\n'), taskCell(row.beforeQuantity, row.quantityUnit, row.before),
      taskCell(row.afterQuantity, row.quantityUnit, row.after), figure(row.change, 'hours', true)]), true));
  const remainder = changes.reconciliation?.remainder;
  if (Number.isFinite(remainder) && remainder !== 0) {
    content.notes.push(Math.abs(remainder) <= .02 ? 'Rounding accounts for ' + figure(remainder, 'money', true) + ' of the price change.' :
      'The published totals include a difference of ' + figure(remainder, 'money', true) + ' beyond the itemized price changes.');
  }
  const sources = [];
  const priorSource = sourceCitation(earlier.source);
  if (priorSource) sources.push(['Earlier proposal', priorSource]);
  for (const note of earlier.notes || []) if (typeof note === 'string' && sourceCitation(note)) {
    sources.push(['Earlier proposal note', sourceCitation(note)]);
  }
  for (const row of changes.scope) if (sourceCitation(row.source)) sources.push([row.subject, sourceCitation(row.source)]);
  if (sources.length) content.sections.push(section('Sources and proposal notes', ['Reference', 'Record'], [.25, .75], sources));
  if (retained) {
    const headings = {'Earlier proposal':'Earlier retained work', 'Earlier quantity and cost':'Retained quantity and cost',
      'Earlier quantity and hours':'Retained quantity and hours'};
    for (const group of content.sections) group.headers = group.headers.map(h => headings[h] || h);
  }
  return content;
}

const css = `
  .pc-document { color:#172329; background:white; max-width:8.5in; margin:0 auto 24px; padding:.52in .55in; font:10pt/1.4 Arial,sans-serif; box-shadow:0 2px 14px #0003; }
  .pc-document h1 { font-size:20pt; line-height:1.2; margin:5px 0 14px; }
  .pc-document .pc-property { font-size:10pt; margin:0; }
  .pc-document .pc-source { margin:4px 0; overflow-wrap:anywhere; }
  .pc-document .pc-lede { margin:15px 0 8px; font-weight:600; font-size:12pt; }
  .pc-document .pc-note { margin:7px 0 12px; color:#45515a; font-size:9.5pt; }
  .pc-document h2,.pc-document summary { margin:18px 0 5px; font-size:12pt; font-weight:600; break-after:avoid; }
  .pc-document summary { cursor:pointer; }
  .pc-document table { table-layout:fixed; width:100%; border-collapse:collapse; font:9pt/1.35 Arial,sans-serif; }
  .pc-document th,.pc-document td { border-bottom:1px solid #d5dadd; padding:6px 5px; text-align:left; vertical-align:top; overflow-wrap:anywhere; white-space:pre-line; font-variant-numeric:tabular-nums; }
  .pc-document thead th { background:#edf2f2; border-top:1px solid #b5c3c5; font-size:8.5pt; }
  .pc-document tbody th { font-weight:500; }
  .pc-document .pc-numbers :is(td,th):not(:first-child) { text-align:right; }
  .pc-document .pc-total :is(td,th) { font-weight:700; }
  @media print {
    .pc-document { margin:0; padding:0; width:auto; max-width:none; box-shadow:none; }
    .pc-document.pc-appendix { break-before:page; }
    .pc-document tr { break-inside:avoid; }
    .pc-document thead { display:table-header-group; }
  }
`;

export function proposalChangeDocument(content, { print = false, appendix = false, interactive = false, written = '' } = {}) {
  const esc = escapeHtml;
  const sections = content.sections.map((group,si) => {
    const narrative = group.headers.includes('Why it changed') || group.headers.includes('Record');
    const table = `<table class="${narrative ? '' : 'pc-numbers'}"><colgroup>${group.widths.map(w => `<col style="width:${w * 100}%">`).join('')}</colgroup>
      <thead><tr>${group.headers.map(h => '<th scope="col">' + esc(h) + '</th>').join('')}</tr></thead>
      <tbody>${group.rows.map((row, i) => {
        const key = 'row/'+si+'/'+i;
        const name = interactive ? '<button type="button" class="pr-link" data-review-key="'+key+'">'+esc(row[0])+'</button>' : esc(row[0]);
        return `<tr${interactive ? ' data-review-row="'+key+'"' : ''}${i === 0 && group.title === 'Price comparison' ? ' class="pc-total"' : ''}><th scope="row">${name}</th>${row.slice(1).map(value => '<td>' + esc(value) + '</td>').join('')}</tr>`;
      }).join('')}</tbody></table>`;
    const note = group.note ? '<p class="pc-note">' + esc(group.note) + '</p>' : '';
    return group.detail && !print
      ? '<details><summary>' + esc(group.title) + '</summary>' + table + note + '</details>'
      : '<section><h2>' + esc(group.title) + '</h2>' + table + note + '</section>';
  });
  const notes = content.notes.map(note => '<p class="pc-note">' + esc(note) + '</p>').join('');
  return { css, html: `<article class="pc-document${appendix ? ' pc-appendix' : ''}"><p class="pc-property">${esc(content.property)}</p>
    <h1>Proposal change log</h1>${content.prior ? '<p class="pc-source">' + esc(content.prior) + '</p>' : ''}
    <p class="pc-source">${esc(content.current)}</p>${content.summary ? '<p class="pc-lede">' + esc(content.summary) + '</p>' : ''}
    ${notes}${sections[0] || ''}${written}${sections.slice(1).join('')}</article>` };
}
