// A property can link a model tag to a top-level project with programTags { tagId: projectId }.
// The project records are the only selection store. The model reads a projection of them.
const projections = new WeakMap();

export function programGroup(projects, id) {
  return projects.filter(p => p.id === id || p.parentId === id);
}

export function setProgramGroup(projects, id, selected) {
  for (const project of programGroup(projects, id)) project.selected = selected;
}

export function programForTag(prop, id) {
  return projections.get(prop)?.tags.get(id);
}

export function programTagSelection(prop) {
  return projections.get(prop)?.key || '';
}

export function syncProgramTags(data) {
  for (const prop of data.properties) {
    if (!prop.programTags) { projections.delete(prop); continue; }
    const projects = data.projects.filter(p => p.propertyId === prop.id);
    const roots = new Set(projects.filter(p => !p.parentId).map(p => p.id));
    const tags = new Map();
    const signature = [];
    for (const tag of prop.tags || []) {
      const id = Object.hasOwn(prop.programTags, tag.id) ? prop.programTags[tag.id] : null;
      if (!roots.has(id)) continue;
      const group = programGroup(projects, id);
      const rooms = new Map(group.filter(p => p.id !== id).map(p => [p.id, !!p.selected]));
      tags.set(tag.id, { id, rooms, shown: group.some(p => p.selected), checked: group.every(p => p.selected) });
      signature.push([tag.id, id, group.map(p => [p.id, !!p.selected])]);
    }
    projections.set(prop, { tags, key: signature.length ? JSON.stringify(signature) : '' });
  }
}

// A saved camera must leave the source of project-linked parts available across views.
// The model's own visibility control is still available independently of its tags.
export function programTagModels(prop) {
  const tags = projections.get(prop)?.tags;
  const ids = new Set();
  if (!tags?.size) return ids;
  for (const [key, id] of Object.entries(prop.tagOf || {})) {
    if (tags.has(id) && key.startsWith('node:')) ids.add(key.slice(5, key.indexOf('#')));
  }
  return ids;
}
