import test from 'node:test';
import assert from 'node:assert/strict';
import { cloneComposition, groupMembers, nextGroup, transformComposition } from '../js/composition-groups.js';
import { makeBreathPlan } from '../js/breath.js';

test('five 20-piece compositions keep their geometry and fly separately', () => {
  const elements = Array.from({ length: 20 }, (_, i) => ({
    id: 'item-' + i, type: 'dynamic', asset: 'seed', breathGroup: 1, size: 7, rotation: i * 18,
    x: 50 + 10 * Math.cos(i * Math.PI / 10), y: 50 + 16 * Math.sin(i * Math.PI / 10), kinetics: { direction: 'wander' }
  }));
  const items = [...elements];
  for (let copy = 0; copy < 4; copy++) {
    const number = nextGroup(items);
    const cloned = cloneComposition(elements, number, (() => { let i = 0; return () => 'copy-' + number + '-' + i++; })());
    for (let i = 0; i < cloned.length; i++) {
      assert.equal(cloned[i].size, elements[i].size);
      assert.equal(cloned[i].asset, elements[i].asset);
      assert.equal(cloned[i].rotation, elements[i].rotation);
      assert.deepEqual(cloned[i].kinetics, elements[i].kinetics);
      assert.ok(Math.abs(cloned[i].x - elements[i].x - 3) < 1e-10);
    }
    items.push(...cloned);
  }
  assert.equal(groupMembers(items).size, 5);
  assert.deepEqual(makeBreathPlan({ elements: items, breath: { grouping: 'manual', count: 5 } }).groups.map(group =>
    [...new Set(group.map(item => item.breathGroup))]), [[1], [2], [3], [4], [5]]);
});

test('scaling and rotating uses the common center in stage coordinates', () => {
  const items = [{ x: 40, y: 50, size: 8, rotation: 0 }, { x: 60, y: 50, size: 12, rotation: 30 }];
  const changed = transformComposition(items, { scale: 1.5, angle: 90, aspect: 16 / 9 });
  assert.equal(changed[0].x, 50);
  assert.ok(Math.abs(changed[0].y - (50 - 15 * 16 / 9)) < 1e-9);
  assert.equal(changed[0].size, 12);
  assert.equal(changed[1].size, 18);
  assert.equal(changed[1].rotation, 120);
  assert.equal(transformComposition(items, { scale: 20 }), null);
});
