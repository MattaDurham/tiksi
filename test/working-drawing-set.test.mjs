// Changing checked projects or rooms should reach the cover, scope, dates and issue validation
// without replacing the owner's drawings. All project and price records here are synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const vendor = new URL('../vendor/', import.meta.url).href;
registerHooks({ resolve(name, ctx, next) {
  if (name === 'three') return { url: vendor + 'three.module.min.js', shortCircuit: true };
  if (name.startsWith('three/addons/')) return { url: vendor + 'addons/' + name.slice(13), shortCircuit: true };
  return next(name, ctx);
} });
globalThis.indexedDB = { open() { throw Error('No IndexedDB in this test'); } };
globalThis.location ||= { hash: '' };
const { ws, emptyWorkspace, propertyTemplate } = await import('../js/store.js');
const { workingSetId, workingDrawingSet, withProposalAppendix } = await import('../js/working-drawing-set.js');
const { drawingArea } = await import('../js/doc-sets.js');
const { useJobRules } = await import('../js/job.js');
const { sheetSvg } = await import('../js/sheet-compose.js');
const { selectedDocumentJobs } = await import('../js/document-selection.js');
const { bindComparisonNotes } = await import('../js/proposal-changes.js');
const { proposalChangeContent, proposalChangeDocument } = await import('../js/proposal-change-document.js');
const { issuedReview, writtenComparison } = await import('../js/proposal-review.js');
const { normalizeSet } = await import('../js/doc-sets.js');

function example() {
  const data = emptyWorkspace(), prop = propertyTemplate('Test house');
  data.properties = [prop];
  data.projects = [];
  data.settings.programStart = '2026-06-01';
  const project = (id, name, parentId = '') => {
    const p = { id, name, parentId, selected: true, propertyId: prop.id, items: [] };
    data.projects.push(p);
    return p;
  };
  const rail = project('ra', 'Two-board rail'), panel = project('pa', 'Panel alternative');
  const a = project('ra-a', 'Dining room', rail.id), b = project('ra-b', 'Front hall', rail.id);
  const other = project('pa-a', 'Dining room', panel.id);
  for (const [p, amount] of [[a, 152.64], [b, 214.11], [other, 306.52]]) {
    p.items = [{ id: 'it-' + p.id, name: 'Install ' + p.id, qty: 1, unit: 'ls', low: amount, likely: amount, high: amount, durationDays: 1, deps: [] }];
  }
  return { data, prop, rail, panel, a, b, other };
}
const sheetText = s => s.viewports.map(v => v.text || '').join('\n');

test('an approved source keeps the working cover and index connected as selected rooms change', () => {
  const {data, prop, a} = example();
  ws.data = data; useJobRules();
  const template = {id:'approved',name:'Approved layout',paper:'tabloid',orientation:'landscape',
    titleBlock:{drawnBy:'Design office'},sheets:[{id:'old-cover',number:'G-001',title:'Project summary',viewports:[]}],revisions:[]};
  prop.docSets = [template];
  prop.workingDrawingFormat = {version:1,templateSetId:template.id,name:'Interior finish drawings'};
  const set = workingDrawingSet(prop,null,data);
  assert.equal(set.name,'Interior finish drawings');
  assert.equal(set.titleBlock.drawnBy,'Design office');
  assert.equal(set.sheets[0].number,'G-001');
  const index = set.sheets.find(s=>s.number==='G-004');
  assert.ok(index.viewports.some(v=>v.targetViewportId===set.sheets[0].viewports[0].id));
  assert.ok(sheetText(set.sheets[0]).includes(set.selectionPriceLabel));
  a.selected=false;
  const revised=workingDrawingSet(prop,null,data);
  assert.notEqual(revised.selectionPriceLabel,set.selectionPriceLabel);
  assert.ok(sheetText(revised.sheets[0]).includes(revised.selectionPriceLabel));
  assert.equal(prop.docSets[0].sheets[0].viewports.length,0);
  prop.docSets=[];
  assert.ok(workingDrawingSet(prop,null,data).issueWarnings.some(w=>w.includes('approved layout')));
});

test('the approved drawing provenance and its full dated review reopen with the saved PDF', () => {
  const {prop}=example();
  const sources=['a','b','c'].map(k=>({documentId:'pdf-'+k,pdfHash:k.repeat(64),date:'2026-06-12',label:'Edition '+k,
    clauses:[],pages:[{sheet:'G-001',title:'Work',text:'Work'}]}));
  const approvedLayout={id:'layout',documentId:'pdf-a',pdfHash:sources[0].pdfHash,revision:1,title:'Workbench'};
  const saved = normalizeSet({sheets:[],revisions:sources.map((s,i)=>({...s,n:i+1,
    ...(i===2 ? {approvedLayout} : {}),sheets:[{id:'cover',number:'G-001',title:'Approved cover'}]}))});
  assert.deepEqual(saved.revisions[2].approvedLayout,approvedLayout);
  assert.equal(saved.revisions[2].sheets[0].title,'Approved cover');
  prop.docSets=[saved];prop.photos=sources.map(s=>({id:s.documentId,mime:'application/pdf'}));
  prop.proposalReviews=[{sources:sources.slice(0,2),currentEdition:sources[2],topics:[]}];
  const report=issuedReview(prop);
  assert.equal(report.currentEdition.documentId,'pdf-c');
  const screen=writtenComparison(report,prop,{});
  assert.match(screen,/Open saved PDF/);
  assert.ok(screen.indexOf('data-review-key="source/2"') < screen.indexOf('data-review-key="source/1"'));
  report.topics=[{id:'frame',group:'Framing',title:'Frame',before:'Original frame',after:'Revised frame',
    why:'One more side',refs:[[1],[1]]}];
  report.currentEdition.pages.push({sheet:'A-104',title:'Revised frame',text:'Current frame detail'});
  report.currentEdition.topicPages={frame:[2,999]};
  report.currentEdition.clauses=[{heading:'Frame scope',text:'Current frame detail',page:2}];
  const print=writtenComparison(report,prop,{},true);
  assert.match(print,/Edition c · A-104/);
  assert.match(print,/Current frame detail/);
  assert.doesNotMatch(print,/undefined/);
  report.currentEdition.topicPages={frame:[999]};
  assert.match(writtenComparison(report,prop,{},true),/Edition b · G-001/);
  prop.proposalReviews[0].currentEdition={...sources[2],pdfHash:'d'.repeat(64)};
  assert.equal(issuedReview(prop).currentEdition,null);
});

test('an agreed omission compares the remaining historical work on screen, in print and on the saved drawing', () => {
  const {data, prop} = example();
  ws.data = data;
  useJobRules();
  const job = () => selectedDocumentJobs(data.projects, data.settings.programStart);
  const old = {version:1, amounts:{total:600, hours:25}, projects:[{id:'ra',name:'Rail'},
    {id:'declined',name:'Shelf',amounts:{total:125.045}}], tasks:[{id:'shelf',name:'Install shelf',hours:2}]};
  const kept = {version:1, amounts:{total:474.95,hours:23}, projects:[{id:'ra',name:'Rail'}], tasks:[]};
  const record = {kind:'sent',label:'March issue',documentId:'march',pdfHash:'abc',snapshot:old,
    comparisonScope:{sourcePdfHash:'abc',excludedProjectIds:['declined'],snapshot:kept}};
  prop.proposalBaseline = record;
  const history = JSON.stringify(old);
  const copy = proposalChangeDocument(proposalChangeContent(prop, job()),{print:true}).html;
  const drawing = workingDrawingSet(prop);
  const sheets = drawing.sheets.filter(s => s.number.startsWith('G-003')).map(sheetText).join(' ').replace(/\s+/g,' ');
  for (const text of [copy,sheets]) {
    for (const label of ['$198.32','$474.95','$673.27','$600.00','$125.05','Earlier retained work']) assert.ok(text.includes(label),label);
    assert.doesNotMatch(text,/Install shelf/);
  }
  assert.deepEqual(drawing.comparedTo.retainedScope,{excludedProjectIds:['declined'],sentTotal:600,excludedTotal:125.05,earlierTotal:474.95});
  assert.equal(JSON.stringify(old),history);
  record.comparisonScope.sourcePdfHash='another issue';
  assert.match(proposalChangeContent(prop,job()).summary,/\$73\.27/);
  record.comparisonScope.sourcePdfHash='abc';
  kept.amounts.total=450;
  assert.match(proposalChangeContent(prop,job()).summary,/\$73\.27/);
  kept.amounts.total=474.95;
  data.projects.push({id:'declined',name:'Shelf',propertyId:prop.id,selected:true,items:[{id:'s',name:'Install shelf',qty:1,likely:10}]});
  assert.equal(proposalChangeContent(prop,job()).retainedScope,undefined);
});

test('the recorded issue and checked work feed the same printable and native change log', () => {
  const { data, prop, rail, b, other, panel } = example();
  ws.data = data;
  useJobRules();
  const selected = () => selectedDocumentJobs(data.projects, data.settings.programStart);
  assert.match(proposalChangeDocument(proposalChangeContent(prop, selected())).html, /no earlier proposal on record/i);
  assert.ok(!workingDrawingSet(prop).sheets.some(sh => sh.number === 'G-003'));
  const old = { version: 1, title: 'Finish proposal', source: 'Earlier estimate, page 1', amounts: {
    materialsAndSupplies: 84.3, netLabor: 125.06, total: 615.12, hours: 4.2, days: 1 }, projects: [{ id: rail.id, name: 'Original rail' }],
    notes: ['The earlier room totals were rounded independently.'] };
  const sent = {kind:'sent',label:'Finish proposal revision 2',date:'2026-04-03',documentId:'sent-file',pdfHash:'pdf-hash',snapshot:old};
  prop.proposalBaseline = sent;
  sent.changeNotes = bindComparisonNotes([{subject:'Rail choice',before:'Standard rail',after:'Two parts',
    reason:'Each rail needs a second installation pass.',coveredProjectIds:[panel.id],source:'Earlier estimate page 1; https://example.test/private/mail'}],
    workingDrawingSet(prop).proposalSnapshot);
  const historic = JSON.stringify(sent);
  let current = workingDrawingSet(prop);
  const pages = current.sheets.filter(page => /^G-003(?:\.|$)/.test(page.number));
  const words = pages.map(sheetText).join('\n').replace(/\s+/g, ' ');
  const html = proposalChangeDocument(proposalChangeContent(prop, selected()), { print: true }).html;
  for (const expected of ['Finish proposal revision 2', 'Apr 3, 2026', '$58.15', '$673.27',
    'Each rail needs a second installation pass.', 'Not itemized', 'The earlier room totals were rounded independently.']) {
    assert.ok(words.includes(expected), expected + ' in native sheet');
    assert.ok(html.includes(expected), expected + ' in printed change log');
  }
  assert.doesNotMatch(words + html, /example.test|sent-file|pdf-hash/);
  assert.doesNotMatch(words + html, /Added to the selected work/);
  const target = pages[0].viewports[0].id;
  for (const sh of current.sheets.filter(s => ['G-001','G-002'].includes(s.number))) {
    assert.ok(sh.viewports.some(v => v.targetViewportId === target && (v.text.includes('G-003') || v.text.includes('change log'))));
  }
  assert.equal(current.comparedTo.documentId, sent.documentId);
  for (const item of [panel, other, b]) item.selected = false;
  current = workingDrawingSet(prop);
  const updated = current.sheets.filter(sh => sh.number.startsWith('G-003')).map(sheetText).join(' ');
  assert.match(updated, /\$152\.64/);
  assert.doesNotMatch(updated, /second installation pass/);
  assert.doesNotMatch(proposalChangeDocument(proposalChangeContent(prop, selected())).html, /second installation pass/);
  assert.equal(JSON.stringify(sent), historic);
});

test('a recorded PDF without a breakdown remains the dated source and long changes continue with links', () => {
  const { data, prop } = example();
  ws.data = data;
  const selected = selectedDocumentJobs(data.projects, data.settings.programStart);
  prop.docSets = [{ id: workingSetId(prop), revisions:[{n:1,date:'2026-05-01',documentId:'previous'}] }];
  let current = workingDrawingSet(prop);
  assert.match(sheetText(current.sheets.find(s => s.number === 'G-003')), /Previous saved issue/);
  assert.match(proposalChangeDocument(proposalChangeContent(prop, selected)).html, /itemized figures are unavailable/);
  const blank = proposalChangeDocument(proposalChangeContent(prop, null));
  assert.match(blank.html, /Select the projects or rooms/);
  const snapshot = structuredClone(current.proposalSnapshot);
  prop.proposalBaseline = { kind:'sent', label: 'Original <issue>', date: '2026-04-20', documentId:'archive', snapshot,
    changeNotes:bindComparisonNotes([{subject:'Long scope',before:'Original scope',after:('Long room description. ').repeat(600) + 'Final sentence.',
      reason:'The work area grew.'}], snapshot) };
  current = workingDrawingSet(prop);
  const pages = current.sheets.filter(s => s.number.startsWith('G-003'));
  assert.ok(pages.length > 1);
  assert.ok(pages.some(page => sheetText(page).includes('Final sentence.')));
  pages.forEach((page, i) => {
    for (const v of page.viewports) assert.ok(v.y + v.h <= 10.5, page.number + ' ' + v.id);
    if (i + 1 < pages.length) assert.ok(page.viewports.some(v => v.targetViewportId === pages[i + 1].viewports[0].id));
  });
  const printable = proposalChangeDocument(proposalChangeContent(prop, selected), {print:true});
  assert.match(printable.html, /Original &lt;issue&gt;/);
  assert.doesNotMatch(printable.html, /Original <issue>/);
});

test('the authored appendix respects existing sheet numbers, viewport IDs and portrait geometry', () => {
  const { prop, data } = example();
  ws.data = data;
  const set = { id:'authored',paper:'letter',orientation:'portrait',sheets:[{id:'first',number:'G-003.2',title:'User details',
    viewports:[{id:'proposal-authored-G-004-v1',kind:'text',text:'Original notes',x:1,y:2,w:2,h:1}]}] };
  const json = JSON.stringify(set);
  let composed = withProposalAppendix(prop, set);
  assert.equal(composed.sheets[0], set.sheets[0]);
  assert.equal(composed.sheets[1].number, 'G-004');
  assert.equal(composed.sheets[1].title, 'Current proposal summary');
  assert.equal(composed.proposalSnapshot.amounts.total, 673.27);
  prop.proposalBaseline = {kind:'sent', label:'Issued drawings', date:'2026-04-01', snapshot:composed.proposalSnapshot};
  composed = withProposalAppendix(prop, composed);
  const area = drawingArea(set);
  const ids = new Set();
  for (const page of composed.sheets) {
    for (const id of [page.id,...page.viewports.map(v => v.id)]) { assert.ok(!ids.has(id), id); ids.add(id); }
    if (!page.proposalAppendix) continue;
    assert.equal(page.title, 'Proposal change log');
    for (const v of page.viewports) {
      assert.ok(v.x >= area.x && v.x + v.w <= area.x + area.w + .001, v.id);
      assert.ok(v.y >= area.y && v.y + v.h <= area.y + area.h + .001, v.id);
    }
  }
  assert.equal(JSON.stringify(set), json);
  for (const p of data.projects) p.selected = false;
  assert.match(sheetText(withProposalAppendix(prop, set).sheets[1]), /no selected estimate/);
  delete prop.proposalBaseline;
  assert.equal(withProposalAppendix(prop, set), set);
});

test('the same checked room and option prices reach the native cover, scope pages and schedule', () => {
  const { data, prop, panel, b, other } = example();
  ws.data = data;
  useJobRules();
  let set = workingDrawingSet(prop);
  assert.equal(set.id, workingSetId(prop));
  assert.equal(set.selectionPriceLabel, '$673.27');
  assert.match(sheetText(set.sheets[0]), /Two-board rail \+ Panel alternative/);
  assert.match(sheetText(set.sheets[0]), /\$459\.16/); // two selected assemblies in the same physical room
  assert.match(sheetText(set.sheets[0]), /\$214\.11/);
  assert.equal(set.issueWarnings.length, 0);
  for (const page of set.sheets) {
    const problems = [];
    sheetSvg(prop, set, page, new Map(), { data, index: set.sheets.indexOf(page), count: set.sheets.length, problem: m => problems.push(m) });
    assert.deepEqual(problems, [], page.number);
  }

  const candidate = structuredClone(data);
  candidate.projects.find(p => p.id === panel.id).selected = false;
  candidate.projects.find(p => p.id === b.id).selected = false;
  candidate.projects.find(p => p.id === other.id).selected = false;
  set = workingDrawingSet(candidate.properties[0], null, candidate);
  assert.equal(ws.data, data);
  assert.equal(set.selectionPriceLabel, '$152.64');
  assert.doesNotMatch(set.sheets.map(sheetText).join('\n'), /Panel alternative|Front hall/);
  assert.match(set.sheets.map(sheetText).join('\n'), /Install ra-a/);
  assert.equal(workingDrawingSet(prop).selectionPriceLabel, '$673.27');
  const ids = new Set(set.sheets.flatMap(s => s.viewports.map(v => v.id)));
  for (const v of set.sheets.flatMap(s => s.viewports)) if (v.targetViewportId) assert.ok(ids.has(v.targetViewportId));
  const index = set.sheets.filter(s => s.number.startsWith('G-002')).map(sheetText).join('\n');
  for (const s of set.sheets) assert.ok(index.includes(s.number), s.number);
});

test('an incomplete selection identifies the actual omitted product and suppresses payments; an empty selection can never be issued', () => {
  const { prop, data, rail } = example();
  ws.data = data;
  rail.unpricedRequiredProducts = ['sku-spec'];
  data.products.push({ id: 'sku-spec', name: 'Unpriced grooved liner' });
  prop.briefPhotoId = 'client-ref';
  prop.programBrief = 'Client prefers a two-piece rail with a narrow cap.';
  prop.briefPhotoCrop = [.05, .125, .9, .5];
  prop.photos = [{ id: prop.briefPhotoId, kind: 'photo', mime: 'image/png', name: 'Client photo', w: 1200, h: 1600 }];
  const archived = { id: workingSetId(prop), revisions: [{ n: 1, date: '2026-05-01', note: 'Previous issue' }],
    paper: 'arch-c', titleBlock: { drawnBy: 'Studio' } };
  const set = workingDrawingSet(prop, archived);
  assert.deepEqual(set.revisions, archived.revisions);
  assert.equal(set.paper, 'arch-c');
  assert.equal(set.titleBlock.drawnBy, 'Studio');
  assert.equal(set.selectionPriceLabel, '$673.27 · priced subtotal');
  assert.match(set.issueWarnings.join(' '), /Unpriced grooved liner/);
  const cover = sheetText(set.sheets[0]);
  assert.match(cover, /Subtotal of priced work/);
  assert.doesNotMatch(cover, /PAYMENTS/);
  assert.match(cover, /two-piece rail/);
  const photo = set.sheets[0].viewports.find(v => v.kind === 'image' && v.photoId === prop.briefPhotoId);
  assert.equal(photo.title, 'Client reference photograph');
  assert.deepEqual(photo.crop, prop.briefPhotoCrop);
  assert.ok(Math.abs(photo.w / photo.h - 1.35) < .00001);
  assert.ok(photo.h >= 3.8);
  for (const p of data.projects) p.selected = false;
  const empty = workingDrawingSet(prop, archived);
  assert.equal(empty.sheets.length, 1);
  assert.match(sheetText(empty.sheets[0]), /No projects selected/);
  assert.equal(empty.selectionPriceLabel, '');
  assert.ok(empty.issueWarnings.length);
});

test('each room heading and repeated heading stays on the page with its task rows', () => {
  const { data, prop, b, other, panel } = example();
  panel.selected = other.selected = false;
  const seed = b.items[0];
  b.items = Array.from({ length: 80 }, (_, i) => ({ ...seed, id: 'line-' + i, name: 'Scheduled installation ' + i }));
  ws.data = data;
  const pages = workingDrawingSet(prop).sheets.filter(s => s.number.startsWith('G-101'));
  assert.ok(pages.length >= 3);
  assert.ok(pages.some(s => sheetText(s).includes('Front hall · Two-board rail (continued)')));
  for (const page of pages) {
    const words = page.viewports.filter(v => v.kind === 'text');
    words.forEach((v, i) => {
      if (v.text !== 'SCOPE ITEM') return;
      assert.match(words[i - 1].text, /(?:Dining room|Front hall) · Two-board rail/);
      assert.match(words[i + 6].text, /(?:Install ra-a|Scheduled installation )/);
    });
    assert.ok(!/ · Two-board rail(?: \(continued\))?$/.test(words.at(-1).text), page.number);
  }
});
