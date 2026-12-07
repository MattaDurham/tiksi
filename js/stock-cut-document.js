// The stock allocation is the source of the cut sequence, kerf and offcut.
// A package is a purchase unit. Its individual boards retain separate cutting marks.
import { escapeHtml as esc } from './store.js';
import { ftin, money } from './trim-estimate.js';
import { safeUrl } from './material-identity.js';

const dim = v => Number.isFinite(v) ? ftin({ inches: v }) : '—';
const cell = value => '<td>' + esc(value) + '</td>';
const table = (headers, body) => '<table><thead><tr>' + headers.map(h => '<th>' + esc(h) + '</th>').join('') +
  '</tr></thead><tbody>' + body + '</tbody></table>';

export function stockAnchor(projectId, supplyId) {
  return 'cuts-' + [projectId, supplyId].map(v => encodeURIComponent(String(v))).join(':');
}

export function cutEndDetails(line, common = {}) {
  const notes = [];
  if (line.preparation && line.preparation !== common.preparation) notes.push(line.preparation);
  if (line.squareBlankBeforeMiterIn > 0) notes.push('Crosscut square blank to ' + dim(line.squareBlankBeforeMiterIn) + ' before cutting the miter.');
  if (line.roughRipWidthIn > 0 && (common.roughRipWidthIn == null || Math.abs(common.roughRipWidthIn - line.roughRipWidthIn) > .001 || Math.abs(common.exposedWidthIn - line.exposedWidthIn) > .001)) notes.push('Rough rip ' + dim(line.roughRipWidthIn) + ' · exposed face ' + dim(line.exposedWidthIn));
  else if (line.ripWidthIn > 0) notes.push('Rip to ' + dim(line.ripWidthIn));
  if (line.endTreatment && line.endTreatment !== common.endTreatment) notes.push(line.endTreatment);
  if (line.endLeft || line.endRight) notes.push([line.endLeft, line.endRight].map((v,i) => v && (i ? 'Right ' : 'Left ') + v).filter(Boolean).join(' · '));
  for (const notch of line.notches || []) {
    notes.push('Notch ' + dim(notch.widthIn) + ' × ' + dim(notch.heightIn) + ', left ' + dim(notch.leftIn) + ', bottom ' + dim(notch.bottomIn));
  }
  return notes.join(' ');
}

export function boardCuts(board, byMark) {
  return (board.cuts || []).map(record => {
    const c = typeof record === 'string' ? {mark: record} : record;
    const line = byMark.get(c.mark) || c;
    const start = c.startIn ?? c.atIn ?? line.stockStartIn;
    const finished = line.lengthIn ?? c.lengthIn;
    const used = c.stockUseIn ?? line.stockUseIn ?? finished;
    return {line, mark:c.mark, start, end:c.endIn ?? (start + used), finished};
  });
}

function boardCard(board, stock, byMark, roomName, common) {
  const length = board.lengthIn ?? stock.lengthIn;
  const parts = boardCuts(board, byMark);
  const segments = parts.map((cut, i) => {
    if (!Number.isFinite(cut.start) || !Number.isFinite(cut.end) || !length) return '';
    const left = Math.max(0, 100 * cut.start / length), width = 100 * (cut.end - cut.start) / length;
    return '<span style="left:' + left + '%;width:' + width + '%" title="' + esc(cut.mark) + '">' +
      (width > 3 ? i+1 : '') + '</span>';
  }).join('');
  const drop = board.offcutIn ?? board.remainingIn;
  const rows = parts.map(({line,mark,start,end,finished}, i) => '<tr>' +
    [i+1, mark, line.name || '', dim(start) + ' – ' + dim(end), dim(finished), cutEndDetails(line,common)].map(cell).join('') + '</tr>').join('');
  const gap = board.gapIn > 0 ? ' · Cut spacing ' + dim(board.gapIn) : '';
  return '<section class="cu-board"><h5>' + esc(board.mark) + ' · ' + esc(dim(length)) + '</h5>' +
    '<p class="cu-stats">' + esc(roomName) + (Number.isFinite(drop) ? ' · Usable offcut ' + esc(dim(drop)) : '') + esc(gap) + '</p>' +
    (parts.length ? (segments ? '<div class="cu-strip" aria-label="Cut order along the stock">' + segments + '</div>' : '') +
      table(['#','Cut mark','Location / part','Stock stations','Finish length','Cut details'], rows) : '<p>Keep whole as spare.</p>') + '</section>';
}

function sheetCard(number, stock, parts, roomName) {
  const width = stock.widthIn, length = stock.lengthIn;
  const blocks = parts.map((p, i) => {
    const w = p.blankWidthIn ?? p.widthIn, h = p.blankLengthIn ?? p.lengthIn;
    if (![p.stockXIn,p.stockYIn,w,h].every(Number.isFinite)) return '';
    const x = p.stockXIn, y = length - p.stockYIn - h;
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"/>' +
      '<text x="' + (x+w/2) + '" y="' + (y+h/2) + '">' + (i+1) + '</text>';
  }).join('');
  const rows = parts.map((p, i) => {
    const edge = [p.keepLeftFactoryEdge && 'left',p.keepRightFactoryEdge && 'right'].filter(Boolean).join(' and ');
    const face = (p.faceRectsIn || []).filter(r => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite));
    const layout = face.length > 1 ? '<details><summary>Finish outline</summary><p>Retain the union of these rectangles. X and Y are measured from the lower left of the finished piece.</p>' +
      table(['Left','Bottom','Right','Top'],face.map(rect => '<tr>' + rect.map(n => cell(dim(n))).join('') + '</tr>').join('')) + '</details>' : '';
    return '<tr>' + [i+1, p.mark, p.name, dim(p.stockXIn) + ', ' + dim(p.stockYIn),
      dim(p.blankWidthIn ?? p.widthIn) + ' × ' + dim(p.blankLengthIn ?? p.lengthIn),
      dim(p.widthIn) + ' × ' + dim(p.lengthIn)].map(cell).join('') +
      '<td>' + esc(edge ? 'Keep ' + edge + ' factory edge' : '') + layout + '</td></tr>';
  }).join('');
  return '<section class="cu-board"><h5>Sheet ' + esc(number) + ' · ' + esc(dim(width) + ' × ' + dim(length)) + '</h5>' +
    '<p>' + esc(roomName) + ' · X from the left edge, Y from the bottom edge.' +
    (stock.groovePitchIn > 0 ? ' Grooves run along the length at ' + esc(dim(stock.groovePitchIn)) + ' on center.' : '') + '</p>' +
    (blocks ? '<svg class="cu-sheet" viewBox="0 0 ' + width + ' ' + length + '" aria-label="Sheet cutting layout">' + blocks + '</svg>' : '') +
    table(['#','Cut mark','Location / part','X, Y','Blank W × L','Finished W × L','Edges and outline'], rows) + '</section>';
}

export function commonCutDetails(lines) {
  const first = lines[0] || {}, common = {};
  if (first.endTreatment && lines.every(p => p.endTreatment === first.endTreatment)) common.endTreatment = first.endTreatment;
  if (first.preparation && lines.every(p => p.preparation === first.preparation)) common.preparation = first.preparation;
  const full = lines.find(p => p.roughRipWidthIn > 0 && Math.abs(p.roughRipWidthIn - p.stockWidthIn) < .001);
  if (full) { common.roughRipWidthIn = full.roughRipWidthIn; common.exposedWidthIn = full.exposedWidthIn; }
  return common;
}

function roomStock(stock, takeoff, roomName) {
  const lines = takeoff.lines;
  const byMark = new Map(lines.map(p => [p.mark,p]));
  const boards = stock.boards || stock.layout || [];
  const common = commonCutDetails(lines);
  let layouts = boards.map(b => boardCard(b,stock,byMark,roomName,common)).join('');
  let spare = stock.spareBoards ?? (Number.isFinite(stock.allocatedBoards) ? Math.max(0,stock.allocatedBoards - boards.length) : 0);
  if (stock.kind === 'sheet') {
    const sheets = new Map();
    for (const piece of lines) if (piece.stockSheet != null) {
      if (!sheets.has(piece.stockSheet)) sheets.set(piece.stockSheet, []);
      sheets.get(piece.stockSheet).push(piece);
    }
    layouts = [...sheets].sort(([a],[b]) => a-b).map(([n,parts]) => sheetCard(n, stock, parts, roomName)).join('');
    spare = stock.spareSheets || 0;
  }
  const unassigned = layouts ? '' : '<p>No individual cuts recorded for this stock.</p>';
  const kerf = stock.sawKerfIn ?? stock.kerfIn;
  const conditions = [Number.isFinite(kerf) && 'Saw kerf ' + dim(kerf),
    Number.isFinite(stock.factoryEndTrimIn) && 'Trim ' + dim(stock.factoryEndTrimIn) + ' at each stock end',
    spare > 0 && 'Keep ' + spare + ' full ' + (stock.kind === 'sheet' ? 'sheet' : 'board') + (spare === 1 ? '' : 's') + ' in reserve'
  ].filter(Boolean);
  if (common.roughRipWidthIn) conditions.push('Standard rough rip ' + dim(common.roughRipWidthIn) + ' · exposed face ' + dim(common.exposedWidthIn) + '. Exceptions appear on the cut row.');
  if (common.endTreatment) conditions.push(common.endTreatment);
  if (common.preparation) conditions.push(common.preparation);
  return '<h4>' + esc(roomName) + '</h4>' + (conditions.length ? '<p>' + esc(conditions.join(' · ')) + '</p>' : '') + layouts + unassigned;
}

function nativeStock(trim, room) {
  if (!Array.isArray(trim?.boards) || !room.trim?.length) return [];
  const rooms = new Set(room.trim.map(r => r.name));
  const stocks = new Map();
  for (const b of trim.boards.filter(b => rooms.has(b.room))) {
    if (!stocks.has(b.product)) stocks.set(b.product,{supplyId:b.product,productId:b.product,name:b.short,boards:[],lines:[],
      sawKerfIn:trim.constants?.kerf,factoryEndTrimIn:trim.constants?.trim});
    const stock = stocks.get(b.product);
    const cuts = b.cuts.map(c => ({ mark:c.mark,atIn:c.at,stockUseIn:c.use }));
    stock.lines.push(...b.cuts.map(c => ({mark:c.mark,productId:b.product,name:c.name,lengthIn:c.lin,endLeft:c.endL,endRight:c.endR})));
    stock.boards.push({mark:b.key,cuts,lengthIn:b.stockIn,offcutIn:b.drop,gapIn:b.gap});
  }
  return [...stocks.values()];
}

export function stockCutGroups(groups, products = [], options = {}) {
  const sections = [];
  const productById = new Map(products.map(p => [p.id, p]));
  for (const job of groups) {
    if (options.projectId && job.root.id !== options.projectId) continue;
    const byStock = new Map();
    for (const room of job.rooms) {
      if (room.project?.selected === false) continue;
      const takeoff = room.project?.scopeTakeoff;
      const stocks = [...(takeoff?.stock || [])];
      if (!takeoff?.includesNativeTrim) stocks.push(...nativeStock(job.trim,room));
      for (const stock of stocks) {
        if (options.productId && stock.productId !== options.productId) continue;
        if (options.supplyId && stock.supplyId !== options.supplyId) {
          // Drawn-trim catalog IDs and a project's supply IDs can identify the same listing.
          const catalogUrl = job.trim?.catalog?.[options.supplyId]?.url;
          if (!catalogUrl || catalogUrl !== productById.get(stock.productId)?.url) continue;
        }
        const id = stock.supplyId || stock.productId;
        if (!byStock.has(id)) {
          const product = productById.get(stock.productId);
          const purchase = job.supplyOrder?.rows?.find(row => row.id === id);
          const title = purchase?.product || product?.name || stock.name || id || 'Stock';
          const identity = [title];
          for (const field of [product?.brand, product?.model]) {
            if (field && !identity.join(' ').toLowerCase().includes(String(field).toLowerCase())) identity.push(field);
          }
          const listing = safeUrl(purchase?.priceSourceUrl || purchase?.url || product?.priceSourceUrl || product?.url);
          byStock.set(id, {name:identity.join(' · '), listing, purchase, rooms:[]});
        }
        const lines = (stock.lines || takeoff?.lines || []).filter(line => line.productId === stock.productId);
        byStock.get(id).rooms.push({ stock, lines, roomName: room.name });
      }
    }
    for (const [id, group] of byStock) sections.push({ ...group, id, job: job.root });
  }
  return sections;
}

export function stockCutDocument(groups, products = [], options = {}) {
  const sections = stockCutGroups(groups, products, options).map(group => {
    const label = esc(group.name), order = group.purchase;
    const title = group.listing ? '<a href="' + esc(group.listing) + '" target="_blank" rel="noopener">' + label + '</a>' : label;
    const source = [order?.store, order?.priceCheckedAt || order?.seen,
      order?.price > 0 && group.listing && money(order.price) + ' per ' + (order.package || 'unit')].filter(Boolean).join(' · ');
    return '<section id="' + esc(stockAnchor(group.job.id,group.id)) + '"><h2>' + title +
      '</h2><p>' + esc(group.job.name) + '</p>' + (source ? '<p>' + esc(source) + '</p>' : '') +
      group.rooms.map(({stock, lines, roomName}) => roomStock(stock, {lines}, roomName)).join('') + '</section>';
  });
  const html = '<article class="jd-cuts"><h1>Stock cut list</h1>' + (sections.length ?
    '<p>Stock stations are measured from the factory end to the edges of each assigned blank. Finish lengths are shown separately. Dimensions are rounded to the nearest 1/16″.</p>' +
    sections.join('') : '<p>No cut layout recorded for the selected stock.</p>') + '</article>';
  return { html, css: cutStyle };
}

const cutStyle = `
.jd-cuts {background:#fff;color:#18221f;padding:18px;font:10pt/1.4 system-ui;overflow-wrap:anywhere}
.jd-cuts :is(h2,h4,h5) {break-after:avoid;margin-bottom:.3em}
.jd-cuts h2 {font-size:16pt;margin-top:1.5em}.jd-cuts h4 {font-size:14pt}.jd-cuts h5 {font-size:11pt}
.jd-cuts p {margin:.35em 0 .8em}.jd-cuts .cu-board {border-top:1px solid #aeb6ad;margin:.8em 0;break-inside:avoid}
.jd-cuts table {width:100%;border-collapse:collapse;font-size:9pt}.jd-cuts td,.jd-cuts th {padding:4px;text-align:left;vertical-align:top;border-bottom:1px solid #c3c9c4}
.jd-cuts th {font-size:8pt}.jd-cuts tr {break-inside:avoid}.jd-cuts thead {display:table-header-group}
.cu-strip {height:17px;position:relative;border:1px solid #59645a;background:#eeeae1;margin:.3em 0;print-color-adjust:exact}
.cu-strip span {position:absolute;top:0;height:100%;background:#9fc1af;color:#101b15;border-right:1px solid #45564c;box-sizing:border-box;text-align:center;font:11px/17px system-ui;overflow:hidden}
.cu-sheet {width:110px;border:1px solid #626d65;display:block;margin:.5em 0;background:#eeeae1;print-color-adjust:exact}
.cu-sheet rect {fill:#bfdbcb;stroke:#45564c;stroke-width:.2}.cu-sheet text {font:2.5px system-ui;fill:#111;text-anchor:middle;dominant-baseline:middle}
@media print {
.jd-cuts {padding:0;font:9pt/1.18 Arial,sans-serif}
.jd-cuts .cu-board {padding:.18em 0;margin:.35em 0}
.jd-cuts .cu-board h5 {display:inline;margin:0;font-size:9.2pt}
.jd-cuts .cu-board .cu-stats {display:inline;margin-left:1em;font-size:8pt}
.jd-cuts .cu-strip {height:8px;margin:2px 0}
.jd-cuts .cu-strip span {font-size:7px;line-height:8px}
.jd-cuts .cu-board td,.jd-cuts .cu-board th {padding:1px 3px;font:8pt/1.13 Arial,sans-serif}
.jd-cuts .cu-board th {font-weight:bold}
.jd-cuts details::details-content {display:contents;content-visibility:visible}.jd-cuts .cu-strip,.jd-cuts .cu-sheet {-webkit-print-color-adjust:exact;print-color-adjust:exact}}
`;
