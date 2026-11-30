// ESTIMATE and SCHEDULE edit the same persisted project selection.
import { escapeHtml as esc, propertyProjects, touch } from './store.js';
import { programGroup, setProgramGroup } from './program-tags.js';

const key = 'data-sel';

export function selectionBox(project) {
  return `<input type="checkbox" class="program-check" ${key}="${esc(project.id)}" aria-label="In the program: ${esc(project.name || 'Project')}" title="Include in the program">`;
}

export function bindSelection(root, redraw) {
  const projects = propertyProjects();
  for (const box of root.querySelectorAll(`[${key}]`)) {
    const group = programGroup(projects, box.dataset.sel);
    const on = group.filter(p => p.selected).length;
    box.checked = !!on && on === group.length;
    box.indeterminate = on > 0 && on < group.length;
    box.onchange = () => {
      setProgramGroup(projects, box.dataset.sel, box.checked);
      touch();
      redraw();
      const boxes = root.querySelectorAll(`[${key}="${CSS.escape(box.dataset.sel)}"]`);
      const replacement = [...boxes].find(b => b.closest('nav') === null) || boxes[0];
      if (replacement && document.activeElement === document.body) replacement.focus({ preventScroll: true });
    };
  }
}
