import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedLocatorSheet } from '../js/approved-drawing-locator.js';

const view = (id, kind='text', extra={}) => ({id,kind,title:id,x:1,y:2,w:5,h:4,text:id,...extra});
const openingPlan = view('opening','plan',{levelId:'main'}), outerPlan = {...openingPlan,id:'outer'};
const roles = {openingPlan:'opening',outerPlan:'outer',intro:'intro',grayFill:'gray',colorFill:'green'};
const property = {levels:[{id:'main'}],photos:[{id:'g'},{id:'b'}],openings:[{id:'d',wallId:'north'}],openingMarks:{d:'D1'}};
const roomConfig = id => ({roomId:id,color:'#9dcdbf',key:id==='h'?1:2,keyViewportId:'key'+id,
  openingIds:['d'],elevationLabels:id==='h'?{E01:'m'}:{}});
const template = {sheets:[{id:'source',number:'A-101',viewports:[openingPlan,outerPlan,view('intro'),
  view('green','image',{photoId:'g'}),view('gray','image',{photoId:'b'}),view('m'),view('keyh'),view('keys')]}],
  locator:{sheetNumber:'A-101',viewportIds:roles,rooms:[roomConfig('h'),roomConfig('s')],checkAccessDates:['2026-12-25']}};
const sheets = [{number:'A-201',viewports:[view('actual-id','section',{title:'E01  North',wallId:'north'})]}];

test('locator reuses the approved plan frames and links only current elevations and open rooms', () => {
  const hall={name:'Hall',project:{roomId:'h'},hours:{likely:20}};
  const job={origin:'2026-12-23',groups:[{rooms:[hall]}],schedule:{days:4,
    rows:[{id:'first',project:hall.project},{id:'last',project:hall.project}],
    sched:{first:{es:0,ef:.5},last:{es:2.75,ef:3.25}}}};
  const sheet=approvedLocatorSheet(property,job,template,sheets);
  assert.equal(sheet.number,'A-101');
  assert.deepEqual(sheet.viewports.find(v=>v.id==='opening'),openingPlan);
  assert.equal(sheet.viewports.find(v=>v.id==='m').targetViewportId,'actual-id');
  assert.ok(!sheet.viewports.some(v=>['green','keys'].includes(v.id)));
  const marks=sheet.viewports.at(-1).marks, text=marks.map(m=>m.value).filter(Boolean).join(' ');
  assert.ok(text.includes('20 h'));
  assert.ok(text.includes('If Dec 25 is closed, finish Dec 29'));
  assert.ok(marks.some(m=>m.value==='D1'&&m.targetViewportId==='actual-id'));
  const visits=marks.filter(m=>m.kind==='rect'&&m.color==='#9dcdbf');
  assert.equal(visits.length,3);
  assert.ok(visits[1].x-visits[0].x>visits[2].x-visits[1].x);
  assert.deepEqual(template.sheets[0].viewports[0],openingPlan);
});
