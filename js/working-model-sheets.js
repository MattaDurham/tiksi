// Native plans and sections projected from the checked rooms and their measured wall runs.
// These viewports follow MODEL's project tags, including its per-room visibility.
import { fitScale, lineFrame, newViewport } from './doc-sets.js';
import { roomFaces } from './room-faces.js';
import { fmtLen, levelOfRoom, openingsOn, roomsOn, wallHeightOf, wallsOn, ws } from './store.js';

const length = metres => fmtLen(metres, { settings: ws.data?.settings || {} });
const paperBox = (x, y, w, h) => ({ x, y, w, h });
const note = (id, box, text, fontSize = 10, targetViewportId) => newViewport('text', box, { id, text, fontSize, showTitle: false, targetViewportId });

function bounds(points) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  return { center: [(left + right) / 2, (top + bottom) / 2], width: right - left, height: bottom - top };
}

function plan(id, title, level, points, box, callouts, highlightRoomIds) {
  const { center, width, height } = bounds(points);
  return newViewport('plan', box, {
    id, title, levelId: level.id, center, scale: fitScale(width + 1.2, height + 1.2, box.w, box.h),
    cut: Math.min(1.2, level.height || 1.2), callouts,
    highlightRoomIds, layers: { model: false, dims: false, rooms: !!highlightRoomIds, numbers: !!highlightRoomIds },
  });
}

function selectedRooms(property, job) {
  const selected = new Map(), rooms = new Map((property.rooms || []).map(r => [r.id, r]));
  const walls = new Set((property.walls || []).map(w => w.id));
  const trims = new Map((property.trims || []).map(t => [t.id, t]));
  const openings = new Map((property.openings || []).map(o => [o.id, o.wallId]));
  function include(roomId, groupName, project, items) {
    const room = rooms.get(roomId);
    if (!room?.pts || room.pts.length < 3) return;
    if (!selected.has(roomId)) selected.set(roomId, { room, scopes: new Set(), walls: new Map(), details: new Map() });
    const scope = selected.get(roomId);
    scope.scopes.add(groupName);
    function wall(id, mark, name) {
      if (!walls.has(id)) return;
      const old = scope.walls.get(id);
      scope.walls.set(id, { mark: mark || old?.mark, name: name || old?.name });
    }
    for (const line of project.scopeTakeoff?.lines || []) {
      if (line.detailSheet) {
        if (!scope.details.has(line.detailSheet)) scope.details.set(line.detailSheet, new Map());
        scope.details.get(line.detailSheet).set(project.id + '|' + (line.mark || line.name), line);
      }
      const wallName = line.wallName || /^([^:·]+?)(?:\s*:\s+|\s+·\s)/.exec(line.name || '')?.[1];
      wall(line.wallId || trims.get(line.sourceSection)?.wallId, line.wall, wallName);
    }
    for (const trim of trims.values()) {
      if (trim.projectId === project.id) wall(trim.wallId);
    }
    for (const item of items) for (const id of item.elementIds || []) wall(openings.get(id) || trims.get(id)?.wallId || id);
  }
  for (const group of job.groups) {
    for (const r of group.rooms) {
      const project = r.project, items = project.items || [];
      const roomId = project.roomId || project.scopeTakeoff?.source?.roomId;
      if (roomId) include(roomId, group.root.name, project, items);
      else for (const item of items) for (const id of item.elementIds || []) include(id, group.root.name, project, [item]);
    }
    for (const item of group.other?.items || []) {
      for (const id of item.elementIds || []) include(id, group.root.name, group.root, [item]);
    }
  }
  return selected;
}

// Keep a previously drawn elevation's mark when it still points at this side of this wall.
// Its geometry, tags, annotations and price all come from the current selection.
function authoredElevationMarks(property) {
  const marks = new Map();
  for (const set of property.docSets || []) {
    if (set.id === 'working-' + property.id) continue;
    for (const sheet of set.sheets || []) for (const v of sheet.viewports || []) {
      const mark = v.kind === 'section' && v.wallId && /^E\d+\b/i.exec(v.title || '')?.[0];
      if (!mark || !v.line) continue;
      if (!marks.has(v.wallId)) marks.set(v.wallId, []);
      marks.get(v.wallId).push({ mark, frame: lineFrame(v), sheet: /^A-2\d\d$/.test(sheet.number) ? sheet.number : '' });
    }
  }
  return marks;
}

function describeFace(face, scope, existing) {
  const wallIds = [...new Set(face.parts.filter(p => typeof p.side === 'number' && scope.walls.has(p.wallId)).map(p => p.wallId))];
  if (!wallIds.length) return null;
  const references = wallIds.map(id => scope.walls.get(id));
  const marks = [...new Set(references.map(w => w.mark).filter(Boolean))];
  const name = references.find(w => w.name)?.name || face.compass + ' wall';
  const archived = wallIds.flatMap(id => existing.get(id) || []).find(({ frame }) =>
    frame.nx * face.normal[0] + frame.ny * face.normal[1] < -0.98);
  const label = [archived?.mark, ...marks, name].filter(Boolean).join(' · ');
  return { face, wallId: wallIds[0], label, archived };
}

function section(id, detail, level, box) {
  const { face, label, wallId } = detail, [nx, ny] = face.normal;
  const offset = 0.36, a = face.a, b = face.b;
  const line = [a[0] + nx * offset, a[1] + ny * offset, b[0] + nx * offset, b[1] + ny * offset];
  const frame = lineFrame({ line });
  return newViewport('section', box, {
    id, title: label + ' · ' + length(face.length) + ' face', wallId, line, flip: frame.nx * nx + frame.ny * ny > 0,
    depth: offset + 0.12, limitToLine: true, center: [0, (level.elevation || 0) + face.height / 2],
    scale: fitScale(face.length + 0.25, face.height + 0.16, box.w, box.h), style: 'shaded-lines',
  });
}

function cutaway(id, detail, level, box) {
  const { face, label } = detail, [nx, nz] = face.normal;
  const mx = (face.a[0] + face.b[0]) / 2, mz = (face.a[1] + face.b[1]) / 2;
  const target = [mx, (level.elevation || 0) + face.height / 2, mz];
  const fov = 40, distance = Math.max(face.height, face.length * box.h / box.w) * 0.63 / Math.tan(fov * Math.PI / 360);
  const direction = [nx + 0.3 * nz, 0.09, nz - 0.3 * nx];
  const position = target.map((n, i) => n + direction[i] * distance / Math.hypot(...direction));
  return newViewport('view3d', box, {
    id, title: label + ' · model cutaway', style: 'shaded-lines',
    camera: { position, target, fov, parallel: true }, cut: { normal: [nx, 0, nz], d: nx * mx + nz * mz + 0.36 },
  });
}

function roomSheets(scope, faces, level, roomNumber, existing, usedSheets) {
  const { room } = scope;
  const details = faces.filter(f => f.roomId === room.id).map(f => describeFace(f, scope, existing)).filter(Boolean);
  const bySheet = new Map(), sheets = [];
  for (const d of details) {
    const number = d.archived?.sheet || '';
    if (!bySheet.has(number)) bySheet.set(number, []);
    bySheet.get(number).push(d);
  }
  const reserved = new Set([...existing.values()].flat().map(m => m.sheet));
  for (const [archivedNumber, onSheet] of [...bySheet].sort(([a], [b]) => a.localeCompare(b))) {
    // Keep the established sheet and wall marks when the authored key matches the current faces.
    const fallback = 'A-' + (200 + roomNumber);
    const base = archivedNumber && !usedSheets.has(archivedNumber) ? archivedNumber
      : !reserved.has(fallback) && !usedSheets.has(fallback) ? fallback : 'A-R' + roomNumber;
    onSheet.sort((a, b) => (a.archived?.mark || '').localeCompare(b.archived?.mark || '', undefined, { numeric: true }));
    for (let i = 0; i < onSheet.length; i += 4) {
      const group = onSheet.slice(i, i + 4);
      let number = base, suffix = 1;
      while (usedSheets.has(number)) number = base + '.' + ++suffix;
      usedSheets.add(number);
      const id = 'work-model-' + number, title = room.name + ' · wall elevations';
      const views = [
        note(id + '-title', paperBox(0.74, 0.65, 12.9, 0.44), room.name, 19),
        note(id + '-scope', paperBox(0.77, 1.03, 12.9, 0.50), [...scope.scopes].join('  ·  '), 10),
      ];
      const rowHeight = 8.4 / group.length;
      group.forEach((detail, index) => views.push(section(id + '-s' + index, detail, level,
        paperBox(0.82, 1.52 + index * rowHeight, 6.45, rowHeight - 0.55))));
      const main = group.reduce((longest, d) => d.face.length > longest.face.length ? d : longest);
      views.push(cutaway(id + '-3d', main, level, paperBox(7.52, 1.52, 6.2, 3.97)));
      views.push(plan(id + '-plan', 'Interior elevations on plan', level, room.pts,
        paperBox(7.52, 6.05, 6.2, 3.6), views.filter(v => v.kind === 'section').map(v => v.id)));
      sheets.push({ id, number, title, viewports: views });
    }
  }
  return sheets;
}

// A measured part can cite an authored connection detail instead of a straight wall. Reuse only
// that detail's native camera and cutting plane. The picture and part list follow the selected model.
function linkedDetails(property, scopes) {
  const wanted = new Map(), result = new Map();
  for (const scope of scopes) for (const [number, parts] of scope.details) {
    if (!wanted.has(number)) wanted.set(number, { parts: new Map(), rooms: new Set() });
    const entry = wanted.get(number);
    entry.rooms.add(scope.room.name);
    for (const [key, part] of parts) entry.parts.set(key, part);
  }
  const authored = (property.docSets || []).filter(s => s.id !== 'working-' + property.id).flatMap(s => s.sheets || []);
  for (const [number, entry] of [...wanted].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))) {
    const source = authored.find(s => s.number === number);
    const cameras = (source?.viewports || []).filter(v => ['section', 'elevation', 'view3d'].includes(v.kind));
    if (!cameras.length) continue;
    const parts = [...entry.parts.values()], pages = [];
    const count = Math.max(Math.ceil(cameras.length / 2), Math.ceil(parts.length / 12));
    for (let i = 0; i < count; i++) {
      const id = 'work-model-detail-' + authored.indexOf(source) + '-' + i;
      const pageNumber = number + (i ? '.' + (i + 1) : '');
      const views = [note(id + '-title', paperBox(.74, .65, 12.9, .5), source.title, 19),
        note(id + '-rooms', paperBox(.77, 1.09, 12.9, .5), [...entry.rooms].join(', '))];
      const group = cameras.slice(i * 2, i * 2 + 2);
      group.forEach((camera, j) => {
        const available = group.length > 1 ? 3.62 : 7.62;
        const fit = Math.min(1, 8.25 / camera.w, available / camera.h);
        const w = camera.w * fit, h = camera.h * fit;
        views.push(newViewport(camera.kind, paperBox(.78 + (8.25 - w) / 2, 1.7 + j * 4.1, w, h), {
          id: id + '-v' + j, title: camera.title, scale: camera.scale / fit,
          line: camera.line, flip: camera.flip, center: camera.center, depth: camera.depth, wallId: camera.wallId,
          camera: camera.camera, cut: camera.cut, style: 'shaded-lines',
        }));
      });
      views.push(note(id + '-marks', paperBox(9.27, 1.67, 4.5, .5), 'CUTS ON THIS DETAIL', 11));
      parts.slice(i * 12, i * 12 + 12).forEach((part, j) => {
        const cut = Number.isFinite(part.lengthIn) ? length(part.lengthIn * .0254) : '';
        const mark = [part.mark, cut].filter(Boolean).join('  ·  ');
        views.push(note(id + '-cut' + j, paperBox(9.27, 2.18 + j * .65, 4.45, .61),
          [mark, part.name].filter(Boolean).join('\n'), 9));
      });
      pages.push({ id, number: pageNumber, title: source.title, viewports: views });
    }
    result.set(number, pages);
  }
  return result;
}

function roomIndex(id, group, sheetsByRoom) {
  const views = [note(id + '-rooms', paperBox(10.05, 1.58, 3.6, .5), 'ROOMS IN SCOPE', 11)];
  let y = 2.14;
  group.forEach(({ room }, j) => {
    const refs = sheetsByRoom[j];
    views.push(note(id + '-r' + j, paperBox(10.05, y, 3.65, .5), room.name, 11, refs[0]?.viewports[0]?.id));
    y += .48;
    for (const [i, sheet] of refs.entries()) {
      const col = i % 4;
      views.push(note(id + '-r' + j + '-s' + i, paperBox(10.05 + col * .9, y, .87, .50),
        sheet.number, 9, sheet.viewports[0].id));
      if (col === 3 || i === refs.length - 1) y += .50;
    }
    y += .14;
  });
  return views;
}

export function workingModelSheets(property, job) {
  if (!job || !property.levels?.length) return [];
  const selected = selectedRooms(property, job), existing = authoredElevationMarks(property), sheets = [];
  const details = linkedDetails(property, selected.values());
  const rooms = property.rooms || [], usedSheets = new Set([...details.values()].flat().map(s => s.number));
  for (const [levelIndex, level] of property.levels.entries()) {
    const scoped = [...selected.values()].filter(s => levelOfRoom(property, s.room).id === level.id);
    if (!scoped.length) continue;
    const faces = roomFaces({ walls: wallsOn(property, level.id), rooms: roomsOn(property, level.id),
      openings: openingsOn(property, level.id), heightOf: wall => wallHeightOf(property, wall) });
    for (let i = 0; i < scoped.length; i += 5) {
      const group = scoped.slice(i, i + 5);
      const detailSheets = group.map(scope => roomSheets(scope, faces, level, rooms.indexOf(scope.room) + 1, existing, usedSheets));
      const id = 'work-model-l' + levelIndex + '-p' + (1 + i / 5);
      const number = 'A-' + (101 + levelIndex) + (i ? '.' + (1 + i / 5) : '');
      const title = (level.name || 'Level') + ' · selected rooms';
      const refs = group.map((scope, j) => [...detailSheets[j], ...[...scope.details.keys()].sort().flatMap(number => details.get(number) || [])]);
      const views = [
        note(id + '-title', paperBox(0.74, 0.68, 12.9, 0.50), title, 21),
        plan(id + '-plan', 'Location of the selected rooms', level, group.flatMap(s => s.room.pts),
          paperBox(0.82, 1.45, 8.9, 8.44), [], group.map(s => s.room.id)),
        ...roomIndex(id, group, refs),
      ];
      sheets.push({ id, number, title, viewports: views }, ...detailSheets.flat());
    }
  }
  return [...sheets, ...[...details.values()].flat()];
}
