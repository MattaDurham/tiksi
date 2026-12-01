// DOCUMENTS: a drawing set on a synthetic two-room house. Plan, section, elevation and 3D views
// render the model; the plan draws the cut walls, door swings, room names, door and window
// numbers (a layer that can be switched off) and the section mark;
// views move, resize and adjust on the sheet; a changed wall redraws the plan; a schedule lists the
// doors; a second sheet numbers on; SAVE PDF TO PROJECT stores revision 1 as a document of the
// property, and the set survives a reload. Synthetic workspace only.
// Run: node tools/e2e-documents.mjs (Playwright + Chromium installed).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { dirname, resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const path = resolve(root, '.' + decodeURIComponent(req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0]));
  if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try { const bytes = await readFile(path); res.setHeader('Content-Type', types[extname(path)] || 'application/octet-stream'); res.end(bytes); }
  catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(+(process.env.E2E_APP_PORT || 0), 'localhost', r));
const url = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
page.setDefaultTimeout(60000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('dialog', d => d.accept());
const check = (ok, label) => { assert.ok(ok, label); console.log('  ok   ' + label); };
const prop = fn => page.evaluate(async src => { const s = await import('/js/store.js'); return new Function('s', 'p', src)(s, s.activeProperty()); }, fn);
const vps = () => prop('return p.docSets[0].sheets.flatMap(s => s.viewports).map(v => ({ id: v.id, kind: v.kind, x: v.x, y: v.y, w: v.w, h: v.h, scale: v.scale, number: v.number }))');
// Non-white pixels of a viewport's picture on the sheet: proof the model really drew.
const inked = id => page.evaluate(async id => {
  const href = document.querySelector(`.dc-paper svg g[data-vp-group="${id}"] image`)?.getAttribute('href');
  if (!href) return { href: '', ink: 0 };
  const im = new Image(); im.src = href; await im.decode();
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const x = c.getContext('2d'); x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let ink = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 200 || d[i + 1] < 200 || d[i + 2] < 200) ink++;
  return { href: href.slice(-40), ink };
}, id);
const waitImages = n => page.waitForFunction(n => document.querySelectorAll('.dc-paper svg image').length >= n, n, { timeout: 90000 });
// The sheet is redrawn after every change (a drag ends in one, and each rendered view brings
// another), which replaces the elements being measured: measure again until one holds still.
const boxOf = async locator => { for (let i = 0; i < 40; i++) { const b = await locator.boundingBox(); if (b) return b; await page.waitForTimeout(100); } throw new Error('No box for ' + locator); };

try {
  await page.goto(url + '/#/model');
  await page.waitForSelector('#btn-file', { state: 'attached' });
  await page.evaluate(async () => {
    const s = await import('/js/store.js');
    localStorage.clear();
    s.ws.data = s.emptyWorkspace();
    const p = s.propertyTemplate('Test House');
    p.address = '1 Synthetic Way';
    const lv = p.levels[0].id;
    const wall = (id, ax, ay, bx, by) => ({ id, level: lv, ax, ay, bx, by, thickness: 0.15, height: null, material: null });
    p.walls.push(wall('w-n', 0, 0, 7, 0), wall('w-e', 7, 0, 7, 4), wall('w-s', 7, 4, 0, 4), wall('w-w', 0, 4, 0, 0), wall('w-mid', 4, 0, 4, 4));
    p.openings.push({ id: 'o-front', wallId: 'w-s', type: 'door', t: 0.3, width: 0.9, height: 2.03 },
      { id: 'o-mid', wallId: 'w-mid', type: 'door', t: 0.5, width: 0.8, height: 2.03 },
      { id: 'o-win', wallId: 'w-n', type: 'window', t: 0.5, width: 1.2, height: 1.2, sill: 0.9 });
    p.rooms.push({ id: 'r-living', level: lv, name: 'Living room', pts: [[0, 0], [4, 0], [4, 4], [0, 4]], material: null, ceilingMaterial: null },
      { id: 'r-kitchen', level: lv, name: 'Kitchen', pts: [[4, 0], [7, 0], [7, 4], [4, 4]], material: null, ceilingMaterial: null });
    s.ws.data.properties.push(p); s.ws.data.settings.activePropertyId = p.id;
    s.touch();
  });
  await page.goto(url + '/#/documents');
  await page.locator('[data-new-set]').waitFor();
  check(await page.locator('[data-set]').count() === 0, 'DOCUMENTS starts with no drawing sets');
  await page.locator('[data-new-set]').click();
  check((await page.locator('[data-sheet]').count()) === 1, 'NEW SET makes a set with one sheet');
  for (const kind of ['plan', 'section', 'elevation', 'view3d']) { await page.locator(`[data-add="${kind}"]`).click(); await page.waitForTimeout(250); }
  await waitImages(4);
  let list = await vps();
  check(list.map(v => v.kind).join() === 'plan,section,elevation,view3d' && list.map(v => v.number).join() === '1,2,3,4', 'four model views are placed and numbered 1 to 4');
  const [plan, section, elevation, view3d] = list;
  for (const v of [plan, section, elevation, view3d]) {
    await page.waitForFunction(id => !!document.querySelector(`.dc-paper svg g[data-vp-group="${id}"] image`), v.id);
    const r = await inked(v.id);
    check(r.ink > 300, `the ${v.kind} view draws the model (${r.ink} inked pixels)`);
  }
  check(plan.scale === 48 || plan.scale === 64 || plan.scale === 96, 'the plan is fitted at an architectural scale (' + plan.scale + ')');
  const svg = await page.locator('.dc-paper svg').innerHTML();
  check(/LIVING ROOM/.test(svg) && /KITCHEN/.test(svg), 'the plan labels both rooms');
  check((svg.match(/stroke-dasharray="2 1.5"/g) || []).length === 2, 'the plan draws a swing for each of the two doors');
  check(/stroke="#b3261e"/.test(svg), 'the plan marks where the section cuts');
  check(/SCALE: [0-9/]+" = 1'-0"/.test(svg) && /Test House/.test(svg) && /1 Synthetic Way/.test(svg), 'drawing labels carry the scale and the title block names the property and address');
  // Door and window numbers: the schedule's marks in circles on the plan, a layer on by default.
  const planSvg = () => page.evaluate(id => document.querySelector(`.dc-paper svg g[data-vp-group="${id}"]`)?.innerHTML || '', plan.id);
  const marks = s => ['D1', 'D2', 'W1'].filter(m => s.includes('>' + m + '</text>'));
  check(marks(await planSvg()).join() === 'D1,D2,W1', 'the plan numbers both doors and the window as the schedule does (D1, D2, W1)');
  const planHit = page.locator(`.dc-vp-hit[data-vp="${plan.id}"]`);
  await planHit.click({ position: { x: 10, y: 10 } });
  const numbersLayer = page.locator('.dc-inspector [data-layer="numbers"]');
  check(await numbersLayer.isChecked(), 'the plan\'s inspector has the Door and window numbers layer, on');
  await numbersLayer.uncheck();
  await page.waitForFunction(id => !/>D1<\/text>/.test(document.querySelector(`.dc-paper svg g[data-vp-group="${id}"]`)?.innerHTML || '>D1</text>'), plan.id);
  check(!marks(await planSvg()).length && /LIVING ROOM/.test(await planSvg()) && (await prop('return p.docSets[0].sheets[0].viewports[0].layers.numbers')) === false, 'unchecking the layer takes the numbers off the plan and keeps the rooms, and the view keeps the choice');
  await page.locator('.dc-inspector [data-layer="numbers"]').check();
  await page.waitForFunction(id => />D1<\/text>/.test(document.querySelector(`.dc-paper svg g[data-vp-group="${id}"]`)?.innerHTML || ''), plan.id);
  check(marks(await planSvg()).join() === 'D1,D2,W1', 'checking it again brings them back');

  // Move and resize the plan by dragging; the sheet snaps to 1/8 inch.
  // The layer edit also schedules a debounced redraw. Let that edit settle before
  // checking that pointer movement itself does not rebuild the sheet.
  await page.waitForFunction(() => {
    const svg = document.querySelector('.dc-paper svg'), previous = window.__settledSheet;
    if (!previous || previous.svg !== svg) { window.__settledSheet = { svg, since: performance.now() }; return false; }
    return svg && performance.now() - previous.since >= 200;
  });
  const hit = page.locator(`.dc-vp-hit[data-vp="${plan.id}"]`);
  const box = await boxOf(hit);
  const inch = box.width / plan.w;
  await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down();
  // While dragging, the view moves on screen and the sheet is not rebuilt for each step.
  const groupAt = id => page.evaluate(id => document.querySelector(`.dc-paper svg g[data-vp-group="${id}"]`).getAttribute('transform'), plan.id);
  const startAt = await groupAt(plan.id);
  await page.evaluate(() => { window.__dragSvg = document.querySelector('.dc-paper svg'); });
  await page.mouse.move(box.x + 20 + inch * 0.5, box.y + 20 + inch * 0.25, { steps: 5 });
  const during = await page.evaluate(() => window.__dragSvg === document.querySelector('.dc-paper svg'));
  check(during && (await groupAt(plan.id)) !== startAt, 'a drag moves the view on screen without rebuilding the sheet');
  await page.mouse.up();
  list = await vps();
  check(Math.abs(list[0].x - (plan.x + 0.5)) < 0.13 && Math.abs(list[0].y - (plan.y + 0.25)) < 0.13 && (list[0].x * 8) % 1 === 0, `dragging moves the plan half an inch right and a quarter down (${plan.x} -> ${list[0].x})`);
  const handle = page.locator(`.dc-vp-handle[data-handle="${plan.id}"][data-edge="se"]`);
  const hb = await boxOf(handle);
  await page.mouse.move(hb.x + 4, hb.y + 4); await page.mouse.down();
  await page.mouse.move(hb.x + 4 + inch, hb.y + 4, { steps: 5 }); await page.mouse.up();
  list = await vps();
  const drawnW = await page.evaluate(id => +document.querySelector(`.dc-paper svg g[data-vp-group="${id}"] clipPath rect`).getAttribute('width'), plan.id);
  check(Math.abs(drawnW - list[0].w * 72) < 0.5, 'after a resize the sheet is redrawn at the new size');
  check(Math.abs(list[0].w - (plan.w + 1)) < 0.13, `the corner handle makes the plan an inch wider (${plan.w} -> ${list[0].w})`);

  const resized = list[0];
  await page.locator('[data-drawing-history="undo"]').click();
  check((await vps())[0].w === plan.w, 'undo reverses a complete resize drag in one step');
  await page.keyboard.press('Control+Shift+z');
  check((await vps())[0].w === resized.w, 'redo restores the resized frame');
  check(await page.locator('[data-edge]').count() === 8, 'the selected box has eight resize handles');
  const west = await boxOf(page.locator('[data-edge="w"]'));
  await page.mouse.move(west.x + west.width / 2, west.y + west.height / 2);
  await page.mouse.down(); await page.mouse.move(west.x + west.width / 2 + inch / 2, west.y + west.height / 2); await page.mouse.up();
  const narrowed = (await vps())[0];
  check(narrowed.w < resized.w && narrowed.h === resized.h && Math.abs(narrowed.x + narrowed.w - resized.x - resized.w) < 1e-8, 'left edge moves while the right edge stays fixed');
  await page.keyboard.press('Control+z');
  const paper = page.locator('.dc-paper'), initialWidth = (await boxOf(paper)).width;
  await hit.hover(); await page.keyboard.down('Shift'); await page.mouse.wheel(0, -180); await page.keyboard.up('Shift');
  await page.waitForFunction(w => document.querySelector('.dc-paper').offsetWidth > w, initialWidth);
  check((await vps())[0].scale === plan.scale, 'Shift-scroll zooms the paper and keeps the drawing scale');
  await page.keyboard.down('Shift'); await page.mouse.wheel(180, 0); await page.keyboard.up('Shift');
  await page.waitForFunction(w => Math.abs(document.querySelector('.dc-paper').offsetWidth - w) <= 1, initialWidth);
  await page.locator('[data-zoom="0"]').click();

  // Double-click to adjust: scrolling steps the scale, Esc finishes.
  const hb2 = await boxOf(hit);
  await page.mouse.dblclick(hb2.x + hb2.width / 2, hb2.y + hb2.height / 2);
  await page.locator('.dc-adjusting').waitFor();
  await page.mouse.move(hb2.x + hb2.width / 2, hb2.y + hb2.height / 2);
  await page.mouse.wheel(0, 200); await page.waitForTimeout(200);
  list = await vps();
  check(list[0].scale > plan.scale, `scrolling while adjusting zooms the plan out (${plan.scale} -> ${list[0].scale})`);
  await page.keyboard.press('Escape');
  check(!(await page.locator('.dc-adjusting').count()), 'Esc finishes adjusting');

  // Live: moving a wall in the model redraws the plan with a new picture and new vectors.
  const before = await inked(plan.id);
  const beforeSvg = await page.locator('.dc-paper svg').innerHTML();
  await prop("const w = p.walls.find(x => x.id === 'w-mid'); w.ax = 3; w.bx = 3; s.touch();");
  await page.waitForFunction(([id, old]) => { const h = document.querySelector(`.dc-paper svg g[data-vp-group="${id}"] image`)?.getAttribute('href'); return h && h.slice(-40) !== old; }, [plan.id, before.href]);
  const afterSvg = await page.locator('.dc-paper svg').innerHTML();
  check(afterSvg !== beforeSvg, 'moving a wall in the model redraws the plan on the sheet');

  // Schedules, text and a second sheet; numbering continues across sheets.
  await page.locator('[data-new-sheet]').click();
  await page.locator('[data-add="schedule"]').click();
  await page.locator('[data-add="text"]').click();
  const sheet2 = await page.locator('.dc-paper svg').innerHTML();
  check(/DOOR AND WINDOW SCHEDULE/.test(sheet2) && />D1</.test(sheet2) && />D2</.test(sheet2) && />W1</.test(sheet2), 'the schedule lists both doors and the window');
  check(/GENERAL NOTES/.test(sheet2), 'the text view shows its notes');
  list = await vps();
  check(list.find(v => v.kind === 'schedule').number === 5, 'the schedule on sheet A2 is drawing 5');
  check((await page.locator('[data-sheet]').allTextContents()).join('|').includes('A2'), 'the second sheet is A2');

  await page.waitForFunction(() => [...document.querySelectorAll('[data-sheet] img')].every(i => i.naturalWidth > 0));
  await page.keyboard.press('ArrowLeft');
  check(await page.locator('[aria-current="page"][data-index="0"]').count() === 1, 'left arrow goes to the previous live sheet');
  await page.locator('[data-sheet-f="title"]').focus();
  await page.keyboard.press('ArrowRight');
  check(await page.locator('[aria-current="page"][data-index="0"]').count() === 1, 'editing the title keeps arrow keys in the field');
  await page.locator('[data-sheet-f="title"]').blur();
  await page.locator('[data-stage]').hover();
  await page.mouse.wheel(0, 180);
  await page.locator('[aria-current="page"][data-index="1"]').waitFor();
  await page.keyboard.press('ArrowDown');
  check(await page.locator('[aria-current="page"][data-index="1"]').count() === 1, 'scroll advances a sheet and the last sheet is bounded');

  const name = page.locator('[data-set-f="name"]');
  const previousName = await name.inputValue();
  const longName = 'Interior wall elevations and finish details for the first and second floor renovation issue';
  await name.fill(longName);
  await name.press('Tab');
  await page.locator('[data-picker]').click();
  const option = page.locator('[data-set]').first();
  check(await option.locator('b').innerText() === longName && await option.locator('b').evaluate(b =>
    b.scrollWidth <= b.clientWidth + 1 && b.scrollHeight <= b.clientHeight + 1 && b.offsetHeight > parseFloat(getComputedStyle(b).fontSize) * 2),
    'the dropdown wraps a long drawing set name across visible lines');
  await page.keyboard.press('Escape');
  await name.fill(previousName);
  await name.press('Tab');

  // Remove a view from the inspector.
  await page.locator(`.dc-vp-hit[data-vp="${list.find(v => v.kind === 'text').id}"]`).click({ position: { x: 5, y: 5 } });
  await page.locator('[data-del]').click();
  check((await vps()).length === 5, 'REMOVE takes the text view off the sheet');

  // A save whose file cannot be stored leaves no revision behind.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    window.__restorePut = () => { IDBObjectStore.prototype.put = put; };
    IDBObjectStore.prototype.put = function (...args) { if (this.name === 'files') throw new DOMException('Synthetic full disk', 'QuotaExceededError'); return put.apply(this, args); };
  });
  await page.evaluate(async () => {
    window.__store = await import('/js/store.js');
    // Every change notice during the failed save, with the revisions the set held at the time.
    window.__seen = [];
    window.__offSeen = window.__store.onChange(() => window.__seen.push(window.__store.activeProperty().docSets[0].revisions.length));
  });
  await page.locator('[data-save]').click();
  // An unrelated redraw during rendering still sees only committed revisions.
  await page.evaluate(() => window.__store.touch());
  await page.waitForFunction(() => /could not be made/.test(document.querySelector('[data-status]')?.textContent || ''), null, { timeout: 120000 });
  await page.evaluate(() => window.__restorePut());
  const afterFail = await prop('return { revs: p.docSets[0].revisions.length, docs: p.photos.filter(x => x.kind === "document").length }');
  check(afterFail.revs === 0 && afterFail.docs === 0 && /Synthetic full disk/.test(await page.locator('[data-status]').textContent()), 'a PDF that cannot be stored leaves no revision without a file, and says why');
  check(/None saved yet/.test(await page.locator('.dc-paper svg').innerHTML()), 'the title block still lists no revision');
  const seen = await page.evaluate(() => { window.__offSeen(); return window.__seen; });
  check(seen.length && seen.every(n => n === 0), 'the staged revision is never visible in the working set');

  // A required bitmap that fails to render blocks the issue and names the drawing.
  await page.evaluate(() => {
    const toDataURL = HTMLCanvasElement.prototype.toDataURL;
    window.__restoreCanvas = () => { HTMLCanvasElement.prototype.toDataURL = toDataURL; };
    HTMLCanvasElement.prototype.toDataURL = function (type, quality) {
      if (type === 'image/jpeg' && document.querySelector('[data-status]')?.textContent.startsWith('Rendering sheet')) return 'data:,';
      return toDataURL.call(this, type, quality);
    };
  });
  await page.locator('[data-save]').click();
  await page.waitForFunction(() => /Could not render/.test(document.querySelector('[data-status]')?.textContent || ''));
  await page.evaluate(() => window.__restoreCanvas());
  const afterBlank = await prop('return { revs: p.docSets[0].revisions.length, docs: p.photos.filter(x => x.kind === "document").length }');
  check(afterBlank.revs === 0 && afterBlank.docs === 0 && /A1 · Could not render/.test(await page.locator('[data-status]').textContent()), 'a missing viewport blocks the issue and identifies its sheet');

  // Save a PDF of the set into the property as revision 1.
  await page.locator('[data-save]').click();
  await page.waitForFunction(() => /Saved/.test(document.querySelector('[data-status]')?.textContent || ''), null, { timeout: 120000 });
  const info = await page.evaluate(async () => {
    const s = await import('/js/store.js'); const { photoBytes } = await import('/js/photos-store.js');
    const p = s.activeProperty(); const r = p.docSets[0].revisions[0]; const d = p.photos.find(x => x.id === r.documentId);
    const pdfjs = await import('/vendor/pdfjs/pdf.min.js');
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.js';
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await photoBytes(d.id)) }).promise;
    const pg = await pdf.getPage(1);
    const [text, operators] = await Promise.all([pg.getTextContent(), pg.getOperatorList()]);
    return { n: r.n, name: d.name, mime: d.mime, pages: d.pageCount, parsedPages: pdf.numPages,
      text: text.items.map(t => t.str).join(' '), paths: operators.fnArray.includes(pdfjs.OPS.constructPath),
      images: operators.fnArray.filter(op => op === pdfjs.OPS.paintImageXObject).length };
  });
  check(info.n === 1 && info.mime === 'application/pdf' && /rev 1/.test(info.name), 'SAVE PDF TO PROJECT stores revision 1 as a PDF document (' + info.name + ')');
  check(info.parsedPages === 2 && info.pages === 2, 'the PDF has one page per sheet');
  check(info.paths && info.images > 0 && info.text.includes('Test House'), 'the saved sheet contains vector paths, raster viewports and searchable title text');
  check(/>1 {3}\d{4}-\d{2}-\d{2} {3}Issued</.test(await page.locator('.dc-paper svg').innerHTML()), 'the title block lists revision 1');
  await page.locator('[data-picker]').click();
  await page.locator('[data-doc]').first().click();
  await page.locator('.dc-viewer-page img').waitFor();
  check((await page.locator('.dc-pager').textContent()).includes('Page 1 of 2'), 'the saved PDF opens from the drawing set dropdown with its two pages');

  await page.waitForFunction(() => [...document.querySelectorAll('[data-index] img')].every(i => i.naturalWidth > 0));
  await page.keyboard.press('ArrowRight');
  check((await page.locator('.dc-pager').textContent()).includes('Page 2 of 2'), 'right arrow advances the PDF and its page list together');
  await page.locator('[data-index="0"]').click();
  check((await page.locator('.dc-pager').textContent()).includes('Page 1 of 2'), 'a PDF thumbnail opens its page');

  // The set is part of the property: it is still there after a reload.
  // Reload once the browser's saved copy holds the revision (autosave runs a moment after a change).
  await page.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('tiksi.workspace.v1')).properties.some(p => p.docSets?.[0]?.revisions.length === 1); } catch { return false; } });
  await page.reload();
  await page.locator('[data-picker]').click();
  await page.locator('[data-set]').first().waitFor();
  const kept = await prop('return { sheets: p.docSets[0].sheets.length, views: p.docSets[0].sheets.flatMap(s => s.viewports).length, revs: p.docSets[0].revisions.length }');
  check(kept.sheets === 2 && kept.views === 5 && kept.revs === 1, 'after a reload the set still has 2 sheets, 5 views and revision 1');
  await mkdir('test-results', { recursive: true });
  await page.locator('[data-set]').first().click();
  await waitImages(4);
  await page.screenshot({ path: 'test-results/documents.png' });
  // The right half of this synthetic rendering is blue. Verify the same pixels in the issue.
  const photoId = await page.evaluate(async () => {
    const { activeProperty } = await import('/js/store.js');
    const { addPhotoFromFile } = await import('/js/photos-store.js');
    const canvas = document.createElement('canvas');
    canvas.width = 400; canvas.height = 200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'red'; ctx.fillRect(0, 0, 200, 200);
    ctx.fillStyle = 'blue'; ctx.fillRect(200, 0, 200, 200);
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    return (await addPhotoFromFile(activeProperty(), new File([blob], 'Two colors.png', { type: 'image/png' }))).id;
  });
  await page.locator('[data-new-set]').click();
  await page.locator('[data-add="image"]').click();
  await page.locator('[data-f="photoId"]').selectOption(photoId);
  await page.locator('[data-crop]').click();
  const cropBox = page.getByRole('dialog', { name: 'Crop image' });
  const img = await boxOf(cropBox.locator('.dc-crop-stage img'));
  await page.mouse.move(img.x + img.width / 2, img.y + 1);
  await page.mouse.down(); await page.mouse.move(img.x + img.width - 1, img.y + img.height - 1); await page.mouse.up();
  check(Math.abs(Number(await cropBox.locator('[data-inset="0"]').inputValue()) - 50) < 1, 'dragging selects a region in original image coordinates');
  await cropBox.locator('[data-apply]').click();
  const getCrop = () => prop('return p.docSets.at(-1).sheets[0].viewports[0].crop || null');
  const cropped = await getCrop();
  check(cropped[0] >= 0.49 && cropped[2] <= 0.51, 'applying saves the crop on the placed view');
  await page.keyboard.press('Control+z');
  check(await getCrop() === null, 'undo restores the full image');
  await page.keyboard.press('Control+y');
  assert.deepEqual(await getCrop(), cropped);
  await page.locator('[data-crop]').click();
  await cropBox.locator('[data-reset]').click(); await cropBox.locator('[data-cancel]').click();
  assert.deepEqual(await getCrop(), cropped);
  await page.locator('[data-crop]').click();
  await cropBox.locator('[data-reset]').click(); await cropBox.locator('[data-apply]').click();
  check(await getCrop() === null, 'resetting a crop restores the original');
  await page.locator('[data-drawing-history="undo"]').click();
  await page.locator('[data-save]').click();
  await page.waitForFunction(() => document.querySelector('[data-status]')?.textContent.startsWith('Saved '));
  const rgb = await page.evaluate(async () => {
    const { activeProperty } = await import('/js/store.js');
    const { renderPdfPage } = await import('/js/documents.js');
    const set = activeProperty().docSets.at(-1), v = set.sheets[0].viewports[0];
    const { canvas } = await renderPdfPage(set.revisions[0].documentId, 1, 1224);
    // Near the left of the square centered in the frame: this would be red without the crop.
    const x = (v.x + v.w / 2 - v.h / 3) * 72, y = (v.y + v.h / 2) * 72;
    return [...canvas.getContext('2d').getImageData(x, y, 1, 1).data];
  });
  check(rgb[0] < 25 && rgb[2] > 230, 'the issued PDF shows only the selected blue region');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('tiksi.workspace.v1')).properties.some(p => p.docSets?.at(-1)?.revisions.length && p.docSets.at(-1).sheets[0].viewports[0]?.crop));
  await page.reload();
  await page.locator('[data-picker]').waitFor();
  assert.deepEqual(await getCrop(), cropped, 'reopening keeps the normalized crop');
  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log('DOCUMENTS e2e passed');
} finally {
  await browser.close();
  server.close();
}
