// The substrate is the exposed wall finish. A framed field also starts at the
// face of any adjoining panel at an inside corner, keeping both stiles visible.
import { wallEnds, wallFrame } from './wall-joins.js';
import { wallSurfaces } from './wall-surfaces.js';
import { trimExtent, trimLayout, trimProduct, trimStyle } from './trims.js';

const EPS = 1e-6;
const framed = t => t.style !== 'picture-frame' && trimStyle(t)?.boxes;
const dot = (ax, ay, bx, by) => ax * bx + ay * by;

export function exposedWallSpans(rows, y0, y1) {
  if (y1 - y0 <= EPS) return [];
  const cells = rows.flatMap(row => row.open).filter(c => c.v0 < y1 - EPS && c.v1 > y0 + EPS);
  const cuts = [...new Set(cells.flatMap(c => [c.s0, c.s1]))].sort((a,b) => a - b);
  const spans = [];
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1], b = cuts[i], mid = (a + b) / 2;
    if (b - a <= EPS) continue;
    let covered = y0;
    for (const c of cells.filter(c => c.s0 < mid && c.s1 > mid).sort((a,b) => a.v0 - b.v0)) {
      if (c.v0 > covered + EPS) break;
      covered = Math.max(covered, c.v1);
    }
    if (covered < y1 - EPS) continue;
    const last = spans.at(-1);
    if (last && a - last.x1 <= EPS) last.x1 = b;
    else spans.push({ x0:a, x1:b });
  }
  return spans;
}

export function trimFaceContext({ walls = [], openings = [], trims = [], heightOf, surfaces } = {}) {
  const H = heightOf || (w => w.height || 2.44);
  if (!surfaces) {
    const byWall = new Map(walls.map(w => [w.id, []]));
    for (const opening of openings) byWall.get(opening.wallId)?.push(opening);
    surfaces = wallSurfaces(walls, byWall, H);
  }
  const rows = new Map(), bounds = new Map();
  for (const surface of surfaces) {
    const { side } = surface.edge;
    if (typeof side !== 'number') continue;
    const key = surface.wall.id + ':' + side;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key).push(surface);
  }
  const wallById = new Map(walls.map(w => [w.id,w]));
  function base(t, w) {
    if (!bounds.has(w.id)) bounds.set(w.id, { ends: wallEnds(w, walls, 0), f: wallFrame(w) });
    const { ends, f } = bounds.get(w.id), side = t.side === -1 ? -1 : 1;
    const key = side < 0 ? 'neg' : 'pos', height = H(w);
    const { y0, y1 } = trimExtent(t,height);
    const spans = exposedWallSpans(rows.get(w.id + ':' + side) || [], Math.max(0,y0), Math.min(height,y1));
    return { H:height, x0:ends.a[key], x1:ends.b[key], spans, f, side, y0, y1 };
  }

  const joins = trims.filter(framed).flatMap(t => {
    const w = wallById.get(t.wallId);
    return w ? [{ t, w }] : [];
  });
  function panelEnd(t, wall, own, x, sign) {
    const { f, side, y0, y1 } = own;
    const depth = trimProduct(t).T;
    const px = wall.ax + x * f.ux + side * f.h * f.nx;
    const py = wall.ay + x * f.uy + side * f.h * f.ny;
    let fitted = x;
    for (const { t:q, w } of joins) {
      if (w === wall) continue;
      const g = wallFrame(w), sideOfNeighbor = q.side === -1 ? -1 : 1;
      const nx = sideOfNeighbor * g.nx, ny = sideOfNeighbor * g.ny;
      const inward = sign * dot(f.ux,f.uy,nx,ny);
      if (inward < .3) continue;
      const fromWall = dot(px - w.ax,py - w.ay,nx,ny) - g.h;
      if (Math.abs(fromWall) > .002) continue;
      const other = base(q,w);
      if (Math.min(y1,other.y1) <= Math.max(y0,other.y0) + EPS) continue;
      const along = dot(px - w.ax,py - w.ay,g.ux,g.uy);
      const reach = depth / inward + .002;
      const start = q.f0 <= .001 ? other.x0 : q.f0 * g.L;
      const end = q.f1 >= .999 ? other.x1 : q.f1 * g.L;
      if (!other.spans.some(s => along >= Math.max(s.x0,start) - reach && along <= Math.min(s.x1,end) + reach)) continue;
      const shift = (trimProduct(q).T - fromWall - side * depth * dot(f.nx,f.ny,nx,ny)) / inward;
      if (shift > 0) fitted = sign > 0 ? Math.max(fitted,x + shift) : Math.min(fitted,x - shift);
    }
    return fitted;
  }

  return (t,w) => {
    const face = base(t,w);
    if (!framed(t)) return face;
    return { ...face, spans:face.spans.map(s => ({
      x0:panelEnd(t,w,face,s.x0,1), x1:panelEnd(t,w,face,s.x1,-1),
    })).filter(s => s.x1 - s.x0 > EPS) };
  };
}

export function trimLayoutOnFace(t, wall, openings, faceOf) {
  return trimLayout(t,wall,openings,faceOf(t,wall));
}
