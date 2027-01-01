import test from 'node:test';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import { groupMember, uniqueMembers, toggleMember, groupChange, normalizeComponentGroups } from '../js/component-groups.js';
import { ws, propertyTemplate, emptyWorkspace, tidiedCopy, exportProjectBlob, readBundle, useDiskPersistence, useMemoryFiles } from '../js/store.js';
import { GeometryHistory } from '../js/geometry-history.js';
import { mergeShared } from '../js/workspace-merge.js';

const wall = groupMember({ kind: 'wall', id: 'w' }, 'Wall');
const base = groupMember({ kind: 'wall', id: 'w', baseSide: 1 }, 'Baseboard');
const group = { id: 'g', name: 'Partition', demolition: true, members: [wall, base] };

test('selection distinguishes boards, wall sides, imported nodes, floors and ceilings', () => {
  const list = [
    wall, base, groupMember({ kind: 'wall', id: 'w', baseSide: -1 }, 'Other side'),
    ...['a','b'].map(board => groupMember({ kind: 'trim', id: 't', board }, 'Rail')),
    ...['a','b'].map(objectKey => groupMember({ kind: 'scan', id: 's', objectKey }, 'Post', { bytes: 100 })),
    groupMember({ kind: 'room', id: 'r' }, 'Floor'),
    groupMember({ kind: 'room', id: 'r', tagKey: 'ceiling:r' }, 'Ceiling'),
  ];
  assert.deepEqual(uniqueMembers([...list, ...list]), list);
  assert.deepEqual(toggleMember(list, { ...wall, label: 'New name' }), list.slice(1));
  assert.deepEqual(toggleMember([], wall), [wall]);
  assert.equal(groupMember({ kind: 'pin', id: 'photo' }), null);
});
test('a named group requires two distinct members and a unique nonblank name', () => {
  for (const bad of [{ name: '  ' }, { members: [wall] }, { members: [base, base] }])
    assert.ok(groupChange([], null, { ...group, ...bad }).error);
  assert.ok(groupChange([group], null, { ...group, id: 'other', name: ' partition ' }).error);
  assert.deepEqual(normalizeComponentGroups([null, {}, group, group]), [group]);
  const other = { ...group, id: 'other', name: 'Other' };
  assert.ok(groupChange([group], { ...group, name: 'Stale' }, null).error);
  assert.deepEqual(groupChange([group, other], group, null).groups, [other]);
  const renamed = groupChange([group], group, { ...group, name: '  Updated ' });
  assert.equal(renamed.group.name, 'Updated');
  assert.equal(renamed.group.id, group.id);
});
test('saved groups survive workspace and bundle round trips without changing their pieces or projects', async () => {
  useDiskPersistence({ changed() {} });
  useMemoryFiles();
  const data = ws.data = emptyWorkspace(), p = propertyTemplate('House');
  data.properties.push(p);
  data.settings.activePropertyId = p.id;
  p.walls.push({ id: 'w', level: p.levels[0].id, ax: 0, ay: 0, bx: 3, by: 0, thickness: .12, baseboardPos: { height: .1 } });
  const before = structuredClone(p.walls);
  const history = new GeometryHistory();
  history.begin(p, 'group components');
  p.componentGroups = groupChange([], null, group).groups;
  history.commit(p);
  assert.deepEqual(tidiedCopy(data).properties[0].componentGroups, [group]);
  const hook = registerHooks({ resolve(spec, ctx, next) {
    if (spec === 'three/addons/libs/fflate.module.js') return { url: new URL('../vendor/addons/libs/fflate.module.js', import.meta.url).href, shortCircuit: true };
    return next(spec, ctx);
  } });
  try {
    const { blob } = await exportProjectBlob(p.id);
    const bundle = await readBundle(blob);
    assert.deepEqual(bundle.data.properties[0].componentGroups, [group]);
  } finally { hook.deregister(); }
  assert.ok(history.restore(p, 'undo'));
  assert.deepEqual(p.componentGroups, []);
  assert.ok(history.restore(p, 'redo'));
  assert.deepEqual(p.componentGroups, [group]);
  assert.deepEqual(p.walls, before);
  assert.deepEqual(data.projects, []);
});
test('different groups added on two devices merge independently', () => {
  const other = { ...group, id: 'g2', name: 'Other wall' };
  const result = mergeShared({ componentGroups: [] }, { componentGroups: [group] }, { componentGroups: [other] });
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.value.componentGroups.length, 2);
});
