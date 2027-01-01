import test from 'node:test';
import assert from 'node:assert/strict';
import { nominalStock, productFacts, setFixtureProposal } from '../js/field-inspector.js';
import { ws, emptyWorkspace, propertyTemplate, useDiskPersistence, tidiedCopy } from '../js/store.js';
import { restoreGeometryEdit } from '../js/edit-history.js';

const products = [{ id: 'p1', brand: 'Example', model: 'One' }, { id: 'p2', brand: 'Demo', model: 'Two' }];
test('show a product reference, evidence and a proposed match independently', () => {
  const record = { product: { productId: 'p1', identityStatus: 'observed' }, proposedProduct: { productId: 'p2' } };
  assert.equal(productFacts(record, products)[0].status, 'Unverified');
  record.product.evidence = { identity: { source: 'Photo of plate' } };
  const [a, b] = productFacts(record, products);
  assert.equal(a.label, 'Example One');
  assert.equal(a.status, 'Observed');
  assert.equal(a.source, 'Photo of plate');
  assert.equal(b.status, 'Proposed match');
  assert.equal(b.label, 'Demo Two');
  assert.deepEqual(productFacts({ name: 'Stool', evidence: { geometry: { source: 'scan' } } }, products), []);
  assert.equal(productFacts({ brand: 'Example', status: 'likely' }, products)[0].status, 'Likely match');
  assert.deepEqual(productFacts({ product: { productId: 'p1', unlinked: true } }, products), []);
});
test('nominal stock requires both section dimensions and accepts either orientation', () => {
  const inch = .0254;
  assert.equal(nominalStock(.75 * inch, 1.5 * inch), '1×2');
  assert.equal(nominalStock(3.5 * inch, 1.5 * inch), '2×4');
  assert.equal(nominalStock(.5 * inch, 3.5 * inch), '');
  assert.equal(nominalStock(2 * inch, 4 * inch), '');
  assert.equal(nominalStock(1.5 * inch, undefined), '');
});
test('only proposed fixtures can change product, preserving shape, evidence and undo', () => {
  useDiskPersistence({ changed() {} });
  const data = ws.data = emptyWorkspace(), p = propertyTemplate('Sample');
  data.properties.push(p);
  data.settings.activePropertyId = p.id;
  data.products = structuredClone(products);
  const f = { id: 'basin', kind: 'bath', subtype: 'vanity', level: p.levels[0].id, x: 0, y: 0, w: 2, d: 1, h: 1,
    product: { productId: 'p1' } };
  p.fixtures.push(f);
  assert.equal(setFixtureProposal(p, f, 'p2', products), false);
  p.phaseOf = { 'fixture:basin': 'p' };
  assert.equal(setFixtureProposal(p, f, 'missing', products), false);
  assert.equal(setFixtureProposal(p, f, 'p2', products), true);
  const saved = tidiedCopy(data).properties[0].fixtures[0];
  assert.equal(saved.proposedProduct.productId, 'p2');
  assert.equal(saved.product.productId, 'p1');
  assert.equal(saved.w, 2);
  assert.equal(setFixtureProposal(p, f, 'p2', products), false);
  assert.equal(restoreGeometryEdit(p, 'undo'), true);
  assert.equal(p.fixtures[0].proposedProduct, undefined);
});
