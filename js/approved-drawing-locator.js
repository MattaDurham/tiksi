// Use the property's approved plan framing and drawing marks. All room scope, visits,
// hours, dates and links below those plans come from the current selection.
import { newViewport } from './doc-sets.js';
import { workday } from './program.js';

const ordinal = (a, b) => a.localeCompare(b, undefined, {numeric:true});
const shortDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', {month:'short',day:'numeric'});
const hoursText = h => Number(h.toFixed(2)).toLocaleString('en-US');

function markRanges(marks) {
  const runs = [];
  for (const label of [...new Set(marks)].sort(ordinal)) {
    const match = /^(\D+)(\d+)$/.exec(label), prev = runs.at(-1);
    if (match && prev?.prefix === match[1] && prev.value + 1 === +match[2]) {
      prev.end = label;
      prev.value++;
    } else runs.push({ start:label, end:label, prefix:match?.[1], value:match && +match[2] });
  }
  return runs.map(r => r.start === r.end ? r.start : r.start + '–' + r.end).join(', ');
}

function roomRows(property, job, config, sheets) {
  const selected = new Map();
  for (const group of job.groups) for (const room of group.rooms) {
    const id = room.project.roomId;
    if (!id) continue;
    if (!selected.has(id)) selected.set(id, { hours:0, visits:[], name:room.name });
    selected.get(id).hours += room.hours?.likely || 0;
  }
  for (const row of job.schedule.rows) {
    const room = selected.get(row.project?.roomId || row.room?.project?.roomId);
    const slot = job.schedule.sched[row.id];
    if (room && slot?.ef > slot.es) room.visits.push(slot);
  }
  const targets = new Map();
  for (const sheet of sheets) for (const v of sheet.viewports) {
    const mark = /^(E\d+)\b/i.exec(v.title || '')?.[1];
    if (v.kind === 'section' && mark) targets.set(mark.toUpperCase(), { sheet:sheet.number, id:v.id, wall:v.wallId });
  }
  return config.rooms.filter(c => selected.has(c.roomId)).map(c => {
    const elevations = Object.keys(c.elevationLabels).filter(mark => targets.has(mark))
      .map(mark => ({mark, ...targets.get(mark)}));
    const openings = (c.openingIds || []).flatMap(id => {
      const o = property.openings.find(o => o.id === id), label = property.openingMarks?.[id];
      return label && o ? [{label, target:elevations.find(e => e.wall === o.wallId)?.id}] : [];
    });
    return {...c, ...selected.get(c.roomId), elevations, openings};
  });
}

function accessNote(origin, days, checkDates) {
  if (!days) return 'The current selection has no scheduled visits.';
  const closed = new Set(checkDates || []), included = [];
  if (!closed.size) return 'Weekends are omitted.';
  let shifts = 0, i = 0, alternate = origin;
  while (shifts < days) {
    alternate = workday(origin,i++);
    if (closed.has(alternate)) included.push(alternate);
    else shifts++;
  }
  if (!included.length) return 'Weekends are omitted.';
  return 'If ' + included.map(shortDate).join(' and ') + (included.length === 1 ? ' is closed, finish ' : ' are closed, finish ') + shortDate(alternate) + '.';
}

function calendarViewport(rows, job, config, box) {
  const parts = [];
  const text = (x,y,value,size=8,extra={}) => parts.push({kind:'text',x,y,value,size,color:'ink',...extra});
  const rect = (x,y,w,h,color) => parts.push({kind:'rect',x,y,w,h,color});
  const days = job.schedule.days;
  const dates = Array.from({length:days}, (_,i) => workday(job.origin,i));
  // Keep day labels readable for a long program by grouping days on the same printed column.
  const step = Math.max(1, Math.ceil(days / 26)), cols = Math.ceil(days / step) || 1;
  const chartX = 137, chartW = box ? box.w * 72 - chartX - 4 : 398, cell = chartW / cols, top = 39, rowH = box ? 31 : 22;
  const lastDate = dates.at(-1);
  const from = days ? shortDate(job.origin) + (job.origin.slice(0,4) !== lastDate.slice(0,4) ? ', ' + job.origin.slice(0,4) : '') : '';
  const title = days ? from + ' – ' + shortDate(lastDate) + ', ' + lastDate.slice(0,4) : 'No visits scheduled';
  text(0,11,'ROOM WORKDAYS   /   ' + title.toUpperCase(),10,{bold:true});
  text(0,30,'ROOM  /  HANDS-ON HOURS',7.5,{bold:true});
  if (!box) {
    text(548,30,'ELEVATIONS  /  SHEETS',7.5,{bold:true});
    text(754,30,'OPENING MARKS',7.5,{bold:true});
  }
  for (let col=0; col < cols && days; col++) {
    const i = col*step, d = new Date(dates[i] + 'T12:00:00');
    const label = step === 1 ? d.toLocaleDateString('en-US',{weekday:'narrow'}) + d.getDate() : shortDate(dates[i]);
    text(chartX + col*cell + 1,30,label,Math.min(7.6,cell/(label.length*.55)));
  }
  rows.forEach((r, index) => {
    const y = top + index*rowH;
    const roomName = r.shortName || r.name;
    if (box) rect(0,y+2,13,13,r.color);
    text(box ? 3 : 0,y+(box ? 12 : 8),r.key + '   ' + roomName,box ? 9 : 8.1);
    text(box ? 19 : 12,y+(box ? 23 : 17),hoursText(r.hours) + ' h',7.5,{color:'muted'});
    for (let col=0; col < cols && days; col++) {
      const begin = col*step, end = Math.min(days,begin+step);
      if (r.visits.some(s => s.es < end-1e-7 && s.ef > begin+1e-7))
        rect(chartX+col*cell+.4,y+1,cell-.8,rowH-3,r.color);
    }
    if (box) return;
    let x=548;
    const sheetNumbers = [...new Set(r.elevations.map(e => e.sheet))];
    for (const number of sheetNumbers) {
      const es = r.elevations.filter(e => e.sheet === number);
      const value = markRanges(es.map(e=>e.mark)) + ' / ' + number;
      const width = value.length*4.3;
      text(x,y+12,value,7.6,{targetViewportId:es[0].id,linkWidth:width});
      x += width+6;
    }
    let openingX = 754;
    for (const opening of r.openings) {
      const width = opening.label.length * 4.3;
      const link = opening.target ? {targetViewportId:opening.target,linkWidth:width} : {};
      text(openingX,y+12,opening.label,7.5,link);
      openingX += width+4;
    }
    if (!r.openings.length) text(openingX,y+12,'—',7.5);
  });
  const height=rows.length*rowH;
  for (let col=0; col <= cols; col++) rect(chartX + col*cell,top,.4,height,'line');
  for (let i=0; i<=rows.length; i++) rect(chartX,top+i*rowH,chartW,.35,'line');
  const hourCost = rows.reduce((sum,r)=>sum+r.hours,0);
  const description=days + ' weekdays · ' + hoursText(hourCost) + ' hands-on hours. Bars indicate a room visit' +
    (step>1 ? ' within each ' + step + '-workday column. ' : ' on that date. ');
  text(0,top+height+11,description+(box ? '' : accessNote(job.origin,days,config.checkAccessDates)),8.1);
  if (box) text(0,top+height+25,accessNote(job.origin,days,config.checkAccessDates),8.1);
  return newViewport('fabrication',box || {x:.86,y:7.70,w:12.74,h:2.66},{
    id:'approved-locator-calendar',title:'Room visits and hands-on labor',showTitle:false,marks:parts
  });
}

// A partial selection colors just the current room polygons on the approved underlay.
function selectedRoomFills(property, plan, rows, id = 'approved-locator-selected-rooms') {
  if (!plan.center || !plan.scale) return null;
  const marks = [], scale = 72 / (.0254 * plan.scale);
  for (const row of rows) {
    const room = property.rooms?.find(r => r.id === row.roomId);
    for (const polygon of [room?.pts, ...(row.additionalPlanPolygons || [])]) {
      if (!polygon || polygon.length < 3) continue;
      const points = polygon.map(([x,y]) => [(x - plan.center[0])*scale + plan.w*36,(y - plan.center[1])*scale + plan.h*36]);
      const xs = points.map(p => p[0]), ys = points.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys);
      marks.push({kind:'polygon',color:row.color,x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y,
        points:points.map(([px,py]) => [px-x,py-y])});
    }
  }
  return marks.length ? newViewport('fabrication',plan,{id,title:'Selected room colors',showTitle:false,marks}) : null;
}

function label(id, value, x, y, w, h, fontSize = 10) {
  return newViewport('text',{x,y,w,h},{id,title:value,text:value,fontSize,showTitle:false});
}

function openingSheet(property, source, plan, rows) {
  const map = {...plan,x:.88,y:1.96,w:8.60,h:7.78,scale:82};
  const viewports=[
    label('approved-openings-heading','Main level · opening locations',.84,.76,12.6,.56,22),
    label('approved-openings-intro','D identifies an existing door. W identifies an existing window.',.84,1.39,12.6,.35,10.7),
    selectedRoomFills(property,map,rows.map(row=>({...row,color:'#e6eae8'}))),map,
    label('approved-opening-list','OPENINGS BY WORK AREA',10,2.12,3.5,.4,10.75),
  ].filter(Boolean);
  rows.forEach((room,index)=>{
    const y=2.82+index*1.13;
    viewports.push(label('approved-openings-room-'+index,room.name,10,y,3.45,.3,10.6));
    viewports.push(label('approved-openings-marks-'+index,
      room.openings.map(o=>o.label).join(', ') || 'No opening marks',10,y+.32,3.45,.45,9.4));
  });
  return {...source,id:'work-approved-locator',title:'Main level opening locations',viewports};
}

export function approvedRoomScheduleSheet(property, job, template, allModelSheets) {
  const config = template?.locator;
  const source = template?.sheets?.find(s => s.number === config?.scheduleSheet);
  const locator = template?.sheets?.find(s => s.number === config?.sheetNumber);
  const original = locator?.viewports.find(v => v.id === config?.viewportIds?.openingPlan);
  if (!source || !original) return null;
  const rows = roomRows(property,job,config,allModelSheets).sort((a,b) =>
    Math.min(...a.visits.map(v=>v.es)) - Math.min(...b.visits.map(v=>v.es)));
  if (!rows.length) return null;
  const map = {...original,id:'approved-timing-map',x:.86,y:5.43,w:4.07,h:4.33,scale:162,
    layers:{...original.layers,numbers:false}};
  const viewports=[...source.viewports, label('approved-timing-heading','ROOM TIMING MAP',.86,5.09,4.02,.3,10.25),
    selectedRoomFills(property,map,rows,'approved-timing-map-room-colors'),map].filter(Boolean);
  const factor = original.scale / map.scale;
  for (const row of rows) {
    const key=locator.viewports.find(v=>v.id===row.keyViewportId);
    if (!key) continue;
    const x=map.x+map.w/2+(key.x-original.x-original.w/2)*factor;
    const y=map.y+map.h/2+(key.y-original.y-original.h/2)*factor;
    viewports.push(label('approved-timing-room-'+row.key,String(row.key),x,y,.25,.23,9));
  }
  viewports.push(calendarViewport(rows,job,config,{x:5.33,y:5.12,w:8.20,h:3.35}));
  return {...source,id:'work-approved-room-schedule',viewports};
}

export function approvedLocatorSheet(property, job, template, allModelSheets) {
  const config = template?.locator;
  const source = template?.sheets?.find(s => s.number === config?.sheetNumber);
  if (!source || !config.rooms?.length) return null;
  const rows = roomRows(property,job,config,allModelSheets);
  if (!rows.length || rows.length > 5) return null;
  const byId = new Map(source.viewports.map(v => [v.id,v]));
  const copy = (id, extra={}) => byId.has(id) ? {...structuredClone(byId.get(id)), ...extra} : null;
  const v = config.viewportIds, all = rows.length === config.rooms.length;
  const openPlan = copy(v.openingPlan), outerPlan = copy(v.outerPlan);
  if (!openPlan || !property.levels.some(l => l.id === openPlan.levelId)) return null;
  if (config.scheduleSheet) return openingSheet(property,source,openPlan,rows);
  if (!outerPlan) return null;
  const labels = rows.flatMap(r => r.elevations.map(e => copy(r.elevationLabels[e.mark],{targetViewportId:e.id})));
  const fullMarks = rows.every(r => r.elevations.length === Object.keys(r.elevationLabels).length);
  const background = (id, extra={}) => {
    const vp = copy(id,extra);
    return vp && property.photos.some(p => p.id === vp.photoId) ? vp : null;
  };
  const paper = [copy(v.heading),copy(v.intro,{text:'Opening marks identify the existing doors and windows. Room keys match the work calendar below.'}),
    all ? background(v.colorFill) : background(v.grayFill,{id:'approved-locator-opening-ground',x:openPlan.x,y:openPlan.y}),
    !all ? selectedRoomFills(property,openPlan,rows) : null,openPlan,copy(v.openingHeading),background(v.grayFill),outerPlan,
    all && fullMarks ? background(v.leaders) : null,
    copy(v.elevationHeading,{text:'ELEVATION LOCATOR  /  ' + (markRanges(rows.flatMap(r => r.elevations.map(e => e.mark))) || 'NO SELECTED ELEVATIONS')}),
    ...labels
  ].filter(Boolean);
  for (const r of rows) {
    const key = copy(r.keyViewportId);
    if (!key) continue;
    if (all) paper.push(key);
    else paper.push(newViewport('fabrication',{x:key.x,y:key.y,w:key.w,h:key.h},{id:key.id,title:key.title,
      showTitle:false,marks:[{kind:'rect',x:0,y:0,w:13,h:13,color:r.color},{kind:'text',x:4,y:10,size:8,bold:true,color:'ink',value:String(r.key)}]}));
  }
  paper.push(calendarViewport(rows,job,config));
  return {...source,id:'work-approved-locator',viewports:paper};
}
