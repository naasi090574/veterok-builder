import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCopies, motionDefaults, resolveArea } from '../js/dynamics.js';
import { advanceMotion, createMotion, visualExtents } from '../js/motion.js';

const item = { id: 'moving', type: 'dynamic', asset: 'a', size: 15, x: 25, y: 50, rotation: 90 };
const geometry = { width: 500, height: 300, pieceWidth: 70, pieceHeight: 20 };

test('copies alternate chosen assets with independent ids and preserve their sources', () => {
  const sources = [item, { ...item, id: 'second', asset: 'b' }, { ...item, id: 'ignored', asset: 'c' }];
  let id = 0;
  const game = { elements: sources, motionDefaults: { ...motionDefaults, direction: 'up', area: 'left' } };
  const options = { sources: ['moving', 'second'], distribution: 'even', size: 10, spread: 25, randomAngle: true };
  const copies = makeCopies(game, options, 5, () => 0.75, () => `copy-${++id}`);
  assert.deepEqual(copies.map(copy => copy.asset), ['a', 'b', 'a', 'b', 'a']);
  assert.ok(copies.every(copy => copy.x < 50 && copy.size === 11 && copy.rotation === 269 && copy.kinetics.direction === 'up'));
  assert.equal(new Set(copies.map(copy => copy.id)).size, 5);
  assert.equal(game.elements[0].rotation, 90);
});

test('motion respects rotated visual extents and the configured common area', () => {
  assert.ok(Math.abs(visualExtents(70, 20, 90).x - 10) < 1e-8);
  assert.deepEqual(resolveArea({ area: 'shared' }, { area: 'right' }), { x: 50, y: 0, w: 50, h: 100 });
  const state = createMotion({ ...item, kinetics: { direction: 'right', boundary: 'stop', speed: 90, area: 'left' } });
  let frame;
  for (let i = 0; i < 80; i++) frame = advanceMotion(state, 0.05, geometry);
  assert.equal(state.stopped, true);
  assert.equal(frame.x, 240);
});

test('bounce, smooth turn, wrap and return all change the trajectory at a boundary', () => {
  for (const boundary of ['bounce', 'turn', 'wrap', 'return']) {
    const state = createMotion({ ...item, x: 80, kinetics: { direction: 'right', boundary, speed: 90 } });
    const trace = Array.from({ length: 95 }, () => advanceMotion(state, 0.05, geometry));
    assert.ok(trace.some((frame, i) => i && frame.x < trace[i - 1].x), boundary);
    assert.ok(trace.every(frame => frame.x <= (boundary === 'wrap' ? 510 : 490)), boundary);
    if (boundary === 'wrap') assert.ok(trace.every(frame => frame.clip));
  }
});

test('periodic effects are independent by default and synchronized on request', () => {
  function frames(synchronized) {
    return ['a', 'another-object'].map(id => advanceMotion(createMotion({
      ...item, id, kinetics: { ...motionDefaults, synchronized, pulse: true, sway: true }
    }), 0.15, geometry));
  }
  assert.notEqual(frames(false)[0].scale, frames(false)[1].scale);
  assert.equal(frames(true)[0].scale, frames(true)[1].scale);
});

test('rotating downward wrap does not jump back when its radius shrinks', () => {
  const state = createMotion({ ...item, rotation: 0, kinetics: {
    direction: 'down', boundary: 'wrap', speed: 20, spread: 0, spin: true, spinSpeed: 360
  } });
  // Entered from the top while vertically extended, then the box got shorter.
  state.y = -35;
  state.elapsed = 0.95;
  const frame = advanceMotion(state, 0.05, geometry);
  assert.ok(frame.y < 0);
});
