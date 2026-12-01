// A comparison identifies what would change by model IDs. Room and project membership
// are resolved again against the open drawing each time the client sheet is priced.
import { trimProduct, TRIM_STYLES } from './trims.js';
import { topProjectId } from './project-pieces.js';
import { designFor } from './job.js';

const rails = new Set(['chair-rail', 'wainscot-cap']);
export const comparable = (a, b) => a && b && (a.style === b.style || (rails.has(a.style) && rails.has(b.style)));
export const isRun = t => ['run', 'crown'].includes(TRIM_STYLES[t?.style]?.kind);

let picked = null, catalogFilter = null;
export function rememberComparisonPick(propertyId, sectionId, boardKey) {
  picked = sectionId ? { propertyId, sectionId, boardKey } : null;
}
export function comparisonPick(prop) {
  if (!prop || !picked || picked.propertyId !== prop.id) return null;
  const section = prop.trims?.find(t => t.id === picked.sectionId);
  return isRun(section) ? { section, boardKey: picked.boardKey } : null;
}
export function filterCatalogFor(product) {
  catalogFilter = product;
  window.dispatchEvent(new Event('tiksi:filter-trim-catalog'));
}
export function takeCatalogFilter() {
  const product = catalogFilter;
  catalogFilter = null;
  return product;
}

function roomOf(t, projects, design) {
  return projects.find(p => p.id === t.projectId)?.roomId || design.info(t)?.roomId;
}

export function comparisonScopes(prop, projects, t, boardKey) {
  const sourceId = trimProduct(t).id, projectId = topProjectId(projects, t.projectId);
  const design = designFor(prop);
  const roomId = roomOf(t, projects, design);
  const parts = design.layout(t).parts.filter(p => p.kind === 'run');
  const part = parts.find(p => p.key === boardKey) || (parts.length === 1 && parts[0]);
  const scopes = [
    { kind: 'board', sourceId, sectionId: t.id, boardKey: part?.key, enabled: !!part },
    { kind: 'room', sourceId, projectId, roomId, enabled: !!roomId },
    { kind: 'project', sourceId, projectId, enabled: !!projectId },
  ];
  return { scopes, parts };
}

export function scopeKey(scope) {
  return JSON.stringify([scope.sourceId, scope.kind, scope.projectId || '', scope.roomId || '', scope.sectionId || '', scope.boardKey || '']);
}

export function scopeLabel(scope, prop, projects) {
  if (scope.kind === 'board') {
    const t = prop.trims.find(x => x.id === scope.sectionId);
    const parts = t ? designFor(prop).layout(t).parts.filter(p => p.kind === 'run') : [];
    const number = parts.findIndex(p => p.key === scope.boardKey) + 1;
    return 'Just this board · ' + (t?.name || 'Trim section') + (parts.length > 1 && number ? ' · Board ' + number : '');
  }
  if (scope.kind === 'room') return 'Just this room · ' + (prop.rooms?.find(r => r.id === scope.roomId)?.name || 'Room unavailable');
  return 'Entire project · ' + (projects.find(p => p.id === scope.projectId)?.name || 'Project unavailable');
}

export function scopedSections(prop, projects, scope) {
  const design = designFor(prop);
  return (prop.trims || []).filter(t => {
    if (trimProduct(t)?.id !== scope.sourceId) return false;
    if (scope.kind === 'board') return t.id === scope.sectionId && design.layout(t).parts.some(p => p.kind === 'run' && p.key === scope.boardKey);
    if (topProjectId(projects, t.projectId) !== scope.projectId) return false;
    return scope.kind === 'project' || (scope.kind === 'room' && roomOf(t, projects, design) === scope.roomId);
  });
}

export function addScopedOption(prop, scope, productId) {
  const key = scopeKey(scope), prior = prop.scopedTrimComparisons?.[key];
  const ids = prior?.ids || [scope.sourceId];
  if (ids.includes(productId) && prior) return { key, message: 'Already in this comparison.' };
  if (ids.length >= 4) return { key, message: 'Four options selected. Remove one in the comparison to add another.' };
  const { enabled, ...target } = scope;
  const next = ids.includes(productId) ? [...ids] : [...ids, productId];
  prop.scopedTrimComparisons = { ...prop.scopedTrimComparisons, [key]: { ...prior, scope: target, ids: next } };
  return { key, changed: true, message: 'Added as Option ' + 'ABCD'[next.indexOf(productId)] + '.' };
}
