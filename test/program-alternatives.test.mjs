import assert from 'node:assert/strict';
import test from 'node:test';
import { setProgramGroup } from '../js/program-tags.js';

function project(id, group, selected, propertyId = 'house') {
  const root = { id, propertyId, selected, ...group };
  return [root, ...['entry', 'hall'].map(roomId => ({
    id: id + '-' + roomId, propertyId, parentId: id, roomId, selected,
  }))];
}

const checked = projects => projects.filter(p => p.selected).map(p => p.id);

test('checking a complete alternative switches its room and project records together', () => {
  const projects = [
    ...project('panel-a', { panelOptionGroup: 'panel' }, true),
    ...project('panel-b', { panelOptionGroup: 'panel' }, false),
    ...project('rail', { alternativeGroup: 'rail' }, true),
    ...project('other-house', { panelOptionGroup: 'panel' }, true, 'other'),
  ];
  setProgramGroup(projects, 'panel-b', true);
  assert.deepEqual(checked(projects), ['panel-b', 'panel-b-entry', 'panel-b-hall',
    'rail', 'rail-entry', 'rail-hall', 'other-house', 'other-house-entry', 'other-house-hall']);
  setProgramGroup(projects, 'panel-b', false);
  assert.deepEqual(checked(projects), ['rail', 'rail-entry', 'rail-hall', 'other-house', 'other-house-entry', 'other-house-hall']);
});

test('room switches and removals affect matching rooms and their project-wide work', () => {
  const projects = [
    ...project('rail-a', { alternativeGroup: 'rail' }, true),
    ...project('rail-b', { alternativeGroup: 'rail' }, false),
    { id: 'kitchen', propertyId: 'house', selected: false },
  ];
  setProgramGroup(projects, 'rail-b-entry', true);
  assert.deepEqual(checked(projects), ['rail-a', 'rail-a-hall', 'rail-b', 'rail-b-entry']);
  setProgramGroup(projects, 'rail-b-entry', false);
  assert.deepEqual(checked(projects), ['rail-a', 'rail-a-hall']);
  setProgramGroup(projects, 'rail-b-hall', true);
  assert.deepEqual(checked(projects), ['rail-b', 'rail-b-hall']);
});
