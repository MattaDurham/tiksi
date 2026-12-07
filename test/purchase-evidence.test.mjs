import test from 'node:test';
import assert from 'node:assert/strict';
import { purchaseEvidence } from '../js/supply-order.js';

test('uses the source of the exact project purchase without changing its charge', () => {
  const row = {id:'paint', price:45, packages:2, ext:90, store:'Catalog seller', package:'gallon'};
  const offer = {supplyId:'paint', price:45, supplier:'Local dealer', source:'https://example.com/gallon', date:'2025-10-01', observation:'Two gallons for pickup'};
  const sourced = purchaseEvidence(row, offer);
  assert.equal(sourced.store, 'Local dealer');
  assert.equal(sourced.url, offer.source);
  assert.equal(sourced.seen, offer.date);
  assert.equal(sourced.ext, 90);
  assert.equal(sourced.package, 'gallon');
  for (const diff of [{supplyId:'brush'}, {price:50}, {source:'file:///tmp/example'}]) assert.equal(purchaseEvidence(row, {...offer, ...diff}), row);
});
