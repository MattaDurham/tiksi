// A dated layout supplies the paper positions and typography. All amounts and option text
// on its working cover come from the checked job. The source sheet is never modified.
import { jobAmounts } from './job.js';
import { isoToday } from './store.js';
import { normalizeViewport } from './doc-sets.js';
import { PROPOSAL_DEFAULTS } from './job-documents.js';

const cash = n => n < 0 ? '−' + cash(-n) : Number(n).toLocaleString('en-US', {style:'currency', currency:'USD'});
const cents = n => Math.round((n + Number.EPSILON*Math.max(1,Math.abs(n)))*100);
const number = n => Number(n.toFixed(3)).toLocaleString('en-US', {maximumFractionDigits:3});
const colors = { room:'#e2e6e7', green:'#dce9e2', blue:'#dce6ef', sand:'#eee4d8', total:'#d7e3e3',
  stripe:'#f1f3f2', subtotal:'#e0e9e8', vertical:'#b0bbba', horizontal:'#d1d7d5' };
const days = hours => hours > 0 && hours < 1 ? '<0.25' : number(Math.round(hours / 8 * 4) / 4);
const pt = 72;

function lines(value, width, size) {
  const limit = width * pt / (size * .52);
  return String(value ?? '').split('\n').flatMap(p => {
    const out = []; let line = '';
    for (const word of p.split(/\s+/).filter(Boolean)) {
      if (line && line.length + word.length + 1 > limit) { out.push(line); line = ''; }
      line += (line ? ' ' : '') + word;
    }
    return [...out, line];
  });
}

function text(sheet, label, value, box, size, { right, target, min = size, id } = {}) {
  const [x,y,w,h] = box, content = String(value ?? '');
  const longest = Math.max(0, ...content.split(/\s+/).map(word=>word.length));
  while (size > min && (lines(content,w,size).length * size * 1.3 > h * pt + size * .3 || longest * size * .52 > w * pt)) {
    size = Math.max(min, size - .25);
  }
  const v = { id:id || sheet.id + '-t' + sheet.viewports.length, kind:'text', title:label, text:content, x,y,w,h,
    fontSize:size, number:0, showTitle:false };
  if (right) v.textAlign = 'right';
  if (target) v.targetViewportId = target;
  sheet.viewports.push(v);
  return v;
}

function namedSlots(template) {
  const source = (template.sheets || []).find(s => s.number === 'G-001');
  return new Map((source?.viewports || []).map(v => [v.title, v]));
}

function originalSlot(sheet, slots, name, value, fallbackBox, size, options) {
  const base = slots.get(name);
  return text(sheet, name, value, base ? [base.x,base.y,base.w,base.h] : fallbackBox, base?.fontSize || size, options);
}

function compact(value, width, font, maxLines = 1) {
  const words = lines(value, width - .015, font);
  if (words.length <= maxLines && words.every(s => s.length * font * .52 <= width * pt)) return String(value);
  const out = words.slice(0, maxLines);
  const max = Math.max(2, Math.floor(width * pt / (font * .52)) - 1);
  out[out.length - 1] = out.at(-1).slice(0, max).replace(/[ ,·–-]+$/, '') + '…';
  return out.join('\n');
}

function cropAndPhoto(sheet, property, options, selection, slots) {
  const photos = property.photos || [];
  const source = [...slots.values()].find(v => v.kind === 'image' && v.showTitle !== false);
  const projectView = source?.photoId && source.photoId !== property.briefPhotoId &&
    photos.some(p => p.id === source.photoId && p.mime?.startsWith('image/'));
  const candidates = [options.photoBySelection?.[selection],
    projectView && {photoId:source.photoId,caption:[source.title,'Previously issued view'].filter(Boolean).join(' · '),crop:source.crop},
    {photoId:property.briefPhotoId,caption:'Client reference photograph',crop:property.briefPhotoCrop}];
  const selected = candidates.find(c => c?.photoId && photos.some(p => p.id === c.photoId));
  if (!selected) return;
  const extra = options.secondaryPhotoBySelection?.[selection];
  const paired = options.roomPricingSheet && extra?.photoId && photos.some(p => p.id === extra.photoId);
  const bounds = options.roomPricingSheet
    ? {x:7.27,y:.76,w:6.35,h:paired ? 4.23 : 5.7}
    : source || {x:7.27,y:.62,w:6.35,h:3.55};
  const add = (photo, number, id, box) => sheet.viewports.push(normalizeViewport({
    ...box,id,kind:'image',showTitle:true,number,page:1,title:photo.caption || 'Selected design',photoId:photo.photoId,crop:photo.crop,
  }));
  add(selected,1,source?.id || 'approved-cover-photo',bounds);
  if (paired) add(extra,2,'approved-cover-secondary-photo',{...bounds,y:5.55});
}

function comparison(sheet, job, rooms, labels, warnings, discounted) {
  // The grouped header and alternating bands were printed on the approved layout. Rebuild them
  // at the current group widths; a static colored background cannot follow checked options.
  const x = .84, y = 4.95, roomW = 2.02, totalW = 1.51, netW = discounted ? 1.29 : 0;
  const groupSpan = 9.24 - netW, w = roomW + groupSpan + netW + totalW;
  const headerH = .60, step = .326, bodyY = y + headerH;
  const columns = job.groups.map((g, i) => ({ name:labels[i], indices:[i] }));
  if (columns.length > 3) columns.splice(2, columns.length - 2,
    { name:(columns.length - 2) + ' additional projects', indices:columns.slice(2).flatMap(c => c.indices) });
  const groups = columns.length, groupW = groupSpan / Math.max(1,groups), marks = [];
  const groupMetrics = discounted ? ['Materials','Days*','Gross labor','Discounted labor'] : ['Materials','Days*','Gross labor'];
  const widths = discounted ? [.27,.15,.29,.29] : [.40,.225,.375];
  const combinedX = x + roomW + groupSpan;
  const highlight = ['#e0ebe3','#e0e9f1','#ece7d6'];
  const rect = (rx,ry,rw,rh,color) => marks.push({kind:'rect',x:(rx-x)*pt,y:(ry-y)*pt,w:rw*pt,h:rh*pt,color});
  const data = rooms.map(r => ({name:r.name, parts:r.parts}));
  if (data.length > 5) {
    const rest = data.splice(4);
    data.push({name:rest.length + ' additional work areas',parts:job.groups.map((_,i) => rest.flatMap(r => r.parts[i]))});
  }
  const subtotal = {name:'Project subtotal', parts:job.groups.map(g => [g])};
  // The subtotal holds the same last line of the approved table for a partial-room selection.
  const table = Array.from({length:5}, (_,i) => data[i] || null).concat(subtotal);
  const tableH = headerH + table.length * step;
  rect(x,y,roomW,headerH,colors.room);
  columns.forEach((c,i) => rect(x + roomW + i*groupW, y, groupW,headerH,[colors.green,colors.blue,colors.sand][i]));
  rect(combinedX+netW,y,totalW,headerH,colors.total);
  table.forEach((r,j) => {
    const top = bodyY + j*step;
    if (r === subtotal || j % 2) rect(x,top,w,step,r === subtotal ? colors.subtotal : colors.stripe);
  });
  if (discounted) {
    const combinedTint = '#c6dcd2';
    columns.forEach((_, i) => rect(x+roomW+(i+1-widths.at(-1))*groupW,y+.24,groupW*widths.at(-1),tableH-.24,highlight[i]));
    rect(combinedX,y,netW,tableH,combinedTint);
    rect(combinedX+netW,y,.013,tableH,colors.vertical);
  }
  table.forEach((_,j) => rect(x,bodyY+j*step,w,.009,colors.horizontal));
  for (let i=0;i<=groups;i++) rect(x+roomW+i*groupW,y,.013,tableH,colors.vertical);
  sheet.viewports.push({id:'approved-cover-room-bands',kind:'fabrication',title:'Room comparison bands',
    x,y,w,h:tableH,showTitle:false,number:0,marks});
  text(sheet,'Room column','Room',[x+.09,5.01,roomW-.15,.21],10.5);
  const totalX=combinedX+netW;
  text(sheet,'Room total column',warnings.length ? 'Priced subtotal' : 'Room total',[totalX+.06,5.01,totalW-.08,.22],10.5,{min:9});
  text(sheet,'Room total basis','After discount + tax',[totalX+.05,5.28,totalW-.07,.20],8.1);
  if (discounted) {
    text(sheet,'Combined labor heading','Combined labor',[combinedX+.04,5.01,netW-.08,.22],9.1,{min:8});
    text(sheet,'Combined labor basis','After discount',[combinedX+.04,5.28,netW-.08,.22],8.1,{right:true});
  }
  function subcell(column, j, value, top, size, label) {
    const fraction = widths.slice(0,j).reduce((a,b)=>a+b,0);
    const left=x+roomW+(column+fraction)*groupW, width=widths[j]*groupW;
    text(sheet,label,value,[left+.012,top,width-.12,.24],size,{right:true,min:7});
  }
  columns.forEach((c,i) => {
    text(sheet,'Selected project',compact(c.name, groupW-.14,10.5,1),[x+roomW+i*groupW+.09,5.01,groupW-.14,.22],10.5);
    groupMetrics.forEach((v,j) => subcell(i,j,v,5.28,discounted ? 8 : 9,'Project column'));
  });
  table.forEach((r,j) => {
    if (!r) return;
    const top=5.59+j*step;
    text(sheet,'Room',compact(r.name,roomW-.12,9.8),[x+.09,top,roomW-.12,.25],9.8);
    const amounts = r === subtotal ? job : jobAmounts(r.parts.flat());
    const combinedCents = cents(amounts.labor.likely-amounts.discount.likely);
    const partsByColumn = columns.map(col => col.indices.flatMap(index => r.parts[index]));
    const lastUsed = partsByColumn.findLastIndex(parts => parts.length);
    let usedCents = 0;
    partsByColumn.forEach((parts,i) => {
      const a = parts.length ? jobAmounts(parts) : null;
      const cells = a ? [cash(a.materials),days(a.hours.likely),cash(a.labor.likely)] : ['—','—','—'];
      if (discounted) {
        // The displayed contributions must add to the displayed net labor.
        const contribution = !a ? 0 : i === lastUsed ? combinedCents-usedCents : cents(a.labor.likely-a.discount.likely);
        usedCents += contribution;
        cells.push(a ? cash(contribution/100) : '—');
      }
      cells.forEach((value,k) => subcell(i,k,value,top,discounted ? 9.15 : 10,['Materials and supplies','Gross labor days','Gross labor','Discounted labor'][k]));
    });
    if (discounted) text(sheet,'Combined discounted labor',cash(combinedCents/100),
      [combinedX+.04,top,netW-.11,.25],9.4,{right:true,min:8});
    const total = amounts.price.likely;
    text(sheet,'Installed room amount',cash(total),[totalX+.06,top,totalW-.18,.25],10.5,{right:true,min:9});
  });
}

const coverIndexLimit = 30;
const supplementTitles = new Map([
  ['G-003','Proposal change log'], ['G-004','Full drawing index'],
  ['G-101','Scope and room pricing'], ['G-201','Work schedule'],
]);

function indexRows(sheets, source) {
  const base = sh => sh.number.split('.')[0];
  function sheetTitle(sh) {
    if (supplementTitles.has(base(sh))) return supplementTitles.get(base(sh));
    const old = source.get('Index title '+sh.number);
    if (old && source.get('sheet:'+sh.number)?.title === sh.title) return old.text;
    if (sh.title === 'Chair rail and wall panel options') return 'Rail and panel options';
    return sh.indexTitle || sh.title;
  }
  let rows = sheets.map((sh,i) => ({ first:sh, last:sh, firstPage:i+1, lastPage:i+1, title:sheetTitle(sh) }));
  // Merge only adjacent sheets about the same subject. The visible page range stays exact
  // and the link always lands on that subject's first sheet in the current selection.
  function mergeRuns(key, caption, bounded = false) {
    if (rows.length <= coverIndexLimit) return;
    const result = [];
    let reduction = rows.length - coverIndexLimit;
    for (let i=0;i<rows.length;) {
      const name = key(rows[i].first);
      let end = i+1;
      while (name && end<rows.length && key(rows[end].first) === name) end++;
      const count = end-i;
      const slots = bounded ? Math.max(1,count-reduction) : 1;
      for (let n=0;n<slots;n++) {
        const from=i+Math.floor(n*count/slots), to=i+Math.floor((n+1)*count/slots)-1;
        const a=rows[from], b=rows[to];
        result.push(from===to ? a : {...a,last:b.last,lastPage:b.lastPage,title:caption(name,a,b)});
      }
      reduction=Math.max(0,reduction-(count-slots));
      i=end;
    }
    rows=result;
  }

  mergeRuns(base,(_,a)=>a.title);
  const stockSubject = sh => {
    if (!sh.number.startsWith('F-')) return '';
    const role = sh.title.split(' · ').at(-1);
    if (role === 'board cuts') return 'Individual board cuts';
    if (role === 'sheet layout') return 'Sheet cutting layouts';
    if (role === sh.title) return sh.title;
    return role[0].toUpperCase()+role.slice(1)+' cuts';
  };
  mergeRuns(sh=>sh.number.startsWith('M-') && sh.title === 'Shopping list' ? sh.title : stockSubject(sh),name=>name);
  mergeRuns(sh=>/^Cut list\s*[|·]/i.test(sh.title) && 'Room cut lists',name=>name);
  mergeRuns(sh=>/^Stock layout\s*[|·]/i.test(sh.title) && 'Room stock layouts',name=>name);

  // Larger sets may need a broader stock entry or several adjacent architectural sheets
  // on one line. Retain each general supplement as its own linked entry.
  mergeRuns(sh=>sh.number.startsWith('F-') && 'Board and sheet cuts',name=>name);
  function rangeTitle(_,a,b) {
    const first=a.title.replace(/\s+\d+$/,'');
    const last=b.title.replace(/\s+\d+$/,'');
    return first===last ? first : a.title+' – '+b.title;
  }
  const discipline = sh => sh.number.split('-')[0];
  const canGroup = sh => !supplementTitles.has(base(sh)) && !/^G-00[12]$/.test(base(sh));
  mergeRuns(sh=>canGroup(sh) && /^[A-Z]+-\d/.exec(sh.number)?.[0],rangeTitle,true);
  mergeRuns(sh=>canGroup(sh) && discipline(sh),rangeTitle,true);
  // A custom template may use many unrelated sheet prefixes. Its real titles and page
  // ranges remain accessible; the full-index entry still keeps a direct page target.
  mergeRuns(sh=>canGroup(sh) && 'other',rangeTitle,true);

  return rows.map(r => {
    const first = r.first.number, last = r.last.number, prefix = discipline(r.first)+'-';
    const numberLabel = base(r.first)===base(r.last) ? first :
      first+'–'+(last.startsWith(prefix) ? last.slice(prefix.length) : last);
    return {number:numberLabel, title:r.title,
      page:r.firstPage===r.lastPage ? String(r.firstPage) : r.firstPage+'–'+r.lastPage,
      target:r.first.viewports[0]?.id};
  });
}

function addIndex(sheet, slots, sheets) {
  originalSlot(sheet,slots,'Sheet index','DRAWING INDEX',[14.105,2.79,2.25,.2],10);
  for(const [title,value,x] of [['Index SHEET','SHEET',14.105],['Index TITLE','TITLE',14.63],['Index PAGE','PAGE',16.115]]) {
    originalSlot(sheet,slots,title,value,[x,3.046,.40,.2],6.35);
  }
  indexRows([sheet,...sheets],slots).forEach((r,i) => {
    const top=3.259+i*.168, boxH=.152;
    text(sheet,'Index number',r.number,[14.105,top,.51,boxH],7.25,{target:r.target,min:5.45});
    text(sheet,'Index title',compact(r.title,1.47,6.65),[14.63,top,1.47,boxH],7.3,{target:r.target,min:6.65});
    text(sheet,'Index page',r.page,[16.095,top,.35,boxH],7.1,{target:r.target,min:5.5});
  });
}

function priceSummary(sheet, job, warnings, rooms, sheets, options) {
  const top = options.roomPricingSheet ? 6.25 : 7.86;
  text(sheet,'Price summary','PRICE SUMMARY',[.84,top,6.1,.25],11.5);
  if (options.paymentSchedule !== false) text(sheet,'Payment schedule','PAYMENT SCHEDULE',[7.28,7.86,5.65,.25],11.5);
  const shared = k => job.groups.every(g => g.settings[k] === job.settings[k]);
  const price = job.price.likely;
  const entries = [
    ['Materials and supplies',cash(job.materials)],['Labor effort (rounded)',days(job.hours.likely)+' days'],
    ['Labor before discount',cash(job.labor.likely)],
  ];
  if (job.itemCost.likely) entries.push(['Other installed work',cash(job.itemCost.likely)]);
  if (job.contingency.likely) entries.push(['Contingency',cash(job.contingency.likely)]);
  if (job.markup.likely) entries.push(['Overhead and profit',cash(job.markup.likely)]);
  if (job.discount.likely) entries.push(['Labor discount'+(shared('discount') ? ' ('+number(job.settings.discount*100)+'%)' : ''),cash(-job.discount.likely)]);
  entries.push(['Sales tax on materials'+(shared('taxRate') ? ' ('+number(job.settings.taxRate*100)+'%)' : ''),cash(job.tax)],
    [warnings.length ? 'Subtotal of priced work' : 'Project total after discount and tax',cash(price)]);
  const step=Math.min(.265,1.6 / Math.max(1,entries.length-1));
  entries.forEach(([label,value],i) => {
    const topRow=top+.28+i*step, size=i===entries.length-1 ? 12 : Math.min(10.8,step*53);
    text(sheet,'Cost basis',label,[.85,topRow,4.85,.22],size);
    text(sheet,'Cost amount',value,[5.08,topRow,1.44,.22],size,{right:true,min:9});
  });
  if (warnings.length) {
    text(sheet,'Missing prices','The estimate has outstanding product prices.',options.roomPricingSheet ? [.84,8.55,5.8,.3] : [7.28,8.14,6.1,.5],10.8);
    text(sheet,'Required products',compact(warnings.join(' '),6.1,9.4,4),options.roomPricingSheet ? [.84,8.91,6.1,.75] : [7.28,8.78,6.1,.75],9.4);
    return;
  }
  const frac=job.root.proposal?.deposit ?? options.deposit ?? PROPOSAL_DEFAULTS.deposit;
  const cents=Math.round(price*100), deposit=Math.round(cents*frac);
  if (options.paymentSchedule !== false) for(const [i,[label,value]] of [[number(frac*100)+'% deposit on signing',deposit],['Balance on completion',cents-deposit]].entries()) {
    text(sheet,'Payment term',label,[7.28,8.14+i*.265,4.7,.23],10.8);
    text(sheet,'Payment amount',cash(value/100),[12.02,8.14+i*.265,1.45,.23],10.8,{right:true,min:9});
  }
  const roomCents=rooms.reduce((total,r)=>total+Math.round(jobAmounts(r.parts.flat()).price.likely*100),0);
  const note = roomCents !== cents ? 'Room amounts rounded separately add to '+cash(roomCents/100)+'. The project total uses unrounded values and rounds once.' :
    'Room totals include the labor discount and sales tax. The project total uses unrounded amounts.';
  const moved=options.roomPricingSheet;
  text(sheet,'Room rounding',note,moved ? [.84,8.43,5.85,.52] : [7.28,8.95,6.12,.5],9.6);
  const locator=sheets.find(s=>s.number===(moved || 'A-101')) || sheets.find(s=>s.number.startsWith('A-1'));
  if (locator) text(sheet,'Schedule reference',locator.number+(moved ? ' has room pricing and the work schedule.' : ' shows the selected rooms and work schedule.'),
    moved ? [.84,9.02,5.85,.28] : [7.28,9.56,6.12,.28],9.6,{target:locator.viewports[0]?.id});
}

const comparisonBasis = discounted => discounted
  ? '* Labor effort in 8-hour days, rounded to quarter days. Labor columns balance to cents. Prices use exact hours. Room totals include materials, discounted labor and tax.'
  : '* Labor effort in 8-hour days, rounded to the nearest quarter day. Materials include supplies. Prices use exact hours. Room totals include discount and tax.';

export function addApprovedRoomPricing(sheet, job, rooms, config, warnings) {
  const labels=job.groups.map(g => config.projects?.[g.root.id]?.label || g.root.name);
  const discounted=config.discountedLaborColumns === true;
  text(sheet,'Selected projects by room','SELECTED PROJECTS BY ROOM',[.84,1.48,7,.28],11.5);
  const table={id:sheet.id+'-pricing',viewports:[]};
  comparison(table,job,rooms,labels,warnings,discounted);
  sheet.viewports.push(...table.viewports.map(v=>({...v,id:v.id==='approved-cover-room-bands' ? sheet.id+'-room-bands' : v.id,y:v.y-3.15})));
  text(sheet,'Comparison basis',comparisonBasis(discounted),[.84,4.46,12.77,.32],9.1,{min:8.3});
}

export function approvedCover(property, job, template, rooms, warnings = [], allSheets = []) {
  const slots=namedSlots(template), source=(template.sheets || []).find(s=>s.number==='G-001');
  for(const s of template.sheets || []) slots.set('sheet:'+s.number,s);
  const sheet={id:'work-sheet-G-001',number:'G-001',title:source?.title || 'Project summary and drawing index',viewports:[]};
  const config=template.cover || {};
  // A short, approved cover description belongs to the project scope it was written for.
  // When the owner edits the scope, the working drawing immediately uses the new wording.
  const groupInfo=job?.groups.map(g => {
    const info=config.projects?.[g.root.id] || {}, basis=info.source, terms=g.root.proposal || {};
    if (basis && 'notes' in basis && basis.notes!==(g.root.notes || '')) return {revised:true,scope:g.root.notes};
    if (basis && (basis.name!==g.root.name || ['description','included','excluded'].some(k=>(basis[k]||'')!==(terms[k]||'')))) return {revised:true};
    return info;
  }) || [];
  const revised=groupInfo.some(i=>i.revised), names=job?.groups.map((g,i)=>groupInfo[i].label || g.root.name) || [];
  const key=job?.groups.map(g=>g.root.id).sort().join('|') || '';
  const configured=!revised && config.titlesBySelection?.[key];
  const titles=groupInfo.map((m,i)=>m.title || names[i]);
  const title=configured || (titles.length<=3 ? titles.join(' and ') : config.title) || 'Selected project work';
  originalSlot(sheet,slots,'Project address',property.name.toUpperCase(),[.82,.66,12.5,.5],15,{id:'work-sheet-G-001-v1'});
  originalSlot(sheet,slots,'Set title',compact(title,6.4,18),[.8,1.03,6.43,.6],24,{min:18});
  originalSlot(sheet,slots,'Summary title','Project summary',[.84,1.65,6.35,.5],19.5);
  if (!job) {
    originalSlot(sheet,slots,'Scope heading','SCOPE OF WORK',[.84,2.15,6.35,.5],10);
    originalSlot(sheet,slots,'Scope of work','No projects or rooms are selected in Estimate.',[.84,2.39,6.35,.92],10.5);
    addIndex(sheet,slots,allSheets);
    return sheet;
  }
  const projectText=job.groups.flatMap((g,i) => {
    const info=groupInfo[i], base=info.scope || g.root.proposal?.description || g.root.proposal?.scopeStatements?.[0] || g.root.proposal?.included || g.root.name;
    const roomIds=new Set(g.rooms.map(r=>r.project?.roomId).filter(Boolean));
    return [base,...Object.entries(info.scopeByRoom || {}).filter(([id])=>roomIds.has(id)).map(([,note])=>note)];
  });
  const scope=rooms.length || job.price.likely ? (!revised && config.scopeSummaryBySelection?.[key] || projectText.join(' ')) : 'Select rooms or enter project-wide work in Estimate.';
  const excludesNewCasing=groupInfo.some(g=>g.includesCasing);
  const exclusions=(!revised && (excludesNewCasing ? config.exclusionsWithCasing : config.exclusions)) ||
    [...new Set(job.groups.map(g=>g.root.proposal?.excluded).filter(Boolean))].join(' ');
  const finish=revised ? job.groups.map(g=>g.root.proposal?.finish).filter(Boolean).join(' ') :
    config.finish || groupInfo.map(g=>g.finish).filter(Boolean).join(' ');
  const protection=finish || (revised ? 'See the revised project scope for protection and finish.' : '');
  if (config.roomPricingSheet) {
    text(sheet,'Scope heading','SCOPE OF WORK',[.84,2.25,5.85,.24],11.5);
    text(sheet,'Scope of work',scope,[.84,2.60,5.85,1.20],11.25,{min:10.5});
    text(sheet,'Protection and finish',protection,[.84,3.90,5.85,.63],10.75,{min:10});
    text(sheet,'Exclusions heading','EXCLUSIONS',[.84,4.78,5.85,.25],11.5);
    text(sheet,'Scope exclusions',exclusions,[.84,5.14,5.85,.78],10.75,{min:10});
  } else {
    originalSlot(sheet,slots,'Scope heading','SCOPE OF WORK',[.84,2.15,6.35,.5],10);
    originalSlot(sheet,slots,'Scope of work',compact(scope,6.30,10.25,4),[.84,2.39,6.35,.92],10.5,{min:10});
    originalSlot(sheet,slots,'Protection and finish',protection,[.84,3.16,6.35,.55],10.5);
    originalSlot(sheet,slots,'Exclusions heading','EXCLUSIONS',[.84,3.71,6.35,.5],10);
    originalSlot(sheet,slots,'Scope exclusions',compact(exclusions,6.30,10.25,3),[.84,3.94,6.35,.67],10.5,{min:9.6});
    originalSlot(sheet,slots,'SELECTED PROJECTS BY ROOM','SELECTED PROJECTS BY ROOM',[.84,4.61,7,.5],12);
    const dateText='Estimate dated '+new Date(isoToday()+'T12:00:00').toLocaleDateString('en-US',{month:'long',day:'numeric'});
    text(sheet,'Estimate date',dateText,[11.36,4.64,2.26,.30],9.3,{right:true,min:8});
    const discounted=config.discountedLaborColumns === true;
    comparison(sheet,job,rooms,names,warnings,discounted);
    text(sheet,'Comparison basis',comparisonBasis(discounted),[.84,7.60,12.77,.22],9.3,{min:8.3});
  }
  cropAndPhoto(sheet,property,config,key,slots);
  priceSummary(sheet,job,warnings,rooms,allSheets,config);
  for(const [name,fallback] of [['Draft for review','Confirm field dimensions before releasing stock.'],['Field note','Print at 100% for the stated scales.']]) {
    const left=name==='Draft for review';
    originalSlot(sheet,slots,name,slots.get(name)?.text || fallback,[left ? .84 : 7.24,10.05,left ? 6.05 : 6.34,.5],8.6);
  }
  addIndex(sheet,slots,allSheets);
  return sheet;
}
