// Cut sheets: printable spec packages. One per scope item (elements + materials +
// products + site photos + budget) and one per product (classic product cut sheet).

import {
  ws, escapeHtml, fmtMoney, fmtLen, fmtArea, fmtDate, isoToday,
  allScopeItems, elementInfo, materialById,
} from './store.js';
import { hasItemBreakdown, scopeEstimate, scopeDays, jobSettings } from './job.js';
import { printSheet } from './print-sheet.js';
import { safeResearchUrl } from './research.js';

let el = null;
let current = null; // {kind:'item'|'product', id}

export function mount(root) {
  el = root;
  // Deep link from an item in ESTIMATE: #/sheets?item=<scope item id> shows that item's sheet.
  const m = /[?&]item=([^&]+)/.exec(location.hash);
  if (m) { current = { kind: 'item', id: decodeURIComponent(m[1]) }; history.replaceState(null, '', '#/sheets'); }
  render();
}
export function unmount() { el = null; }

function render() {
  if (!el) return;
  const items = allScopeItems();
  const products = ws.data.products;
  if (current && !(current.kind === 'item' ? items.some(x => x.item.id === current.id) : products.some(p => p.id === current.id))) current = null;
  if (!current) {
    if (items.length) current = { kind: 'item', id: items[0].item.id };
    else if (products.length) current = { kind: 'product', id: products[0].id };
  }

  const groups = Object.create(null);
  for (const { project, item } of items) (groups[project.name] = groups[project.name] || []).push(item);

  el.innerHTML = `
    <div class="sheet-layout">
      <div class="sheet-list">
        <div style="display:flex; justify-content:space-between; align-items:center">
          <span class="kicker" style="margin:0">CUT SHEETS</span>
          <button class="btn small primary" id="print-sheet">PRINT</button>
        </div>
        ${Object.entries(groups).map(([proj, its]) => `
          <div class="sl-group">${escapeHtml(proj)}</div>
          ${its.map(it => `<button class="sl-item ${current && current.kind === 'item' && current.id === it.id ? 'active' : ''}"
            data-kind="item" data-id="${escapeHtml(it.id)}">${escapeHtml(it.name)}</button>`).join('')}
        `).join('') || '<p class="muted sl-empty" style="margin-top:10px">No scope items yet.</p>'}
        <div class="sl-group">PRODUCT SHEETS</div>
        ${products.map(p => `<button class="sl-item ${current && current.kind === 'product' && current.id === p.id ? 'active' : ''}"
          data-kind="product" data-id="${escapeHtml(p.id)}">${escapeHtml(p.name)}</button>`).join('') || '<p class="muted sl-empty">No products yet.</p>'}
      </div>
      <div class="sheet-view" id="sheet-view"></div>
    </div>`;

  el.querySelectorAll('.sl-item').forEach(b => b.onclick = () => {
    current = { kind: b.dataset.kind, id: b.dataset.id };
    render();
  });
  el.querySelector('#print-sheet').onclick = () => {
    const html = currentSheetHtml();
    if (!html) return;
    printSheet(html);
  };

  const view = el.querySelector('#sheet-view');
  view.innerHTML = currentSheetHtml() || '<p class="muted">Nothing to show yet. Add scope items to a room in ESTIMATE, or products in PRODUCTS.</p>';
}

function currentSheetHtml() {
  if (!current) return '';
  if (current.kind === 'item') {
    for (const { project, item } of allScopeItems()) {
      if (item.id === current.id) return itemSheetHtml(project, item);
    }
  } else {
    const p = ws.data.products.find(p => p.id === current.id);
    if (p) return productSheetHtml(p);
  }
  return '';
}

function specLines(specs) {
  return String(specs || '').split('\n').map(s => s.trim()).filter(Boolean);
}

// A vendor link only for a web address (the check research and products use); anything else
// (a javascript: link from an imported file, say) is printed as plain text, never a link.
function vendorLink(url) {
  const safe = safeResearchUrl(url);
  return safe ? `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>` : escapeHtml(url);
}

function productBlock(p) {
  return `<div class="p-block">
    ${p.imageUrl ? `<img src="${escapeHtml(p.imageUrl)}" onerror="this.style.display='none'">` : ''}
    <div style="flex:1">
      <div class="pb-name">${escapeHtml(p.name)}</div>
      <div class="pb-meta">${escapeHtml([p.brand, p.model].filter(Boolean).join(' - '))}${p.category ? ' - ' + escapeHtml(p.category) : ''}</div>
      <div class="pb-specs">${specLines(p.specs).map(s => escapeHtml(s)).join('<br>')}</div>
      ${p.notes ? `<div class="pb-specs" style="margin-top:6px; color:#555">${escapeHtml(p.notes)}</div>` : ''}
      <div class="pb-price">${p.price ? fmtMoney(p.price) + (p.unit && p.unit !== 'ea' ? ' per ' + escapeHtml(p.unit) : '') : 'price TBD'}</div>
      ${p.url ? `<div style="font-size:11px; margin-top:3px">${vendorLink(p.url)}</div>` : ''}
    </div>
  </div>`;
}

// Site photos for a scope item: tagged with the item directly, or with any model element
// the item rebuilds (a wall photo shows up on the sheet of the item that rebuilds that wall).
// A photo's Room counts as an element link too, the same rule the 3D inspector applies.
function sitePhotosFor(item) {
  const elIds = new Set(item.elementIds || []);
  const out = [];
  for (const p of ws.data.properties) {
    for (const ph of p.photos || []) {
      if ((ph.itemIds || []).includes(item.id) || (ph.roomId && elIds.has(ph.roomId)) || (ph.elementIds || []).some(id => elIds.has(id))) out.push(ph);
    }
  }
  return out;
}

function roomName(photo) {
  if (!photo.roomId) return '';
  for (const p of ws.data.properties) {
    const r = p.rooms.find(r => r.id === photo.roomId);
    if (r) return r.name || 'Room';
  }
  return '';
}

function sitePhotosHtml(photos) {
  if (!photos.length) return '';
  return `<h2>Site photos</h2>
    <div class="s-photos">${photos.map(ph => {
      const meta = [ph.kind === 'pano' ? '360 panorama' : '', roomName(ph), ph.pin ? 'pinned in 3D' : ''].filter(Boolean).join(' - ');
      return `<figure class="s-photo ${ph.kind === 'pano' ? 'pano' : ''}">
        <img src="${escapeHtml(ph.thumb || '')}" alt="${escapeHtml(ph.name)}">
        <figcaption><b>${escapeHtml(ph.name)}</b>${meta ? `<span class="s-photo-meta">${escapeHtml(meta)}</span>` : ''}${ph.notes ? `<span class="s-photo-notes">${escapeHtml(ph.notes)}</span>` : ''}</figcaption>
      </figure>`;
    }).join('')}</div>`;
}

export function itemSheetHtml(project, item) {
  const cost = scopeEstimate(item, jobSettings(project)), t = cost.price;
  const photos = sitePhotosFor(item);
  const prods = ws.data.products.filter(p => (p.itemIds || []).includes(item.id));
  const elements = (item.elementIds || []).map(id => elementInfo(project.propertyId, id)).filter(Boolean);
  const matIds = new Set(elements.map(e => e.material).filter(Boolean));
  const wallArea = elements.filter(e => e.kind === 'wall').reduce((n, e) => n + e.area, 0);
  const floorArea = elements.filter(e => e.kind === 'room' && !e.unscanned).reduce((n, e) => n + e.area, 0);

  return `<div class="sheet sheet-page">
    <div class="s-head"><span class="s-brand">TIKSI</span><span class="s-doc">Scope cut sheet</span></div>
    <h1>${escapeHtml(item.name)}</h1>
    <div class="s-sub">${escapeHtml(project.name)} - ${escapeHtml(project.category)} - status: ${escapeHtml(project.status)}</div>

    <h2>Budget line</h2>
    <table><thead><tr><th class="num">Qty</th><th>Unit</th><th class="num">Low</th><th class="num">Likely</th><th class="num">High</th><th class="num">Duration</th></tr></thead>
      <tbody><tr>
        <td class="num">${escapeHtml(item.qty ?? 1)}</td><td>${escapeHtml(item.unit || 'ls')}</td>
        <td class="num">${fmtMoney(t.low)}</td><td class="num"><b>${fmtMoney(t.likely)}</b></td><td class="num">${fmtMoney(t.high)}</td>
        <td class="num">${+scopeDays(item).toFixed(2)} days</td>
      </tr></tbody></table>

    ${hasItemBreakdown(item) ? `<p>${fmtMoney(cost.materials)} materials · ${+cost.hours.toFixed(2)} labor hours · ${fmtMoney(cost.labor)} before discount · ${fmtMoney(cost.discount.likely)} labor discount.</p>` : ''}
    ${elements.length ? `<h2>Model elements (digital twin)</h2>
    <table><thead><tr><th>Element</th><th class="num">Length (wall CL)</th><th class="num">Height</th><th class="num">Area (wall CL)</th><th>Material</th></tr></thead>
      <tbody>${elements.map(e => `<tr>
        <td>${escapeHtml(e.label)} <span style="color:#999; font-family:var(--mono); font-size:10px">${escapeHtml(e.id)}</span></td>
        <td class="num">${e.length ? fmtLen(e.length) : '-'}</td>
        <td class="num">${e.height ? fmtLen(e.height) : '-'}</td>
        <td class="num">${fmtArea(e.area)}</td>
        <td>${escapeHtml((materialById(e.material) || {}).name || '-')}</td></tr>`).join('')}
      ${wallArea || floorArea ? `<tr><td><b>Takeoff totals</b></td><td></td><td></td>
        <td class="num"><b>${wallArea ? fmtArea(wallArea) + ' wall' : ''}${wallArea && floorArea ? ', ' : ''}${floorArea ? fmtArea(floorArea) + ' floor' : ''}</b></td><td></td></tr>` : ''}
      </tbody></table>
    <p style="font-size:10.5px; color:#666; margin-top:4px">Lengths and areas are measured on wall centre lines (CL), as MODEL draws them: clear room dimensions and finished floor areas are smaller by half of each wall's thickness.</p>` : ''}

    ${matIds.size ? `<h2>Materials</h2>
      <table><tbody>${[...matIds].map(id => {
        const m = materialById(id);
        return m ? `<tr><td><span style="display:inline-block;width:12px;height:12px;background:${escapeHtml(m.color)};border:1px solid #999;vertical-align:middle;margin-right:8px"></span>${escapeHtml(m.name)}</td></tr>` : '';
      }).join('')}</tbody></table>` : ''}

    ${prods.length ? `<h2>Specified products</h2>${prods.map(productBlock).join('')}
      ${(() => {
        // A product sold in the item's unit is needed item-quantity times; otherwise only its unit price is known.
        const q = Number(item.qty) || 1, same = p => String(p.unit || 'ea').toLowerCase() === String(item.unit || 'ea').toLowerCase();
        const all = prods.every(same);
        return `<table style="margin-top:8px"><tbody><tr><td><b>Product subtotal${all ? ` (${q} ${escapeHtml(item.unit || 'ea')})` : ' (unit prices: the units differ from the item\'s)'}</b></td>
      <td class="num"><b>${fmtMoney(prods.reduce((n, p) => n + (p.price || 0) * (all ? q : 1), 0))}</b></td></tr></tbody></table>`;
      })()}` : ''}

    ${sitePhotosHtml(photos)}

    ${item.notes ? `<h2>Notes</h2><p style="font-size:12.5px">${escapeHtml(item.notes)}</p>` : ''}

    <div class="s-foot"><span>tiksi design console - ${escapeHtml(project.name)}</span><span>${fmtDate(isoToday())}</span></div>
  </div>`;
}

export function productSheetHtml(p) {
  const uses = [];
  for (const { project, item } of allScopeItems()) {
    if ((p.itemIds || []).includes(item.id)) uses.push(project.name + ' / ' + item.name);
  }
  return `<div class="sheet sheet-page">
    <div class="s-head"><span class="s-brand">TIKSI</span><span class="s-doc">Product cut sheet</span></div>
    <h1>${escapeHtml(p.name)}</h1>
    <div class="s-sub">${escapeHtml([p.brand, p.model].filter(Boolean).join(' - '))} - ${escapeHtml(p.category)}</div>
    ${productBlock(p)}
    ${uses.length ? `<h2>Specified in</h2><table><tbody>${uses.map(u => `<tr><td>${escapeHtml(u)}</td></tr>`).join('')}</tbody></table>` : ''}
    <div class="s-foot"><span>tiksi design console</span><span>${fmtDate(isoToday())}</span></div>
  </div>`;
}
