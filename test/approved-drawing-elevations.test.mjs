import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedElevationGeometryKey, approvedElevationSheets } from '../js/approved-drawing-elevations.js';
import { normalizeViewport } from '../js/doc-sets.js';

const photo = {id:'build-photo',kind:'image',x:1,y:2,w:4,h:3,number:17,photoId:'old-option'};
const section = {id:'elevation',kind:'section',wallId:'wall',title:'E03  North',line:[0,-.2,3,-.2],tags:{'finish':true,'finish:p':true,'context':false}};
const property = {id:'p',rooms:[{id:'room'},{id:'other'}],walls:[{id:'wall',height:2.5}],openings:[],
  programTags:{finish:'option-a'},photos:[{id:'current'}]};
const state = approvedElevationGeometryKey(property);
const rooms = [{project:{roomId:'room',scopeTakeoff:{lines:[{wall:'W3',mark:'R9',name:'Stair rake',quantity:1,lengthIn:24,detailSheet:'D1'}]}}}];
const atJob = id => ({groups:[{root:{id},rooms}]});
const template = {sheets:[{id:'room-sheet',number:'1',viewports:[photo,section,{id:'note',kind:'text'}, {id:'size',kind:'text'}]},
  {id:'unused-room',number:'2',viewports:[photo]}],elevations:{geometryKey:state,
    assemblies:{'option-a':{group:'rail',short:'slim'},'option-b':{group:'rail',short:'full'}},
    cutaways:{one:{title:'Room cutaway',camera:{target:[0,1,0],position:[4,4,4]},scope:{roomId:'room',walls:[],
      bounds:[0,.1,1,.8],scansByRoot:{'option-b':['full-scan']}},images:[{roots:['option-a'],geometryKey:state,photoId:'current'}]}},
    sheets:{'1':{roomIds:['room'],views:{'build-photo':{cutaway:'one'},elevation:{limit:true},note:{text:'{rail.short}: {cuts}',
      cuts:{sheet:'D1',match:'rake'}},size:{face:{sectionId:'elevation',wallMark:'W3',cutSheet:'X1'}}}},'2':{roomIds:['other']}}}};

test('approved room frames bind image, real marks and datum to the checked room and option',()=>{
  const [sh,...rest]=approvedElevationSheets(property,atJob('option-a'),template);
  assert.deepEqual(rest,[]);
  const [image,e,n,measure]=sh.viewports;
  assert.deepEqual([image.id,image.x,image.y,image.w,image.h,image.photoId],['build-photo',1,2,4,3,'current']);
  assert.equal(e.limitToLine,true);
  assert.deepEqual(e.tags,{context:false});
  assert.match(n.text,/slim: R9 2'/);
  assert.match(measure.text,/1 cut on X1/);
  assert.equal(photo.photoId,'old-option');
});

test('changed room, option, geometry or missing asset cannot reuse an old rendering',()=>{
  const changed=approvedElevationSheets(property,atJob('option-b'),template)[0].viewports[0];
  assert.equal(changed.kind,'view3d');
  assert.deepEqual(changed.cutawayScope.scanIds,['full-scan']);
  assert.deepEqual(normalizeViewport(changed),changed);
  assert.equal(changed.number,17);
  const moved={...property,walls:[{id:'wall',height:2.7}]};
  assert.equal(approvedElevationSheets(moved,atJob('option-a'),template)[0].viewports[0].kind,'view3d');
  assert.equal(approvedElevationSheets({...property,photos:[]},atJob('option-a'),template)[0].viewports[0].kind,'view3d');
  assert.deepEqual(approvedElevationSheets(property,null,template),[]);
});
