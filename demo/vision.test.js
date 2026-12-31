import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDetections, sampleDepth } from './vision.js';

function object(xmin, ymin, xmax, ymax, score = 0.9, label = 'chair') {
  return { label, score, box: { xmin, ymin, xmax, ymax } };
}

test('clips normalized boxes and returns top-left, width, height with no invented distance', () => {
  assert.deepEqual(formatDetections([object(-0.1, 0.25, 0.5, 1.3)]), [
    { label: 'chair', score: 0.9, box: [0, 0.25, 0.5, 0.75], depth: null },
  ]);
});

test('ignores invalid boxes, unknown classes, and invalid confidence', () => {
  assert.deepEqual(formatDetections([
    object(0.5, 0.5, 0.5, 1),
    object(0, 1, 0.8, 0.3),
    object(-1, 0, -0.3, 1),
    object(0, 0, NaN, 1),
    object(0, 0, 1, 1, Infinity),
    object(0, 0, 1, 1, 0.8, 'N/A'),
  ]), []);
});

test('retains highest score for duplicate predictions without merging distinct objects', () => {
  const result = formatDetections([
    object(0, 0, 0.4, 1, 0.7),
    object(0.01, 0, 0.4, 1, 0.9),
    object(0.01, 0, 0.4, 1, 0.8, 'person'),
    object(0.6, 0, 1, 1, 0.6),
  ]);
  assert.deepEqual(result.map(o => o.score), [0.9, 0.8, 0.6]);
});

test('preserves near/far ordering while resisting an outlier at the center', () => {
  const data = new Uint8ClampedArray(20 * 10);
  for (let row = 0; row < 10; row++) data.fill(255, row * 20 + 10, row * 20 + 20);
  data[5 * 20 + 5] = 255;
  const map = { width: 20, height: 10, data };
  const result = formatDetections([object(0, 0, 0.5, 1), object(0.5, 0, 1, 1)], map);
  assert.deepEqual(result.map(o => o.depth), [0, 1]);
  assert.equal(sampleDepth(map, 0, 0), 0);
  assert.equal(sampleDepth(map, 1, 1), 1);
  assert.equal(sampleDepth(map, -0.1, 0.1), null);
  assert.equal(sampleDepth(map, 0, NaN), null);
});

test('missing, uniform or malformed depth images do not produce estimates', () => {
  for (const map of [null, { width: 2, height: 2, data: new Uint8Array(4).fill(127) },
    { width: 3, height: 3, data: Uint8Array.of(0, 1, 2) }]) {
    assert.equal(sampleDepth(map, 0.5, 0.5), null);
    assert.equal(formatDetections([object(0, 0, 1, 1)], map)[0].depth, null);
  }
});
