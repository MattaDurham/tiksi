import {test} from 'node:test';
import assert from 'node:assert/strict';
import {approvedOptionsSheet} from '../js/approved-drawing-options.js';
import {fabricationSvg,normalizeFabricationMarks} from '../js/fabrication-viewport.js';

function comparison() {
  const offer={price:14,date:'2026-01-07',url:'https://example.org/one',label:'Seller model',unitLabel:'sheets',
    roomQuantities:{library:3,study:8},tiers:[{minQty:1,maxQty:9,price:14},{minQty:10,price:12}]};
  const card={projectId:'first',title:'Profile',description:['Measured section'],offers:[offer]};
  const group={title:'Panels',eyebrow:'Sections',date:'Jan 7',subtitle:'Stock only',options:[card],footerTitle:'Source'};
  const portrait=id=>({id,x:1,y:1,w:6.7,h:8.7});
  const register={sheet:{number:'G-002',id:'comparison'},heading:{id:'title'},footer:{id:'footer'},
    portraits:[portrait('left'),portrait('right')]};
  return {options:{register,groups:[group,{...group,options:[{...card,projectId:'alternate'}]}],title:'Product options'}};
}

test('approved portrait register follows room selection and uses the seller tier in both options',()=>{
  const tmpl=comparison();
  function sheet(ids,root) {
    return approvedOptionsSheet({}, {groups:[{root:{id:root},rooms:ids.map(roomId=>({project:{roomId}}))}]},tmpl);
  }
  const all=sheet(['study','library'],'first');
  assert.equal(all.id,'comparison');
  assert.equal(all.number,'G-002');
  assert.deepEqual(all.viewports.map(v=>v.id),['title','left','right','footer']);
  for(const v of all.viewports.slice(1,3)) assert.ok(v.marks.some(m=>m.value==='11 sheets × $12.00 = $132.00'));
  assert.ok(all.viewports[1].marks.some(m=>m.value==='SELECTED'));
  const one=sheet(['library'],'alternate');
  assert.ok(one.viewports[2].marks.some(m=>m.value==='SELECTED'));
  assert.ok(one.viewports[1].marks.some(m=>m.value==='ALTERNATIVE'));
  for(const v of one.viewports.slice(1,3)) assert.ok(v.marks.some(m=>m.value==='3 sheets × $14.00 = $42.00'));
});

test('a missing seller price, URL or date suppresses that offer',()=>{
  const tmpl=comparison();
  const c=tmpl.options.groups[0].options[0],base=c.offers[0];
  c.offers=[{...base,price:null},{...base,url:''},{...base,date:''}];
  const body=approvedOptionsSheet({}, {groups:[]},tmpl).viewports[1];
  assert.ok(!body.marks.some(m=>m.url || m.value?.includes('$')));
  assert.equal(approvedOptionsSheet({}, {},{}),null);
});

test('vector sections survive normalization and reject out-of-bounds or nonnumeric profile coordinates',()=>{
  const polygon={kind:'polygon',x:4,y:6,w:9,h:7,color:'ink',points:[[0,0],[9,0],[1,7]]};
  const copies=normalizeFabricationMarks([polygon,{...polygon,points:[[0,0],[1,1],[10,7]]},
    {...polygon,w:0},{...polygon,points:[[0,0],['1',2],[2,3]]}]);
  assert.deepEqual(copies,[polygon]);
  assert.notEqual(copies[0].points,polygon.points);
  const svg=fabricationSvg({x:0,y:0,marks:copies},[],String);
  assert.ok(svg.includes('<polygon points="4,6 13,6 5,13"'));
});
