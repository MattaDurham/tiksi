import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wallVolumeInputs, wallCores, wallCoreCaps } from '../js/wall-core.js';
import { wallReveals, wallSurfaces } from '../js/wall-surfaces.js';
import { roomFaces, wallSideTotals } from '../js/room-faces.js';
import { trimFaceContext } from '../js/trim-face.js';
import { trimLayout, trimTemplate, trimProduct, placeBoard } from '../js/trims.js';
import { mirrorSpec, wallSig } from '../js/sketchup-mirror.js';

const H = 2.5;
const common = { level:'level', height:H, thickness:.2 };
const wall = (id, ax, ay, bx, by, details = {}) => ({ ...common, id, ax,ay,bx,by,...details });
const near = (a,b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);
const area = points => Math.abs(points.reduce((n,[x,y],i) => {
  const [a,b] = points[(i+1)%points.length];
  return n + x*b - a*y;
},0)) / 2;
const heightOf = w => w.height;

test('a through partition masks the exposed wall face and separates trim on either side', () => {
  const back = wall('back',0,0,4,0);
  const divider = wall('divider',2,.05,2,2);
  const walls = [back,divider];
  const rooms = [{id:'left',name:'Left',pts:[[0,.1],[1.9,.1],[1.9,2],[0,2]]},
    {id:'right',name:'Right',pts:[[2.1,.1],[4,.1],[4,2],[2.1,2]]}];
  const faces = roomFaces({ walls, rooms, heightOf });
  const visible = faces.filter(f => f.parts.some(p => p.wallId === back.id && p.side === 1));
  assert.equal(visible.length,2);
  for (const face of visible) {
    near(face.length,1.9);
    near(face.net,1.9*H);
    near(face.gross,1.9*H);
  }
  const backTakeoff = wallSideTotals(faces,back.id,1);
  near(backTakeoff.length,3.8);
  near(backTakeoff.net,3.8*H);
  const t = trimTemplate('flat-panel',null,back,1);
  const lay = trimLayout(t,back,[],trimFaceContext({ walls, heightOf })(t,back));
  assert.equal(lay.rects.length,2);
  near(lay.rects[0].x1,1.9);
  near(lay.rects[1].x0,2.1);
  assert.ok(lay.parts.every(p => p.x1 <= 1.9 + 1e-6 || p.x0 >= 2.1 - 1e-6));
  const {W} = trimProduct(t);
  for (const [i,r] of lay.rects.entries()) {
    const panels = lay.boxes.filter(b => b.rect === i);
    near(panels[0].x0-r.x0,W);
    near(r.x1-panels.at(-1).x1,W);
    panels.forEach(p => near(p.x1-p.x0,panels[0].x1-panels[0].x0));
  }
});

test('inside corner stiles are full width measured from the adjacent trim face', () => {
  const back = wall('back',0,0,4,0), left = wall('left',0,0,0,2);
  const walls = [back,left];
  const t = trimTemplate('flat-panel',null,back,1), q = trimTemplate('flat-panel',null,left,-1);
  const {W,T} = trimProduct(t);
  const fit = trimFaceContext({ walls, trims:[t,q], heightOf });
  const lay = trimLayout(t,back,[],fit(t,back));
  const stiles = lay.parts.filter(p => p.dir === 'v');
  near(lay.start,.1+T);
  near(stiles[0].x0,.1+T);
  near(stiles[0].x1-stiles[0].x0,W);
  near(stiles.at(-1).x1-stiles.at(-1).x0,W);
  const moved = { ...stiles[0], x0:.15, x1:.15+W };
  assert.equal(placeBoard(t,lay,stiles[0].key,moved),true);
  near(trimLayout(t,back,[],fit(t,back)).parts.find(p => p.key === stiles[0].key).x0,.15);
});

test('joined core occupies one volume and reveals are confined to the actual opening', () => {
  const back = wall('back',0,0,4,0);
  const divider = wall('divider',2,.05,2,2);
  const windows = [{id:'window',wallId:back.id,type:'window',t:.25,width:1,height:1,sill:.7}];
  const walls = [back,divider], byWall = new Map([[back.id,windows]]);
  const inputs = wallVolumeInputs(walls,byWall,heightOf);
  const cores = wallCores(inputs);
  const volume = [...cores.values()].flat().reduce((v,p) => v + area(p.points)*(p.v1-p.v0),0);
  near(volume,(4*.2 + 1.9*.2)*H - .2);
  const reveals = wallReveals(inputs).get(back.id);
  assert.equal(reveals.length,2);
  for (const reveal of reveals) {
    near(reveal.v0,.7);
    near(reveal.v1,1.7);
  }
  const caps = wallCoreCaps(cores,inputs);
  const upper = [...caps.values()].flat().filter(c => c.top && c.y === H);
  near(upper.reduce((s,c) => s+area(c.footprint),0),4*.2+1.9*.2);
  assert.equal(wallSurfaces(walls,byWall,heightOf,inputs).filter(p => p.wall.id === back.id && p.edge.side === 1).length,2);

  const prop = { id:'synthetic', wallHeight:H, walls, openings:windows, rooms:[], levels:[{id:'level',height:H,elevation:0}] };
  const spec = mirrorSpec(prop,[]);
  const native = spec.walls.find(w => w.id === 'divider');
  near(Math.min(...native.core.flatMap(p => p.footprint.map(([x]) => x))),.05);
  assert.equal(spec.elements.divider.sig,wallSig(divider), 'native dimensions still describe the authored axis');
});
