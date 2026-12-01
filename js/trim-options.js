import { activeProperty, escapeHtml as esc, fmtLen, isoToday, propertyProjects, touch } from './store.js';
import { catalogItem, TRIM_CATALOG } from './trim-catalog.js';
import { trimProduct, TRIM_STYLES } from './trims.js';
import { jobOf, selectedJobGroups } from './job.js';
import { money } from './trim-estimate.js';
import { registerTrimItems, storeItems } from './job-products.js';
import { trimCutaway } from './trim-previews.js';
import { printSheet } from './print-sheet.js';
import { comparable, isRun, scopedSections, scopeLabel } from './trim-comparison-scope.js';
import { topProjectId } from './project-pieces.js';

const rails = new Set(['chair-rail', 'wainscot-cap']);
const letter = i => 'ABCD'[i];
const imageData = s => typeof s === 'string' && /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(s) ? s : '';
let el, propertyId, sourceId, comparisonId = '', material = '';

export function mount(root) {
  el = root;
  if (propertyId !== activeProperty()?.id) { sourceId = ''; comparisonId = ''; material = ''; }
  propertyId = activeProperty()?.id;
  if (location.hash.startsWith('#/trim-options')) comparisonId = new URLSearchParams(location.hash.split('?')[1]).get('comparison') || '';
  render();
}
export function unmount() { el = null; }

function targets(prop, projects) {
  const selected = new Set(projects.filter(p => p.selected).map(p => p.id));
  return (prop?.trims || []).filter(t => selected.has(t.projectId) && isRun(t) && trimProduct(t));
}

// Evaluate the same selected rooms, manual work, stock, supplies and job terms as the proposal.
// Each alternative owns its property and estimate caches; opening the menu cannot edit the model.
export function trimQuote(prop, projects, sections, product, { board, job } = {}) {
  const ids = new Set(sections.map(t => t.id));
  const trims = prop.trims.map(t => !board && ids.has(t.id) ? { ...t, style: product.style, product: product.id } : t);
  const scenario = { property: { ...prop, trims }, jobs: new Map(), trims: new Map() };
  if (board) scenario.boardSwap = { sectionId: board.sectionId, boardKey: board.boardKey, product };
  const groups = job ? [jobOf(job, scenario)] : selectedJobGroups(projects, scenario);
  const included = new Set(groups.flatMap(g => (g.trim?.pieces || []).map(p => p.section)));
  if (!ids.size || groups.some(g => g.trim?.error) || sections.some(t => !included.has(t.id))) return null;
  return Math.round(groups.reduce((sum, g) => sum + g.price.likely, 0) * 100) / 100;
}

function currentConfig(prop, source, options, key) {
  const base = prop.trimComparisons?.[source.id] || {};
  const scoped = prop.scopedTrimComparisons?.[key];
  const cfg = scoped || base;
  const ids = Array.isArray(cfg.ids) ? cfg.ids : [source.id];
  return { ...cfg, ids: [...new Set(ids)].filter(id => options.some(p => p.id === id)).slice(0, 4) };
}
function save(prop, source, config, key) {
  if (key) prop.scopedTrimComparisons = { ...prop.scopedTrimComparisons, [key]: config };
  else prop.trimComparisons = { ...prop.trimComparisons, [source.id]: config };
  touch();
  render();
}

function sheet(prop, source, options, amounts, cfg, projects, job) {
  const a = amounts[0];
  const names = projects.filter(p => !p.parentId && (p.selected || projects.some(c => c.parentId === p.id && c.selected))).map(p => p.name);
  const heading = rails.has(source.style) ? 'Chair rail options' : TRIM_STYLES[source.style].label + ' options';
  return `<article class="to-sheet"><header><small>${esc(prop.name)} · ${esc(isoToday())}</small><h1>${esc(heading)}</h1>
    <p>${esc(job?.name || names.join(' + '))}</p>${cfg.scope ? `<p>${esc(scopeLabel(cfg.scope, prop, projects))}</p>` : ''}</header><div class="to-grid">${options.map((p, i) => {
      const image = imageData(cfg.images?.[p.id] ?? prop.trimComparisons?.[source.id]?.images?.[p.id]);
      const diff = Math.round((amounts[i] - a) * 100) / 100;
      const delta = i === 0 ? 'Comparison baseline' : diff === 0 ? 'Same total as A' : money(Math.abs(diff)) + (diff < 0 ? ' less than A' : ' more than A');
      return `<section><div class="to-letter">Option ${letter(i)}${p.id === source.id ? ' · Current design' : ''}</div>
        <div class="to-visual">${image ? `<img src="${image}" alt="Design rendering for option ${letter(i)}"><div class="to-inset">${trimCutaway(p)}</div>` : trimCutaway(p)}</div>
        <h2>${esc(p.short)}</h2><p>${esc(p.material)} · ${esc(fmtLen(p.T))} projection</p>
        <a href="${esc(p.url)}" target="_blank" rel="noopener">${esc([p.brand, p.model].filter(Boolean).join(' '))}</a>
        <div class="to-price"><small>Estimated project total</small><strong>${amounts[i] == null ? 'Unavailable' : money(amounts[i])}</strong><span>${amounts[i] == null || a == null ? 'Takeoff requires review' : delta}</span></div></section>`;
    }).join('')}</div><footer>Estimates cover ${cfg.scope ? 'the project' : 'the selected work'}, including materials and labor. Options reprice ${cfg.scope?.kind === 'board' ? 'the selected board' : 'the matching trim runs'}. Separately entered work and finish allowances carry through at their estimated amounts. Renderings illustrate the profile.</footer>
    ${cfg.note ? `<p class="to-note">${esc(cfg.note)}</p>` : ''}</article>`;
}

function render() {
  if (!el) return;
  const prop = activeProperty(), projects = propertyProjects(), runs = targets(prop, projects);
  const sources = [...new Set(runs.map(t => trimProduct(t).id))].map(catalogItem).sort((a,b) => Number(rails.has(b.style)) - Number(rails.has(a.style)));
  const saved = Object.entries(prop?.scopedTrimComparisons || {}).filter(([,c]) => c?.scope && catalogItem(c.scope.sourceId));
  const entry = saved.find(([k]) => k === comparisonId) ?? (sources.length ? undefined : saved[0]);
  const scope = entry?.[1].scope;
  const key = entry?.[0] || '';
  const source = (scope && catalogItem(scope.sourceId)) || sources.find(p => p.id === sourceId) || sources[0];
  if (!source) { el.innerHTML = '<div class="view-scroll"><h2>Compare trim</h2><p>Select a trim component in Model and add a product from its trim catalog.</p></div>'; return; }
  sourceId = source.id;
  const options = TRIM_CATALOG.filter(p => comparable(p, source) && p.price > 0);
  const cfg = currentConfig(prop, source, options, key), chosen = cfg.ids.map(catalogItem);
  const sections = scope ? scopedSections(prop, projects, scope) : runs.filter(t => trimProduct(t).id === source.id);
  const job = scope && projects.find(p => p.id === topProjectId(projects, sections[0]?.projectId));
  const amounts = chosen.map(p => scope && !job ? null : trimQuote(prop, projects, sections, p, { board: scope?.kind === 'board' && scope, job }));
  const client = sheet(prop, source, chosen, amounts, cfg, projects, job);
  const materials = [...new Set(options.map(p => p.material))].sort();
  const select = (value, label, selected) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
  el.innerHTML = `<div class="view-scroll to-view"><div class="view-head"><h2>Compare trim</h2></div>
    <div class="to-controls"><label>Comparison <select data-source>${sources.map(p => select(p.id,p.short,key || source.id)).join('')}${saved.map(([id,c]) => select(id, catalogItem(c.scope.sourceId).short + ' · ' + scopeLabel(c.scope,prop,projects), key)).join('')}</select></label>
    <label>Filter by material <select data-material>${select('','All materials',material)}${materials.map(m => select(m,m,material)).join('')}</select></label></div>
    <p>Choose up to four profiles in the order you want them shown. ${scope?.kind === 'board' && sections.length ? 'Pricing covers one modeled board.' : 'Pricing covers ' + sections.length + ' matching trim sections.'}${scope && !sections.length ? ' The original target is unavailable in the current drawing.' : scope && !job ? ' Assign this trim to a project in Model for a project total.' : ''}</p>
    <div class="to-choices">${options.filter(p => !material || material === p.material).map(p => {
      const i = cfg.ids.indexOf(p.id);
      return `<label><input type="checkbox" data-pick="${esc(p.id)}" ${i >= 0 ? 'checked' : chosen.length === 4 ? 'disabled' : ''}> ${esc(p.short)} <small>${esc(p.material)}${i >= 0 ? ' · ' + letter(i) : ''}</small></label>`;
    }).join('')}</div><div class="to-controls"><button class="btn" data-refresh>Refresh trim products</button><button class="btn primary" data-print ${chosen.length < 2 || amounts.includes(null) ? 'disabled' : ''}>Export client PDF</button><span data-result role="status"></span></div>
    ${chosen.length ? client : ''}<details class="to-edit"><summary>Client notes and option renderings</summary>
    <label>Note on scope or finish <textarea data-note rows="2">${esc(cfg.note || '')}</textarea></label>
    ${chosen.map((p,i) => `<label>Option ${letter(i)} rendering <input type="file" accept="image/jpeg,image/png,image/webp" data-image="${esc(p.id)}"></label>`).join('')}</details></div>`;
  el.querySelector('[data-source]').onchange = e => {
    const id = e.target.value;
    comparisonId = prop.scopedTrimComparisons?.[id] ? id : '';
    sourceId = comparisonId ? prop.scopedTrimComparisons[id].scope.sourceId : id;
    if (location.hash.startsWith('#/trim-options')) history.replaceState(null, '', '#/trim-options' + (comparisonId ? '?comparison=' + encodeURIComponent(comparisonId) : ''));
    material = ''; render();
  };
  el.querySelector('[data-material]').onchange = e => { material = e.target.value; render(); };
  el.querySelectorAll('[data-pick]').forEach(b => b.onchange = () => {
    const id = b.dataset.pick;
    save(prop, source, { ...cfg, ids: b.checked ? [...cfg.ids,id] : cfg.ids.filter(x => x !== id) }, key);
  });
  el.querySelector('[data-note]').onchange = e => save(prop, source, { ...cfg, note: e.target.value.trim() }, key);
  el.querySelector('[data-print]').onclick = () => printSheet(client, root => Promise.all([...root.querySelectorAll('img')].map(i => i.decode())));
  el.querySelector('[data-refresh]').onclick = () => {
    const n = registerTrimItems(options.flatMap(p => storeItems(p.id)), prop);
    if (n) touch();
    render();
    el.querySelector('[data-result]').textContent = n ? n + ' stock items added to this property.' : 'All comparable stock items are in Products.';
  };
  el.querySelectorAll('[data-image]').forEach(input => input.onchange = async () => {
    const file = input.files[0]; if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
      if (!el || activeProperty() !== prop) return;
      const latest = currentConfig(prop, source, options, key);
      save(prop, source, { ...latest, images: { ...latest.images, [input.dataset.image]: canvas.toDataURL('image/jpeg', .86) } }, key);
    } catch { if (el) el.querySelector('[data-result]').textContent = 'Could not read this rendering. Choose a JPEG, PNG or WebP image.'; }
  });
}
