// The phone card describes one picked object. Inspection alone never writes data.
import { ws, fmtLen, fmtArea, polyArea, wallHeightOf, touch } from './store.js';
import { fixtureLabel, fixtureShape, roomOfFixture, runLength } from './fixtures.js';
import { colourLine, identityLine } from './material-identity.js';
import { trimLabel, trimProduct, boardName, boardBox } from './trims.js';
import { phaseOfKey, PHASE_LABEL, tagById, tagIdOf } from './tags.js';
import { memberKey } from './component-groups.js';
import { beginGeometryEdit } from './edit-history.js';

const text = value => typeof value === 'string' ? value.trim() : '';
const title = p => [text(p.brand), text(p.model)].filter(Boolean).join(' ') || text(p.name);

// A product on a proposed match, a potential replacement and an observation of the installed
// brand are different claims. Never promote a catalogue link or a geometry review to proof.
export function productFacts(record, products) {
  const facts = [];
  function add(link, proposed) {
    if (!link || typeof link !== 'object' || link.unlinked) return;
    const product = link.productId && products.find(p => p.id === link.productId);
    const label = (product && title(product)) || title(link);
    if (!label) return;
    const state = link.identityStatus;
    const source = text(link.evidence?.identity?.source) || text(link.evidenceText) || text(link.evidence);
    const status = proposed || state === 'proposed' || link.status === 'proposed-match' ? 'Proposed match'
      : state === 'observed' && source ? 'Observed' : link.status === 'likely' || state === 'likely' ? 'Likely match' : 'Unverified';
    facts.push({ label, status, source, uncertainty: text(link.uncertainty), id: product?.id });
  }
  const inline = record.productId || record.brand || record.model ? record : null;
  const link = record.product && typeof record.product === 'object' ? record.product : inline;
  add(link, false);
  add(record.proposedProduct || link?.proposedProduct, true);
  return facts;
}

export function setFixtureProposal(prop, fixture, productId, products) {
  if (!prop.fixtures.includes(fixture) || phaseOfKey(prop, 'fixture:' + fixture.id) !== 'p') return false;
  if (productId && !products.some(p => p.id === productId)) return false;
  if ((fixture.proposedProduct?.productId || '') === productId) return false;
  beginGeometryEdit(prop, 'change proposed fixture product');
  if (productId) fixture.proposedProduct = { productId, identityStatus: 'proposed' };
  else delete fixture.proposedProduct;
  touch();
  return true;
}

// Nominal labels for surfaced stock. Compare both axes against actual dimensions.
// https://pdf.lowes.com/productdocuments/1483c1d7-620e-44ac-b3ef-dc3a7465b94f/61672277.pdf
export function nominalStock(a, b) {
  const near = (m, inches) => Math.abs(m / .0254 - inches) <= 1 / 16;
  const t = Math.min(a, b), w = Math.max(a, b);
  const thickness = near(t, .75) ? 1 : near(t, 1.5) ? 2 : null;
  const width = [2, 3, 4, 6, 8, 10, 12].find(n => near(w, n - (n < 8 ? .5 : .75)));
  return thickness && width ? thickness + '×' + width : '';
}

const kinds = { scan: 'Component', wall: 'Wall', opening: 'Opening', room: 'Floor', ceiling: 'Ceiling', trim: 'Trim', fixture: 'Fixture' };
const size = (...ns) => ns.every(n => Number.isFinite(n) && n > 0) ? ns.map(n => fmtLen(n)).join(' × ') : '';

function describe(prop, { kind, record: r, name, box, material, board, section, base, role }) {
  const wall = r.wallId && prop.walls.find(w => w.id === r.wallId);
  const level = prop.levels.find(l => l.id === (wall || r).level);
  const info = { title: name || r.name || kinds[kind], type: kinds[kind], place: level?.name, material: material?.name };
  if (kind === 'scan') {
    info.place = r.name !== info.title ? r.name : '';
    if (section) info.section = section;
    if (box) info.bounds = size(box.x, box.z, box.y);
  } else if (kind === 'fixture') {
    info.title = fixtureLabel(r);
    info.surface = { top: 'Top', body: 'Body', kick: 'Toe kick', fabric: 'Fabric', wood: 'Wood' }[role];
    const room = prop.rooms.find(x => x.id === roomOfFixture(prop.rooms, r));
    info.place = [room?.name, level?.name].filter(Boolean).join(' · ');
    info.dimensions = fixtureShape(r) === 'box' ? size(r.w, r.d, r.h) : size(runLength(r), r.depth, r.h);
  } else if (base) {
    info.title = 'Baseboard';
    info.type = 'Trim';
    info.place = [r.name, level?.name].filter(Boolean).join(' · ');
    info.profile = base.profile;
    info.section = [base.depth, base.height];
    info.shaped = base.profile !== 'rectangular';
  } else if (kind === 'wall') {
    info.dimensions = size(Math.hypot(r.bx - r.ax, r.by - r.ay), wallHeightOf(prop, r), r.thickness);
  } else if (kind === 'opening') {
    info.type = r.type === 'window' ? 'Window' : r.type === 'door' ? 'Door' : 'Opening';
    info.title = r.name || r.mark || info.type;
    info.dimensions = size(r.width, r.height);
  } else if (kind === 'room' || kind === 'ceiling') {
    info.area = fmtArea(Math.abs(polyArea(r.pts)));
  } else if (kind === 'trim') {
    const profile = trimProduct(r);
    info.title = board ? boardName(r, board) : trimLabel(r);
    info.profile = profile && title(profile);
    if (board) {
      const b = boardBox(board);
      const width = board.kind === 'board' ? (board.dir === 'h' ? b.y1 - b.y0 : b.x1 - b.x0) : board.W;
      info.section = [board.T, width];
      info.shaped = board.profile !== 'flat' || board.role === 'backer' || board.kind === 'frame';
    } else if (profile) {
      info.section = [profile.T, profile.W];
      info.shaped = profile.profile !== 'flat';
    }
  }
  return info;
}

function node(parent, tag, value, cls) {
  const el = document.createElement(tag);
  if (value) el.textContent = value;
  if (cls) el.className = cls;
  parent.append(el);
  return el;
}
function button(parent, label, action) {
  const b = node(parent, 'button', label);
  b.type = 'button';
  b.onclick = action;
  return b;
}

// Save one field at a time so a note and a flag from different devices can
// coexist. Don't overwrite a newer edit to the same field from an open card.
export function setComponentInstruction(prop, member, field, before, value) {
  if (!['action', 'text'].includes(field) || typeof value !== 'string' ||
      (field === 'action' && !['', 'demolish', 'replace'].includes(value))) return false;
  const id = memberKey(member);
  const entries = prop.componentInstructions || [];
  const current = entries.find(entry => entry.id === id);
  const previous = current?.[field] || '';
  if (!value.trim()) value = '';
  if (previous === value) return true;
  if (previous !== before) return false;
  const next = { id, member, action: '', text: '', ...current, [field]: value };
  beginGeometryEdit(prop, 'change component instructions');
  if (!next.action && !next.text) prop.componentInstructions = entries.filter(entry => entry !== current);
  else prop.componentInstructions = current ? entries.map(entry => entry === current ? next : entry) : [...entries, next];
  touch();
  return true;
}

function instructionControls(body, prop, member, title, status, description) {
  const id = memberKey(member);
  const read = () => prop.componentInstructions?.find(entry => entry.id === id);
  const controls = node(body, 'div', '', 'vi-work');
  const flags = [['demolish', 'Demolish'], ['replace', 'Replace']];
  const changed = 'Instructions changed elsewhere. Reopen this component to review them.';
  let action, text;
  const buttons = flags.map(([value, label]) => button(controls, label, () => {
    if (!setComponentInstruction(prop, member, 'action', action, action === value ? '' : value)) {
      warning.textContent = changed;
      return;
    }
    refresh();
  }));
  button(controls, 'Instructions', edit);
  const warning = node(body, 'div', '', 'vi-warning');
  warning.setAttribute('role', 'alert');
  const preview = node(body, 'p', '', 'vi-instructions');
  function refresh() {
    const entry = read();
    action = entry?.action || '';
    text = entry?.text || '';
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(action === flags[i][0])));
    status.textContent = description + (action === 'demolish' ? ' · Demolition' : action === 'replace' ? ' · Replacement' : '');
    preview.textContent = text;
    warning.textContent = '';
  }
  function edit() {
    const dialog = node(body, 'dialog', '', 'vi-instruction-editor');
    dialog.setAttribute('aria-label', 'Component instructions');
    node(dialog, 'h2', title);
    const label = node(dialog, 'label', 'Instructions');
    const input = node(label, 'textarea');
    input.rows = 4;
    input.placeholder = 'What needs to be done?';
    input.value = text;
    input.autofocus = true;
    const error = node(dialog, 'div', '', 'vi-warning');
    error.setAttribute('role', 'alert');
    const bar = node(dialog, 'footer');
    button(bar, 'Cancel', () => dialog.close());
    button(bar, 'Save', () => {
      if (!setComponentInstruction(prop, member, 'text', text, input.value)) {
        error.textContent = changed;
        return;
      }
      refresh();
      dialog.close();
    }).className = 'vi-primary';
    dialog.onclose = () => dialog.remove();
    dialog.onkeydown = e => e.stopPropagation();
    dialog.showModal();
  }
  refresh();
}

export function fieldInspector(wrap, prop, item, actions, existing) {
  const { key, record, kind, identity, photos } = item;
  const phase = phaseOfKey(prop, key);
  const tag = tagById(prop, tagIdOf(prop, key));
  const info = describe(prop, item);
  const card = existing || node(wrap, 'section', '', 'v-inspect');
  card.replaceChildren();
  card.setAttribute('aria-label', 'Selected object');
  const header = node(card, 'header');
  const heading = node(header, 'div');
  const description = PHASE_LABEL[phase] + ' · ' + info.type;
  const status = node(heading, 'small', description);
  node(heading, 'h2', info.title).setAttribute('aria-live', 'polite');
  if (actions.add) button(header, 'Add', actions.add).className = 'vi-primary';
  button(header, 'Done', actions.close);
  const body = node(card, 'div', '', 'vi-body');
  if (item.parts) {
    const { chain, current, select } = item.parts;
    const picker = node(body, 'select', '', 'vi-parts');
    picker.setAttribute('aria-label', 'Select part or assembly');
    for (const part of chain) picker.add(new Option(part.name, part.key));
    picker.selectedIndex = chain.indexOf(current);
    picker.onchange = () => select(chain[picker.selectedIndex]);
  }
  if (item.member) instructionControls(body, prop, item.member, info.title, status, description);
  for (const group of actions.groups || []) {
    button(body, group.label, group.open).className = 'vi-membership';
  }
  const rows = node(body, 'dl');
  function row(label, value) {
    if (!value) return;
    node(rows, 'dt', label);
    return node(rows, 'dd', value);
  }
  const products = ws.data.products || [];
  const facts = productFacts(identity || record, products);
  function showFact(f) {
    const cell = row(f.status, f.label);
    if (f.id) {
      const a = node(cell, 'a', 'Details ↗');
      a.href = '#/products?select=' + encodeURIComponent(f.id);
    }
    row('Source', f.source);
    row('Uncertainty', f.uncertainty);
  }
  facts.forEach(showFact);
  if (!facts.length && (kind === 'fixture' || kind === 'scan')) row('Brand', 'Not identified');
  if (info.section) {
    row('Section', size(...info.section));
    if (!info.shaped) row('Possible stock', nominalStock(...info.section));
  }
  row(kind === 'scan' ? 'Model' : 'Location', info.place);
  row(kind === 'wall' ? 'L × H × T' : kind === 'opening' ? 'W × H' : 'W × D × H', info.dimensions);
  row('Model bounds', info.bounds);
  row('Area', info.area);
  row('Surface', info.surface);
  row('Finish', info.material);
  row('Modeled profile', info.profile);
  if (item.material) {
    row('Material', identityLine(item.material));
    row('Color', colourLine(item.material));
    for (const f of productFacts(item.material, products)) showFact({ ...f, status: 'Finish · ' + f.status });
  }
  if (tag?.name !== info.place) row('Tag', tag?.name);
  const bar = node(card, 'footer');
  if (actions.trace) button(bar, 'Trace services', actions.trace).className = 'vi-primary';
  button(bar, 'Frame', actions.frame);
  if (photos.length) {
    const select = node(bar, 'select');
    select.setAttribute('aria-label', 'Object photos');
    select.add(new Option('Photos (' + photos.length + ')', ''));
    for (const ph of photos) select.add(new Option(ph.name || 'Photo', ph.id));
    select.onchange = () => { if (select.value) actions.photo(select.value); select.value = ''; };
  }
  if (phase === 'p' && kind === 'fixture' && products.length) {
    const change = button(bar, 'Change product', () => {
      change.hidden = true;
      const edit = node(body, 'div', '', 'vi-edit');
      node(edit, 'p', 'Choose a proposed product. The modeled shape and size stay as drawn.');
      const select = node(edit, 'select');
      select.setAttribute('aria-label', 'Proposed product');
      select.add(new Option('No proposed product', ''));
      for (const p of products) select.add(new Option([p.name, title(p)].filter((v, i, a) => v && a.indexOf(v) === i).join(' · '), p.id));
      select.value = record.proposedProduct?.productId || '';
      const save = button(edit, 'Apply', () => {
        if (setFixtureProposal(prop, record, select.value, products)) {
          fieldInspector(wrap, prop, item, actions, card);
        }
      });
      save.disabled = true;
      select.onchange = () => { save.disabled = select.value === (record.proposedProduct?.productId || ''); };
      button(edit, 'Cancel', () => { edit.remove(); change.hidden = false; });
      body.scrollTop = body.scrollHeight;
    });
  }
  return card;
}

// One card stays over the model while the user taps additional parts. Naming
// and the demolition flag are drafts until the form is explicitly saved.
export function groupInspector(wrap, state, actions) {
  const { original, editing, members, unavailable } = state;
  const card = node(wrap, 'section', '', 'v-inspect vi-group');
  card.setAttribute('aria-label', 'Component group');
  const header = node(card, 'header');
  const title = node(header, 'div');
  const count = members.length + ' selected';
  node(title, 'small', editing ? 'Add components' : original.demolition ? 'Marked for demolition' : 'Component group');
  node(title, 'h2', editing ? count : original.name).setAttribute('aria-live', 'polite');
  button(header, 'Close', actions.close);
  const body = node(card, 'div', '', 'vi-body');
  const bar = node(card, 'footer');
  if (editing) node(body, 'p', 'Tap to add or remove. Drag to look around.');
  else node(body, 'p', count);
  for (const m of [...members].reverse()) {
    const row = node(body, 'div', '', 'vi-member');
    const label = node(row, 'span', m.label);
    if (unavailable.has(m)) node(label, 'small', 'Hidden or unavailable');
    if (editing) button(row, 'Remove', () => actions.toggle(m)).setAttribute('aria-label', 'Remove ' + m.label);
  }
  function message(value) {
    const error = node(body, 'p', value, 'vi-warning');
    error.setAttribute('role', 'alert');
    body.scrollTop = body.scrollHeight;
  }
  function nameGroup() {
    state.naming = true;
    body.replaceChildren();
    bar.replaceChildren();
    const form = node(body, 'form');
    const label = node(form, 'label', 'Group name');
    const name = node(label, 'input');
    name.type = 'text';
    name.required = true;
    name.maxLength = 100;
    name.placeholder = 'e.g. East wall and trim';
    name.value = original?.name || '';
    const flag = node(form, 'label', '', 'vi-flag');
    const demo = node(flag, 'input');
    demo.type = 'checkbox';
    demo.checked = !!original?.demolition;
    node(flag, 'span', 'Mark for demolition');
    const save = button(bar, 'Save group', () => form.requestSubmit());
    save.className = 'vi-primary';
    name.oninput = () => { save.disabled = !name.value.trim(); };
    name.oninput();
    form.onsubmit = e => {
      e.preventDefault();
      if (save.disabled) return;
      body.querySelector('.vi-warning')?.remove();
      const error = actions.save(name.value.trim(), demo.checked);
      if (error) message(error);
    };
    button(bar, 'Cancel', actions.back);
    name.onkeydown = e => { if (e.key === 'Escape') actions.back(); };
    name.focus();
    name.select();
  }
  if (editing) {
    const save = button(bar, original ? 'Update group' : 'Group', nameGroup);
    save.className = 'vi-primary';
    save.disabled = members.length < 2;
    if (save.disabled) node(bar, 'span', 'Select at least two');
  } else {
    button(bar, 'Edit group', actions.edit).className = 'vi-primary';
    button(bar, 'Frame', actions.frame).disabled = unavailable.size === members.length;
    button(bar, 'Ungroup', () => {
      if (confirm('Ungroup “' + original.name + '”? All components stay in the model.')) {
        const error = actions.ungroup();
        if (error) message(error);
      }
    });
  }
  return card;
}
