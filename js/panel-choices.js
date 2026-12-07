// Modeled panel alternatives own their geometry and estimate in the same project.
// Room IDs link corresponding rooms across the alternatives.
import { escapeHtml as esc } from './store.js';

export function panelChoices(projects, projectId) {
  const part = projects.find(p => p.id === projectId);
  const root = part?.parentId ? projects.find(p => p.id === part.parentId) : part;
  if (!root?.panelOptionGroup) return null;
  const options = projects.filter(p => !p.parentId && p.propertyId === root.propertyId && p.panelOptionGroup === root.panelOptionGroup);
  return options.length > 1 ? { root, part, options } : null;
}

export function choosePanel(projects, projectId, optionId, roomOnly) {
  const choices = panelChoices(projects, projectId);
  const next = choices?.options.find(p => p.id === optionId);
  if (!next) return null;
  const ids = new Set(choices.options.map(p => p.id));
  const rooms = projects.filter(p => ids.has(p.parentId));
  const roomId = choices.part.roomId;
  const affected = new Set(roomOnly ? [roomId] : rooms.filter(p => p.selected).map(p => p.roomId));
  if (roomId) affected.add(roomId);
  const targets = rooms.filter(p => p.parentId === next.id && affected.has(p.roomId));
  if (!affected.size || [...affected].some(id => !id || targets.filter(p => p.roomId === id).length !== 1)) return null;
  for (const p of rooms) if (affected.has(p.roomId)) p.selected = p.parentId === next.id;
  for (const p of choices.options) p.selected = rooms.some(r => r.parentId === p.id && r.selected);
  return targets.find(p => p.roomId === roomId) || targets[0];
}

export function panelChoicesHtml(choices, products) {
  const {root, part, options} = choices;
  const cards = options.map(option => {
    const stock = (option.panelProductIds || []).map(id => products.find(p => p.id === id)).filter(Boolean);
    const prices = stock.map(p => {
      const tiers = (Array.isArray(p.priceTiers) ? p.priceTiers : []).filter(t => t?.price > 0);
      const price = tiers.length ? tiers.map(t => '$' + t.price.toFixed(2) + ' at ' +
        (t.maxQty == null ? t.minQty + '+' : t.minQty + '–' + t.maxQty)).join(', ') + ' / ' + p.unit :
        p.price > 0 ? '$' + p.price.toFixed(2) + ' / ' + p.unit : 'Price pending';
      return [p.model, price].filter(Boolean).join(' · ');
    });
    return '<button type="button" data-panel-option="' + esc(option.id) + '" aria-pressed="' + (root === option && !!part.selected) + '"><span><b>' + esc(option.name) + '</b>' + prices.map(s => '<small>' + esc(s) + '</small>').join('') + '</span></button>';
  }).join('');
  return '<section class="model-panel-options"><h3>PANEL OPTIONS</h3><label>Apply to <select data-panel-scope>' + (part.roomId ? '<option value="room">' + esc(part.name) + '</option>' : '') + '<option value="selected">All selected panel rooms</option></select></label><div class="tp-picker-options">' + cards + '</div></section>';
}
