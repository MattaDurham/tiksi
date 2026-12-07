// DOCUMENTS › SEND: what goes to the client, in one place, each with where it stands.
//   ONE-PAGER    the teaser: picture, pitch, scope, budget range and schedule (one-pager-dialog.js),
//                with the reminder Tiksi gives on closing when it is behind the project
//   PROPOSAL     the current program's scope, price, dates and terms (PROJECT DOCUMENTS)
//   CLIENT PAGE  the model to walk through and the saved views, on thedurham.nyc (lab-publish-dialog.js)

import { ws, touch, onChange, activeProperty, projectSlice, propertyProjects, escapeHtml as esc, fmtDate } from './store.js';
import { openOnePagerEditor, promptMode } from './one-pager-dialog.js';
import { onePagerStatus, PROMPT_MODES } from './one-pager.js';
import { openLabDialog } from './lab-publish-dialog.js';
import { programTotals } from './program.js';
import { icon } from './icons.js';

let el = null, off = null;
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function mount(root) { el = root; off = onChange(() => { if (el && !el.querySelector('select:focus')) render(); }); render(); }
export function unmount() { if (off) off(); off = null; el = null; }

function render() {
  if (!el) return;
  const prop = activeProperty();
  if (!prop) { el.innerHTML = '<p class="note">Open a property first.</p>'; return; }
  const op = onePagerStatus(prop, projectSlice(prop.id));
  const projects = propertyProjects(), selected = projects.filter(p => p.selected);
  const parents = new Set(selected.map(p => p.parentId || p.id));
  const jobs = projects.filter(p => parents.has(p.id));
  const incomplete = jobs.some(p => p.unpricedRequiredProducts?.length);
  const sent = prop.lab && prop.lab.sentAt;
  el.innerHTML = `<div class="send">
    <section class="send-card"><header><h2>One-pager</h2><span class="send-state ${op.state === 'behind' || op.state === 'none' ? 'bad' : ''}">${esc(op.text)}</span></header>
      <p>A one-page introduction with a picture, scope, budget range and schedule. Saved PDFs show the project as it stood when each version was issued.</p>
      <div class="send-acts"><button type="button" class="btn primary" data-op-open>${icon('edit', { size: 12 })}OPEN ONE-PAGER</button>
        <label>Remind me when closing Tiksi <select data-op-prompt>${PROMPT_MODES.map(([id, label]) => `<option value="${id}" ${promptMode() === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label></div></section>
    <section class="send-card"><header><h2>Proposal</h2></header>
      <p>The combined scope, price and schedule for the projects selected in Estimate or Schedule.</p>
      ${jobs.length ? `<p>${jobs.map(p => esc(p.name || 'Project')).join(', ')} · ${incomplete ? 'Subtotal ' : ''}${dollars.format(programTotals(projects).likely)}</p>
        ${incomplete ? '<p>Required material pricing is outstanding.</p>' : ''}
        <a class="btn" href="#/documents?job&amp;doc=proposal">OPEN PROPOSAL</a>` : '<p class="note">No projects selected.</p>'}</section>
    <section class="send-card"><header><h2>Client page</h2><span class="send-state">${sent ? 'Last sent ' + esc(fmtDate(String(sent).slice(0, 10))) : 'Not sent yet'}</span></header>
      <p>A view-only copy of this property on thedurham.nyc: the model to orbit or walk through, Existing and the projects you choose, and the saved views with their renderings. No prices.</p>
      <div class="send-acts"><button type="button" class="btn" data-lab>${icon('export', { size: 12 })}SEND TO THE LAB…</button></div></section></div>`;
  el.querySelector('[data-op-open]').onclick = () => openOnePagerEditor(prop, { onSaved: render });
  el.querySelector('[data-op-prompt]').onchange = e => { ws.data.settings.onePagerPrompt = e.target.value; touch(); };
  el.querySelector('[data-lab]').onclick = () => openLabDialog(prop);
}
