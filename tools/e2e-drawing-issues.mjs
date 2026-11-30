// Two drawing issues, two browsers, and one synthetic kitchen window.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import net from 'node:net';
import { chromium } from 'playwright';

const state = await mkdtemp(tmpdir() + '/tiksi-drawing-issues-');
const socket = net.createServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const url = 'http://127.0.0.1:' + port;
const server = spawn('python3', ['tools/serve.py', '--host', '127.0.0.1', '--port', String(port),
  '--state-dir', state + '/state', '--projects-dir', state + '/projects'], { stdio: 'ignore' });
const errors = [];
let browser;
const status = page => page.locator('[data-status]');
const sync = page => page.evaluate(async () => (await import('/js/disk-workspace.js')).diskWorkspace.sync());
const details = page => page.evaluate(async () => {
  const p = (await import('/js/store.js')).activeProperty();
  return { revisions: p.docSets[0].revisions, marks: p.openingMarks, opening: p.openings.find(o => o.id === 'kitchen-window') };
});
async function waitForStatus(page, pattern) {
  await page.waitForFunction(source => new RegExp(source).test(document.querySelector('[data-status]')?.textContent || ''), pattern);
}
async function gate(page) {
  await page.evaluate(() => {
    const decode = globalThis.createImageBitmap;
    globalThis.createImageBitmap = async (...args) => {
      if (document.querySelector('[data-status]')?.textContent.startsWith('Rendering sheet 2')) {
        globalThis.createImageBitmap = decode;
        await new Promise(resolve => { window.releaseIssue = resolve; });
      }
      return decode(...args);
    };
  });
}
const paused = page => page.waitForFunction(() => !!window.releaseIssue);
const release = page => page.evaluate(() => { window.releaseIssue(); delete window.releaseIssue; });
const save = page => page.locator('[data-save]').click();

async function inspect(page, revision) {
  return page.evaluate(async n => {
    const s = await import('/js/store.js');
    const { photoBytes } = await import('/js/photos-store.js');
    const { sha256 } = await import('/js/sha256.js');
    const r = s.activeProperty().docSets[0].revisions.find(x => x.n === n);
    const buffer = await photoBytes(r.documentId);
    const checksum = await sha256(buffer);
    const lib = await import('/vendor/pdfjs/pdf.min.js');
    lib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.js';
    const loading = lib.getDocument({ data: new Uint8Array(buffer), standardFontDataUrl: '/vendor/pdfjs/standard_fonts/' });
    const pdf = await loading.promise;
    const plan = await pdf.getPage(1);
    const annotations = await plan.getAnnotations();
    const links = [];
    for (const a of annotations) {
      if (!a.dest) continue;
      const dest = typeof a.dest === 'string' ? await pdf.getDestination(a.dest) : a.dest;
      links.push((await pdf.getPageIndex(dest[0])) + 1);
    }
    const content = await plan.getTextContent();
    const ops = await plan.getOperatorList();
    const pathLengths = ops.argsArray.flatMap((a, i) => {
      if (ops.fnArray[i] !== lib.OPS.constructPath || !a?.[1]) return [];
      return Array.from(a[1]).flatMap(path => path?.length === 6 ? [Math.hypot(path[4] - path[1], path[5] - path[2])] : []);
    });
    const printed = content.items.map(x => x.str).join(' ');
    const page2 = await pdf.getPage(2), page2Ops = await page2.getOperatorList();
    const drawings = [];
    for (const number of [2, links[0]]) {
      const pg = await pdf.getPage(number), v = pg.getViewport({ scale: 0.7 });
      const c = document.createElement('canvas');
      c.width = v.width; c.height = v.height;
      await pg.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
      // The viewport content region excludes the changing title block and issue metadata.
      drawings.push(await sha256(c.getContext('2d').getImageData(60, 48, 200, 118).data.buffer));
    }
    const result = { recorded: r.pdfHash, checksum, sourceHash: r.sourceHash,
      printed, links, pathLengths, drawings, view: plan.view, count: pdf.numPages,
      hasPath: ops.fnArray.includes(lib.OPS.constructPath),
      planImages: ops.fnArray.filter(x => x === lib.OPS.paintImageXObject).length,
      elevationImages: page2Ops.fnArray.filter(x => x === lib.OPS.paintImageXObject).length };
    await loading.destroy();
    return result;
  }, revision);
}

try {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(url)).ok) break; } catch { /* server starting */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  async function tab() {
    const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
    page.setDefaultTimeout(120000); page.on('pageerror', e => errors.push(e.message));
    await page.goto(url + '/#/documents');
    await page.waitForFunction(() => document.querySelector('#save-status')?.textContent === 'SAVED TO DISK');
    return page;
  }
  const a = await tab();
  await a.evaluate(async () => {
    const s = await import('/js/store.js');
    const dc = await import('/js/doc-sets.js');
    const p = s.propertyTemplate('Synthetic Kitchen');
    const ft = n => n * 0.3048;
    const levelId = p.levels[0].id;
    const wall = (id, ax, ay, bx, by) => ({ id, level: levelId, ax: ft(ax), ay: ft(ay), bx: ft(bx), by: ft(by), thickness: 0.15, material: 'mat-drywall' });
    p.walls.push(wall('north', 0, 0, 16, 0), wall('east', 16, 0, 16, 12), wall('south', 16, 12, 0, 12),
      wall('west', 0, 12, 0, 0), wall('control', 0, 7, 8, 7));
    p.rooms.push({ id: 'kitchen', level: levelId, name: 'Kitchen', pts: [[0, 0], [ft(16), 0], [ft(16), ft(12)], [0, ft(12)]] });
    const opening = (id, t, width) => ({ id, wallId: 'north', type: 'window', t,
      width: ft(width), height: ft(4), sill: ft(2.5), detail: { window: { type: 'fixed' } } });
    p.openings.push(opening('kitchen-window', 0.45, 3), opening('second-window', 0.8, 2));
    p.openingMarks = { 'kitchen-window': 'W12', 'second-window': 'W13' };
    const box = { x: 1, y: 0.75, w: 7, h: 4.5 };
    const plan = dc.newViewport('plan', box, { levelId, center: [ft(8), ft(6)], layers: { model: false } });
    const side = { line: [ft(1), ft(-1), ft(15), ft(-1)], center: [0, ft(4)], scale: 24 };
    const elevation = dc.newViewport('elevation', box, { ...side, title: 'North elevation' });
    const detail = dc.newViewport('section', box, { ...side, line: [ft(1), ft(1), ft(15), ft(1)], flip: true, title: 'Kitchen window detail' });
    plan.callouts = [detail.id];
    const schedule = dc.newViewport('schedule', { x: 1, y: 5.9, w: 11.5, h: 2.6 }, { showTitle: false });
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#476a55'; ctx.fillRect(0, 0, 16, 16);
    const blob = await new Promise(resolve => c.toBlob(resolve, 'image/png'));
    p.photos.push({ id: 'reference-photo', name: 'Synthetic reference', kind: 'photo', mime: 'image/png', original: true });
    await s.putFile('reference-photo', await blob.arrayBuffer(), { name: 'Reference.png', kind: 'photo', mime: 'image/png' });
    const photo = dc.newViewport('image', { x: 9, y: 2, w: 2, h: 2 }, { photoId: 'reference-photo', showTitle: false });
    const sheets = [['A101', 'Kitchen plan', [plan, schedule]], ['A201', 'North elevation', [elevation, photo]],
      ['A501', 'Window details', [detail]], ['A502', 'Installation notes', []]].map(([number, title, viewports]) => ({ ...dc.newSheet(number, title), viewports }));
    const set = dc.newSet('Two window issues', { sheets });
    dc.numberViewports(set);
    p.docSets.push(set);
    s.ws.data.settings.sketchupMirror = false; s.ws.data.settings.units = 'imperial';
    s.ws.data.properties.push(p); s.ws.data.settings.activePropertyId = p.id; s.touch();
  });
  await sync(a); await a.reload();
  await a.locator('[data-save]').waitFor();
  await save(a); await waitForStatus(a, '^Saved ');
  const first = await inspect(a, 1);
  assert.equal(first.checksum, first.recorded);
  assert.deepEqual(first.view, [0, 0, 1224, 792]);
  assert.equal(first.count, 4);
  assert.match(first.printed, /W12\s+window\s+Fixed\s+3'-0"\s+4'-0"\s+2'-6"/);
  assert.match(first.printed, /8'-0"/);
  assert.ok(first.pathLengths.some(n => Math.abs(n - 144) < 0.02), 'the 8 ft line is 2 in at quarter-inch scale');
  assert.match(first.printed, /3\/A501/);
  assert.deepEqual(first.links, [3, 3]);
  assert.ok(first.hasPath && first.planImages === 0 && first.elevationImages >= 2);
  console.log('Issue 1 has searchable opening data, scaled paths, raster viewports and two working detail links.');

  const b = await tab();
  await gate(a); await save(a); await paused(a);
  // Feed the same read records the SketchUp bridge uses when a saved edit returns.
  await b.evaluate(async () => {
    const s = await import('/js/store.js');
    const { mergeMirror, mirrorSpec, syncedState } = await import('/js/sketchup-mirror.js');
    const p = s.activeProperty(), spec = mirrorSpec(p, s.ws.data.materials);
    const openings = spec.walls.find(w => w.id === 'north').holes.map(h => {
      const base = { wallId: 'north', t: h.t, width: h.width, height: h.height, sill: h.sill, detail: h.detail };
      return { id: h.id, type: h.type, base, now: structuredClone(base) };
    });
    const edited = openings.find(o => o.id === 'kitchen-window');
    Object.assign(edited.now, { width: 3.5 * 0.3048, sill: 2.75 * 0.3048, detail: { window: { type: 'casement' } } });
    const inserted = { id: 'inserted-window', type: 'window', now: { ...edited.now, t: 0.15, width: 2 * 0.3048 } };
    const savedWall = spec.walls.find(w => w.id === 'north');
    const wall = { ax: savedWall.ax, ay: savedWall.ay, bx: savedWall.bx, by: savedWall.by, thickness: savedWall.thickness,
      height: savedWall.height, elevation: savedWall.elevation };
    const read = { model: { propertyId: p.id, elements: spec.elements }, walls: [
      { id: 'north', level: savedWall.level, now: wall, base: wall, openings: [...openings, inserted] }],
      rooms: [], wallsComplete: false, readIncomplete: true, warnings: [] };
    // The merge treats absent written elements as deletions, so include each unchanged wall and room.
    for (const w of spec.walls.filter(w => w.id !== 'north')) {
      const base = { ax: w.ax, ay: w.ay, bx: w.bx, by: w.by, thickness: w.thickness, height: w.height, elevation: w.elevation };
      read.walls.push({ id: w.id, level: w.level, base, now: base, openings: [] });
    }
    for (const r of spec.rooms) {
      const base = { pts: r.pts, name: r.name, elevation: r.elevation };
      read.rooms.push({ id: r.id, level: r.level, base, now: base });
    }
    const report = mergeMirror(p, read, syncedState(p));
    if (!report.applied.includes('kitchen-window') || !report.added.includes('inserted-window')) throw new Error(JSON.stringify(report));
    s.touch();
  });
  await sync(b); await release(a);
  await waitForStatus(a, 'changed during export');
  assert.equal((await details(a)).revisions.length, 1);
  console.log('A model edit during the second page invalidates the pending issue.');

  await a.locator('[data-sheet]').filter({ hasText: 'A101' }).click();
  await a.locator('[data-callout]').first().click();
  assert.match(await a.locator('.dc-sheet-row.active [data-sheet]').textContent(), /A501/);
  console.log('The working callout follows the original section in DOCUMENTS.');
  const target = await a.locator('[data-sheet]').filter({ hasText: 'A502' }).getAttribute('data-sheet');
  await a.locator('[data-move-view]').selectOption(target);
  const title = a.locator('[data-bool=showTitle]');
  await title.uncheck();
  await save(a); await waitForStatus(a, 'Section callout needs a numbered drawing');
  assert.match(await status(a).textContent(), /A101.*Kitchen window detail/);
  assert.equal((await details(a)).revisions.length, 1);
  await title.check();
  console.log('Preflight rejects an unnumbered detail on the destination sheet.');
  await a.locator('[data-sheet]').filter({ hasText: 'A101' }).click();
  assert.match(await a.locator('[data-callout]').first().getAttribute('aria-label'), /3\/A502/);
  await a.locator('[data-issue-note]').fill('A101, A201, A501 and A502 updated');
  await a.locator('[data-issue-note]').press('Tab');
  await sync(a); await sync(b);

  await Promise.all([gate(a), gate(b)]);
  await Promise.all([save(a), save(b)]);
  await Promise.all([paused(a), paused(b)]);
  await Promise.all([release(a), release(b)]);
  console.log('Both tabs reached page two before either tried to save.');
  await Promise.all([waitForStatus(a, '^Saved |could not be made'), waitForStatus(b, '^Saved |could not be made')]);
  assert.equal((await Promise.all([status(a).textContent(), status(b).textContent()])).filter(t => t.startsWith('Saved ')).length, 1);
  await sync(a); await a.reload();
  await a.locator('[data-save]').waitFor();
  const current = await details(a);
  assert.deepEqual(current.revisions.map(r => r.n), [1, 2]);
  assert.ok(Number.isInteger(current.revisions[1].sourceRevision));
  assert.deepEqual(current.revisions[1].sheets.map(sh => sh.number), ['A101', 'A201', 'A501', 'A502']);
  assert.equal(current.revisions[1].note, 'A101, A201, A501 and A502 updated');
  assert.deepEqual(current.marks, { 'kitchen-window': 'W12', 'second-window': 'W13', 'inserted-window': 'W14' });
  assert.ok(Math.abs(current.opening.width - 3.5 * 0.3048) < 0.00011);
  assert.ok(Math.abs(current.opening.sill - 2.75 * 0.3048) < 0.00011);
  const second = await inspect(a, 2);
  assert.equal(second.checksum, second.recorded);
  assert.notEqual(second.sourceHash, first.sourceHash);
  assert.match(second.printed, /W12\s+window\s+Casement\s+3'-6"\s+4'-0"\s+2'-9"/);
  assert.match(second.printed, /W14/);
  assert.match(second.printed, /3\/A502/);
  assert.deepEqual(second.links, [4, 4]);
  assert.ok(second.drawings.every((hash, i) => hash !== first.drawings[i]), 'both exported model drawings responded to the window edit');
  assert.deepEqual(await inspect(a, 1), first, 'the first PDF reopens with identical bytes, marks, dimensions and links');
  await a.locator('[data-open-rev="' + current.revisions[1].documentId + '"]').click();
  await a.locator('[data-pdf-page="4"]').first().click();
  assert.match(await a.locator('.dc-pager').textContent(), /Page 4 of 4/);
  assert.deepEqual(errors, []);
  console.log('Issue 2 retains W12, includes the revised geometry and schedule, and links to A502. Issue 1 remains byte-identical.');
} finally {
  if (browser) await browser.close();
  server.kill();
  await new Promise(resolve => server.exitCode !== null ? resolve() : server.once('exit', resolve));
  await rm(state, { recursive: true, force: true });
}
