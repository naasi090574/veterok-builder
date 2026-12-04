import test from 'node:test';
import assert from 'node:assert/strict';
import { alphaProfile, collectionDefaults, searchCollection } from '../js/collection-search.js';

function image(width = 64, height = 48, background = 0) {
  const data = new Uint8ClampedArray(width * height * 4);
  function paint(x0, y0, w, h, opacity) {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) data[(y * width + x) * 4 + 3] = opacity;
    }
  }
  paint(0, 0, width, height, background);
  return { data, width, height, paint };
}

function search(input, settings = {}) {
  const profile = alphaProfile(input);
  return searchCollection(input, profile, { ...collectionDefaults, ...settings });
}

test('weak bridges and isolated specks do not merge silhouettes or become objects', () => {
  const input = image();
  input.paint(5, 6, 12, 12, 180);
  input.paint(31, 6, 12, 12, 220);
  input.paint(17, 12, 14, 1, 4);
  input.paint(52, 22, 1, 1, 230);
  input.paint(9, 18, 1, 24, 16);
  const { labels, boxes } = search(input);
  assert.equal(boxes.length, 2);
  assert.equal(labels[41 * input.width + 9], labels[10 * input.width + 9]);
  assert.equal(labels[22 * input.width + 52], 0);
  assert.equal(labels[12 * input.width + 24], 0);
});

test('spacing separates a thin opaque bridge without removing narrow objects', () => {
  const input = image();
  input.paint(7, 9, 11, 12, 255);
  input.paint(25, 9, 11, 12, 255);
  input.paint(18, 14, 7, 1, 255);
  input.paint(48, 5, 1, 31, 140);
  assert.equal(search(input, { separation: 0 }).boxes.length, 2);
  assert.equal(search(input).boxes.length, 3);
});

test('distinct contours may have overlapping bounding boxes', () => {
  const input = image();
  for (let i = 0; i < 22; i++) {
    input.paint(5 + i, 26 - i, 3, 3, 200);
    input.paint(12 + i, 36 - i, 3, 3, 210);
  }
  const { labels, boxes } = search(input);
  assert.equal(boxes.length, 2);
  assert.ok(boxes[0].x + boxes[0].w > boxes[1].x);
  assert.ok(boxes[0].y + boxes[0].h > boxes[1].y);
  assert.notEqual(labels[20 * input.width + 11], labels[30 * input.width + 18]);
});

test('an opaque background is reported, and a single region is flagged for review', () => {
  const opaque = image(64, 48, 255);
  assert.equal(alphaProfile(opaque).min, 255);
  assert.deepEqual(search(opaque), { boxes: [], reason: 'threshold' });
  const input = image();
  input.paint(4, 4, 45, 28, 180);
  assert.equal(search(input).reason, 'single');
});

test('alpha diagnostics include exact transparent and partially transparent proportions', () => {
  const input = image(2, 2);
  input.paint(0, 0, 1, 1, 255);
  input.paint(1, 0, 1, 1, 90);
  const { min, max, transparent, partial, borderTotal } = alphaProfile(input);
  assert.deepEqual({ min, max, transparent, partial, borderTotal },
    { min: 0, max: 255, transparent: 0.5, partial: 0.25, borderTotal: 4 });
});
