// The takeoff is the installed work. Procurement uses the same package order as Estimate.
import { escapeHtml as esc } from './store.js';
import { ftin } from './trim-estimate.js';

const amount = value => Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const dimension = inches => Number.isFinite(inches) ? ftin({ inches }) : '';
const cell = text => '<td>' + esc(text ?? '') + '</td>';
const table = (head, rows) => '<table><thead><tr>' + head.map(s => '<th>' + esc(s) + '</th>').join('') +
  '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';

export function missingProductNotice(groups, products) {
  const missing = groups.flatMap(job => (job.root.unpricedRequiredProducts || []).map(id => {
    const name = products.find(p => p.id === id)?.name || id;
    return '<li>' + esc(job.root.name) + ' · ' + esc(name) + '</li>';
  }));
  return missing.length ? '<section class="jd-incomplete"><h2>Incomplete material pricing</h2><p>The subtotal excludes these required products.</p><ul>' +
    missing.join('') + '</ul></section>' : '';
}

export function scopeTakeoffDocument(job, products) {
  const rooms = job.rooms.filter(r => r.project?.scopeTakeoff?.lines?.length);
  if (!rooms.length) return null;
  const names = new Map(products.map(p => [p.id, p.name]));
  const measured = rooms.map(room => {
    const t = room.project.scopeTakeoff;
    const cuts = t.lines.map(line => '<tr>' + [
      line.mark, line.name, names.get(line.productId) || line.productId, line.quantity,
      dimension(line.lengthIn), dimension(line.ripWidthIn ?? line.widthIn), line.stockMark,
    ].map(cell).join('') + '</tr>');
    return '<section><h3>' + esc(room.name) + '</h3>' +
      (t.areaSf > 0 ? '<p>' + esc(Number(t.areaSf.toFixed(2))) + ' sq ft of exposed panel face</p>' : '') +
      table(['Mark', 'Part', 'Product', 'Qty', 'Cut length', 'Width', 'Stock mark'], cuts) + '</section>';
  }).join('');
  const buy = (job.supplyOrder?.rows || []).map(row => {
    const label = esc(row.product || row.name || row.id);
    const url = row.priceSourceUrl || row.url || '';
    const source = /^https?:\/\//i.test(url) ? '<a href="' + esc(url) + '">' + label + '</a>' : label;
    return '<tr><td>' + source + '</td>' + [row.package, row.packages, amount(row.price), amount(row.ext), row.priceCheckedAt || row.seen].map(cell).join('') + '</tr>';
  });
  return { html: '<article class="jd-measured"><h1>' + esc(job.root.name) + '</h1><h2>Material order</h2>' +
    table(['Product', 'Purchase unit', 'Buy', 'Unit price', 'Extended', 'Price date'], buy) + '<h2>Room cut lists</h2>' + measured + '</article>',
    css: '.jd-measured {background:white;color:#181818;font:10pt/1.4 system-ui;padding:1.5em}.jd-measured h3 {break-after:avoid}.jd-measured table {width:100%;border-collapse:collapse;margin-bottom:1.2em}.jd-measured td,.jd-measured th {padding:4px;text-align:left;border-bottom:1px solid #ccc}.jd-measured tr {break-inside:avoid}.jd-measured a {color:inherit}.jd-measured thead {display:table-header-group}' };
}
