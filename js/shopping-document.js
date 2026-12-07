import { escapeHtml as esc } from './store.js';
import { ftin } from './trim-estimate.js';
import { safeUrl } from './material-identity.js';
import { productForBoard } from './job-products.js';

const money = n => Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
export function shoppingRows(groups, selectedTrim) {
  const purchases = new Map();
  function add(job, row, hasCuts) {
    const url = safeUrl(row.url);
    const key = JSON.stringify([row.supplyKey || url || row.id, row.package, row.price, row.store || '']);
    let item = purchases.get(key);
    if (!item) {
      item = { ...row, url, buy: 0, extension: 0, uses: [] };
      purchases.set(key, item);
    }
    item.buy += row.buy;
    item.extension += row.extension;
    item.uses.push({ project: job.root.name, id: job.root.id, supply: row.id, hasCuts, buy: row.buy });
  }
  for (const job of groups) {
    const measuredStock = new Set(job.rooms.flatMap(room => (room.project?.scopeTakeoff?.stock || []).map(s => s.supplyId)));
    for (const row of job.supplyOrder?.rows || []) {
      add(job, { id: row.id, productId: row.productId, name: row.product || row.id, package: row.package || 'each', buy: row.packages,
        supplyKey: row.supplyKey, price: row.price, extension: row.ext, store: row.store,
        url: row.priceSourceUrl || row.url, availability: row.pickupObservation || row.basis, date: row.priceCheckedAt || row.seen }, measuredStock.has(row.id));
    }
    for (const row of selectedTrim(job)?.buy || []) {
      for (const line of row.lines) {
        const { record, item } = productForBoard(row.pid, line.lenIn, line.how, job.root.propertyId);
        add(job, { id: row.pid, productId: record?.id, name: row.title || row.short || row.pid, package: line.how === 'kit' ? 'kit' : ftin({ inches: line.lenIn }) + ' board',
          buy: line.order, price: line.price, extension: line.ext, lengthIn:line.lenIn, store: row.store,
          url: record?.priceSourceUrl || record?.url || item?.url || row.url,
          date: record?.priceCheckedAt || item?.seen || row.seen }, true);
      }
    }
  }
  return [...purchases.values()].sort((a,b) => (a.store || '').localeCompare(b.store || '') || a.name.localeCompare(b.name));
}

export function shoppingDocument(rows, notice = '') {
  const total = rows.reduce((sum, row) => sum + row.extension, 0);
  const body = rows.map(row => {
    const projectCuts = row.uses.map(use => {
      const query = new URLSearchParams({job: '', doc: 'cuts', project: use.id, supply: use.supply});
      const label = esc(use.project);
      return use.hasCuts ? '<a href="#/documents?' + esc(query.toString()) + '">' + label + ' · cut list</a>' : label;
    });
    return '<tr><td><b>' + (row.url ? '<a href="' + esc(row.url) + '" target="_blank" rel="noopener">' + esc(row.name) + '</a>' : esc(row.name)) +
      '</b><small>' + [row.store,row.date].filter(Boolean).map(esc).join(' · ') + '</small>' + (row.availability ? '<small>' + esc(row.availability) + '</small>' : '') + '</td><td>' + esc(row.buy) + '</td><td>' + esc(row.package) +
      '</td><td>' + money(row.price) + '</td><td>' + money(row.extension) + '</td><td>' + projectCuts.join('<br>') + '</td></tr>';
  }).join('');
  return {html: '<article class="jd-order"><h1>Shopping list</h1>' + notice +
    '<p>Whole packages for the selected rooms and projects. These purchases are included in the estimate.</p><table><thead><tr><th>Product and source</th><th>Buy</th><th>Purchase unit</th><th>Each</th><th>Extended</th><th>Used in</th></tr></thead><tbody>' +
    body + '</tbody><tfoot><tr><th colspan="4">Purchases before tax</th><td>' + money(total) + '</td><td></td></tr></tfoot></table></article>',
    css: '.jd-order{background:#fff;color:#202020;padding:1.4em;font:10pt/1.4 system-ui}.jd-order table{border-collapse:collapse;width:100%}.jd-order :is(th,td){text-align:left;padding:6px;border-bottom:1px solid #ccc;vertical-align:top}.jd-order td small{display:block}.jd-order a{color:inherit}.jd-order tr{break-inside:avoid}.jd-order thead{display:table-header-group}'};
}
