// Project-folder files attached to products in the active property's register.
import { activeProperty, projectSlice, escapeHtml as esc, onChange } from './store.js';
import { diskWorkspace } from './disk-workspace.js';
import { openedWords } from './open-words.js';
import { icon } from './icons.js';

let off;
export function mount(root) {
  function render() {
    const prop = activeProperty();
    const products = prop ? projectSlice(prop.id).products.filter(p => p.documents?.length) : [];
    const ready = !!diskWorkspace?.paths?.[prop?.id];
    root.innerHTML = `<section class="spec-sheets" aria-label="Spec sheets">
      ${products.length && !ready ? '<p class="note">Link the project folder to open these files.</p>' : ''}
      ${products.map(p => `<section><h3>${esc(p.name)}</h3>${p.documents.map((d, i) =>
        `<button class="dc-row dc-choice" data-pdoc="${esc(p.id)}:${i}" ${ready ? '' : 'disabled'}>${icon('file')}
          <span class="dc-choice-text"><b>${esc(d.title || d.path)}</b><small>${esc(d.kind || 'File')}</small></span></button>`).join('')}</section>`).join('') ||
        '<p class="empty-state">No product documents for this property.</p>'}
      <p role="status" data-status></p></section>`;
    const status = root.querySelector('[data-status]');
    for (const p of products) {
      p.documents.forEach((d, i) => {
        root.querySelector(`[data-pdoc="${CSS.escape(p.id)}:${i}"]`).onclick = async () => {
          try { status.textContent = openedWords(await diskWorkspace.openProjectPath(prop, d.path), d.path); }
          catch (error) { status.textContent = error.message || 'Could not open this file.'; }
        };
      });
    }
  }
  render();
  off = onChange(render);
}
export function unmount() { off?.(); off = null; }
