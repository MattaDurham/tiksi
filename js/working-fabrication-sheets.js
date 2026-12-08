// Build the drawing set from the same purchased packages and allocated pieces as Project Documents.
import { ws } from './store.js';
import { trimForBook } from './job.js';
import { ftin, money } from './trim-estimate.js';
import { shoppingRows } from './shopping-document.js';
import { boardCuts, commonCutDetails, cutEndDetails, stockCutGroups } from './stock-cut-document.js';

const box = { x:.7, y:.68, w:13.1, h:9.65 };
const width = box.w * 72, height = box.h * 72;
const dim = n => Number.isFinite(n) ? ftin({inches:n}) : '—';
const two = (w,h) => dim(w) + ' × ' + dim(h);
const textKey = (jobId,supply) => JSON.stringify([jobId,supply]);
const qty = n => Number(n).toLocaleString('en-US', {maximumFractionDigits:3});
const point = n => Math.round(n * 100) / 100;

// Conservative Helvetica widths avoid cutting off long words and keep pagination identical
// in a headless issue and the on-screen drawing viewer.
function textLength(s, size) {
  let units = 0;
  for (const c of String(s)) units += /[ilI.,:;' !|]/.test(c) ? .3 : /[MW@%]/.test(c) ? .94 : /[A-Z0-9]/.test(c) ? .72 : .59;
  return units * size;
}
function wrap(s, maxWidth, size) {
  const result = [];
  for (const paragraph of String(s ?? '').split('\n')) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      if (!word) continue;
      const joined = line ? line + ' ' + word : word;
      if (textLength(joined,size) <= maxWidth) { line = joined; continue; }
      if (line) result.push(line);
      line = '';
      for (const c of word) {
        if (line && textLength(line + c,size) > maxWidth) { result.push(line); line = ''; }
        line += c;
      }
    }
    result.push(line);
  }
  return result;
}

class Paper {
  constructor(sheets, prefix, title, subtitle, source) {
    this.sheets = sheets; this.prefix = prefix; this.title = title; this.subtitle = subtitle;
    this.source = source;
    this.next();
  }
  next() {
    const number = this.prefix + '-' + String(this.sheets.length + 1).padStart(3,'0');
    this.view = { id:'vp-work-' + number, kind:'fabrication', title:this.title, number:0, showTitle:false, ...box, marks:[] };
    const sheet = { id:'work-sheet-' + number, number, title:this.title, viewports:[this.view] };
    if (this.source) Object.defineProperty(sheet,'stockIndex',{value:{...this.source,boards:new Set(),cuts:new Set()}});
    this.sheets.push(sheet);
    this.y = 3;
    this.paragraph(this.title, {size:18,bold:true});
    this.paragraph(this.subtitle, {size:9,color:'muted'});
    this.rule();
    if (this.notes && wrap(this.notes,width,8.5).length <= 6) this.paragraph(this.notes);
  }
  ensure(points) {
    if (this.y + points <= height) return false;
    this.next(); return true;
  }
  rect(x, y, w, h, color) {
    if (w > 0 && h > 0) this.view.marks.push({kind:'rect', x:point(x), y:point(y), w:point(w), h:point(h), color});
  }
  text(x,y,value,size,opts={}) {
    if (!value) return;
    this.view.marks.push({kind:'text',x:point(x),y:point(y),value:String(value),size,color:'ink',...opts});
  }
  rule() { this.y += 2; this.rect(0,this.y,width,.7,'line'); this.y += 6; }
  paragraph(value, opts = {}) {
    if (!value) return;
    const size = opts.size || 8.5;
    for (const line of wrap(value,width,size)) {
      this.ensure(size + 3);
      this.y += size + 2; this.text(0,this.y,line,size,opts);
    }
    this.y += 3;
  }
  grid(values, fractions, {heading=false, right=[], repeat} = {}) {
    const size = heading ? 7.5 : 8.5, lineH = size + 2.1;
    const cells = values.map((value,i) => {
      const entries = Array.isArray(value) ? value : [{value}];
      return entries.flatMap(entry => wrap(entry.value, width*fractions[i]-9, size)
        .map(line => ({...entry, value:line})));
    });
    const lineCount = Math.max(...cells.map(c => c.length));
    // Individual source fields may contain long field notes. Break a row rather than clipping it.
    let start = 0;
    while (start < lineCount) {
      const space = Math.max(0, Math.floor((height - this.y - 6) / lineH));
      if (space === 0 || (start === 0 && space < Math.min(3,lineCount))) {
        this.next(); if (repeat) repeat(); continue;
      }
      const count = Math.min(space, lineCount-start), rowH = count*lineH + 5;
      if (heading) this.rect(0,this.y,width,rowH,'light');
      let x = 0;
      for (const [i,cell] of cells.entries()) {
        const colWidth = width*fractions[i], aligned = right.includes(i);
        for (let j=0; j<count && start+j<cell.length; j++) {
          const {value, ...options} = cell[start+j];
          if (options.url || options.targetViewportId) {
            options.linkWidth = point(Math.min(colWidth-8,textLength(value,size)));
            options.color = 'muted';
          }
          this.text(aligned ? x+colWidth-5 : x+4, this.y+size+2+j*lineH, value, size,
            {bold:heading, ...(aligned ? {align:'right'} : {}), ...options});
        }
        x += colWidth;
      }
      this.y += rowH; this.rect(0,this.y,width,.45,'line'); this.y += .8; start += count;
      if (start < lineCount) { this.next(); if (repeat) repeat(); }
    }
  }
}

const partCols = [.14,.29,.16,.115,.295];
function boardGroup(paper, stock, lines, roomName) {
  const boards = stock.boards || stock.layout || [];
  const byMark = new Map(lines.map(l => [l.mark,l]));
  const common = commonCutDetails(lines);
  const conditions = ['Stock stations measure from the factory end to the edges of each blank. Dimensions to the nearest 1/16″.',
    Number.isFinite(stock.sawKerfIn ?? stock.kerfIn) && 'Saw kerf ' + dim(stock.sawKerfIn ?? stock.kerfIn),
    Number.isFinite(stock.factoryEndTrimIn) && 'Factory end trim ' + dim(stock.factoryEndTrimIn) + ' each end', common.endTreatment,
    common.preparation,
    common.roughRipWidthIn && 'Standard rough rip ' + dim(common.roughRipWidthIn) + ', exposed face ' + dim(common.exposedWidthIn)].filter(Boolean);
  paper.notes = conditions.join(' · ');
  paper.paragraph(paper.notes);
  for (const board of boards) {
    const parts = boardCuts(board,byMark), length = board.lengthIn ?? stock.lengthIn;
    const drop = board.offcutIn ?? board.remainingIn;
    const status = [board.mark,dim(length)+' stock',Number.isFinite(drop) && dim(drop)+' usable offcut',board.gapIn > 0 && dim(board.gapIn)+' cut spacing'].filter(Boolean).join(' · ');
    function header() {
      paper.paragraph(status, {size:9.5,bold:true});
      paper.sheets.at(-1).stockIndex.boards.add(board.mark);
      if (length > 0 && parts.some(p => Number.isFinite(p.start) && Number.isFinite(p.end))) {
        const top = paper.y + 1;
        paper.rect(0,top,width,12,'light');
        for (const [i,cut] of parts.entries()) {
          if (!Number.isFinite(cut.start) || !Number.isFinite(cut.end)) continue;
          const start = width*Math.max(0,cut.start)/length, span=width*(Math.min(length,cut.end)-Math.max(0,cut.start))/length;
          paper.rect(start,top,span,12,i%2 ? 'alternate' : 'cut');
          if (span >= textLength(cut.mark,6.5)+5) paper.text(start+2,top+8.5,cut.mark,6.5);
        }
        paper.y += 16;
      }
      paper.grid(['Cut mark','Location / part','Stock stations','Finish length','Ends, rips and notches'],partCols,{heading:true});
    }
    paper.ensure(83); header();
    for (const {line,mark,start,end,finished} of parts) {
      const refs = [line.wall, line.openingMark].filter(Boolean).join(' · ');
      paper.grid([mark, [line.name,refs].filter(Boolean).join(' · '),dim(start)+' – '+dim(end),dim(finished),cutEndDetails(line,common)],partCols,{repeat:header});
      paper.sheets.at(-1).stockIndex.cuts.add(mark);
    }
    if (!parts.length) paper.paragraph('Keep whole as spare.');
    paper.y += 5;
  }
  const spare = stock.spareBoards ?? stock.houseSpare ?? (Number.isFinite(stock.allocatedBoards) ? Math.max(0,stock.allocatedBoards-boards.length) : 0);
  if (spare > 0) paper.paragraph('Keep ' + qty(spare) + ' full ' + (spare === 1 ? 'board' : 'boards') + ' in reserve for ' + roomName + '.');
  if (!boards.length) paper.paragraph('Individual board assignments have not been recorded.');
}

function sheetGroup(paper, stock, lines) {
  const bySheet = new Map();
  for (const part of lines) {
    if (part.stockSheet == null) continue;
    if (!bySheet.has(part.stockSheet)) bySheet.set(part.stockSheet,[]);
    bySheet.get(part.stockSheet).push(part);
  }
  const conditions = ['Stock X from left and Y from bottom.', 'Dimensions to the nearest 1/16″.',
    stock.groovePitchIn > 0 && 'Grooves run along the length at ' + dim(stock.groovePitchIn) + ' on center.',
    Number.isFinite(stock.kerfIn) && 'Saw kerf ' + dim(stock.kerfIn) + '.'].filter(Boolean);
  paper.notes = conditions.join(' ');
  paper.paragraph(paper.notes);
  const cols=[.135,.235,.15,.145,.135,.20];
  for (const [n,parts] of [...bySheet].sort(([a],[b]) => a-b)) {
    const tag = 'Sheet ' + n + ' · ' + two(stock.widthIn,stock.lengthIn) + ' stock';
    function header() {
      paper.paragraph(tag, {size:10,bold:true});
      paper.sheets.at(-1).stockIndex.boards.add('Sheet '+n);
      paper.grid(['Cut mark','Location / part','Stock X, Y','Blank W × L','Finish W × L','Factory edge / finish outline'],cols,{heading:true});
    }
    paper.ensure(163);
    const scale = Math.min((width-15)/stock.lengthIn, 84/stock.widthIn);
    if (scale > 0 && Number.isFinite(scale)) {
      const top = paper.y + 2, h=stock.widthIn*scale, w=stock.lengthIn*scale;
      // Rotate the sheet on the page to keep edge positions and long-grain direction legible.
      paper.rect(0,top,w,h,'line'); paper.rect(.75,top+.75,w-1.5,h-1.5,'light');
      parts.forEach((p,i) => {
        const pw=p.blankWidthIn ?? p.widthIn, pl=p.blankLengthIn ?? p.lengthIn;
        if (![p.stockXIn,p.stockYIn,pw,pl].every(Number.isFinite)) return;
        const x=p.stockYIn*scale, y=top+p.stockXIn*scale;
        const short=pw*scale, long=pl*scale;
        paper.rect(x+.2,y+.2,long-.4,short-.4,i%2 ? 'alternate' : 'cut');
        const face = (p.faceRectsIn || []).filter(r=>Array.isArray(r) && r.length===4 && r.every(Number.isFinite));
        if (face.length > 1) {
          paper.rect(x+.2,y+.2,long-.4,short-.4,'paper');
          for (const [left,bottom,right,upper] of face) paper.rect(x+bottom*scale,y+left*scale,(upper-bottom)*scale,(right-left)*scale,'cut');
        }
        const tagFits=long >= textLength(p.mark,6.5)+5;
        if (short >= 9 && long > 10) paper.text(x+2,y+8,tagFits ? p.mark : String(i+1),6.5);
      });
      paper.y += h+4;
      paper.paragraph('Y measures right along the stock length. X measures down from the upper edge of this layout.',{size:7.5,color:'muted'});
    }
    header();
    for (const [i,p] of parts.entries()) {
      const edge = [p.keepLeftFactoryEdge && 'left',p.keepRightFactoryEdge && 'right'].filter(Boolean).join(' and ');
      const faces = (p.faceRectsIn || []).filter(r=>Array.isArray(r) && r.length === 4 && r.every(Number.isFinite));
      const outline = faces.length > 1 ? 'Retain the union, from lower left of finished piece (left, bottom → right, top):\n' + faces.map(r=>r.slice(0,2).map(dim).join(', ')+' → '+r.slice(2).map(dim).join(', ')).join('\n') : '';
      paper.grid([(i+1)+'. '+p.mark,p.name,[p.stockXIn,p.stockYIn].map(dim).join(', '),two(p.blankWidthIn??p.widthIn,p.blankLengthIn??p.lengthIn),two(p.widthIn,p.lengthIn),[edge && 'Keep '+edge+' factory edge',outline].filter(Boolean).join('\n')],cols,{repeat:header});
      paper.sheets.at(-1).stockIndex.cuts.add(p.mark);
    }
    paper.y += 6;
  }
  if (!bySheet.size) paper.paragraph('Individual sheet assignments have not been recorded.');
  if (stock.spareSheets > 0) paper.paragraph('Keep '+qty(stock.spareSheets)+' full '+(stock.spareSheets === 1 ? 'sheet':'sheets')+' in reserve.');
}

function stockPurchases(groups, products) {
  const productById = new Map(products.map(p=>[p.id,p]));
  const lookup = new Map(), cuts = [];
  for (const group of stockCutGroups(groups,products)) {
    const first = group.rooms[0]?.stock;
    if (!first) continue;
    const product = productById.get(first.productId);
    const entry = {stock:first, product};
    for (const {stock,lines,roomName} of group.rooms) {
      const roles = [...new Set(lines.map(line => line.role).filter(Boolean))];
      const role = roles.length === 1 ? roles[0] : stock.kind === 'sheet' ? 'sheet layout' : 'board cuts';
      const title = roomName+' · '+role;
      const compactTitle = textLength(title,9) < 300;
      const paper = new Paper(cuts,'F',compactTitle ? title : 'Stock cuts',
        [!compactTitle && title, group.job.name,group.name].filter(Boolean).join('   ·   '),
        {projectId:group.job.id,roomName,supplyId:group.id,productId:stock.productId});
      if (!entry.number) { entry.number = cuts.at(-1).number; entry.targetViewportId = paper.view.id; }
      if (stock.kind === 'sheet') sheetGroup(paper,stock,lines);
      else boardGroup(paper,stock,lines,roomName);
      entry.lastNumber = cuts.at(-1).number;
    }
    for (const key of [group.id, first.productId, product?.priceSourceUrl,product?.url].filter(Boolean)) lookup.set(textKey(group.job.id,key),entry);
  }
  return {cuts,lookup};
}

function supplied(row, stock) {
  const len = row.lengthIn ?? stock?.lengthIn;
  const pack = stock?.unitsPerPack ?? stock?.boardsPerPackage ?? (stock?.kind === 'sheet' || row.lengthIn ? 1 : null);
  if (!(len > 0) || !(pack > 0) || !(row.buy > 0)) return '';
  const amount = len * pack * row.buy;
  return stock?.kind === 'sheet' && stock.widthIn > 0 ? qty(amount*stock.widthIn/144)+' sf' : qty(amount/12)+' LF';
}

export function workingFabricationSheets(property, job) {
  if (!job?.groups?.length) return [];
  const products = ws.data?.products || [];
  const listings = [...products.filter(p => p.propertyIds?.includes(property.id)), ...products.filter(p => !p.propertyIds?.length)];
  const {cuts, lookup} = stockPurchases(job.groups,products);
  const rows = shoppingRows(job.groups, group => trimForBook(group.root,p => p.selected));
  const missing = job.groups.flatMap(g=>(g.root.unpricedRequiredProducts || []).map(id => products.find(p=>p.id===id)?.name || id));
  if (!rows.length && !cuts.length && !missing.length) return [];
  const order = [];
  const paper = new Paper(order,'M','Shopping list','Whole purchase units for the selected work on '+property.name+'. Product links open the dated seller listings. Stock references open the cutting sheets.');
  const cols=[.34,.07,.12,.08,.095,.18,.115], numbers=[1,3,4];
  function header() { paper.grid(['Product / model','Buy','Purchase unit','Each','Extended','Seller / price date','Stock cut sheets'],cols,{heading:true,right:numbers}); }
  if (missing.length) paper.paragraph('Required material excluded from priced purchases: '+[...new Set(missing)].join(' · '),{bold:true});
  header();
  for (const row of rows) {
    const stocks = row.uses.map(use=>lookup.get(textKey(use.id,use.supply)) || lookup.get(textKey(use.id,row.url))).filter(Boolean);
    const stock = stocks[0]?.stock;
    const item = stocks[0]?.product || (row.productId && products.find(p => p.id === row.productId))
      || (row.url && listings.find(p => p.priceSourceUrl === row.url || p.url === row.url));
    const model = item?.model && !row.name.toLowerCase().includes(item.model.toLowerCase()) ? 'Model '+item.model : '';
    const amount = supplied(row,stock);
    const refs = [...new Map(stocks.map(s=>[s.number,s])).values()];
    const reference = s => s.lastNumber === s.number ? s.number : s.number+' – '+s.lastNumber;
    const identity = [{value:row.name,bold:true,url:row.url}];
    if (model) identity.push({value:model,url:row.url});
    if (row.availability) identity.push({value:row.availability,color:'muted'});
    const cells = [identity,qty(row.buy),[row.package,amount].filter(Boolean).join('\n'),money(row.price),
      money(row.extension),[row.store,row.date].filter(Boolean).join('\n'),refs.map(s=>({value:reference(s),targetViewportId:s.targetViewportId}))];
    paper.grid(cells,cols,{right:numbers,repeat:header});
  }
  paper.ensure(35); paper.rule();
  paper.paragraph((missing.length ? 'Priced purchases before tax   ' : 'Purchases before tax   ')+money(rows.reduce((total,r)=>total+r.extension,0)),{size:12,bold:true});
  return [...order,...cuts];
}
