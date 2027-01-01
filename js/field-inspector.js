// The phone card describes one picked object. Only an explicit proposal choice writes data.
import { ws, fmtLen, fmtArea, polyArea, wallHeightOf, touch } from './store.js';
import { fixtureLabel, fixtureShape, roomOfFixture, runLength } from './fixtures.js';
import { colourLine, identityLine } from './material-identity.js';
import { trimLabel, trimProduct, boardName, boardBox } from './trims.js';
import { phaseOfKey, PHASE_LABEL, tagById, tagIdOf } from './tags.js';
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
  node(heading, 'small', PHASE_LABEL[phase] + ' · ' + info.type);
  node(heading, 'h2', info.title).setAttribute('aria-live', 'polite');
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
