// One sheet as SVG: border, title block, viewports with their drawing labels, schedules and text.
// Preview and PDF use the same markup and paper coordinates.

import { ws, escapeHtml as esc, fmtLen, fmtArea, fmtMoney, polyArea, itemPriced } from './store.js';
import { scopeEstimate, jobSettings } from './job.js';
import { openingSchedule } from './opening-schedule.js';
import { paperOf, drawingArea, scaleLabel, TITLE_BLOCK_W, MARGIN, SCHEDULE_SOURCES, viewportProblems, planCallouts } from './doc-sets.js';
import { planVectorSvg, planMarksSvg } from './sheet-render.js';
import { fabricationSvg } from './fabrication-viewport.js';

const PT = 72;
const FONT = 'Helvetica, Arial, sans-serif';
const n2 = x => Math.round(x * 100) / 100;

// Rough text width in points for Helvetica: good enough to wrap and truncate table cells.
const textWidth = (s, size) => String(s).length * size * 0.52;
export function wrapText(s, size, width) {
  const lines = [];
  for (const para of String(s || '').split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      const next = line ? line + ' ' + word : word;
      if (textWidth(next, size) <= width || !line) line = next;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}
const fit = (s, size, width) => {
  s = String(s ?? '');
  if (textWidth(s, size) <= width) return s;
  const n = Math.max(1, Math.floor(width / (size * 0.52)) - 1);
  return s.slice(0, n) + '…';
};

function text(x, y, s, { size = 7, weight = 400, anchor = 'start', fill = '#111', extra = '' } = {}) {
  return `<text x="${n2(x)}" y="${n2(y)}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${fill}" ${extra}>${esc(s)}</text>`;
}

// ---------- schedules ----------

function scheduleRows(prop, v, d) {
  if (v.source === 'rooms') {
    const lv = new Map((prop.levels || []).map(l => [l.id, l.name]));
    // Room corners sit on wall centre lines, so the area is to the centre lines and says so.
    return { head: ['Room', 'Level', 'Area to wall CL', 'Floor'], widths: [0.3, 0.2, 0.22, 0.28],
      rows: (prop.rooms || []).filter(r => !v.levelId || r.level === v.levelId).map(r => {
        const mat = d.materials.find(m => m.id === r.material);
        return [r.name || 'Room', lv.get(r.level) || '', fmtArea(Math.abs(polyArea(r.pts || [])), d.settings), mat ? mat.name : ''];
      }) };
  }
  if (v.source === 'products') {
    const items = new Set(d.projects.filter(p => p.propertyId === prop.id).flatMap(p => p.items.map(i => i.id)));
    return { head: ['Product', 'Brand and model', 'Category', 'Price', 'Unit'], widths: [0.34, 0.32, 0.12, 0.13, 0.09],
      rows: d.products.filter(p => (p.itemIds || []).some(i => items.has(i)) || (p.propertyIds || []).includes(prop.id))
        .map(p => [p.name, [p.brand, p.model].filter(Boolean).join(' '), p.category || '', p.price ? fmtMoney(p.price) : 'TBD', p.unit || 'ea']) };
  }
  if (v.source === 'items') {
    const pr = d.projects.find(p => p.id === v.projectId && p.propertyId === prop.id);
    return { head: ['Item', 'Qty', 'Unit', 'Likely', 'Notes'], widths: [0.34, 0.08, 0.07, 0.11, 0.40], title: pr ? pr.name : 'No project chosen',
      rows: pr ? pr.items.map(it => [it.name, String(it.qty ?? 1), it.unit || '', itemPriced(it) ? fmtMoney(scopeEstimate(it, jobSettings(pr, d)).price.likely) : '', it.notes || '']) : [] };
  }
  const rows = openingSchedule(prop, v.levelId || null);
  const len = value => fmtLen(value, { settings: d.settings });
  const operation = { fixed: 'Fixed', casement: 'Casement', 'double-hung': 'Double-hung' };
  return { head: ['Mark', 'Type', 'Operation', 'Wall opening\nwidth', 'Wall opening\nheight', 'Sill above\nfinished floor', 'Level', 'Between'],
    widths: [0.07, 0.08, 0.13, 0.13, 0.13, 0.13, 0.11, 0.22],
    rows: rows.map(r => [r.number, r.type, r.type === 'window' ? (operation[r.operation] || 'Unknown') : '', len(r.width), len(r.height),
      r.type === 'window' ? (r.sill == null ? 'Unknown' : len(r.sill)) : '', r.levelName, r.sides.map(s => s.name).join(' / ')]) };
}

function scheduleSvg(prop, v, data, problem) {
  const W = v.w * PT, H = v.h * PT;
  const t = scheduleRows(prop, v, data);
  const size = 6.5, rowH = 10.5;
  const out = [];
  let y = 0;
  if (t.title) { out.push(text(0, y + 8, t.title, { size: 7.5, weight: 700 })); y += 13; }
  const xs = [];
  let x = 0;
  for (const w of t.widths) { xs.push(x); x += w * W; }
  const headers = t.head.map(h => h.toUpperCase().split('\n'));
  const headH = 4 + 7 * Math.max(...headers.map(h => h.length));
  const cell = (s, i, size) => fit(s, size, t.widths[i] * W - 6);
  const clipped = new Set();
  out.push(`<rect x="0" y="${n2(y)}" width="${n2(W)}" height="${headH}" fill="#ece9e2"/>`);
  headers.forEach((lines, i) => lines.forEach((line, j) => {
    const value = cell(line, i, 6);
    if (value !== line) clipped.add(t.head[i].replace('\n', ' '));
    out.push(text(xs[i] + 3, y + 8 + j * 7, value, { size: 6, weight: 700 }));
  }));
  y += headH;
  let shown = 0;
  for (const r of t.rows) {
    if (y + rowH > H - (t.rows.length - shown > 1 ? rowH : 0)) break;
    r.forEach((c, i) => {
      const value = cell(c, i, size);
      if (value !== String(c ?? '')) clipped.add(t.head[i].replace('\n', ' '));
      out.push(text(xs[i] + 3, y + 7.5, value, { size }));
    });
    out.push(`<line x1="0" y1="${n2(y + rowH)}" x2="${n2(W)}" y2="${n2(y + rowH)}" stroke="#d6d2c8" stroke-width="0.4"/>`);
    y += rowH; shown++;
  }
  if (shown < t.rows.length) {
    const message = (t.rows.length - shown) + ' more rows: make this view taller';
    out.push(text(3, y + 7.5, message, { size: 6, fill: '#a33' }));
    problem?.(message);
  }
  if (clipped.size) problem?.('Widen the schedule to fit ' + [...clipped].join(', ') + '.');
  if (!t.rows.length) out.push(text(3, y + 8, 'Nothing to list yet.', { size, fill: '#777' }));
  return out.join('');
}

// Text that does not fit its box ends with a red note, as a schedule's extra rows do.
export function textSvg(v, problem) {
  const W = v.w * PT, H = v.h * PT;
  const size = v.fontSize, lh = size * 1.3;
  const all = wrapText(v.text, size, W);
  if (all.some(line => textWidth(line, size) > W)) problem?.('Make the text box wider to fit its longest word.');
  const fits = Math.max(0, Math.floor((H - size) / lh) + 1);
  const shown = all.length > fits ? all.slice(0, Math.max(0, fits - 1)) : all;
  const out = shown.map((l, i) => text(v.textAlign === 'right' ? W : 0, size + i * lh, l, { size, anchor: v.textAlign === 'right' ? 'end' : 'start', weight: i === 0 && /^[A-Z0-9 ,.'-]{3,}$/.test(l) ? 700 : 400 }));
  if (shown.length < all.length) {
    const more = all.length - shown.length;
    problem?.('Make the text box taller to fit ' + more + ' more lines.');
    out.push(text(0, Math.min(H - 1, size + shown.length * lh), more + ' more line' + (more === 1 ? '' : 's') + ': make this view taller', { size: Math.min(size, 6), fill: '#a33' }));
  }
  return out.join('');
}

// ---------- the sheet ----------

function titleBlock(prop, set, sheet, paper, opts) {
  const x = paper.w - MARGIN - TITLE_BLOCK_W, y = MARGIN, w = TITLE_BLOCK_W, h = paper.h - 2 * MARGIN;
  const X = x * PT, Y = y * PT, Wd = w * PT, Hd = h * PT, pad = 8;
  const rev = set.revisions[set.revisions.length - 1];
  const out = [`<rect x="${n2(X)}" y="${n2(Y)}" width="${n2(Wd)}" height="${n2(Hd)}" fill="#fff" stroke="#111" stroke-width="1"/>`];
  let cy = Y + pad;
  const block = (label, value, size = 8, weight = 400) => {
    out.push(text(X + pad, cy + 6, label.toUpperCase(), { size: 5.5, weight: 700, fill: '#666' }));
    cy += 9;
    // Four lines at most; longer text says how much is left out instead of stopping silently.
    const all = wrapText(value || '-', size, Wd - 2 * pad), shown = all.length > 4 ? all.slice(0, 3) : all;
    for (const l of shown) { cy += size + 1.5; out.push(text(X + pad, cy, l, { size, weight })); }
    if (all.some(line => textWidth(line, size) > Wd - 2 * pad)) opts.problem?.(label + ' is too wide for the title block.');
    if (shown.length < all.length) { opts.problem?.(label + ' is too long for the title block.'); cy += 7.5; out.push(text(X + pad, cy, (all.length - shown.length) + ' more lines not shown: shorten this', { size: 6, fill: '#a33' })); }
    cy += 6;
    out.push(`<line x1="${n2(X)}" y1="${n2(cy)}" x2="${n2(X + Wd)}" y2="${n2(cy)}" stroke="#111" stroke-width="0.5"/>`);
    cy += 4;
  };
  block('Project', prop.name, 11, 700);
  block('Address', prop.address || '');
  if (set.titleBlock.client) block('Client', set.titleBlock.client);
  block('Drawing set', set.name);
  if (set.titleBlock.drawnBy) block('Drawn by', set.titleBlock.drawnBy);
  if (set.titleBlock.notes) block('Notes', set.titleBlock.notes, 6.5);
  // Revisions and the sheet number sit at the bottom, as on a printed title block.
  const bottom = Y + Hd;
  const revs = set.revisions.slice(-5);
  let ry = bottom - 92 - Math.max(1, revs.length) * 9 - 14;
  if (cy > ry) opts.problem?.('Title block notes overlap the revision history.');
  out.push(`<line x1="${n2(X)}" y1="${n2(ry)}" x2="${n2(X + Wd)}" y2="${n2(ry)}" stroke="#111" stroke-width="0.5"/>`);
  out.push(text(X + pad, ry + 10, opts.working ? 'SAVED ISSUES' : 'REVISIONS', { size: 5.5, weight: 700, fill: '#666' }));
  ry += 12;
  if (!revs.length) out.push(text(X + pad, ry + 7, 'None saved yet', { size: 6.5, fill: '#777' }));
  for (const r of revs) {
    const issue = [r.n, r.date];
    if (!opts.working) issue.push(fit(r.note || 'Issued', 6.5, Wd - 2 * pad - 60));
    out.push(text(X + pad, ry + 7, issue.join('   '), { size: 6.5 }));
    ry += 9;
  }
  const by = bottom - 92;
  out.push(`<line x1="${n2(X)}" y1="${n2(by)}" x2="${n2(X + Wd)}" y2="${n2(by)}" stroke="#111" stroke-width="1"/>`);
  out.push(text(X + pad, by + 12, 'SHEET TITLE', { size: 5.5, weight: 700, fill: '#666' }));
  const title = wrapText(sheet.title, 9, Wd - 2 * pad);
  if (title.length > 2 || title.some(line => textWidth(line, 9) > Wd - 2 * pad)) opts.problem?.('Shorten the sheet title to fit the title block.');
  title.slice(0, 2).forEach((l, i) => out.push(text(X + pad, by + 24 + i * 11, l, { size: 9, weight: 700 })));
  out.push(text(X + pad, by + 55, 'DATE  ' + (opts.date || ''), { size: 6 }),
    text(X + pad, by + 69, 'REVISION  ' + (opts.draft ? 'DRAFT' : opts.working ? 'WORKING' : rev ? rev.n : '-'), { size: 9.5, weight: 700 }));
  out.push(text(X + Wd - pad, by + 82, sheet.number, { size: 24, weight: 700, anchor: 'end' }));
  out.push(text(X + pad, by + 82, 'SHEET ' + (opts.index + 1) + ' OF ' + opts.count, { size: 6, fill: '#444' }));
  return out.join('');
}

function label(v) {
  if (v.kind === 'text') return '';
  const y = v.h * PT + 12;
  // A plan's wall dimensions and room areas are measured on wall centre lines: say so, also
  // when the view's title is hidden.
  const cl = v.kind === 'plan' && v.layers && (v.layers.dims || v.layers.rooms) ? (v.layers.dims && v.layers.rooms ? 'DIMENSIONS AND AREAS' : v.layers.dims ? 'DIMENSIONS' : 'AREAS') + ' TO WALL CENTRE LINES' : '';
  if (!v.showTitle) return cl ? `<g>${text(0, y - 5, cl, { size: 5, fill: '#333' })}</g>` : '';
  const sc = ['plan', 'section', 'elevation'].includes(v.kind) ? 'SCALE: ' + scaleLabel(v.scale) : '';
  const t = v.title.toUpperCase();
  const tw = Math.min(textWidth(t, 8) + 4, v.w * PT - 22);
  return `<g>
    <circle cx="8" cy="${n2(y)}" r="8" fill="#fff" stroke="#111" stroke-width="0.8"/>${text(8, y + 3, String(v.number || ''), { size: 8, weight: 700, anchor: 'middle' })}
    ${text(22, y + 1, fit(t, 8, v.w * PT - 22), { size: 8, weight: 700 })}
    <line x1="22" y1="${n2(y + 4)}" x2="${n2(22 + tw)}" y2="${n2(y + 4)}" stroke="#111" stroke-width="0.8"/>
    ${sc ? text(22, y + 12, sc, { size: 6, fill: '#333' }) : ''}
    ${cl ? text(22, y + 19, cl, { size: 5, fill: '#333' }) : ''}
  </g>`;
}

// A picture placed in a view: a rendered or stored image (data:image/…, blob:), a web address,
// or a path on this app. Anything else (javascript:, a data: page) is left out.
export function safeImageHref(href) {
  const s = String(href || '').trim();
  if (!s) return '';
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|svg\+xml|avif|bmp)[;,]/i.test(s) || /^blob:/i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return /^https?:/i.test(s) ? s : '';
  return s.startsWith('//') ? '' : s;
}

// images: Map vpId -> { href, aspect } for model renders and photo/document pages.
// opts: { screen (selection frames, ids), selectedId, adjustId, index, count, date }
export function sheetSvg(prop, set, sheet, images, opts = {}) {
  const paper = paperOf(set);
  const W = paper.w * PT, H = paper.h * PT;
  const area = drawingArea(set);
  const parts = [];
  parts.push(`<rect x="0" y="0" width="${n2(W)}" height="${n2(H)}" fill="#fff"/>`);
  parts.push(`<rect x="${n2(area.x * PT)}" y="${n2(area.y * PT)}" width="${n2((paper.w - 2 * MARGIN) * PT)}" height="${n2(area.h * PT)}" fill="none" stroke="#111" stroke-width="1.2"/>`);
  parts.push(titleBlock(prop, set, sheet, paper, opts));
  const links = opts.links || [], data = opts.data || ws.data;
  let overlay = '';
  for (const v of sheet.viewports) {
    const vw = v.w * PT, vh = v.h * PT;
    const img = images.get(v.id);
    const clip = 'vpclip-' + v.id;
    let body = '';
    const report = opts.problem && (message => opts.problem(message, v));
    if (v.kind === 'schedule') body = scheduleSvg(prop, v, data, report);
    else if (v.kind === 'fabrication') body = fabricationSvg(v, links, esc);
    else if (v.kind === 'text') {
      body = textSvg(v, report);
      if (v.targetViewportId && set.sheets.some(s => s.viewports.some(target => target.id === v.targetViewportId))) {
        links.push({x:v.x * PT, y:v.y * PT, w:vw, h:vh, targetId:v.targetViewportId, label:v.text});
      }
    }
    else {
      const href = img && safeImageHref(img.href);
      if (href) body += `<image href="${esc(href)}" x="0" y="0" width="${n2(vw)}" height="${n2(vh)}" preserveAspectRatio="${v.kind === 'image' || v.crop ? 'xMidYMid meet' : 'none'}"/>`;
      if (v.kind === 'plan') body += planVectorSvg(prop, v, data.settings) + planMarksSvg(v, planCallouts(set, v), links);
      const problem = viewportProblems(prop, v) || (img && img.error) || '';
      if (!img && opts.screen && v.kind !== 'plan') body += text(vw / 2, vh / 2, 'Rendering…', { size: 8, anchor: 'middle', fill: '#999' });
      if (problem) body += text(4, vh - 5, problem, { size: 6, fill: '#a33' });
    }
    const editing = opts.screen && !opts.working;
    const sel = opts.screen && opts.selectedId === v.id;
    const hitRect = (stroke, width, dash) => `<rect class="dc-vp-hit" data-vp="${esc(v.id)}" x="0" y="0" width="${n2(vw)}" height="${n2(vh)}" fill="transparent" stroke="${stroke}" stroke-width="${width}" ${dash ? 'stroke-dasharray="3 3"' : ''}/>`;
    parts.push(`<g data-vp-group="${esc(v.id)}" transform="translate(${n2(v.x * PT)} ${n2(v.y * PT)})">
      <clipPath id="${clip}"><rect x="0" y="0" width="${n2(vw)}" height="${n2(vh)}"/></clipPath>
      <g clip-path="url(#${clip})">${body}</g>${label(v)}${editing && !sel ? hitRect('rgba(0,0,0,0.12)', 0.6, true) : ''}
      ${opts.screen && opts.working && v.kind !== 'fabrication' ? `<rect data-vp="${esc(v.id)}" role="button" tabindex="0" aria-label="Show details for ${esc(v.title)}" width="${n2(vw)}" height="${n2(vh)}" fill="transparent" stroke="${sel ? '#327366' : 'none'}" cursor="pointer"/>` : ''}</g>`);
    // The selected view's frame and corner handle go on top of every other view, so a view
    // overlapping it never hides the handle.
    if (sel && editing) {
      const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(edge => {
        const x = edge.includes('w') ? 0 : edge.includes('e') ? vw : vw / 2;
        const y = edge.includes('n') ? 0 : edge.includes('s') ? vh : vh / 2;
        const size = Math.min(10 / (opts.zoom || 1), vw / 3, vh / 3);
        return `<rect class="dc-vp-handle" data-handle="${esc(v.id)}" data-edge="${edge}" x="${n2(x - size / 2)}" y="${n2(y - size / 2)}" width="${n2(size)}" height="${n2(size)}" fill="#fff" stroke="#ab6419" vector-effect="non-scaling-stroke" cursor="${edge}-resize"/>`;
      });
      overlay = `<g transform="translate(${n2(v.x * PT)} ${n2(v.y * PT)})">${hitRect(opts.adjustId === v.id ? '#1f6feb' : '#e8973a', 1.6, false)}${opts.adjustId === v.id ? '' : handles.join('')}</g>`;
    }
  }
  parts.push(overlay);
  if (opts.screen) for (const l of links) {
    if (l.url) {
      parts.push(`<a href="${esc(l.url)}" target="_blank" rel="noopener" aria-label="Open listing for ${esc(l.label)}"><title>Open supplier listing</title><rect x="${n2(l.x)}" y="${n2(l.y)}" width="${n2(l.w)}" height="${n2(l.h)}" fill="transparent" cursor="pointer"/></a>`);
      continue;
    }
    parts.push(`<g data-callout="${esc(l.targetId)}" role="link" tabindex="0" aria-label="Open drawing ${esc(l.label)}"><title>Open drawing ${esc(l.label)}</title><rect x="${n2(l.x)}" y="${n2(l.y)}" width="${n2(l.w)}" height="${n2(l.h)}" fill="transparent" cursor="pointer"/></g>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${n2(W)} ${n2(H)}" width="${n2(W)}" height="${n2(H)}">${parts.join('')}</svg>`;
}

export { SCHEDULE_SOURCES };
