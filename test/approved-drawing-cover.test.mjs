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
const { approvedCover } = await import('../js/approved-drawing-cover.js');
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
