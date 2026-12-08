import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';

const vendor = new URL('../vendor/', import.meta.url).href;
registerHooks({resolve(spec, ctx, next) {
  if (spec === 'three') return {url:vendor+'three.module.min.js',shortCircuit:true};
  if (spec.startsWith('three/addons/')) return {url:vendor+'addons/'+spec.slice(13),shortCircuit:true};
  return next(spec,ctx);
}});
globalThis.indexedDB = {open(){throw Error('No IndexedDB in this test');}};
globalThis.location ||= {hash:''};
const { approvedCover, addApprovedRoomPricing } = await import('../js/approved-drawing-cover.js');
const { normalizeFabricationMarks } = await import('../js/fabrication-viewport.js');
const { emptyWorkspace, ws, propertyTemplate } = await import('../js/store.js');
const { jobAmounts } = await import('../js/job.js');
const { sheetSvg } = await import('../js/sheet-compose.js');

const tri = likely => ({low:likely,likely,high:likely});
function group(id, name, hours, materials) {
  const tax = materials*.0625, gross=hours*100, disc=gross*.75, cost=materials+gross;
  const part = {materials,consumables:materials/5,tax,hours:tri(hours),labor:tri(gross),discount:tri(disc),
    cost:tri(cost),contingency:tri(0),markup:tri(0),itemCost:tri(0),price:tri(cost-disc+tax)};
  return {root:{name,id,proposal:{description:'Install '+name,excluded:'Keep the existing shell.'}},settings:{discount:.75,taxRate:.0625},rooms:[part],...part};
}
function sample(groups, many = 1, warnings = []) {
  ws.data = emptyWorkspace();
  const property = propertyTemplate('Test property');
  property.briefPhotoId = 'photo'; property.photos=[{id:'photo',mime:'image/jpeg',name:'Reference'}];
  ws.data.properties.push(property);
  const template={sheets:[{number:'G-001',title:'Project summary and drawing index',viewports:[
    {id:'source-image',kind:'image',title:'Design reference',x:7.27,y:.62,w:6.35,h:3.55,showTitle:true},
    {id:'source-title',kind:'text',title:'Set title',text:'Obsolete project',x:.8,y:1.03,w:6.43,h:.6,fontSize:24},
  ]}],cover:{projects:Object.fromEntries(groups.filter(g=>g).map(g=>[g.root.id,{title:g.root.name,scope:g.root.proposal.description}]))}};
  const rest=Array.from({length:many},(_,i)=>({number:'A-'+String(501+i),title:'Fabrication '+(i+1),viewports:[{id:'dest-'+i}]}));
  const job=groups.length ? {groups,settings:groups[0].settings,root:groups[0].root,...jobAmounts(groups)} : null;
  const rooms=job ? [{name:'Study',parts:groups.map(g=>[g.rooms[0]])}] : [];
  const sheet=approvedCover(property,job,template,rooms,warnings,rest);
  return {sheet,property,rest,template,rooms,job};
}
const contents = sh => sh.viewports.filter(v=>v.kind==='text').map(v=>v.text).join('\n');

test('an approved project view stays on the cover when an option has no matching rendering', () => {
  const {property,job,template,rooms}=sample([group('rail','Rail',2,60)]);
  const frame=template.sheets[0].viewports[0];
  Object.assign(frame,{photoId:'original',title:'Project hall',crop:[.1,.1,.8,.8]});
  property.photos.push({id:'original',mime:'image/jpeg'},{id:'revised',mime:'image/png'});
  template.cover.photoBySelection={rail:{photoId:'revised',caption:'Hall with flat rail'}};
  const image=()=>approvedCover(property,job,template,rooms).viewports.find(v=>v.kind==='image');
  assert.equal(image().photoId,'revised');
  assert.equal(image().title,'Hall with flat rail');
  template.cover.photoBySelection.rail.photoId='missing';
  assert.equal(image().photoId,'original');
  assert.equal(image().title,'Project hall · Previously issued view');
  assert.deepEqual(image().crop,frame.crop);
  property.photos=property.photos.filter(p=>p.id!=='original');
  assert.equal(image().photoId,property.briefPhotoId);
});

test('approved positions and every room, group, day and payment follow the current job', () => {
  const a=group('wood','Wall lining',8,200), b=group('rail','Rail',.8,40);
  const {sheet,property,rest}=sample([a,b]), t=contents(sheet);
  assert.equal(sheet.viewports[0].id,'work-sheet-G-001-v1');
  assert.match(t,/Wall lining and Rail/);
  assert.doesNotMatch(t,/Obsolete project/);
  const photo=sheet.viewports.find(v=>v.kind==='image');
  assert.deepEqual([photo.id,photo.photoId,photo.x,photo.y,photo.w,photo.h],['source-image','photo',7.27,.62,6.35,3.55]);
  assert.match(t,/\$475\.00/); // $240 materials + $220 net labor + $15 tax
  assert.match(t,/\$142\.50/);
  assert.match(t,/\$332\.50/);
  assert.match(t,/−\$660\.00/);
  assert.match(t,/Labor discount \(75%\)/);
  assert.match(t,/Sales tax on materials \(6\.25%\)/);
  assert.match(t,/<0\.25/);
  const links=[], errors=[];
  sheetSvg(property,{id:'set',name:'Work',paper:'tabloid',titleBlock:{},sheets:[sheet,...rest],revisions:[]},
    sheet,new Map(),{data:ws.data,index:0,count:2,links,problem:msg=>errors.push(msg)});
  assert.deepEqual(errors,[]);
  assert.ok(links.some(l=>l.targetId==='dest-0'));
  assert.equal(sheet.viewports.filter(v=>v.title==='Installed room amount').length,2);
  const single=sample([b]).sheet;
  assert.doesNotMatch(contents(single),/Wall lining/);
  assert.match(contents(single),/\$62\.50/);
});

test('long runs have a bounded linked index and incomplete pricing omits a payment demand', () => {
  const {sheet,rest}=sample([group('a','Panel',2,100)],86,['Exact liner price missing']);
  assert.match(contents(sheet),/Subtotal of priced work/);
  assert.match(contents(sheet),/Exact liner price missing/);
  assert.doesNotMatch(contents(sheet),/deposit on signing/);
  const rows=sheet.viewports.filter(v=>v.title==='Index number');
  assert.ok(rows.length>1 && rows.length<=30);
  const targets=new Set([sheet,...rest].map(s=>s.viewports[0].id));
  for(const row of rows) assert.ok(targets.has(row.targetViewportId));
  assert.ok(rows.at(-1).y+rows.at(-1).h<8.4);
  assert.match(contents(sample([]).sheet),/No projects or rooms are selected/);
});
test('standard-specific rendering colors are data-only six-digit hex fills', () => {
  const rect={kind:'rect',x:0,y:0,w:4,h:3};
  const out=normalizeFabricationMarks(['#e2e6e7','light','url(bad)','__proto__','#fff','currentColor'].map(color=>({...rect,color})));
  assert.deepEqual(out.map(m=>m.color),['#e2e6e7','light']);
});

test('optional cover columns show discounted group amounts that add to the combined amount', () => {
  const {property, job, template, rooms}=sample([group('a','First',.0402,30),group('b','Second',.0402,70)]);
  template.cover.discountedLaborColumns=true;
  const sheet=approvedCover(property,job,template,rooms);
  const values = title => sheet.viewports.filter(v=>v.title===title).map(v=>v.text);
  assert.deepEqual(values('Discounted labor'), ['$1.01','$1.00','$1.01','$1.00']);
  assert.deepEqual(values('Combined discounted labor'), ['$2.01','$2.01']);
  const bands=sheet.viewports.find(v=>v.id==='approved-cover-room-bands').marks;
  assert.ok(['#e0ebe3','#e0e9f1','#c6dcd2'].every(color=>bands.some(m=>m.color===color)));
});

test('a fabrication component can target a named drawing detail', () => {
  const mark={kind:'rect',x:12,y:9,w:80,h:32,color:'cut',targetViewportId:'detail-cap',label:'Cap board'};
  assert.deepEqual(normalizeFabricationMarks([mark]),[mark]);
  assert.ok(!normalizeFabricationMarks([{...mark,targetViewportId:'<invalid>'}])[0].targetViewportId);
});

test('a scope edited after layout approval immediately replaces the printed project wording', () => {
  const g=group('wall','Lining',3,25);
  const {property,job,template,rooms,rest}=sample([g]);
  template.cover.projects.wall={title:'Approved heading',scope:'Approved short scope.',source:{name:'Lining',description:'Install Lining',excluded:'Keep the existing shell.'}};
  assert.match(contents(approvedCover(property,job,template,rooms,[],rest)),/Approved short scope/);
  g.root.proposal.description='Replace the east wall panel.';
  const revision=contents(approvedCover(property,job,template,rooms,[],rest));
  assert.match(revision,/Replace the east wall panel/);
  assert.doesNotMatch(revision,/Approved short scope|Approved heading/);
});

test('the cover index keeps the full index directly linked and maps fabrication runs to their subjects', () => {
  const {property, job, rooms, template}=sample([group('wood','Lining',8,200)]);
  const rest=[];
  const add=(number,title)=>rest.push({number,title,viewports:[{id:'heading-'+number}]});
  add('G-002','Finish options');
  add('A-101','Plan and schedule');
  add('A-103','Site photographs');
  for(let i=1;i<=6;i++) add('A-20'+i,'Elevation '+i);
  for(let i=1;i<=6;i++) add('A-50'+i,'Construction detail '+i);
  add('A-600','Room register');
  for(let i=1;i<=5;i++) add('A-60'+i,'Cut list | Room '+i);
  for(let i=1;i<=5;i++) add('A-62'+i,'Stock layout | Room '+i);
  add('A-630','Order and field release');
  for (const [base,title,count] of [['G-003','Proposal change log',6],['G-004','Drawing index',4],
    ['G-101','Selected scope and room pricing',3],['G-201','Work schedule',4]]) {
    for (let j=1;j<=count;j++) add(base+(j===1?'':'.'+j),title);
  }
  for(let i=1;i<=3;i++) add('M-00'+i,'Shopping list');
  for(let i=1;i<=63;i++) {
    const role=i<=6 ? 'baseboard' : i<=11 ? 'fascia' : i<=18 ? 'cap' : 'board cuts';
    add('F-'+String(i).padStart(3,'0'),'Room '+(i%5+1)+' · '+role);
  }
  assert.equal(rest.length+1,111);
  const cover=approvedCover(property,job,template,rooms,[],rest);
  const index=cover.viewports.filter(v=>v.title==='Index number').map(v=>({
    number:v.text, title:cover.viewports.find(t=>t.title==='Index title' && t.y===v.y).text,
    page:cover.viewports.find(t=>t.title==='Index page' && t.y===v.y).text, target:v.targetViewportId,
  }));
  assert.ok(index.length>=25 && index.length<=30);
  for(const s of ['A-101','A-201','A-203','A-206','A-503','A-630']) assert.ok(index.some(r=>r.number===s));
  assert.deepEqual(index.find(r=>r.number==='G-004'),
    {number:'G-004',title:'Full drawing index',page:'35–38',target:'heading-G-004'});
  assert.deepEqual(index.filter(r=>r.number.startsWith('F-')).map(r=>r.title),
    ['Baseboard cuts','Fascia cuts','Cap cuts','Individual board cuts']);
  for(const title of ['Room cut lists','Room stock layouts','Proposal change log','Scope and room pricing','Work schedule','Shopping list'])
    assert.ok(index.some(r=>r.title===title),title);
  let page=1;
  for(const row of index) {
    const [start,end=start]=row.page.split('–').map(Number);
    assert.equal(start,page);
    page=end+1;
  }
  assert.equal(page,112);
});

test('a summary can move room pricing to a separate schedule and omit payments', () => {
  const {property,job,template,rooms}=sample([group('rail','Rail',2,60)]);
  Object.assign(template.cover,{roomPricingSheet:'A-102',paymentSchedule:false,discountedLaborColumns:true,
    scopeSummaryBySelection:{rail:'Refresh the main level.'},
    secondaryPhotoBySelection:{rail:{photoId:'second',caption:'Second model view'}}});
  property.photos.push({id:'second',mime:'image/jpeg'});
  const schedule={id:'schedule',number:'A-102',title:'Room pricing and schedule',viewports:[{id:'schedule-heading'}]};
  addApprovedRoomPricing(schedule,job,rooms,template.cover,[]);
  const cover=approvedCover(property,job,template,rooms,[],[schedule]);
  assert.equal(cover.viewports.filter(v=>v.kind==='image').length,2);
  assert.doesNotMatch(contents(cover),/PAYMENT SCHEDULE|deposit on signing|Selected projects by room/i);
  assert.match(contents(cover),/Refresh the main level/);
  assert.match(contents(schedule),/SELECTED PROJECTS BY ROOM/);
  assert.match(contents(schedule),/Discounted labor/);
  assert.equal(cover.viewports.find(v=>v.title==='Schedule reference').targetViewportId,'schedule-heading');
});
