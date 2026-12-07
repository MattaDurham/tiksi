import test from 'node:test';
import assert from 'node:assert/strict';
import { shoppingDocument, shoppingRows } from '../js/shopping-document.js';

test('combines purchases by SKU, price and package and retains cut-list links per project', () => {
  const row = { id: 'stock', url: 'https://example.com/stock', product: 'Stock', package: 'one board', price: 7, packages: 2, ext: 14 };
  const make = id => ({ root: { id, name: id }, rooms: [{ project: { scopeTakeoff: { stock: [{ supplyId: 'stock' }] } } }], supplyOrder: { rows: [row] } });
  const rows = shoppingRows([make('rail'), make('backing')], () => null);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].buy, 4);
  assert.equal(rows[0].extension, 28);
  const { html } = shoppingDocument(rows);
  assert.match(html, /project=rail&amp;supply=stock/);
  assert.match(html, /project=backing&amp;supply=stock/);
  assert.match(html, /\$28\.00/);
});
