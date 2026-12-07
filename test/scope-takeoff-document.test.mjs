import test from 'node:test';
import assert from 'node:assert/strict';
import { scopeTakeoffDocument, missingProductNotice } from '../js/scope-takeoff-document.js';

const products = [{ id: 'cap', name: 'Pine cap' }];
const job = {
  root: { name: 'Study trim' },
  rooms: [{ name: 'Study', project: { scopeTakeoff: { lines: [
    { mark: 'C1', name: 'Cap', quantity: 2, lengthIn: 20, productId: 'cap', stockMark: 'B1' }
  ] } } }],
  supplyOrder: { rows: [{ product: 'Cap board', packages: 1, package: 'one board', price: 10, ext: 10,
    priceSourceUrl: 'https://example.com/cap', priceCheckedAt: '2025-10-02' }] }
};

test('prints the measured cut and references the same whole-board order as the estimate', () => {
  const { html } = scopeTakeoffDocument(job, products);
  for (const text of ['C1', 'Pine cap', 'B1', '1&#39;-8&quot;', 'one board', '$10.00', '2025-10-02', 'https://example.com/cap']) assert.ok(html.includes(text), text);
  assert.equal(scopeTakeoffDocument({ ...job, rooms: [] }, products), null);
});

test('only flags explicit missing mandatory products in the selection', () => {
  assert.equal(missingProductNotice([job], products), '');
  const incomplete = { root: { name: 'Study option', unpricedRequiredProducts: ['cap'] } };
  assert.match(missingProductNotice([job, incomplete], products), /Study option · Pine cap/);
});
