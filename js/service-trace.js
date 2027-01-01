import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { indexServiceRuns } from './service-runs.js';

// A second 3D pass with the live camera keeps concealed paths readable through walls,
// even where the current view cuts the model. Never change tags, materials or exports.
export function mountServiceTrace(wrap, property, { frame, redraw, photo, objectForKey, begin }) {
  const index = indexServiceRuns(property);
  if (!index) return null;
  const { runs, byKey } = index;
  const guides = new Set(Array.isArray(property.serviceGuides) ? property.serviceGuides : []);
  const hide = new Set([...guides, ...(Array.isArray(property.serviceObstructions) ? property.serviceObstructions : [])]);
  const overlay = new THREE.Scene(), labels = [];
  // Borrow the endpoint geometry, never the model's materials or clipping planes.
  const endpoints = new THREE.Scene(), copies = new Map();
  const light = new THREE.DirectionalLight(0xfff9ee, 2.2);
  light.position.set(4, 8, 5);
  endpoints.add(new THREE.HemisphereLight(0xffffff, 0xbecbda, 1.8), light);
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({
    color: 0x071520, transparent: true, opacity: .57, depthTest: false, depthWrite: false, toneMapped: false,
  }));
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  flat.position.z = 1;
  function syncEndpoints() {
    for (const key of active.focus) {
      const source = objectForKey(key);
      if (copies.get(key)?.source === source) continue;
      const old = copies.get(key);
      if (old) release(old);
      if (!source) { copies.delete(key); continue; }
      source.updateWorldMatrix(true, true);
      const meshes = [];
      source.traverse(o => {
        if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.userData.helper || o.userData.pickBox) return;
        const original = Array.isArray(o.material) ? o.material[0] : o.material;
        const mat = new THREE.MeshStandardMaterial({
          color: original?.color || 0xffffff, vertexColors: !!o.geometry.attributes.color,
          map: original?.map || null, side: THREE.DoubleSide, toneMapped: false,
        });
        const mesh = new THREE.Mesh(o.geometry, mat);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(o.matrixWorld);
        meshes.push(mesh); endpoints.add(mesh);
      });
      copies.set(key, { source, meshes });
    }
  }
  function release(record) {
    for (const mesh of record.meshes) { endpoints.remove(mesh); mesh.material.dispose(); }
  }
  const panel = document.createElement('section');
  panel.className = 'v-trace';
  panel.setAttribute('aria-label', 'Service tracing');
  wrap.append(panel);
  let active = null, bounds = null;
  const clear = () => {
    for (const mesh of overlay.children) { mesh.geometry.dispose(); mesh.material.dispose(); }
    overlay.clear();
    for (const record of copies.values()) release(record);
    copies.clear();
    for (const label of labels) label.el.remove();
    labels.length = 0;
    active = bounds = null;
    panel.replaceChildren();
    redraw();
  };
  function button(label, action, parent = panel) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label; b.onclick = action; parent.append(b);
    return b;
  }
  function select(label, parent) {
    const s = document.createElement('select');
    s.setAttribute('aria-label', label); parent.append(s);
    s.add(new Option(label, ''));
    return s;
  }
  function close() {
    clear();
    panel.classList.remove('open');
    button('Trace services', () => { begin(); show(null); });
  }
  function draw(run) {
    for (const l of run.labels) {
      const el = document.createElement('span');
      el.className = 'v-trace-label'; el.textContent = l.name; el.hidden = true;
      wrap.append(el);
      labels.push({ el, at: new THREE.Vector3(...l.at) });
    }
    bounds = new THREE.Box3();
    for (const s of run.segments) for (const p of s.path) bounds.expandByPoint(new THREE.Vector3(...p));
    const unit = Math.max(.025, bounds.getSize(new THREE.Vector3()).length() / 42);
    for (const s of run.segments) {
      const points = s.path.flat();
      for (const outline of [true, false]) {
        const mat = new LineMaterial({
          color: outline ? 0x10171e : s.observed ? 0x47ffe1 : 0xffbf42, linewidth: outline ? 8 : 4,
          dashed: !s.observed, dashSize: unit, gapSize: unit * .53,
          depthTest: false, depthWrite: false, toneMapped: false,
        });
        const line = new Line2(new LineGeometry().setPositions(points), mat);
        line.computeLineDistances();
        line.renderOrder = outline ? 1 : 2;
        overlay.add(line);
      }
    }
  }
  function choose(id) {
    const run = runs.find(r => r.id === id);
    let choices = [];
    if (run) for (const list of byKey.values()) {
      if (list.includes(run) && list.length > choices.length) choices = list;
    }
    show(run, choices, true);
  }
  function show(run, choices = [], fit = false) {
    clear();
    active = run;
    panel.classList.add('open');
    const row = document.createElement('div');
    panel.append(row);
    const picker = select('Choose a service run', row);
    const groups = new Map();
    for (const r of runs) {
      if (!groups.has(r.system)) {
        const group = document.createElement('optgroup');
        group.label = r.system; groups.set(r.system, group); picker.append(group);
      }
      groups.get(r.system).append(new Option(r.title + ' · ' + r.id, r.id));
    }
    picker.value = run?.id || '';
    picker.onchange = () => choose(picker.value);
    button('Done', close, row);
    const info = document.createElement('p');
    info.setAttribute('role', 'status');
    panel.append(info);
    if (!run) { info.textContent = 'Tap a mapped fixture or choose a run above.'; return; }
    draw(run);
    const description = [];
    if (run.segments.some(s => !s.observed)) description.push('Dashed · estimated');
    if (run.segments.some(s => s.observed)) description.push('Solid · observed');
    info.textContent = run.system + '   /   ' + description.join('   /   ');
    if (choices.length > 1) {
      const alternatives = document.createElement('div');
      panel.append(alternatives);
      for (const r of choices) {
        const same = choices.some(c => c !== r && c.system === r.system);
        const b = button(same ? r.title : r.system, () => show(r, choices), alternatives);
        b.setAttribute('aria-pressed', String(r === run));
      }
    }
    const tools = document.createElement('div');
    panel.append(tools);
    button('Fit run', () => frame(bounds), tools);
    if (run.photos.length) {
      const photos = select('Photos (' + run.photos.length + ')', tools);
      for (const id of run.photos) photos.add(new Option(property.photos.find(p => p.id === id).name || id, id));
      photos.onchange = () => { if (photos.value) photo(photos.value); photos.value = ''; };
    }
    if (fit) frame(bounds);
  }
  close();
  return {
    choose,
    choicesFor(key) { return byKey.get(key) || []; },
    // Transparent annotation sheets cover the entire image, including the empty pixels.
    ignore(id) { return guides.has(id) || (!!active && hide.has(id)); },
    mask(models) {
      if (!active || !hide.size) return;
      const hidden = [];
      for (const id of hide) {
        const obj = models[id];
        if (obj?.isObject3D && obj.visible) { hidden.push(obj); obj.visible = false; }
      }
      return () => { for (const obj of hidden) obj.visible = true; };
    },
    get open() { return panel.classList.contains('open'); },
    hit(key) {
      const choices = byKey.get(key);
      if (!choices) {
        if (active) {
          show(null);
          panel.querySelector('p').textContent = 'No mapped service here. Tap another fixture or choose a run.';
        }
        return false;
      }
      show(choices.find(r => r.system === active?.system) || choices[0], choices, true);
      return true;
    },
    render(renderer, camera) {
      if (!active) return;
      const placed = [], width = wrap.clientWidth, height = wrap.clientHeight;
      for (const label of labels) {
        const p = label.at.clone().project(camera);
        const x = (p.x + 1) * width / 2, y = (1 - p.y) * height / 2;
        const below = placed.some(a => Math.abs(a.x - x) < 92 && Math.abs(a.y - y) < 30);
        label.el.hidden = Math.max(Math.abs(p.z), Math.abs(p.x), Math.abs(p.y)) > 1;
        const pad = label.el.offsetWidth / 2 + 4;
        const shift = Math.min(width - pad, Math.max(pad, x)) - x;
        label.el.style.setProperty('--tip', -shift + 'px');
        label.el.style.transform = 'translate(' + (x + shift) + 'px,' + y + 'px) translate(-50%,' + (below ? '9px' : 'calc(-100% - 9px)') + ')';
        label.el.classList.toggle('below', below);
        placed.push({ x, y });
      }
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      try {
        syncEndpoints();
        renderer.render(veil, flat);
        renderer.clearDepth();
        if (copies.size) renderer.render(endpoints, camera);
        renderer.render(overlay, camera);
      } finally { renderer.autoClear = auto; }
    },
    close,
    dispose() { clear(); veil.geometry.dispose(); veil.material.dispose(); panel.remove(); },
  };
}
