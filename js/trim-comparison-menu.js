// Catalog cards, registered trim stock and the model's moulding choices use the same menu.
import { activeProperty, escapeHtml as esc, propertyProjects, touch } from './store.js';
import { closeProductsFloat } from './products-float.js';
import { trimProduct } from './trims.js';
import { addScopedOption, comparable, comparisonPick, comparisonScopes, isRun, scopeLabel } from './trim-comparison-scope.js';

export function bindComparisonMenu(card, product) {
  if (!isRun(product) || !(product.price > 0)) return;
  card.oncontextmenu = event => {
    event.preventDefault(); event.stopPropagation();
    comparisonMenu(card, product, event);
  };
  card.addEventListener('keydown', event => {
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault(); event.stopPropagation();
      comparisonMenu(card, product);
    }
  });
}

export function comparisonMenu(anchor, product, event, chooseScope = false) {
  document.querySelector('.tc-compare-menu')?.remove();
  const menu = document.createElement('div');
  menu.popover = 'auto';
  menu.className = 'tc-compare-menu';
  menu.setAttribute('aria-label', 'Price comparison');
  const bounds = anchor.getBoundingClientRect();
  const x = event?.clientX ?? bounds.left, y = event?.clientY ?? bounds.bottom;
  document.body.append(menu);
  function position() {
    menu.style.left = Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 6)) + 'px';
    menu.style.top = Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 6)) + 'px';
  }
  function focusFirst() { position(); menu.querySelector('select, button:not(:disabled), a')?.focus(); }
  menu.addEventListener('toggle', e => { if (e.newState === 'closed') menu.remove(); });
  menu.innerHTML = '<button type="button" class="btn" data-add-comparison>Add to comparison…</button>';
  menu.showPopover();
  function choose() {
    const prop = activeProperty(), projects = propertyProjects();
    const pick = comparisonPick(prop);
    const candidates = (prop?.trims || []).filter(t => isRun(t) && comparable(trimProduct(t), product));
    const selected = pick ? candidates.find(t => t.id === pick.section.id) : candidates[0];
    if (!selected) {
      menu.textContent = pick ? 'Choose a product that matches the selected trim.' : 'Select a matching trim component in Model first.';
      position(); return;
    }
    menu.innerHTML = '<strong>Add to comparison</strong><span>' + esc(product.short) + '</span>';
    let target = selected, boardKey = pick?.boardKey;
    if (!pick) {
      menu.insertAdjacentHTML('beforeend', '<label>Model component<select data-component>' + candidates.map(t => '<option value="' + esc(t.id) + '">' + esc(t.name || trimProduct(t).short) + '</option>').join('') + '</select></label>');
      menu.querySelector('select').onchange = e => { target = candidates.find(t => t.id === e.target.value); boardKey = ''; draw(); };
    }
    const choices = document.createElement('div'); menu.append(choices);
    function draw() {
      const {scopes, parts} = comparisonScopes(prop, projects, target, boardKey);
      choices.innerHTML = '';
      if (parts.length > 1 && !pick?.boardKey) {
        choices.innerHTML = '<label>Board<select data-board><option value="">Choose a board</option>' + parts.map((p,i) =>
          '<option value="' + esc(p.key) + '"' + (p.key === boardKey ? ' selected' : '') + '>Board ' + (i + 1) + '</option>').join('') + '</select></label>';
        choices.querySelector('select').onchange = e => { boardKey = e.target.value; draw(); };
      }
      for (const scope of scopes) {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'btn'; button.dataset.compareScope = scope.kind;
        button.disabled = !scope.enabled;
        button.textContent = {board:'Just this board', room:'Just this room', project:'Entire project'}[scope.kind];
        button.title = scopeLabel(scope,prop,projects);
        button.onclick = () => {
          if (activeProperty() !== prop || !prop.trims.includes(target)) { menu.textContent = 'The drawing changed. Select the component again.'; position(); return; }
          const result = addScopedOption(prop, scope, product.id);
          if (result.changed) touch();
          menu.innerHTML = '<strong>' + esc(result.message) + '</strong><span>' + esc(scopeLabel(scope,prop,projects)) + '</span><a class="btn primary" href="#/trim-options?comparison=' + encodeURIComponent(result.key) + '">View comparison</a><button class="btn" type="button">Keep browsing</button>';
          menu.querySelector('a').onclick = () => { menu.hidePopover(); closeProductsFloat(); };
          menu.querySelector('button').onclick = () => menu.hidePopover();
          focusFirst();
        };
        choices.append(button);
      }
      position();
    }
    draw(); focusFirst();
  }
  menu.querySelector('button').onclick = choose;
  if (chooseScope) choose(); else focusFirst();
}
