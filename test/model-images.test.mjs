import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atlasLimit, queueModelImages } from '../js/model-images.js';

test('a many-atlas scene shares one display budget while a single phone texture keeps its normal limit', () => {
  assert.equal(atlasLimit(2048, 18), 1024);
  assert.equal(atlasLimit(2048, 1), 2048);
  assert.equal(atlasLimit(1024, 2), 1024);
  assert.ok(atlasLimit(16384, 18) ** 2 * 18 <= 96 * 1024 * 1024);
  assert.equal(atlasLimit(0, 18), 0);
});

test('decode, shrink and release finish before another atlas starts, including repeated samplers', async () => {
  const calls = [], sources = new Map();
  const parser = { json: { images: [{}, {}] }, async loadImageSource(i) {
    calls.push('start' + i);
    await Promise.resolve();
    if (!sources.has(i)) sources.set(i, { image: { width: 4096, height: 2048, close: () => calls.push('close' + i) } });
    return sources.get(i);
  }};
  const stats = queueModelImages(parser, 2048, (image, size) => ({ ...size }));
  const [a, b, c] = await Promise.all([0, 1, 0].map(i => parser.loadImageSource(i)));
  assert.deepEqual(calls, ['start0', 'close0', 'start1', 'close1', 'start0']);
  assert.equal(stats.reduced, 2);
  assert.deepEqual(a.image, { width: 2048, height: 1024 });
  assert.equal(a.image, c.image);
  assert.equal(b.needsUpdate, true);
});

test('missing optional images do not poison the queue or shrink exchange textures', async () => {
  const big = { image: { width: 8192, height: 4096 } };
  const parser = { json: {}, loadImageSource(i) { if (!i) throw Error('missing'); return big; } };
  const stats = queueModelImages(parser, 0);
  const [one, two] = await Promise.allSettled([0, 1].map(i => parser.loadImageSource(i)));
  assert.equal(one.status, 'rejected');
  assert.equal(two.value, big);
  assert.equal(stats.error, null);
  assert.equal(stats.reduced, 0);
});

test('failed resize releases the bitmap, reports the error and stops further decodes', async () => {
  let closed = 0, loaded = 0;
  const parser = { json: {}, loadImageSource() { loaded++; return { image: { width: 4000, height: 2000, close() { closed++; } } }; } };
  const stats = queueModelImages(parser, 1024, () => { throw Error('no memory'); });
  const results = await Promise.allSettled([0, 1].map(i => parser.loadImageSource(i)));
  assert.ok(results.every(x => x.reason === stats.error));
  assert.match(stats.error.message, /no memory/);
  assert.equal(closed, 1);
  assert.equal(loaded, 1);
});
