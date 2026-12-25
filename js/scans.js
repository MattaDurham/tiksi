// Scan import and display: one entry point sniffs the file, stores the bytes in IndexedDB
// and returns the scan record; loadScanObject turns a record back into a three object
// (point cloud, mesh or Gaussian splat) wrapped in a transform group the inspector edits.
// Point clouds parse in a Worker created from a Blob URL so the UI never freezes.

import { queueModelImages, resizePicture } from './model-images.js';
import { setModelXray } from './model-xray.js';
import * as THREE from 'three';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { modelMaterialSlots, applyModelMaterials, sharpenModelTextures, materialTextures, ownedTextures } from './model-materials.js';
import { shrunkSize, scanTooLarge, megabytes } from './render-quality.js';
import { prepareModelPackage } from './scanbundle.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PCDLoader } from 'three/addons/loaders/PCDLoader.js';
import { uid, touch, putFile, getFile, deleteFile, materialById, ws } from './store.js';
import { isLAS, lasHeader, parsePLYHeader, parseAndRecentre, recentre } from './las.js';
import { makePointCloud, updatePointCloud, decimate, fromGeometry } from './pointcloud.js';
import { ensureSpark, loadSplat, disposeSplat, splatBounds, splatDrawables, splatBusy, releaseSplatRenderer } from './splats.js';
import { working } from './work-in-progress.js';
import { applyPartOffsets } from './model-objects.js';
import { normalizeScenes } from './sketchup-scenes.js';

export { splatDrawables, splatBusy, releaseSplatRenderer };

export const SCAN_ACCEPT = '.skp,.blend,.ifc,.step,.stp,.iges,.igs,.dxf,.laz,.usd,.usda,.usdc,.usdz,.rvt,.dwg,.3dm,.e57,.ply,.splat,.spz,.ksplat,.sog,.obj,.dae,.fbx,.3ds,.glb,.gltf,.stl,.zip,.pcd,.xyz,.pts,.txt,.las';
const DEFAULT_BUDGET = 2000000;
const FLIP_X = new THREE.Quaternion(1, 0, 0, 0);     // 180 degrees about X: y-down captures become y-up
const FLIP_M = new THREE.Matrix4().makeRotationX(Math.PI);
const PARSE_TIMEOUT_MS = 180000;

function ext(name) { return String(name || '').split('.').pop().toLowerCase(); }
// Rejections are not always Error objects (Spark rejects with plain values): never show 'undefined'.
const errMsg = e => String(e && e.message || e);

// A text cloud must hold at least one row of three numbers (same tokens as parseXYZ). Only a
// file that fits the window can be refused: a longer one is left to the parser to judge.
const XYZ_SNIFF_BYTES = 1 << 20;
function hasXYZRow(buffer) {
  if (buffer.byteLength > XYZ_SNIFF_BYTES) return true;
  const text = new TextDecoder().decode(new Uint8Array(buffer));
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line[0] === '#' || line.startsWith('//')) continue;
    const t = line.split(/[\s,;]+/);
    if (t.length >= 3 && t[0] !== '' && isFinite(+t[0]) && isFinite(+t[1]) && isFinite(+t[2])) return true;
  }
  return false;
}

// Decide what a file is from its bytes, not only its extension.
export function sniffKind(extension, buffer) {
  if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength) throw new Error('The file is empty');
  if (buffer.byteLength > 600 * 1024 * 1024) throw new Error('Scan files must be smaller than 600 MB');
  if (['splat', 'spz', 'ksplat', 'sog'].includes(extension)) return 'splat';
  if (['obj', 'stl'].includes(extension)) return 'mesh';
  if (extension === 'glb' || extension === 'gltf') {
    const gltf = inspectGltf(buffer, extension);
    const external = [...(gltf.buffers || []), ...(gltf.images || [])].find(r => r.uri && !r.uri.startsWith('data:'));
    if (external) throw new Error('Missing external glTF resources. Import the complete exported ZIP or a self-contained GLB.');
    return 'mesh';
  }
  if (extension === 'las') {
    if (!isLAS(buffer)) throw new Error('Not a LAS file (missing LASF signature)');
    const h = lasHeader(buffer);
    if (h.compressed) throw new Error('Compressed LAS/LAZ is not supported. Export uncompressed LAS or PLY.');
    return 'points';
  }
  if (['xyz', 'pts', 'txt'].includes(extension)) {
    if (!hasXYZRow(buffer)) throw new Error('No x y z number columns found');
    return 'points';
  }
  if (extension === 'pcd') return 'points';
  if (extension === 'ply') {
    const h = parsePLYHeader(buffer);
    if (h.isGaussian) return 'splat';
    return h.hasFaces ? 'mesh' : 'points';
  }
  throw new Error('Unsupported file type .' + extension + '. Import GLB, GLTF/OBJ ZIP, PLY, STL, LAS, PCD, XYZ, PTS or a supported splat.');
}

export function inspectGltf(buffer, format) {
  let json;
  if (format === 'glb') {
    if (buffer.byteLength < 20) throw new Error('Truncated GLB header');
    const dv = new DataView(buffer);
    if (dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2) throw new Error('Not a GLB 2.0 file');
    if (dv.getUint32(8, true) !== buffer.byteLength) throw new Error('GLB length does not match its header');
    let offset = 12;
    while (offset < buffer.byteLength) {
      if (offset + 8 > buffer.byteLength) throw new Error('Truncated GLB chunk header');
      const len = dv.getUint32(offset, true), type = dv.getUint32(offset + 4, true);
      if (len % 4 || offset + 8 + len > buffer.byteLength) throw new Error('Truncated or unaligned GLB chunk');
      if (offset === 12) { if (type !== 0x4e4f534a) throw new Error('GLB must begin with JSON'); json = new TextDecoder().decode(new Uint8Array(buffer, offset + 8, len)); }
      offset += 8 + len;
    }
  } else json = new TextDecoder().decode(buffer);
  let gltf; try { gltf = JSON.parse(json); } catch (e) { throw new Error('Invalid glTF JSON'); }
  if (!gltf.asset || gltf.asset.version !== '2.0') throw new Error('Only glTF 2.0 is supported');
  const unsupported = (gltf.extensionsRequired || []).filter(e => ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'].includes(e));
  if (unsupported.length) throw new Error('This model requires ' + unsupported.join(', ') + '. Export an uncompressed GLTF/GLB with PNG or JPEG textures.');
  return gltf;
}

// ---------- import ----------
// Nothing is stored and no record is created until the bytes have at least been sniffed, so a
// file that is not what its extension claims never leaves a record that errors on every mount.
export async function importScanFile(file, prop, hooks, extra) {
  if (!file) return null;
  const name = file.name;
  const progress = (l, f) => hooks && hooks.progress && hooks.progress(l, f);
  progress('Reading ' + name, 0.1);
  const buffer = await working(file.arrayBuffer());
  return importScanBytes(buffer, name, prop, hooks, extra);
}

// Same contract for bytes that did not arrive as a File (a download from a share link).
// `extra` is merged into the record (a source link, for instance). Throws on a file the
// sniffer refuses; returns null for a supported-but-not-yet type after a toast.
// (Counted as work in progress until the scan is in the store: see work-in-progress.js.)
export function importScanBytes(buffer, name, prop, hooks, extra) { return working(importBytes(buffer, name, prop, hooks, extra)); }
async function importBytes(buffer, name, prop, hooks, extra) {
  const progress = (l, f) => hooks && hooks.progress && hooks.progress(l, f);
  const signal = hooks && hooks.signal;
  const cancelled = () => { if (signal && signal.aborted) throw signal.reason || new Error('Import cancelled'); };
  const originalBuffer = buffer, originalName = name;
  let e, kind, prepared, info, sketchupScenes = [];
  try {
    cancelled();
    if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength) throw new Error('The file is empty');
    if (buffer.byteLength > 600 * 1024 * 1024) throw new Error('Scan files must be smaller than 600 MB');
    prepared = await prepareModelPackage(buffer, name);
    buffer = prepared.buffer; name = prepared.name; e = ext(name);
    try {kind = sniffKind(e, buffer);}
    catch(err) {
      if(e==='glb' && /requires KHR_draco|requires EXT_meshopt|requires KHR_texture_basisu/.test(err.message)) {
        const {nativeConvert}=await import('./native-conversion.js');
        const converted=await nativeConvert(buffer,'.glb');buffer=converted.buffer;
        prepared.warnings=[...(prepared.warnings||[]),'Compressed GLB decoded by local Blender.',...converted.warnings];
        prepared.conversionJobId=converted.conversionJobId;kind=sniffKind(e,buffer);
      } else throw err;
    }
    if(e==='glb') {
      const doc=inspectGltf(buffer,e),warnings=prepared.warnings||(prepared.warnings=[]);
      // A converted SketchUp model carries its scenes (server/sketchup_convert.py read_scenes).
      sketchupScenes=normalizeScenes(doc.scenes?.[doc.scene||0]?.extras?.sketchupScenes);
      if(doc.animations?.length||doc.skins?.length)warnings.push('Animations/rigs are retained in the original GLB; Tiksi edits static design geometry.');
      if(doc.cameras?.length||doc.extensions?.KHR_lights_punctual)warnings.push('Source cameras/lights are retained in the original; Tiksi uses its own environment.');
    }
    progress('Validating ' + name, 0.2);
    info = await validateScan(buffer, e, kind, name, hooks);
    cancelled();
  } catch (err) { if (info?.object) disposeScanObject(info.object); progress(null); const error = new Error(name + ': ' + errMsg(err)); error.jobId=err.jobId; throw error; }
  const id = uid('scan');
  progress('Storing ' + name, 0.3);
  let originalFileId = id;
  try {
    await putFile(id, buffer, { name, format: e, kind });
    if (buffer !== originalBuffer || name !== originalName) {
      originalFileId = uid('source');
      try { await putFile(originalFileId, originalBuffer, { name: originalName, format: ext(originalName), kind: 'source' }); }
      catch (err) { await deleteFile(id); throw err; }
    }
  } catch (err) { if (info?.object) disposeScanObject(info.object); throw err; }
  const scan = Object.assign({
    id, name, bytes: buffer.byteLength, originalName, originalFileId, importWarnings: prepared.warnings || [], conversionJobId: prepared.conversionJobId || null, materialIdentities: info?.materialIdentities || {}, importedEvidence: info?.importedEvidence || null, format: e, kind, pos: [0, 0, 0], rotY: 0, rot: [0, 0, 0], scale: 1, visible: true,
    pointSize: 0.02, pointColor: 'rgb', budget: DEFAULT_BUDGET, flip: kind === 'splat',
  }, extra || {});
  prop.scans = prop.scans || [];
  prop.scans.push(scan);
  // Its scenes become saved views when MODEL first loads it and its parts have their tags
  // (viewer3d.js addScanToScene, sketchup-scenes.js).
  if (sketchupScenes.length) { scan.sketchupScenes = sketchupScenes; scan.scenesPending = true; }
  if (info?.object) keepPreparedMesh(id, info.object);
  touch();
  return scan;
}

// ---------- worker parsing ----------
// Two failure classes are kept apart: the worker itself being unavailable (file://, CSP, the
// module failing to load) falls back to a main-thread parse; a parser error or the watchdog is
// final and is reported as-is, so a file is never parsed twice and a wedged worker is killed.
let worker = null, workerUrl = null, msgId = 0, workerBroken = false;
const pending = {};
function unavailable(msg) { const err = new Error(msg); err.workerUnavailable = true; return err; }
function getWorker() {
  if (worker) return worker;
  if (workerBroken) throw unavailable('scan worker unavailable');
  const modUrl = new URL('./las.js', import.meta.url).href;
  // Messages can arrive before the dynamic import settles, so queue them until it does.
  const src = `const q = []; self.onmessage = e => q.push(e);
    import(${JSON.stringify(modUrl)}).then(m => { m.workerMain(self); for (const e of q) self.onmessage(e); })
      .catch(e => self.postMessage({ fatal: String(e && e.message || e) }));`;
  workerUrl = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  try { worker = new Worker(workerUrl, { type: 'module' }); }
  catch (e) { workerBroken = true; URL.revokeObjectURL(workerUrl); workerUrl = null; throw unavailable('scan worker: ' + errMsg(e)); }
  worker.onmessage = e => {
    const d = e.data;
    // The module could not load inside the worker: that will not change, stop trying.
    if (d.fatal) { workerBroken = true; failWorker(unavailable('scan worker: ' + d.fatal)); return; }
    const p = pending[d.id];
    if (!p) return;
    if (d.progress != null && d.ok == null) { p.onProgress && p.onProgress(d.progress); return; }
    delete pending[d.id];
    d.ok ? p.resolve(d) : p.reject(new Error(d.error));
  };
  worker.onerror = err => failWorker(unavailable('scan worker failed: ' + (err && err.message || 'unknown')));
  return worker;
}
function failWorker(err) {
  for (const id of Object.keys(pending)) { pending[id].reject(err); delete pending[id]; }
  if (worker) worker.terminate();
  worker = null;
  if (workerUrl) { URL.revokeObjectURL(workerUrl); workerUrl = null; }
}
function parseInWorker(format, buffer, name, onProgress) {
  return new Promise((resolve, reject) => {
    let w;
    try { w = getWorker(); } catch (e) { reject(e); return; }
    const id = ++msgId;
    // Watchdog: a wedged worker must not leave the import spinning forever. Terminating it
    // rejects every pending parse; the next request starts a fresh worker.
    const timer = setTimeout(() => { if (pending[id]) failWorker(new Error('Parsing ' + name + ' timed out')); }, PARSE_TIMEOUT_MS);
    pending[id] = { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); }, onProgress };
    // A detached or non-transferable buffer throws synchronously; that must settle the promise too.
    try { w.postMessage({ id, format, buffer }, [buffer]); }
    catch (e) { delete pending[id]; clearTimeout(timer); reject(e); }
  });
}

// `handOver`: the caller is finished with `buffer` (a loaded scan's bytes, read for this parse
// only), so the worker is given the bytes themselves and the page keeps no copy of the original
// while the cloud is built. Without it (an import, which stores the same bytes afterwards) the
// worker gets a copy. `again` re-reads the bytes for the rare case the worker turns out to be
// unusable after it has already taken them.
async function parsePoints(buffer, e, name, hooks, handOver = false, again = null) {
  const prog = f => hooks && hooks.progress && hooks.progress('Parsing ' + name, 0.3 + f * 0.6);
  if (e === 'pcd') {
    const header = new TextDecoder().decode(buffer.slice(0, Math.min(buffer.byteLength, 65536)));
    if (!/^FIELDS\s+.*\bx\b.*\by\b.*\bz\b/im.test(header) || !/^DATA\s+(ascii|binary|binary_compressed)\s*$/im.test(header)) throw new Error('Invalid PCD header; expected FIELDS x y z and a DATA encoding');
    const pts = new PCDLoader().parse(buffer);
    const r = fromGeometry(pts.geometry);
    pts.geometry.dispose(); pts.material.dispose();
    recentre(r.positions);
    return r;
  }
  const format = e === 'las' ? 'las' : (e === 'ply' ? 'ply' : 'xyz');
  try {
    const forWorker = handOver ? buffer : buffer.slice(0);   // the worker takes ownership of what it is sent
    const r = await parseInWorker(format, forWorker, name, prog);
    return { positions: r.positions, colors: r.colors, count: r.count, hasColor: r.hasColor };
  } catch (err) {
    if (!err.workerUnavailable) throw err;
    // No worker (file://, CSP): parse here instead; the console freezes for large files.
    // Bytes already handed to a worker that then failed to start are read again.
    if (!buffer.byteLength && again) buffer = await again();
    return parseAndRecentre(format, buffer, prog);
  }
}

// Keep one validated mesh until its first display, avoiding a second parse on import.
let preparedMesh = null;
function keepPreparedMesh(id, object) {
  if (preparedMesh) { clearTimeout(preparedMesh.timer); disposeScanObject(preparedMesh.object); }
  const entry = { id, object, timer: null }; preparedMesh = entry;
  entry.timer = setTimeout(() => { if (preparedMesh === entry) { disposeScanObject(entry.object); preparedMesh = null; } }, 60000);
}

const displayImages = new WeakMap();
export async function loadMesh(buffer, e, textureLimit = 0) {
  let obj;
  if (e === 'ply') {
    const geo = new PLYLoader().parse(buffer);
    const hasColor = !!geo.getAttribute('color');
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    obj = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: hasColor ? 0xffffff : 0x9fb3c2, vertexColors: hasColor, roughness: 0.9 }));
  } else if (e === 'stl') {
    // A forged triangle count must not drive STLLoader into an enormous allocation.
    const header = new TextDecoder().decode(buffer.slice(0, Math.min(buffer.byteLength, 512)));
    const ascii = /^\s*solid\b/i.test(header) && /\bfacet\s+normal\b/i.test(header);
    if (!ascii) {
      if (buffer.byteLength < 84) throw new Error('Truncated binary STL header');
      const triangles = new DataView(buffer).getUint32(80, true);
      if (!triangles || 84 + triangles * 50 !== buffer.byteLength) throw new Error('Binary STL triangle count does not match its length');
    }
    const geo = new STLLoader().parse(buffer);
    obj = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x9fb3c2, roughness: 0.85 }));
  } else if (e === 'obj') {
    obj = new OBJLoader().parse(new TextDecoder().decode(buffer));
    obj.traverse(o => { if (o.isMesh) o.material = new THREE.MeshStandardMaterial({ color: 0x9fb3c2, roughness: 0.9 }); });
  } else {
    let stats;
    const loader = new GLTFLoader().register(parser => {
      stats = queueModelImages(parser, textureLimit);
      return { name: 'TiksiImageQueue' };
    });
    obj = (await loader.parseAsync(buffer, '')).scene;
    if (stats.error) { disposeScanObject(obj); throw stats.error; }
    if (stats.reduced) displayImages.set(obj, stats);
  }
  // A plan proposed from the scan puts model faces exactly on the scanned surfaces; the
  // scan wins those coplanar fights so the reference reads through instead of speckling.
  obj.traverse(o => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m) continue;
      m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2;
    }
  });
  return obj;
}

// Decode before creating a record: corrupted exports never poison the scan list.
async function validateScan(buffer, format, kind, name, hooks) {
  if (kind === 'points') {
    const data = await parsePoints(buffer, format, name, hooks);
    if (!data.count) throw new Error('No points found');
    for (const v of data.positions) if (!Number.isFinite(v)) throw new Error('Point coordinates are not finite');
    return;
  }
  if (kind === 'splat') {
    if (format === 'splat') {
      if (buffer.byteLength % 32) throw new Error('Truncated SPLAT file (records are 32 bytes)');
      const dv = new DataView(buffer);
      for (let o = 0; o < buffer.byteLength; o += 32) for (let c = 0; c < 6; c++) {
        const value = dv.getFloat32(o + c * 4, true);
        if (!Number.isFinite(value) || (c >= 3 && value < 0)) throw new Error('SPLAT has invalid coordinates or scale');
      }
    }
    const { mesh, count } = await loadSplat(buffer, format, name, hooks);
    disposeSplat(mesh);
    if (!count) throw new Error('No splats found');
    return;
  }
  if (format === 'obj' && /^\s*mtllib\s+/m.test(new TextDecoder().decode(buffer))) throw new Error('OBJ needs its MTL and texture files. Import the complete OBJ ZIP or export GLB.');
  const obj = await loadMesh(buffer, format, hooks?.textureLimit);
  let vertices = 0;
  try {
    obj.traverse(o => {
      if (!o.isMesh || !o.geometry) return;
      const p = o.geometry.getAttribute('position');
      if (!p) return;
      vertices += p.count;
      for (let i = 0; i < p.count; i++) for (let j = 0; j < 3; j++) if (!Number.isFinite(p.getComponent(i, j))) throw new Error('Mesh has invalid vertex coordinates');
      const index = o.geometry.index;
      if (index) for (const i of index.array) if (i < 0 || i >= p.count) throw new Error('Mesh index is outside its vertices');
    });
    if (!vertices) throw new Error('No mesh geometry found');
    const materialIdentities={};
    for(const slot of modelMaterialSlots(obj)) {
      const id=slot.material.userData.tiksiMaterialId || /\[(mat-[^\]]+)\]/.exec(slot.name)?.[1];
      const exact=ws.data?.materials.filter(m=>m.name===slot.name) || [];
      const record=id && materialById(id) || (exact.length===1?exact[0]:null);
      if(record)materialIdentities[slot.key]=record.id;
    }
    let importedEvidence = null; obj.traverse(o => { if (o.userData?.tiksiEvidenceManifest?.format === 'tiksi-model-evidence') importedEvidence = structuredClone(o.userData.tiksiEvidenceManifest); });
    return {materialIdentities, object:obj, importedEvidence};
  } catch (e) { disposeScanObject(obj); throw e; }
}

// ---------- scene objects ----------
// Each builder fills `inner` and returns the stats the inspector shows.
async function buildPoints(buffer, e, scan, inner, wrapper, hooks) {
  hooks && hooks.progress && hooks.progress('Parsing ' + scan.name, 0.3);
  // The last use of these bytes: hand them to the parser, keep nothing.
  const again = async () => { const rec = await getFile(scan.id); if (!rec || !rec.buffer) throw new Error('The scan bytes are no longer in storage'); return rec.buffer; };
  let data = await parsePoints(buffer, e, scan.name, hooks, true, again);
  // An empty cloud would import "successfully" and sit invisibly in the list forever.
  if (!data.count) throw new Error('No points found in ' + scan.name);
  const total = data.count;
  // The scan's own limit, and below it the device's (hooks.pointBudget, from render-quality.js
  // deviceLimits: a touch device draws fewer points; 0 or nothing means no device limit).
  const own = scan.budget || DEFAULT_BUDGET, device = hooks && hooks.pointBudget;
  const reducedForDevice = device > 0 && device < own && total > device;
  data = decimate(data, device > 0 ? Math.min(own, device) : own);
  const pts = makePointCloud(data, scan);
  inner.add(pts);
  wrapper.userData.points = pts;
  return { count: data.count, reducedForDevice, label: data.count.toLocaleString() + (data.decimatedFrom ? ' of ' + total.toLocaleString() : '') + ' points' };
}
async function buildMesh(buffer, e, scan, inner, hooks) {
  hooks && hooks.progress && hooks.progress('Loading ' + scan.name, 0.5);
  let obj;
  if (!hooks?.sourceBuffer && preparedMesh?.id === scan.id) { obj = preparedMesh.object; clearTimeout(preparedMesh.timer); preparedMesh = null; }
  else obj = await loadMesh(buffer, e, hooks?.textureLimit);
  // Before anything reaches the graphics card: the file's own pictures, no larger than this
  // device takes (hooks.textureLimit, from render-quality.js deviceLimits).
  const decoded = displayImages.get(obj);
  const limit = Math.min(decoded?.limit || Infinity, hooks?.textureLimit || Infinity);
  const capped = await capModelTextures(obj, limit);
  const shrunk = capped || decoded?.reduced || 0;
  await applyModelMaterials(scan, obj, hooks?.materials);
  sharpenModelTextures(obj, hooks && hooks.renderer ? Math.min(16, hooks.renderer.capabilities.getMaxAnisotropy()) : 1);
  let count = 0;
  obj.traverse(o => { if (o.isMesh) {
    o.castShadow = true; o.receiveShadow = true; count += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.getAttribute('position').count / 3; } });
  inner.add(obj);
  // The inspector says so when this device is showing smaller pictures than the file holds.
  const reduced = shrunk ? ' · ' + shrunk + (shrunk === 1 ? ' texture' : ' textures') + ' reduced to ' + limit + ' px' : '';
  return { count, texturesReduced: shrunk, label: Math.round(count).toLocaleString() + ' triangles' + reduced };
}
// Shrink every picture inside a loaded model whose longest side is over `limit` pixels, so a
// phone or tablet is not asked to hold (and mip) 4096 or 8192 pixel atlases. Each picture is handled once
// however many materials use it; the full-size decode is released. Returns how many were shrunk.
export async function capModelTextures(root, limit) {
  if (!(limit > 0)) return 0;
  const textures = new Set();
  root.traverse(o => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m) for (const t of materialTextures(m)) textures.add(t);
  });
  const bySource = new Map();   // one picture can sit behind several textures
  let shrunk = 0;
  for (const t of textures) {
    const image = t.image;
    const size = image && shrunkSize(image.width, image.height, limit);
    if (!size || t.isCompressedTexture || t.isDataTexture) continue;
    let small = bySource.get(image);
    if (!small) {
      small = resizePicture(image, size);
      bySource.set(image, small);
      shrunk++;
    }
    t.image = small;
    t.needsUpdate = true;
  }
  for (const image of bySource.keys()) if (image.close) image.close();
  return shrunk;
}

async function buildSplat(buffer, e, scan, inner, wrapper, hooks) {
  hooks && hooks.progress && hooks.progress('Loading splat renderer', 0.2);
  await ensureSpark(hooks.renderer, hooks.scene, () => hooks.requestRender && hooks.requestRender());
  hooks && hooks.progress && hooks.progress('Unpacking ' + scan.name, 0.5);
  const { mesh, count } = await loadSplat(buffer, e, scan.name, hooks);
  inner.add(mesh);
  wrapper.userData.splat = mesh;
  return { count, label: count.toLocaleString() + ' splats' };
}

// `wanted`, when given, is asked once the bytes have arrived: answering false (the view that
// asked is gone) ends the load there, before anything is parsed, and resolves null.
// After a lost graphics context comes back, a splat draws nothing: the splat renderer keeps its
// unpacked splats and their draw order in buffers on the graphics card, and those came back
// empty. Mark the scan's splat data, and the renderer's sort, to be made again from the bytes
// it still holds in memory (nothing is read from storage). Other kinds of scan need nothing:
// three sends their geometry and pictures again by itself. Returns whether there was a splat.
export function redoSplatAfterContextLoss(obj) {
  const mesh = obj && obj.userData && obj.userData.splat;
  if (!mesh) return false;
  try {
    if (mesh.packedSplats) mesh.packedSplats.needsUpdate = true;
    mesh.generatorDirty = true;
    if (typeof mesh.updateVersion === 'function') mesh.updateVersion();
    for (const spark of splatDrawables()) { spark.dirty = true; spark.sortDirty = true; }
  } catch (e) { console.error('splat redo after a lost context failed', e); }
  return true;
}

// A scan over the device's size limit (hooks.scanBytes) is not parsed: the load stops with an
// error marked `tooLarge` that carries the file's size, unless `force` says to load it anyway.
export async function loadScanObject(scan, hooks, wanted, force = false) {
  const rec = hooks?.sourceBuffer ? { buffer: hooks.sourceBuffer } : await getFile(scan.id);
  if (wanted && !wanted()) return null;
  if (rec && rec.buffer && hooks && hooks.scanSize) hooks.scanSize(scan, rec.buffer.byteLength);
  if (rec && rec.buffer && !force && scanTooLarge(rec.buffer.byteLength, hooks && hooks.scanBytes)) {
    throw Object.assign(new Error(scan.name + ' is too large for this device (' + megabytes(rec.buffer.byteLength) + '; it loads scans up to ' + megabytes(hooks.scanBytes) + ').'), { tooLarge: true, bytes: rec.buffer.byteLength });
  }
  if (!rec || !rec.buffer) {
    hooks && hooks.toast && hooks.toast('Scan "' + scan.name + '" is missing from browser storage; re-import it.', 'warn');
    return null;
  }
  const buffer = rec.buffer;
  const e = scan.format || ext(scan.name);
  let kind = scan.kind || sniffKind(e, buffer);
  // A record written before splat detection was strict may say 'splat' for a plain .ply.
  if (kind === 'splat' && e === 'ply' && !parsePLYHeader(buffer).isGaussian) { kind = 'points'; scan.flip = false; }
  scan.kind = kind;
  const wrapper = new THREE.Group();
  wrapper.name = 'scan:' + scan.name;
  const inner = new THREE.Group();
  inner.name = 'inner';
  wrapper.add(inner);
  wrapper.userData = { kind: 'scan', id: scan.id, scanKind: kind, inner };
  let stats;
  if (kind === 'points') stats = await buildPoints(buffer, e, scan, inner, wrapper, hooks);
  else if (kind === 'mesh') stats = await buildMesh(buffer, e, scan, inner, hooks);
  else {
    try { stats = await buildSplat(buffer, e, scan, inner, wrapper, hooks); }
    catch (err) {
      // A .ply the splat renderer rejects (a record from before detection was strict, or an
      // export it cannot read) is still a point cloud: show it as one instead of failing.
      if (e !== 'ply') throw err;
      hooks && hooks.toast && hooks.toast(scan.name + ' is not a Gaussian splat the renderer can read (' + errMsg(err) + '); showing it as a point cloud.', 'warn');
      kind = scan.kind = wrapper.userData.scanKind = 'points';
      scan.flip = false;   // the y-down default only applies to splat captures
      stats = await buildPoints(buffer, e, scan, inner, wrapper, hooks);
    }
  }
  wrapper.userData.stats = stats;
  // Bounds in wrapper space (after the up-axis flip) drive the selection box and the pick proxy.
  applyFlip(scan, wrapper);
  wrapper.updateMatrixWorld(true);
  let box;
  if (kind === 'splat') box = splatBounds(wrapper.userData.splat, THREE.Box3).applyMatrix4(inner.matrix);
  else box = new THREE.Box3().setFromObject(inner);
  if (!isFinite(box.min.x)) box = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1));
  wrapper.userData.bounds = box;
  wrapper.userData.builtFlip = !!scan.flip;   // the flip these bounds describe; see applyScanTransform
  const size = new THREE.Vector3(), centre = new THREE.Vector3();
  box.getSize(size); box.getCenter(centre);
  const pickMat = new THREE.MeshBasicMaterial({ visible: false });
  const pick = new THREE.Mesh(new THREE.BoxGeometry(Math.max(size.x, 0.05), Math.max(size.y, 0.05), Math.max(size.z, 0.05)), pickMat);
  pick.position.copy(centre);
  pick.userData = { pickBox: true, kind: 'scan', id: scan.id };
  wrapper.add(pick);
  wrapper.userData.pick = pick;
  const helper = new THREE.Box3Helper(box, 0xe8973a);
  helper.material.transparent = true; helper.material.opacity = 0.9; helper.material.depthTest = false;
  helper.visible = false;
  helper.userData = { kind: 'scan', id: scan.id, helper: true };
  wrapper.add(helper);
  wrapper.userData.box = helper;
  hooks && hooks.progress && hooks.progress(null);
  return wrapper;
}

function applyFlip(scan, wrapper) {
  const inner = wrapper.userData.inner;
  if (!inner) return;
  inner.quaternion.copy(scan.flip ? FLIP_X : new THREE.Quaternion());
  inner.updateMatrix();
}

// The bounds, pick proxy and selection helper were built for one flip state; toggling FLIP UP
// AXIS mirrors the content about X, so mirror them too (the helper shares the same Box3) or
// drop-to-floor, centre-on-model, picking and the orange box all follow the old placement.
function refreshBounds(scan, obj) {
  const u = obj.userData;
  if (!u.bounds || !!scan.flip === u.builtFlip) return;
  u.bounds.applyMatrix4(FLIP_M);
  if (u.pick) u.bounds.getCenter(u.pick.position);
  u.builtFlip = !!scan.flip;
}

export function applyScanTransform(scan, obj) {
  if (!obj) return;
  const pos = scan.pos || [0, 0, 0];
  obj.position.set(pos[0] || 0, pos[1] || 0, pos[2] || 0);
  const rot = scan.rot || [0, scan.rotY || 0, 0];
  obj.rotation.set(THREE.MathUtils.degToRad(rot[0] || 0), THREE.MathUtils.degToRad(rot[1] || 0), THREE.MathUtils.degToRad(rot[2] || 0));
  obj.scale.setScalar(scan.scale || 1);
  obj.visible = scan.visible !== false;
  applyFlip(scan, obj);
  applyPartOffsets(scan, obj);   // objects moved one by one (model-objects.js)
  refreshBounds(scan, obj);
  if (obj.userData.points) updatePointCloud(obj.userData.points, scan);
  obj.updateMatrixWorld(true);
}

export function scanStats(obj) {
  return (obj && obj.userData && obj.userData.stats) || { count: 0, label: '-' };
}

// World-space bounds of the scan as currently placed.
function worldBounds(obj) {
  obj.updateMatrixWorld(true);
  return obj.userData.bounds.clone().applyMatrix4(obj.matrixWorld);
}

export function dropScanToFloor(scan, obj) {
  const b = worldBounds(obj);
  if (!isFinite(b.min.y)) return;
  scan.pos[1] = (scan.pos[1] || 0) - b.min.y;
}

// Translate so the scan's footprint centre lands on the model's centre, resting on the floor.
export function centerScanOnModel(scan, obj, bounds) {
  const b = worldBounds(obj);
  if (!isFinite(b.min.x)) return;
  const c = new THREE.Vector3(); b.getCenter(c);
  const cx = (bounds.minX + bounds.maxX) / 2, cz = (bounds.minY + bounds.maxY) / 2;
  scan.pos = [(scan.pos[0] || 0) + cx - c.x, (scan.pos[1] || 0) - b.min.y, (scan.pos[2] || 0) + cz - c.z];
}

export function disposeScanObject(obj) {
  if (!obj) return;
  setModelXray(obj, null);
  if (obj.userData.splat) disposeSplat(obj.userData.splat);
  const disposedMaterials=new Set(),disposedTextures=new Set();
  obj.traverse(o => {
    if (o.userData && o.userData.splat) return;
    if (o.geometry) o.geometry.dispose();
    const mats = [...(Array.isArray(o.material) ? o.material : (o.material ? [o.material] : [])),...(o.userData.sourceMaterials || [])];
    for (const m of mats) {
      if(disposedMaterials.has(m))continue;disposedMaterials.add(m);
      // Every picture the material holds, the less common kinds too (clearcoat, sheen,
      // transmission, specular...), each once.
      for (const t of ownedTextures(m)) if (!disposedTextures.has(t)) {disposedTextures.add(t);t.dispose();}
      m.dispose();
    }
  });
}
