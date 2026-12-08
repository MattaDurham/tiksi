// Option profiles, dated merchant offers, and the portrait register belong to the drawing template.
const dollars = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD'});
const ink = '#17312d', accent = '#205b51', rule = '#b7c9c0';
const money = n => dollars.format(n);

function line(marks,x,y,value,size,options = {}) {
  marks.push({kind:'text',x,y,value,size,color:ink,...options});
}

function ruleAt(marks,x,y,width) {
  marks.push({kind:'rect',x,y,w:width,h:.65,color:rule});
}

function paragraph(marks,x,y,lines,size,leading,options) {
  for (const value of lines || []) {
    line(marks,x,y,value,size,options);
    y += leading;
  }
  return y;
}

function diagram(marks,art,x,y,width,height) {
  if (!art?.w || !art.h) return;
  const scale = Math.min(width/art.w,height/art.h);
  const ox = x + (width-art.w*scale)/2, oy = y + (height-art.h*scale)/2;
  for (const s of art.shapes) {
    const mark = {kind:s.kind,x:ox+s.x*scale,y:oy+s.y*scale,w:s.w*scale,h:s.h*scale,color:s.color};
    if (s.kind === 'polygon') mark.points = s.points.map(p => p.map(n => n*scale));
    marks.push(mark);
  }
}

// Quantities are cut-list purchase units by room. Price breaks apply to each seller's package.
function offerFor(offer, roomIds) {
  if (!offer.url || !offer.date || !Number.isFinite(offer.price) || offer.price <= 0) return null;
  const qty = Object.entries(offer.roomQuantities)
    .filter(([id]) => !roomIds.size || roomIds.has(id)).reduce((n,[,q]) => n+q,0);
  if (!qty) return null;
  const tier = offer.tiers?.find(t => t.minQty <= qty && (t.maxQty == null || qty <= t.maxQty));
  return {qty, rate:tier?.price ?? offer.price};
}

function portrait(register,group,selected,roomIds) {
  const view = {...register,kind:'fabrication',title:group.title,number:0,showTitle:false,marks:[]};
  const m=view.marks,w=view.w*72,h=view.h*72,pad=19,gap=13,cw=(w-2*pad-gap)/2;
  line(m,pad,18,group.eyebrow,8,{bold:true,color:accent});
  line(m,w-pad,18,group.date,8,{align:'right',color:accent});
  ruleAt(m,pad,24,w-2*pad);
  line(m,pad,54,group.title,22);
  line(m,pad,73,group.subtitle,9.3);
  const bodyStart=95,bodyEnd=h-100,cardH=(bodyEnd-bodyStart)/2;
  for (const [i,card] of group.options.entries()) {
    const x=pad+(i%2)*(cw+gap),y=bodyStart+Math.floor(i/2)*cardH;
    const isSelected=selected.has(card.projectId);
    line(m,x,y,card.status || (isSelected?'SELECTED':'ALTERNATIVE'),8,{bold:true,color:accent});
    line(m,x,y+22,card.title,15,{bold:true});
    m.push({kind:'rect',x,y:y+31,w:cw,h:70,color:'#f2f2ec'});
    diagram(m,card.profile,x+5,y+33,cw-10,66);
    let next=paragraph(m,x,y+116,card.description,9.1,12);
    for (const offer of card.offers || []) {
      const value=offerFor(offer,roomIds);
      if (!value) continue;
      const purchase=value.qty+' '+offer.unitLabel+' × '+money(value.rate)+' = '+money(value.qty*value.rate);
      next=paragraph(m,x,next+2,[purchase],10.2,13,{bold:true});
      line(m,x,next,offer.label,8.5,{color:accent,url:offer.url,linkWidth:cw});
      next+=13;
    }
    ruleAt(m,x,y+cardH-8,cw);
  }
  line(m,pad,bodyEnd+14,group.footerTitle,8.7,{bold:true,color:accent});
  paragraph(m,pad,bodyEnd+32,group.footer,9.4,13);
  if (group.reference) {
    const {label,url,targetViewportId}=group.reference;
    line(m,pad,h-15,label,9.2,{bold:true,color:accent,url,targetViewportId,linkWidth:w-2*pad});
  }
  return view;
}

export function approvedOptionsSheet(property,job,template) {
  const config=template?.options;
  if (!config?.register || config.groups?.length!==2) return null;
  const {sheet,heading,portraits,footer}=config.register;
  if (portraits?.length!==2 || !sheet || !heading || !footer) return null;
  const groups=job?.groups || [];
  const selected=new Set(groups.map(g=>g.root.id));
  const roomsFor=group=>{
    const active=groups.find(g=>group.options.some(card=>card.projectId===g.root.id));
    const rooms=(active ? [active] : groups).flatMap(g=>g.rooms || []);
    return new Set(rooms.map(r=>r.project?.roomId).filter(Boolean));
  };
  const body=config.groups.map((group,i)=>portrait(portraits[i],group,selected,roomsFor(group)));
  const note = {...footer,kind:'text',showTitle:false,title:'Comparison basis',text:config.note};
  return {...sheet,title:config.title,viewports:[
    {...heading,kind:'text',showTitle:false,title:config.title,text:config.title},
    ...body,note,
  ]};
}
