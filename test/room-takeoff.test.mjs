import assert from 'node:assert/strict';
import test from 'node:test';
import { roomTakeoff, roomSchedule, stockLabel } from '../js/room-takeoff.js';

const trim = {alloc: {a: {room: 'East', pid: 'rail', qty: 3, lenIn: 96, how: 'board'}}};
const room = {key: 'east', trim: [{name: 'East'}], trimLf: 10, pieces: 2, project: {}};

test('native room counts purchased stock including spares and keeps dollars separate', () => {
  const takeoff = roomTakeoff(room, trim);
  assert.equal(takeoff.trimLf, 10);
  assert.equal(takeoff.pieces, 2);
  assert.equal(stockLabel(takeoff.stock), '3 boards');
});

test('recorded room includes native cuts once, with panel area and pooled stock shares', () => {
  const measured = {includesNativeTrim: true, lines: [
    {kind: 'trim', lengthIn: 62, installedLengthIn: 60, quantity: 2}, {kind: 'panel', lengthIn: 36, quantity: 3},
    {kind: 'backing', lengthIn: 100, quantity: 1}], areaSf: 8,
    stock: [{kind: 'pack', quantity: 0.4}, {kind: 'board', quantity: 2}]};
  const takeoff = roomTakeoff({...room, project: {scopeTakeoff: measured}}, trim);
  assert.equal(takeoff.trimLf, 10);
  assert.equal(takeoff.pieces, 6);
  assert.equal(takeoff.areaSf, 8);
  assert.equal(stockLabel([...takeoff.stock, {kind: 'pack', quantity: 0.6}]), '1 pack + 2 boards');
});

test('an ordinary scope with no saved cut list is distinct from zero counted pieces', () => {
  assert.equal(roomTakeoff({project: {}, trim: []}, null).recorded, false);
  assert.equal(roomTakeoff({project: {scopeTakeoff: {lines: [], stock: []}}, trim: []}, null).recorded, true);
});

test('a room span uses scheduled work and elapsed gaps without adding overlapping tasks', () => {
  const first = {id:'a',room}, next = {id:'b',room};
  const schedule = {rows:[first,next,{id:'job'}],sched:{a:{es:1,ef:1.5},b:{es:1.25,ef:3},job:{es:0,ef:5}}};
  assert.equal(roomSchedule(schedule, 'east').days, 2);
  assert.equal(roomSchedule(schedule, 'other').days, 5);
});
