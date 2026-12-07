// A property can link a model tag to a top-level project with programTags { tagId: projectId }.
// The project records are the only selection store. The model reads a projection of them.
const projections = new WeakMap();

export function programGroup(projects, id) {
  return projects.filter(p => p.id === id || p.parentId === id);
}

export const alternativeGroup = project => project?.alternativeGroup || project?.panelOptionGroup || '';

export function setProgramGroup(projects, id, selected) {
  const project = projects.find(p => p.id === id);
  if (!project) return;
  const root = project.parentId ? projects.find(p => p.id === project.parentId) : project;
  const group = alternativeGroup(root);
  for (const part of programGroup(projects, id)) part.selected = selected;
  if (!group) return;

  const alternatives = projects.filter(p => !p.parentId && p.propertyId === root.propertyId && alternativeGroup(p) === group);
  if (project === root) {
    if (selected) for (const other of alternatives.filter(p => p !== root)) {
      for (const part of programGroup(projects, other.id)) part.selected = false;
    }
    return;
  }
  // Switching a room moves only its counterpart in each alternative. Each
  // package's project-wide work applies while it still has any checked room.
  for (const option of alternatives) {
    const rooms = projects.filter(p => p.parentId === option.id);
    if (option !== root) {
      const matches = rooms.filter(room => project.roomId && room.roomId === project.roomId);
      if (!selected || !matches.length) continue;
      for (const match of matches) match.selected = false;
    }
    option.selected = rooms.some(room => room.selected);
  }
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
