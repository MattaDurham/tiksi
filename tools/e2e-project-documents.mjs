// Product files and recovery bundles traverse the disk client's transfer wrapper.
// Exercise real temporary project folders, never an owner's workspace.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import net from 'node:net';
import { chromium } from 'playwright';

const state = await mkdtemp(tmpdir() + '/tiksi-project-documents-');
const socket = net.createServer(); await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port; await new Promise(resolve => socket.close(resolve));
const server = spawn('python3', ['tools/serve.py', '--host', '127.0.0.1', '--port', String(port), '--state-dir', state, '--projects-dir', state + '/projects'], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = '', browser;
server.stdout.resume(); server.stderr.on('data', data => { log = (log + data).slice(-8000); });
const origin = 'http://127.0.0.1:' + port;
// Valid single-page PDF; non-ASCII binary comment must survive the transfer unchanged.
const pdf = Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 100 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n', 'latin1');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZQAAAABJRU5ErkJggg==', 'base64');
// Trailing bytes keep the valid image header and exercise the streamed (>256 KiB) response.
const largeImage = Buffer.concat([png, Buffer.alloc(300000, 239)]);
try {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(origin)).ok) break; } catch {} await new Promise(resolve => setTimeout(resolve, 50)); }
  browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1100, height: 800 } });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/#/documents');
  await page.waitForFunction(() => document.querySelector('#save-status')?.textContent === 'SAVED TO DISK');
  const projectFile = await page.evaluate(async () => {
    const s = await import('/js/store.js'), { diskWorkspace: disk } = await import('/js/disk-workspace.js');
    const p = s.propertyTemplate('Synthetic document review'); p.id = 'prop-documents'; p.notes = 'Before recovery';
    s.ws.data.properties.push(p); s.ws.data.settings.activePropertyId = p.id;
    s.ws.data.products.push({ id: 'prod-documents', name: 'Synthetic fixture', propertyIds: [p.id], documents: [
      { path: 'Product documents/spec.pdf', title: 'Fixture specification', kind: 'spec-sheet' },
      { path: 'Product documents/finish.png', title: 'Fixture finish', kind: 'image' },
      { path: 'Product documents/missing.pdf', title: 'Missing fixture specification', kind: 'spec-sheet' },
    ] });
    s.touch(); await disk.sync(); return disk.paths[p.id];
  });
  const folder = projectFile.slice(0, projectFile.lastIndexOf('/'));
  await mkdir(folder + '/Product documents', { recursive: true });
  await writeFile(folder + '/Product documents/spec.pdf', pdf);
  await writeFile(folder + '/Product documents/finish.png', largeImage);
  // A recovery file holds real project ZIP bytes, including an exact binary original.
  const bundle = await page.evaluate(async bytes => {
    const s = await import('/js/store.js'), disk = (await import('/js/disk-workspace.js')).diskWorkspace;
    await s.putFile('photo-recovery', Uint8Array.from(bytes).buffer, { kind: 'photo', mime: 'image/png', name: 'Original.png' });
    s.activeProperty().photos.push({ id: 'photo-recovery', name: 'Original.png', kind: 'photo', original: true, mime: 'image/png', thumb: '' });
    s.touch(); await disk.sync(); return [...new Uint8Array(await (await s.exportProjectBlob('prop-documents')).blob.arrayBuffer())];
  }, [...png]);
  await mkdir(state + '/workspace/history', { recursive: true });
  await writeFile(state + '/workspace/history/synthetic-recovery.tiksi', Buffer.from(bundle));
  await page.reload();
  await page.locator('[data-new-set]').waitFor();
  assert.equal(await page.locator('[data-pdoc]').count(), 0);
  await page.locator('[data-view="products"]').click();
  await page.getByRole('tab', { name: 'SPEC SHEETS' }).click();
  await page.reload();
  await page.locator('[data-pdoc="prod-documents:0"]').waitFor();
  // Observe object URLs at their creation without replacing browser popup behavior.
  await page.evaluate(() => {
    const make = URL.createObjectURL;
    window.documentBlobs = [];
    URL.createObjectURL = blob => { window.documentBlobs.push(blob); return make(blob); };
  });
  const popupPromise = page.waitForEvent('popup');
  await page.locator('[data-pdoc="prod-documents:0"]').click();
  const popup = await popupPromise;
  await popup.waitForURL('blob:**');
  await page.waitForFunction(() => /in your browser/.test(document.querySelector('[data-status]')?.textContent || ''));
  const pdfResult = await page.evaluate(async () => ({ mime: window.documentBlobs.at(-1).type, bytes: [...new Uint8Array(await window.documentBlobs.at(-1).arrayBuffer())] }));
  assert.equal(pdfResult.mime, 'application/pdf'); assert.deepEqual(Buffer.from(pdfResult.bytes), pdf);
  assert.equal(await popup.evaluate(() => window.opener), null, 'document popup cannot access its opener');
  await popup.close();

  await page.evaluate(() => { window.open = () => null; });
  const downloadPromise = page.waitForEvent('download');
  await page.locator('[data-pdoc="prod-documents:1"]').click();
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), 'finish.png');
  assert.deepEqual(await readFile(await download.path()), largeImage, 'streamed document download retains every binary byte');
  assert.equal(await page.evaluate(() => window.documentBlobs.at(-1).type), 'image/png');
  await page.waitForFunction(() => /to this device/.test(document.querySelector('[data-status]')?.textContent || ''));
  await page.locator('[data-pdoc="prod-documents:2"]').click();
  await page.waitForFunction(() => /missing\.pdf is not in the project folder/.test(document.querySelector('[data-status]')?.textContent || ''));
  assert.equal(await page.evaluate(() => window.documentBlobs.length), 2, 'missing document reports an error without handing off stale bytes');

  await page.evaluate(async () => {
    const s = await import('/js/store.js'), disk = (await import('/js/disk-workspace.js')).diskWorkspace;
    s.activeProperty().notes = 'Changed before restore'; s.touch(); await disk.sync();
    await disk.restoreRecovery('synthetic-recovery.tiksi');
  });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#save-status')?.textContent === 'SAVED TO DISK');
  const restored = await page.evaluate(async () => {
    const s = await import('/js/store.js');
    await s.whenHydrated();
    const file = await s.getFile('photo-recovery');
    return { notes: s.activeProperty().notes, bytes: [...new Uint8Array(file.buffer)] };
  });
  assert.equal(restored.notes, 'Before recovery'); assert.deepEqual(Buffer.from(restored.bytes), png);
  const copies = (await readdir(state + '/workspace/history')).filter(name => name.endsWith('.tiksi') && name !== 'synthetic-recovery.tiksi');
  const recoveryNotes = JSON.parse(execFileSync('python3', ['-c', 'import json,pathlib,sys,zipfile;print(json.dumps([p.get("notes") for n in sys.argv[2:] for p in json.loads(zipfile.ZipFile(pathlib.Path(sys.argv[1])/n).read("workspace.json"))["properties"]]))', state + '/workspace/history', ...copies], { encoding: 'utf8' }));
  assert(recoveryNotes.includes('Changed before restore'), 'restoring preserves the prior workspace in recovery history');

  await page.evaluate(async () => {
    const s = await import('/js/store.js'), { newSet } = await import('/js/doc-sets.js');
    const prop = s.activeProperty();
    prop.docSets.push(newSet('Saved layout from previous review', {includeProposalAppendix:false}));
    const project = (id, name, selected, price) => ({ id, name, propertyId: prop.id, selected, category: 'interior',
      status: 'scoped', startDate: '', notes: '', items: [{ id: id + '-item', name: 'Install ' + name,
        qty: 1, unit: 'ls', low: price, likely: price, high: price, durationDays: 1, elementIds: [], deps: [], status: 'todo' }] });
    s.ws.data.projects.push(project('option-a', 'Cap A', true, 117.25), project('shelf', 'Shelf', true, 10),
      project('option-b', 'Cap B', false, 249.50));
    s.touch(); await (await import('/js/disk-workspace.js')).diskWorkspace.sync();
  });
  await page.goto(origin + '/#/documents');
  await page.reload();
  const cover = page.locator('.dc-paper svg'), picker = page.locator('[data-picker]');
  await page.waitForFunction(() => document.querySelector('.dc-paper svg')?.textContent.includes('$127.25'));
  assert.match(await picker.innerText(), /Current selection drawings/);
  assert.match(await cover.textContent(), /Cap A/);
  assert.doesNotMatch(await cover.textContent(), /Cap B/);
  assert.equal(await page.locator('[data-add],[data-del-set],[data-issue-note]').count(), 0, 'generated drawings are read-only');
  await page.locator('[data-save]').click();
  await page.waitForFunction(() => /^(Saved |The PDF could not)/.test(document.querySelector('[data-status]')?.textContent || ''),
    null, { timeout: 90000 });
  assert.match(await page.locator('[data-status]').textContent(), /^Saved /);
  async function savedIssue() {
    return page.evaluate(async () => {
      const s = await import('/js/store.js'), { photoBytes } = await import('/js/photos-store.js');
      const { sha256 } = await import('/js/sha256.js'), p = s.activeProperty();
      const saved = p.docSets.find(x => x.id === 'working-' + p.id);
      const rev = saved.revisions[0];
      return { note: rev.note, hash: await sha256(await photoBytes(rev.documentId)), recorded: rev.pdfHash,
        documentId: rev.documentId, amount: rev.proposalSnapshot?.amounts.total, snapshotHash: rev.proposalSnapshotHash,
        revision: rev.n, storedSheets: saved.sheets.length };
    });
  }
  const saved = await savedIssue();
  assert.match(saved.note, /Cap A.*\$127\.25/); assert.equal(saved.hash, saved.recorded);
  assert.equal(saved.amount, 127.25); assert.match(saved.snapshotHash, /^[a-f0-9]{64}$/);
  assert.equal(saved.revision, 1); assert.equal(saved.storedSheets, 0);
  assert.match(await page.locator('[data-inspector]').textContent(), /Previous saved issue/);
  await page.goto(origin + '/#/documents?file=' + encodeURIComponent(saved.documentId));
  await page.locator('[data-sent-date]').fill('2026-02-19');
  await page.locator('[data-mark-sent]').click();
  await page.waitForFunction(() => document.querySelector('[data-inspector]')?.textContent.includes('Last proposal sent · 2026-02-19'));
  await page.reload();
  await page.waitForFunction(() => document.querySelector('[data-inspector]')?.textContent.includes('Last proposal sent · 2026-02-19'));
  await page.goto(origin + '/#/documents');
  await page.locator('[data-toolbar] a[href*="estimate"]').click();
  await page.locator('[data-sel="shelf"]').first().uncheck();
  await page.waitForFunction(() => document.querySelector('[data-sel-total]')?.textContent.includes('$117.25'));
  await page.evaluate(async () => {
    const { activeProperty, touch } = await import('/js/store.js');
    const { workingDrawingSet } = await import('/js/working-drawing-set.js');
    const property = activeProperty();
    property.proposalBaseline.comparisonScope = { sourcePdfHash: property.proposalBaseline.pdfHash,
      excludedProjectIds: ['shelf'], snapshot: workingDrawingSet(property).proposalSnapshot };
    touch();
    await (await import('/js/disk-workspace.js')).diskWorkspace.sync();
  });
  await page.locator('[data-sel="option-a"]').first().uncheck();
  await page.locator('[data-sel="option-b"]').first().check();
  await page.goto(origin + '/#/documents');
  await page.waitForFunction(() => document.querySelector('.dc-paper svg')?.textContent.includes('$249.50'));
  assert.match(await page.locator('[data-inspector]').textContent(), /Cap B/);
  await page.locator('[data-save]').click();
  await page.waitForFunction(() => /^(Saved |The PDF could not)/.test(document.querySelector('[data-status]')?.textContent || ''), null, {timeout:90000});
  assert.match(await page.locator('[data-status]').textContent(), /^Saved /);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.dc-paper svg')?.textContent.includes('$249.50'));
  const basis = await page.evaluate(async () => {
    const p = (await import('/js/store.js')).activeProperty();
    const { resolveProposalBaseline } = await import('/js/proposal-changes.js');
    const saved = p.docSets.find(s => s.id === 'working-' + p.id).revisions.at(-1);
    return { basis:resolveProposalBaseline(p), comparedTo:saved.comparedTo, amount:saved.proposalSnapshot.amounts.total, n:saved.n, documentId:saved.documentId };
  });
  assert.equal(basis.n, 2); assert.equal(basis.amount, 249.5);
  assert.equal(basis.basis.documentId, saved.documentId); assert.equal(basis.basis.snapshot.amounts.total, 127.25);
  assert.deepEqual(basis.comparedTo, {kind:'sent', date:'2026-02-19', label:basis.basis.label,
    documentId:saved.documentId, pdfHash:saved.hash,
    retainedScope:{excludedProjectIds:['shelf'],sentTotal:127.25,excludedTotal:10,earlierTotal:117.25}},
    'the saved drawing reopens with the sent baseline and the agreed scope credit');
  await page.evaluate(async () => {
    const { activeProperty, touch } = await import('/js/store.js');
    const p = activeProperty(), revisions = p.docSets.find(set => set.id === 'working-' + p.id).revisions;
    const sources = revisions.map((r, i) => ({
      documentId:r.documentId, pdfHash:r.pdfHash, date:i ? '2026-02-20' : '2026-02-19', label:'Issue '+r.n,
      clauses:[{heading:'Specification',text:i ? 'Fit the wider cap.' : 'Fit the narrow cap.',page:1}],
      pages:r.sheets.map((s,j) => ({sheet:s.number,title:s.title,imprint:'Issue '+r.n,
        text:i && j===1 ? 'A shelf cut from maple.' : 'Shelf specification.'}))
    }));
    p.proposalReviews = [{id:'shelves',sources,topics:[{id:'cap',group:'Scope',title:'Shelf cap',
      before:'Narrow cap',after:'Wider cap',why:'The shelf width changed.',refs:[[1],[2]]}]}];
    touch();
    await (await import('/js/disk-workspace.js')).diskWorkspace.sync();
  });
  await page.goto(origin + '/#/documents?job&doc=changes');
  await page.reload();
  const reviewSide = page.locator('[data-review-side]');
  await page.locator('.pc-document [data-review-key="topic/cap"]').click();
  assert.match(await reviewSide.innerText(), /Narrow cap/);
  assert.match(await reviewSide.innerText(), /Wider cap/);
  await reviewSide.locator('[data-review-back]').click();
  await reviewSide.locator('[data-review-search]').fill('maple');
  await reviewSide.locator('[data-review-key="sheet/1/2"]').click();
  assert.match(await reviewSide.innerText(), /A shelf cut from maple/);
  await reviewSide.getByRole('link',{name:'Open original PDF at page 2'}).click();
  await page.locator('[data-index="1"][aria-current="page"]').waitFor();
  await page.goBack();
  await page.locator('.pc-document [data-review-key="row/0/0"]').click();
  assert.match(await reviewSide.innerText(), /\$117\.25/);
  assert.match(await reviewSide.innerText(), /\$249\.50/);
  await page.goto(origin + '/#/documents?file=' + encodeURIComponent(basis.documentId));
  await page.locator('[data-sent-date]').fill('2026-02-12');
  await page.locator('[data-mark-sent]').click();
  await page.waitForFunction(() => document.querySelector('[data-inspector]')?.textContent.includes('Sent to client · 2026-02-12'));
  await page.goto(origin + '/#/documents');
  await picker.click();
  await page.locator('[data-set]').filter({ hasText: 'Saved layout from previous review' }).click();
  assert.match(await page.locator('[data-toolbar]').textContent(), /OPEN CURRENT DRAWINGS/);
  assert.doesNotMatch(await page.locator('[data-sheets]').innerText(), /Proposal change log/);
  await page.locator('[data-new-set]').click();
  await page.locator('[data-sheet]').filter({hasText:'Proposal change log'}).first().click();
  assert.match(await page.locator('[data-inspector]').textContent(), /PROPOSAL APPENDIX/);
  assert.equal(await page.locator('[data-add],[data-del-sheet]').count(), 0);
  await page.locator('[data-save]').click();
  await page.waitForFunction(() => /^(Saved |The PDF could not)/.test(document.querySelector('[data-status]')?.textContent || ''), null, {timeout:90000});
  assert.match(await page.locator('[data-status]').textContent(), /^Saved /);
  const appended = await page.evaluate(async () => {
    const p = (await import('/js/store.js')).activeProperty();
    const set = p.docSets.find(s => s.includeProposalAppendix), rev = set.revisions.at(-1);
    return {storedPages:set.sheets.length, issuedPages:rev.sheets.map(sh => sh.number), authority:rev.proposalSnapshotAuthority,
      total:rev.proposalSnapshot.amounts.total, comparedTo:rev.comparedTo.documentId, lastSent:p.proposalBaseline.documentId};
  });
  assert.equal(appended.storedPages, 1); assert(appended.issuedPages.includes('G-003'));
  assert.equal(appended.authority, 'issued-proposal-appendix'); assert.equal(appended.total, 249.5);
  assert.equal(appended.comparedTo, saved.documentId); assert.equal(appended.lastSent, saved.documentId);
  await page.locator('[data-sheet]').first().click();
  await page.locator('[data-current-drawings]').click();
  assert.match(await cover.textContent(), /\$249\.50/);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('.dc-paper svg')?.textContent.includes('$249.50'));
  assert.deepEqual(await savedIssue(), saved, 'changing or reopening the working selection preserves the issued PDF');
  await page.locator('.dc-inspector a[href*="doc=summary"]').click();
  await page.waitForFunction(() => document.querySelector('#jd-paper')?.textContent.includes('$249.50'));
  await page.goto(origin + '/#/estimate?program');
  await page.locator('[data-sel="option-b"]').first().uncheck();
  await page.goto(origin + '/#/documents');
  await page.waitForFunction(() => document.querySelector('.dc-paper svg')?.textContent.includes('No projects selected'));
  assert.doesNotMatch(await cover.textContent(), /\$249\.50|\$127\.25/);
  await page.locator('#btn-file').click();
  await page.locator('[data-file-tab="settings"]').click();
  await page.locator('[data-launch-view]').selectOption('estimate');
  await page.locator('[data-close-file]').click();
  await page.evaluate(async () => (await import('/js/disk-workspace.js')).diskWorkspace.sync());
  await page.goto(origin + '/');
  await page.locator('[data-sel-total]').waitFor();
  assert.equal(new URL(page.url()).hash, '#/estimate?program');
  await page.goto(origin + '/#/documents');
  await cover.waitFor();
  await page.evaluate(async ({documentId, hash}) => {
    const s = await import('/js/store.js'), { photoBytes } = await import('/js/photos-store.js');
    const delivered = s.propertyTemplate('Synthetic delivered proposal');
    const pdf = {...s.activeProperty().photos.find(p => p.id === documentId), id:'ph-delivered'};
    await s.putFile(pdf.id, await photoBytes(documentId), {kind:'photo', mime:pdf.mime, name:pdf.name, original:true});
    delivered.photos.push(pdf);
    delivered.clientIssue = { documentId:pdf.id, pdfHash:hash, date:'2026-02-19', workingPropertyId:s.activeProperty().id };
    s.ws.data.properties.push(delivered); s.ws.data.settings.activePropertyId = delivered.id;
    s.touch(); await (await import('/js/disk-workspace.js')).diskWorkspace.sync();
  }, saved);
  await page.reload();
  await page.locator('.dc-pdf-paper img').waitFor();
  assert.match(await page.locator('[data-inspector]').textContent(), /Original proposal sent to the client · 2026-02-19/);
  assert.match(await picker.innerText(), /Cap A/);
  assert.equal(await page.locator('[data-mark-sent]').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Project files and recovery passed. Working issues preserve estimate snapshots, compare to the confirmed sent PDF, and reopen the original in the restored project.');
} catch (error) { console.error(log); throw error; }
finally { await browser?.close(); server.kill('SIGTERM'); await rm(state, { recursive: true, force: true }); }
