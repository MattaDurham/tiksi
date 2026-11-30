// Partition the occupied wall volume into convex prisms with a single owner at joins.
// The finished faces are the exposed boundary of the same input solids (wall-surfaces.js).
import { wallFrame, wallEnds, wallSliceFootprint } from './wall-joins.js';
import { wallSolids } from './wall-solids.js';

const EPS = 1e-8;
const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const bounds = points => [
  Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])),
  Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1])),
];
const overlaps = (a, b) => Math.min(a[2], b[2]) > Math.max(a[0], b[0]) + EPS &&
  Math.min(a[3], b[3]) > Math.max(a[1], b[1]) + EPS;

function split(points, a, b) {
  const inside = [], outside = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i], q = points[(i + 1) % points.length];
    const u = cross(a, b, p), v = cross(a, b, q);
    if (u <= EPS) inside.push(p);
    if (u >= -EPS) outside.push(p);
    if (u < -EPS && v > EPS || u > EPS && v < -EPS) {
      const t = u / (u - v);
      const hit = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
      inside.push(hit);
      outside.push(hit);
    }
  }
  return [inside, outside];
}

function hasArea(points) {
  if (points.length < 3) return false;
  const a = points[0];
  return Math.abs(points.slice(1, -1).reduce((sum, p, i) => sum + cross(a, p, points[i + 2]), 0)) > EPS;
}

// Subtract a convex clockwise polygon. Each piece is the first outside strip
// encountered along the clip boundary, so the surviving strips cannot overlap.
function subtract(points, clip) {
  const pieces = [];
  let inside = points;
  for (let i = 0; i < clip.length; i++) {
    const [rest, strip] = split(inside, clip[i], clip[(i + 1) % clip.length]);
    if (!hasArea(rest)) return [points];
    if (hasArea(strip)) pieces.push(strip);
    inside = rest;
  }
  return pieces;
}

export function wallVolumeInputs(walls, byWall, heightOf) {
  return walls.flatMap(wall => {
    const f = wallFrame(wall);
    if (f.L < .01) return [];
    const ends = wallEnds(wall, walls, 0);
    const toPlan = ([x, z]) => [wall.ax + f.ux * x + f.nx * z, wall.ay + f.uy * x + f.ny * z];
    const toLocal = ([x, y]) => [(x - wall.ax) * f.ux + (y - wall.ay) * f.uy, (x - wall.ax) * f.nx + (y - wall.ay) * f.ny];
    const { solids, H } = wallSolids(wall, byWall.get(wall.id) || [], heightOf(wall));
    const slices = solids.flatMap(s => {
      const points = wallSliceFootprint(s, f, ends).map(toPlan);
      return hasArea(points) ? [{ ...s, points, box: bounds(points) }] : [];
    });
    return [{ wall, f, H, ends, toPlan, toLocal, slices }];
  });
}

export function wallCores(inputs) {
  // Where a short partition runs into a continuous wall, let the continuous
  // wall own the joint. The order also resolves identical input walls.
  const sorted = [...inputs].sort((a, b) => b.f.L - a.f.L || a.wall.id.localeCompare(b.wall.id));
  const owned = new Map();
  const previous = [];
  for (const { wall, slices, toLocal } of sorted) {
    const cores = [];
    for (const slice of slices) {
      const { v0, v1, points, box } = slice;
      const joins = previous.filter(j => j.v0 < v1 - EPS && j.v1 > v0 + EPS && overlaps(box, j.box));
      const levels = [...new Set([v0, v1, ...joins.flatMap(j => [Math.max(v0, j.v0), Math.min(v1, j.v1)])])].sort((a, b) => a - b);
      for (let i = 1; i < levels.length; i++) {
        const bottom = levels[i - 1], top = levels[i], mid = (top + bottom) / 2;
        if (top - bottom < EPS) continue;
        let pieces = [points];
        for (const join of joins) {
          if (join.v0 >= mid || join.v1 <= mid) continue;
          pieces = pieces.flatMap(piece => subtract(piece, join.points));
          if (!pieces.length) break;
        }
        for (const piece of pieces) cores.push({ ...slice, v0: bottom, v1: top, points: piece, local: piece.map(toLocal) });
      }
    }
    owned.set(wall.id, cores);
    previous.push(...slices);
  }
  return owned;
}

// Exposed top and bottom patches, including sills and headers. A change in
// slice width does not create a cap where there is still wall on the other side.
export function wallCoreCaps(cores, inputs) {
  const raw = inputs.flatMap(input => input.slices);
  const result = new Map();
  for (const { wall, toLocal } of inputs) {
    const caps = [];
    for (const core of cores.get(wall.id)) {
      const box = bounds(core.points);
      for (const top of [false,true]) {
        const y = top ? core.v1 : core.v0;
        let patches = [core.points];
        for (const slice of raw) {
          const blocks = top ? slice.v0 <= y + EPS && slice.v1 > y + EPS
            : slice.v1 >= y - EPS && slice.v0 < y - EPS;
          if (blocks && overlaps(box,slice.box)) patches = patches.flatMap(p => subtract(p,slice.points));
          if (!patches.length) break;
        }
        for (const patch of patches) caps.push({ y, top, footprint:patch.map(toLocal) });
      }
    }
    result.set(wall.id,caps);
  }
  return result;
}
