// Bind an authored room and detail layout to the checked projects. Sheet geometry, graphic
// positions, photo locations and established identifiers come from the property's template.
import { newViewport } from './doc-sets.js';
import { fmtLen, ws } from './store.js';

const length = metres => fmtLen(metres, { settings: ws.data?.settings || {} });
const byId = records => new Map((records || []).map(r => [r.id, r]));

export function approvedElevationGeometryKey(property) {
  // Pricing changes do not invalidate a room illustration. A geometry, viewpoint-source,
  // material, opening or project-linked mesh change switches it back to the live model.
  const fields = ['levels','walls','openings','rooms','trims','fixtures','hidden','tagOf','phaseOf','phaseShown'];
  const rows = fields.map(k => k === 'levels' ? (property.levels || []).map(l => [l.id,l.elevation,l.height]) : property[k] || null);
  rows.push((property.scans || []).map(s => [s.id,s.assetRevision,s.pos,s.rot,s.rotY,s.scale,s.flip,s.visible,s.materialBindings,s.partOffsets]));
  rows.push((ws.data?.materials || []).filter(m => m.propertyIds?.includes(property.id) ||
    (property.walls || []).some(w => ['material','materialIn','materialPos','materialNeg'].some(k => w[k] === m.id)) ||
    (property.rooms || []).some(r => r.material === m.id)).map(m => [m.id,m.color,m.pattern,m.photoId,m.roughness,m.tile]));
  const value = JSON.stringify(rows);
  let first = 2166136261, second = 5381;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i); first = Math.imul(first ^ c, 16777619); second = Math.imul(second, 33) ^ c;
  }
  return [value.length, first >>> 0, second >>> 0].join('.');
}

function roomScope(job, bindings) {
  const rooms = new Map();
  for (const group of job.groups) for (const room of group.rooms) {
    const r = room.project, id = r.roomId || r.scopeTakeoff?.source?.roomId;
    if (!id) continue;
    if (!rooms.has(id)) rooms.set(id, { roots: [], parts: [], choices: {} });
    const entry = rooms.get(id);
    entry.roots.push(group.root.id);
    entry.parts.push(...(r.scopeTakeoff?.lines || []));
    const spec = bindings.assemblies?.[group.root.id];
    if (spec) entry.choices[spec.group] = spec;
  }
  return rooms;
}

function drawingRoom(sheet, selected) {
  return (sheet.roomIds || []).find(id => selected.has(id));
}

function formatNote(text, scope, spec, named = {}) {
  return (text || '').replace(/\{([\w.]+)\}/g, (_, key) => {
    if (Object.hasOwn(named, key)) return named[key];
    const [role, field] = key.split('.');
    return scope?.choices[role]?.[field] ?? spec.defaults?.[role]?.[field] ?? '';
  });
}

function measuredFace(view, reference, scope, property, layout, trims) {
  const section = layout.viewports.find(v => v.id === reference.sectionId);
  const ids = new Set(reference.wallIds?.length ? reference.wallIds : [section?.wallId]);
  const parts = scope.parts.filter(p => ids.has(p.wallId || trims.get(p.sourceSection)?.wallId) ||
    (reference.wallMark && p.wall === reference.wallMark));
  const cuts = parts.reduce((n, p) => n + (p.quantity ?? 1), 0);
  const wall = (property.walls || []).find(w => w.id === section?.wallId);
  if (!section || !wall) return { ...view, text: 'Wall reference requires a matching model wall.' };
  const [ax, ay, bx, by] = section.line;
  const high = wall.height || property.levels?.find(l => l.id === wall.level)?.height || property.wallHeight;
  const openings = (property.openings || []).filter(o => ids.has(o.wallId) && (reference.openingIds || []).includes(o.id))
    .map(o => property.openingMarks?.[o.id]).filter(Boolean);
  return { ...view, text: [section.title.trim() + '   ' + length(Math.hypot(bx - ax, by - ay)) + ' wide × ' +
    length(high) + ' high   ·   ' + cuts + (cuts === 1 ? ' cut' : ' cuts') + ' on ' + reference.cutSheet,
  openings.length ? 'Openings   ' + openings.join(', ') : '', reference.note || ''].filter(Boolean).join('\n') };
}

function fittingMarks(parts, rule) {
  return parts.filter(p => p.detailSheet === rule.sheet && Number.isFinite(p.lengthIn) &&
    (p.name || '').toLowerCase().includes(rule.match.toLowerCase())).map(p =>
    p.mark + ' ' + length(p.lengthIn * 0.0254)).join(', ');
}

function cutaway(view, key, scope, bindings, property, stateKey) {
  const source = bindings.cutaways[key], photos = property.photos || [];
  const roots = [...scope.roots].sort().join('|');
  const image = source?.images?.find(i => i.roots.join('|') === roots && i.geometryKey === stateKey && photos.some(p => p.id === i.photoId));
  if (image) return { ...view, kind:'image', photoId:image.photoId, page:1, title:source.title, crop:undefined };
  if (!source?.camera) return null;
  const crop = source.scope;
  const cutawayScope = crop && {
    roomId:crop.roomId, walls:crop.walls, bounds:crop.bounds, fixedScans:crop.fixedScans,
    scanIds:[...new Set(scope.roots.flatMap(id => crop.scansByRoot?.[id] || []))],
  };
  return newViewport('view3d', view, { id:view.id, title:source.title, showTitle:view.showTitle,
    number:view.number, camera:source.camera, cut:source.cut, cutawayScope, tags:source.contextTags || {}, style:'shaded-lines' });
}

function bindSheet(sheet, entry, selected, property, bindings, stateKey, trims) {
  const roomId = drawingRoom(entry, selected), scope = selected.get(roomId);
  if (entry.roomIds?.length && !scope) return null;
  if (entry.requireRole && ![...selected.values()].some(s => s.choices[entry.requireRole])) return null;
  if (entry.requireDetail && !scope?.parts.some(p => entry.requireDetail.includes(p.detailSheet))) return null;
  const views = [];
  // The issued sheet sometimes used a photographic overlay for a painted section.
  // When that plate is retired, expose the live joint lines in its original frame.
  const uncovered = new Set(sheet.viewports.flatMap((v, i, all) =>
    v.kind === 'image' && entry.views?.[v.id]?.drop && all[i-1]?.kind === 'section' ? [all[i-1].id] : []));
  for (const v of sheet.viewports) {
    const rule = entry.views?.[v.id] || {}, local = rule.roomId ? selected.get(rule.roomId) : scope;
    if (rule.roomId && !local || rule.drop) continue;
    if (rule.whenRole && !local?.choices[rule.whenRole]) continue;
    if (rule.requireKey && bindings.geometryKey !== stateKey) continue;
    if (rule.cutaway) {
      const next = local && cutaway(v, rule.cutaway, local, bindings, property, stateKey);
      if (next) views.push(next);
      continue;
    }
    if (rule.face && local) { views.push(measuredFace(v, rule.face, local, property, sheet, trims)); continue; }
    if (v.kind === 'text') {
      const choice = rule.byRole && local?.choices[rule.byRole];
      const pattern = choice ? rule.on : rule.off;
      const named = rule.cuts && local ? { cuts:fittingMarks(local.parts, rule.cuts) } : {};
      const text = formatNote(pattern ?? rule.text ?? v.text, local, bindings, named);
      views.push({ ...v, text, ...(rule.targetId ? { targetViewportId:rule.targetId } : {}) });
    } else if (['section','elevation','view3d','plan'].includes(v.kind)) {
      const tags = Object.fromEntries(Object.entries(v.tags || {}).filter(([k]) => !Object.hasOwn(property.programTags || {}, k.replace(/:[ep]$/, ''))));
      views.push({ ...v, tags, ...(uncovered.has(v.id) ? { style:'lines' } : {}), ...(rule.limit ? { limitToLine:true } : {}) });
    } else views.push({ ...v });
  }
  return { ...sheet, title:entry.title || sheet.title, viewports:views };
}

export function approvedElevationSheets(property, job, template) {
  const bindings = template?.elevations;
  if (!bindings || !job?.groups?.length) return [];
  const selected = roomScope(job, bindings);
  if (!selected.size) return [];
  const stateKey = approvedElevationGeometryKey(property), trims=byId(property.trims);
  return (template.sheets || []).flatMap(sheet => {
    const entry = bindings.sheets?.[sheet.number];
    if (!entry) return [];
    const result = bindSheet(sheet, entry, selected, property, bindings, stateKey, trims);
    return result ? [result] : [];
  });
}
