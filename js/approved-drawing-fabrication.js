// The approved room cut and stock layouts use the measured pieces and purchase order
// from the current jobs. F-series destinations come from those same allocated boards.
import { ws } from './store.js';
import { trimForBook } from './job.js';
import { money } from './trim-estimate.js';
import { stockCutGroups, boardCuts } from './stock-cut-document.js';
import { shoppingRows } from './shopping-document.js';

const PT = 72;
const number = n => Number(n).toLocaleString('en-US',{maximumFractionDigits:2});
const compact = value => String(value || '').trim();
function inch(value) {
  if (!Number.isFinite(value)) return '—';
  const ticks = Math.round(Math.abs(value)*16), whole = Math.floor(ticks/16), remainder = ticks%16;
  const divisor = [8,4,2,1].find(n=>remainder%n===0);
  return (value<0 && ticks>0?'−':'') + (whole || !remainder ? whole : '') +
    (remainder ? (whole?' ':'')+remainder/divisor+'/'+16/divisor : '')+'″';
}

function page(template, sheetNumber, title, introduction) {
  const original = (template?.sheets || []).find(s=>s.number===sheetNumber);
  const made = {id:original?.id || 'approved-fab-'+sheetNumber,number:sheetNumber,title,viewports:[]};
  const heading = original?.viewports?.find(v=>v.title==='Sheet heading');
  const intro = original?.viewports?.find(v=>v.title==='Sheet introduction');
  note(made,title,heading?.x??.8,heading?.y??.75,12.8,.53,heading?.fontSize??23);
  if (heading?.id) made.viewports[0].id=heading.id;
  note(made,introduction,intro?.x??.82,intro?.y??1.34,12.75,.55,intro?.fontSize??11);
  return made;
}
function note(sh,value,x,y,w,h,size,target) {
  const id = sh.id+'-v'+(sh.viewports.length+1);
  const v={id,kind:'text',text:String(value??''),x,y,w,h,fontSize:size,title:'',showTitle:false,number:0};
  if (target) v.targetViewportId=target;
  sh.viewports.push(v);
  return id;
}
function graphic(sh,title,x,y,w,h) {
  const view={id:sh.id+'-v'+(sh.viewports.length+1),kind:'fabrication',showTitle:false,number:0,title,x,y,w,h,marks:[]};
  sh.viewports.push(view);
  return view;
}
function rect(v,x,y,w,h,color) {
  if ([x,y,w,h].every(Number.isFinite) && x>=0 && y>=0 && w>0 && h>0) v.marks.push({kind:'rect',x,y,w,h,color});
}
function label(v,x,y,value,size=8,extra={}) {
  if (value) v.marks.push({kind:'text',x,y,value:String(value),size,color:'ink',...extra});
}
function linkLabel(v,x,y,s,width,size,target,url) {
  label(v,x,y,s,size,{color:'muted',...(url?{url,linkWidth:width}:target?{targetViewportId:target,linkWidth:width}:{})});
}
const firstId = sh => sh?.viewports?.[0]?.id;
const key = (...parts) => JSON.stringify(parts);
const titleCase = s => s.charAt(0).toUpperCase()+s.slice(1);
function stockRole(stock,lines) {
  if (lines.length && lines.every(p=>p.kind==='backing')) return 'Backing';
  const roles = [...new Set(lines.map(p=>p.role).filter(Boolean))];
  if (roles.length===1) {
    if (/backing/i.test(roles[0])) return 'Backing';
    return titleCase(roles[0]);
  }
  if (stock.kind==='sheet') return 'Sheet';
  if (lines.some(p=>p.kind==='panel')) return 'Plank';
  return 'Board';
}
function evenly(grouped,limit) {
  const found=[];
  for (let row=0; found.length<limit; row++) {
    const before=found.length;
    for (const items of grouped) if (items[row] && found.length<limit) found.push(items[row]);
    if (before===found.length) break;
  }
  return found;
}
function detailLookup(detailSheets) {
  const map = new Map();
  for (const sh of detailSheets) {
    const src=sh.stockIndex;
    if (!src) continue;
    const k=key(src.projectId,src.roomName,src.supplyId);
    if (!map.has(k)) map.set(k,{pages:[],boards:new Map(),cuts:new Map()});
    const entry=map.get(k);
    entry.pages.push(sh);
    for (const b of src.boards) if (!entry.boards.has(b)) entry.boards.set(b,sh);
    for (const c of src.cuts) if (!entry.cuts.has(c)) entry.cuts.set(c,sh);
  }
  return map;
}
function range(pages=[]) {
  if (!pages.length) return '';
  return pages[0].number + (pages.length>1?'–'+pages.at(-1).number:'');
}
function cardsFor(group,record,refs) {
  const {stock,lines}=record, role=stockRole(stock,lines);
  const byMark=new Map(lines.map(l=>[l.mark,l]));
  if (stock.kind==='sheet') {
    const sheets=new Map();
    for (const line of lines) if (line.stockSheet!=null) {
      if (!sheets.has(line.stockSheet)) sheets.set(line.stockSheet,[]);
      sheets.get(line.stockSheet).push({line,mark:line.mark,finished:line.lengthIn});
    }
    return [...sheets].sort(([a],[b])=>a-b).map(([n,parts])=>{
      const mark='Sheet '+n;
      return {mark,alias:mark,role,stock,sheet:true,parts,group,refs};
    });
  }
  return (stock.boards||stock.layout||[]).map((board,i)=>({
    mark:board.mark,alias:role+' '+(i+1),role,stock,board,parts:boardCuts(board,byMark),group,refs,
  }));
}
function roomData(property,job,template,detailSheets) {
  const groups=stockCutGroups(job.groups,ws.data?.products || []), refs=detailLookup(detailSheets), result=[];
  const configured=template.fabrication?.rooms || [];
  const shapeRooms=(template.sheets||[]).filter(sh=>/^A-60[1-9]$/.test(sh.number)).map(sh=>{
    const name=sh.title.split('|').at(-1).trim();
    return {name,cutSheet:sh.number,stockSheet:'A-'+(Number(sh.number.slice(2))+20)};
  });
  const available=configured.length?configured:shapeRooms;
  let unassigned=0;
  const occupied = new Set(available.flatMap(v=>[v.cutSheet,v.stockSheet]));
  for (const jobGroup of job.groups) for (const item of jobGroup.rooms) {
    if (item.project?.selected===false) continue;
    const id=item.project?.roomId || item.project?.scopeTakeoff?.source?.roomId;
    const name=property.rooms?.find(r=>r.id===id)?.name || item.name;
    let room=result.find(r=>id ? r.id===id : r.name===name);
    if (!room) {
      let spec=available.find(r=>id && r.roomId===id || r.name===name);
      if (!spec) {
        let cutSheet,stockSheet;
        do { unassigned++; cutSheet='A-601.'+unassigned; stockSheet='A-621.'+unassigned; } while (occupied.has(cutSheet)||occupied.has(stockSheet));
        spec={cutSheet,stockSheet};
      }
      room={...spec,id,name,stockGroups:[],criteria:[],records:[]}; result.push(room);
    }
    room.records.push({projectId:jobGroup.root.id,room:item});
    for (const g of groups.filter(g=>g.job.id===jobGroup.root.id)) for (const rec of g.rooms.filter(r=>r.roomName===item.name)) {
      const index=refs.get(key(g.job.id,rec.roomName,g.id));
      room.stockGroups.push({group:g,record:rec,role:stockRole(rec.stock,rec.lines),index,cards:cardsFor(g,rec,index)});
    }
  }
  return result.sort((a,b)=>a.cutSheet.localeCompare(b.cutSheet,undefined,{numeric:true}));
}
function compactEnd(line,side,reference) {
  const end=compact(side==='left'?line.endLeft:line.endRight) || compact(line.endTreatment);
  if (/miter|mitre/i.test(end)) {
    const angle=end.match(/\d+(?:\.\d+)?°?/);
    return (angle?Number.parseFloat(angle[0])+'° ':'')+'miter';
  }
  if (/^square|^sq$/i.test(end)) return /butt/i.test(end)?'Sq butt':'Sq';
  if (/scarf/i.test(end)) return 'Scarf';
  if (/cope/i.test(end)) return 'Cope';
  if (/field|check|verify/i.test(end)) return 'Field-fit';
  if (end && end.length<14) return end;
  if (line.scope==='stair' && /field[- ]fit|adjust .* on site|locate solid backing/i.test(line.basis || '')) return 'Field-fit';
  if (line.keepLeftFactoryEdge && side==='left' || line.keepRightFactoryEdge && side==='right') return 'Factory';
  return reference || 'See detail';
}
function diagram(sh,card,box,dimensions=false) {
  const v=graphic(sh,'Stock layout '+card.mark,...box);
  const W=v.w*PT,H=v.h*PT;
  const target=firstId(card.refs?.boards.get(card.mark));
  if (card.sheet) {
    const w=card.stock.widthIn,l=card.stock.lengthIn;
    if (!(w>0 && l>0)) return;
    const scale=Math.min(W/l,(H-11)/w);
    rect(v,0,8,l*scale,w*scale,'line');
    rect(v,.6,8.6,l*scale-1.2,w*scale-1.2,'light');
    for (const [i,cut] of card.parts.entries()) {
      const p=cut.line,x=p.stockYIn*scale,y=8+p.stockXIn*scale,bw=(p.blankLengthIn??p.lengthIn)*scale,bh=(p.blankWidthIn??p.widthIn)*scale;
      rect(v,x+.3,y+.3,bw-.6,bh-.6,i%2?'alternate':'cut');
      if (bw>24 && bh>8) label(v,x+1,y+7,String(i+1),6.8);
    }
    linkLabel(v,0,6.7,card.alias+'   '+inch(w)+' × '+inch(l),W,6.7,target);
    return;
  }
  const length=card.board.lengthIn??card.stock.lengthIn;
  if (!(length>0)) return;
  const barY=15, barH=dimensions?13:10;
  const marks=card.parts.map(c=>c.mark);
  const context=dimensions?card.alias+'   '+card.mark:card.alias+'   '+marks.join(' · ');
  linkLabel(v,0,8,context.length*4.3<W?context:card.alias+'   '+card.mark,W,7.2,target);
  rect(v,0,barY,W,barH,'line'); rect(v,.6,barY+.6,W-1.2,barH-1.2,'light');
  for (const p of card.parts) {
    if (![p.start,p.end].every(Number.isFinite)) continue;
    const x=W*Math.max(0,p.start)/length,end=W*Math.min(length,p.end)/length,span=end-x;
    rect(v,x,barY,span,barH,'muted'); rect(v,x+.65,barY+.65,span-1.3,barH-1.3,'cut');
    if (dimensions && span>p.mark.length*3.9+4) label(v,x+2,barY+9,p.mark,6.5);
    if (dimensions && span>inch(p.finished).length*4.3+4) label(v,x+2,barY+barH+10,inch(p.finished),7);
  }
  if (dimensions) {
    const drop=card.board.offcutIn??card.board.remainingIn;
    const dropText=Number.isFinite(drop)?'   ·   Usable offcut '+inch(drop):'';
    label(v,0,Math.min(H-2,barY+barH+23),inch(length)+' stock'+dropText,7);
  }
}
function fieldLines(room) {
  const prep=[...new Set(room.stockGroups.flatMap(g=>g.record.lines.map(l=>l.preparation).filter(Boolean)))];
  return prep;
}
function piecesOf(room) {
  const shelves=room.stockGroups.map(g=>{
    const list=g.cards.flatMap(card=>card.parts.map(c=>({...c,card,stockGroup:g})));
    const byWall=new Map();
    for (const c of list) {
      const where=[c.line.scope==='stair'?'stair':'level', c.line.wallId || c.line.wall || c.line.sourceSection || ''].join('|');
      if (!byWall.has(where)) byWall.set(where,[]);
      byWall.get(where).push(c);
    }
    const buckets=[...byWall.entries()].sort(([a],[b])=>Number(b.startsWith('stair|'))-Number(a.startsWith('stair|')));
    const special=p=>Boolean(p.line.squareBlankBeforeMiterIn || p.line.rev16Marks?.length>1 || p.line.notches?.length || p.line.faceRectsIn?.length>1);
    for (const [,pieces] of buckets) pieces.sort((a,b)=>Number(special(b))-Number(special(a)));
    return evenly(buckets.map(([,items])=>items),list.length);
  });
  return {all:shelves.flat(),sample:evenly(shelves,24)};
}
function cutPage(room,template) {
  const {all,sample}=piecesOf(room);
  const sourcePieces=room.stockGroups.flatMap(g=>g.record.lines);
  const counted=sourcePieces.reduce((sum,line)=>sum+(line.quantity??1),0);
  const sh=page(template,room.cutSheet,'Cut list | '+room.name,
    'Inches to the nearest 1/16″. Board offsets start at the factory end. Sheet X and Y start at lower left. Wall marks refer to the elevations.');
  const header=['MARK','WALL','STOCK','OFFSET','CUT','LEFT END','RIGHT END'];
  const xs=[.84,2.25,2.84,3.85,4.76,5.65,6.66], widths=[1.35,.54,.98,.85,.84,.96,.91];
  header.forEach((s,i)=>note(sh,s,xs[i],1.96,widths[i],.30,8.4));
  const step=Math.min(.38,6.78/Math.max(1,sample.length-1));
  sample.forEach((p,i)=>{
    const ref=p.card.refs?.cuts.get(p.mark), wall=room.elevations?.[p.line.wallId] || room.wallMarks?.[p.line.wall] || p.line.wall || p.line.openingMark || p.line.detailSheet || (p.line.scope==='stair'?'Stair':'—');
    const offset=p.card.sheet ? [p.line.stockXIn,p.line.stockYIn].map(inch).join(', ') : inch(p.start);
    const cells=[p.mark,wall,p.card.alias,offset,inch(p.finished),compactEnd(p.line,'left',ref?.number),compactEnd(p.line,'right',ref?.number)];
    cells.forEach((val,j)=>{
      const size=Math.max(6.3,Math.min(8.35,(widths[j]*PT-2)/Math.max(1,String(val).length*.58)));
      note(sh,val,xs[j],2.34+i*step,widths[j],Math.max(step,.31),size,j===0?firstId(ref):null);
    });
  });
  if (!all.length) note(sh,'No stock assignments recorded for this room.',.84,2.34,6.46,.6,10);
  note(sh,'BOARD AND SHEET CUTS  /  LEFT TO RIGHT',7.79,1.96,5.75,.34,8.4);
  const examples=evenly(room.stockGroups.map(g=>g.cards),10);
  const chosen=examples.some(c=>c.sheet)?examples.slice(0,6):examples;
  const cardStep=Math.min(.82,5.55/Math.max(1,chosen.length));
  chosen.forEach((card,i)=>diagram(sh,card,[7.79,2.30+i*cardStep,5.71,cardStep-.035]));
  const groups=room.stockGroups;
  const statsY=8.23;
  groups.slice(0,6).forEach((g,i)=>{
    const pages=range(g.index?.pages);
    const hasArea=g.record.lines.length && g.record.lines.every(l=>l.kind==='panel' && Number.isFinite(l.areaSf));
    const measure=hasArea?g.record.lines.reduce((n,l)=>n+l.areaSf*(l.quantity??1),0):
      g.record.lines.reduce((n,l)=>n+(l.installedLengthIn??l.lengthIn??0)*(l.quantity??1)/12,0);
    const desc=g.role+'   ·   '+g.cards.length+' layouts   ·   '+g.record.lines.length+' cuts   ·   '+number(measure)+(hasArea?' net sq ft':' LF')+(pages?'   ·   '+pages:'');
    note(sh,desc,7.79,statsY+i*.24,5.8,.27,8.15,firstId(g.index?.pages[0]));
  });
  const unallocated=counted-all.length;
  const more=unallocated>0?'   '+unallocated+' piece(s) have no recorded stock assignment.':'';
  note(sh,sample.length+' of '+counted+' room cuts shown.'+more+'   '+room.stockSheet+' gives board stations. The F sheets carry every recorded assignment. A-630 gives the order.',.82,9.86,12.85,.5,9.2);
  return sh;
}
function stockPage(room,template) {
  const groups=room.stockGroups, total=groups.reduce((n,g)=>n+g.cards.length,0);
  const cards=evenly(groups.map(g=>{
    const stair=g.cards.find(c=>c.board?.scope==='stair' || c.parts.some(p=>p.line.scope==='stair'));
    return stair?[g.cards[0],stair,...g.cards.filter(c=>c!==g.cards[0] && c!==stair)].filter((c,i,list)=>list.indexOf(c)===i):g.cards;
  }),12);
  const sh=page(template,room.stockSheet,'Stock layout | '+room.name,
    'Each diagram shows one allocated board or sheet. Start from the factory end. Shaded pieces are cuts. The pale end is remaining stock.');
  const leftCount=Math.ceil(cards.length/2);
  cards.forEach((card,i)=>{
    const x=i<leftCount?.85:7.33, y=1.98+(i%leftCount)*1.15;
    const positions=card.parts.map(p=>p.mark+' @ '+(card.sheet?[p.line.stockXIn,p.line.stockYIn].map(inch).join(', '):inch(p.start)));
    const ref=card.refs?.boards.get(card.mark);
    const limit=86; let excerpt='';
    for (const pos of positions) {
      if ((excerpt+pos).length>limit) { excerpt+='   …'; break; }
      excerpt+=(excerpt?'   /   ':'')+pos;
    }
    note(sh,excerpt || 'Full spare stock',x,y,6.15,.39,7.5,firstId(ref));
    diagram(sh,card,[x,y+.27,6.14,.84],true);
  });
  if (!total) note(sh,'No individually allocated boards or sheets recorded for this room.',.85,2.03,12.5,.5,10);
  const prep=fieldLines(room);
  if (prep.length) note(sh,prep.join(' '),.85,9.0,12.7,.57,9);
  const fullPages=groups.flatMap(g=>g.index?.pages || []);
  const links=graphic(sh,'Complete stock layouts',.85,9.37,12.67,.44);
  label(links,0,9,'STOCK DETAIL',8,{bold:true});
  fullPages.forEach((p,i)=>linkLabel(links,74+i%18*44,9+Math.floor(i/18)*11,p.number,34,8,firstId(p)));
  const summary=cards.length+' of '+total+' stock layouts shown. '+room.cutSheet+' gives marked room cuts. The numbered stock detail sheets show the full cut sequence and field treatments.';
  note(sh,summary,.82,9.86,12.75,.5,9);
  return sh;
}

function selectedCriteria(template,rooms) {
  const pairs=rooms.flatMap(r=>r.records.map(s=>[r.id,s.projectId]));
  return (template.fabrication?.releaseCriteria || []).filter(criterion=>pairs.some(([room,project])=>
    (!criterion.roomIds?.length || criterion.roomIds.includes(room)) &&
    (!criterion.projectIds?.length || criterion.projectIds.includes(project)))).map(c=>c.text).filter(Boolean);
}
function purchaseData(job,rooms) {
  const purchased=shoppingRows(job.groups,g=>trimForBook(g.root,p=>p.selected));
  const parts=rooms.flatMap(r=>r.stockGroups);
  const rows=[];
  for (const row of purchased) {
    const linkedGroups=parts.filter(g=>row.uses.some(use=>use.id===g.group.job.id && (
      use.supply===g.group.id || g.group.listing && g.group.listing===row.url || row.productId && row.productId===g.record.stock.productId)));
    const linked=linkedGroups[0];
    if (!linked && !row.uses.some(use=>use.hasCuts)) continue;
    const stock=linked?.record.stock;
    const len=row.lengthIn??stock?.lengthIn;
    const per=stock?.unitsPerPack??stock?.boardsPerPackage??1;
    const pieces=per*row.buy;
    let supplied=row.package;
    if (stock?.kind==='sheet' && stock.widthIn>0 && len>0) supplied=inch(stock.widthIn)+' × '+inch(len)+'\n'+number(pieces*stock.widthIn*len/144)+' gross sq ft';
    else if (len>0) supplied=number(pieces)+' × '+number(len/12)+' ft\n'+number(pieces*len/12)+' linear ft';
    const roles=[...new Set(linkedGroups.map(g=>g.role))];
    rows.push({row,supplied,linked,roles,rank:linked?parts.indexOf(linked):parts.length});
  }
  const total=list=>list.reduce((n,r)=>n+r.extension,0);
  return {rows:rows.sort((a,b)=>a.rank-b.rank),stockCost:total(rows.map(v=>v.row)),allCost:total(purchased)};
}
function orderPages(job,rooms,template,details) {
  const {rows,stockCost,allCost}=purchaseData(job,rooms), released=selectedCriteria(template,rooms);
  const missing=[...new Set(job.groups.flatMap(g=>g.root.unpricedRequiredProducts||[]))].map(id=>ws.data?.products?.find(p=>p.id===id)?.name || id);
  const perPage=5, count=Math.max(1,Math.ceil(rows.length/perPage)), pages=[];
  const shopping=details.find(s=>/^M-/.test(s.number));
  for(let i=0;i<count;i++) {
    const sheetNo=i?'A-630.'+(i+1):'A-630';
    const sh=page(template,sheetNo,'Material order and field release','Whole purchase units for '+rooms.length+' selected '+(rooms.length===1?'room':'rooms')+'. Select a supplier listing for the exact product. Quantities are ordered once across the selected work.');
    const xs=[.85,5.05,6.96,9.75,11.81], widths=[4.08,1.8,2.55,1.82,1.7];
    ['PRODUCT','ORDER','STOCK SUPPLIED','UNIT PRICE','EXTENDED'].forEach((v,j)=>note(sh,v,xs[j],2.18,widths[j],.45,10));
    const chunk=rows.slice(i*perPage,(i+1)*perPage), step=chunk.length<=4?1.15:.91;
    chunk.forEach(({row,supplied,linked,roles},j)=>{
      const y=2.5+j*step, titleSize=row.name.length>43?9.9:11.4;
      const name=[roles.join(' and '),row.name].filter(Boolean).join('\n');
      note(sh,name,xs[0],y,widths[0],.56,titleSize);
      const stock=linked?.record.stock;
      const unit=stock?.unit || (stock?.kind==='sheet'?'sheet':row.package);
      const pack=stock?.unitsPerPack??stock?.boardsPerPackage??1;
      const unitLabel=stock?.kind==='board' && pack===1?'board':stock?.kind==='sheet' && pack===1?'sheet':unit;
      const unitWords=/^\d/.test(unitLabel||'')?row.package:(unitLabel||'unit')+(row.buy!==1 && !/(s|each)$/i.test(unitLabel||'')?'s':'');
      note(sh,number(row.buy)+' '+unitWords,xs[1],y,widths[1],.6,11.4);
      note(sh,supplied,xs[2],y,widths[2],.72,11.2);
      const pricedUnit=pack===1 && (stock?.kind==='sheet' || stock?.kind==='board')?stock.kind:
        /box/i.test(row.package)?'box':/pack/i.test(row.package)?'pack':'unit';
      note(sh,money(row.price)+' / '+pricedUnit,xs[3],y,widths[3],.45,12);
      note(sh,money(row.extension),xs[4],y,widths[4],.45,12);
      let seller=row.store || '';
      if (!seller && row.url) { try { seller=new URL(row.url).hostname; } catch { seller='Product listing'; } }
      const supplier=[seller,row.date].filter(Boolean).join(' · ');
      const source=graphic(sh,'Seller listing',xs[0],y+.56,6.2,.29);
      linkLabel(source,0,8,supplier || 'Product record',Math.min(435,Math.max(50,supplier.length*4.8)),8.2,null,row.url);
    });
    const final=i===count-1;
    if (final) {
      note(sh,'TRIM AND PANEL STOCK SUBTOTAL',.85,7.18,6.3,.48,13);
      note(sh,money(stockCost),11.81,7.18,1.72,.5,13);
      const purchases='Other purchased materials and supplies   '+money(allCost-stockCost)+'\nAll purchases before tax   '+money(allCost);
      note(sh,purchases,.85,7.79,6.04,.75,11,firstId(shopping));
      const rates=[...new Set(job.groups.map(g=>g.settings?.laborRate).filter(Number.isFinite))];
      const discounts=[...new Set(job.groups.map(g=>g.settings?.discount).filter(Number.isFinite))];
      const taxes=[...new Set(job.groups.map(g=>g.settings?.taxRate).filter(Number.isFinite))];
      const terms=[rates.length===1 && 'Gross labor '+money(rates[0])+'/h',discounts.length===1 && 'labor discount '+number(discounts[0]*100)+'%',taxes.length===1 && 'materials tax '+Number((taxes[0]*100).toFixed(4))+'%'].filter(Boolean).join(' · ');
      const total=Number.isFinite(job.price?.likely)?(missing.length?'Subtotal of priced work':'Installed total after discount and tax')+'   '+money(job.price.likely):'';
      note(sh,[terms,total].filter(Boolean).join('\n'),.85,8.67,6.25,.83,9.8);
      const conditions=[...released];
      if(missing.length) conditions.unshift('Priced subtotal excludes required '+missing.join(', ')+'.');
      if(!conditions.length) conditions.push('Verify field dimensions, openings and support before cutting. Match purchased stock to the listed model and purchase unit.');
      const release='FIELD RELEASE\n'+conditions.join(' ');
      // Long project-specific release conditions continue on the following sheet.
      const max=610, short=release.length<=max?release:'FIELD RELEASE\n'+(conditions.find(s=>s.length<=200)||'Verify field conditions before cutting.')+' Additional checks on A-630.R.';
      note(sh,short,7.37,7.79,6.13,1.78,9.8);
      if(release.length>max) {
        let follow;
        for (let n=0;n<conditions.length;n++) {
          if (n%6===0) {
            const no=n?'A-630.R'+(n/6+1):'A-630.R';
            follow=page(template,no,'Field release checks','Verify the conditions applicable to the selected rooms and options before ordering and cutting.');
            pages.push(follow);
          }
          note(follow,conditions[n],.85,2.20+(n%6)*1.09,12.55,.98,12);
        }
      }
    }
    const foot=shopping?shopping.number+' lists all purchased materials and supplies. The F sheets give the cut sequence, station, kerf and offcut for the selected stock.':'The F sheets give the recorded cut assignments for the selected stock.';
    note(sh,foot,.82,9.86,12.78,.5,9.5,firstId(shopping));
    pages.push(sh);
  }
  return pages.sort((a,b)=>a.number.localeCompare(b.number,undefined,{numeric:true}));
}
export function approvedFabricationSheets(property,job,template,detailSheets=[]) {
  if (!job?.groups?.length || !template) return [];
  const rooms=roomData(property,job,template,detailSheets), measured=rooms.filter(r=>r.stockGroups.length);
  if (!measured.length) return [];
  return [...measured.map(r=>cutPage(r,template)),...measured.map(r=>stockPage(r,template)),...orderPages(job,rooms,template,detailSheets)];
}
