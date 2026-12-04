import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRotation, rotationGesture } from '../js/rotation.js';

const center = { x: 120, y: 80 };
const point = degrees => ({
  x: center.x + Math.cos(degrees * Math.PI / 180) * 45,
  y: center.y + Math.sin(degrees * Math.PI / 180) * 45
});

test('drag tracks the signed shortest arc across the atan2 boundary', () => {
  const turn = rotationGesture(center, point(175));
  assert.equal(turn(point(185)), 10);
  assert.equal(turn(point(162)), -13);
});

test('drag accumulates revolutions and supports snapping each delta', () => {
  const turn = rotationGesture(center, point(0));
  for (const angle of [90, 180, 270, 360]) assert.equal(turn(point(angle)), angle);
  assert.equal(turn(point(368), 15), 375);
  assert.equal(turn(point(368)), 368);
  assert.equal(normalizeRotation(368), 8);
  assert.equal(normalizeRotation(-361), -1);
  assert.equal(normalizeRotation(-360), 0);
});

test('crossing the pivot does not introduce a sudden half-turn', () => {
  const turn = rotationGesture(center, point(0));
  assert.equal(turn(point(12)), 12);
  assert.equal(turn(center), 12);
  assert.equal(turn(point(180)), 12);
  assert.equal(turn(point(200)), 32);
});
