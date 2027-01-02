// A named selection spans kinds and projects. Never reassign its members to a
// subproject or change the visibility, phase or demolition scope of any piece.
const kinds = new Set(['wall', 'opening', 'room', 'ceiling', 'trim', 'fixture', 'scan', 'face']);
const valid = value => typeof value === 'string' && value.trim().length > 0;

export function groupMember(sel, label, scan) {
  if (!kinds.has(sel?.kind) || !valid(sel.id)) return null;
  const kind = sel.kind === 'room' && sel.tagKey === 'ceiling:' + sel.id ? 'ceiling' : sel.kind;
  const member = { kind, recordId: sel.id, label: valid(label) ? label.trim() : kind };
  if (kind === 'trim' && valid(sel.board)) member.board = sel.board;
  if (kind === 'wall' && [1, -1].includes(sel.baseSide)) member.baseSide = sel.baseSide;
  if (kind === 'scan' && valid(sel.objectKey)) {
    member.objectKey = sel.objectKey;
    member.asset = scanVersion(scan);
  }
  return member;
}

// Reconverted imports can reuse a node path for a different object.
export function scanVersion(scan) {
  return JSON.stringify([scan?.originalFileId, scan?.bytes, scan?.convertedAgainAt, scan?.assetRevision]);
}
export function memberKey(m) {
  return JSON.stringify([m.kind, m.recordId, m.board, m.baseSide, m.objectKey, m.asset]);
}
export function uniqueMembers(members) {
  return [...new Map(members.map(m => [memberKey(m), m])).values()];
}
export function toggleMember(members, member) {
  const key = memberKey(member);
  const rest = members.filter(m => memberKey(m) !== key);
  return rest.length === members.length ? [...members, member] : rest;
}
export function groupLabel(group) {
  return group.name + (group.demolition ? ' · Demolition' : '');
}
function validMember(m) {
  return kinds.has(m?.kind) && valid(m.recordId) && valid(m.label) &&
    (m.objectKey === undefined || (valid(m.objectKey) && valid(m.asset))) &&
    (m.board === undefined || valid(m.board)) && (m.baseSide === undefined || [1, -1].includes(m.baseSide));
}

// Individual instructions use the same exact pick as a group member, but have
// an independent lifecycle. A stable id lets shared saves merge different picks.
export function normalizeComponentInstructions(entries) {
  const out = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!validMember(entry?.member)) continue;
    const { member } = entry;
    const id = memberKey(member);
    const action = ['demolish', 'replace'].includes(entry.action) ? entry.action : '';
    const text = valid(entry.text) ? entry.text : '';
    if (action || text) out.set(id, { id, member, action, text });
  }
  return [...out.values()];
}

export function normalizeComponentGroups(groups) {
  const out = [], ids = new Set();
  for (const g of Array.isArray(groups) ? groups : []) {
    if (!valid(g?.id) || ids.has(g.id) || !valid(g.name) || !Array.isArray(g.members)) continue;
    // Preserve missing members. They may be hidden, unloaded or restored by undo.
    const members = uniqueMembers(g.members.filter(validMember));
    if (members.length < 2) continue;
    ids.add(g.id);
    out.push({ id: g.id, name: g.name.trim(), demolition: g.demolition === true, members });
  }
  return out;
}

// Compare with the group that was opened, even when a shared save replaced
// the property in memory. Unrelated groups may change during the edit.
export function groupChange(groups, original, next) {
  if (original && JSON.stringify(groups.find(g => g.id === original.id)) !== JSON.stringify(original))
    return { error: 'This group changed elsewhere. Close and reopen it before editing.' };
  if (!next) return { groups: groups.filter(g => g.id !== original.id) };
  const group = normalizeComponentGroups([next])[0];
  if (!group) return { error: 'Enter a name and select at least two different components.' };
  if (groups.some(g => g.id !== original?.id && g.name.toLowerCase() === group.name.toLowerCase()))
    return { error: 'Choose another name. This property already has a group with that name.' };
  return { groups: original ? groups.map(g => g.id === original.id ? group : g) : [...groups, group], group };
}
