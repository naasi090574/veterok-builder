import test from 'node:test';
import assert from 'node:assert/strict';
import { breathSettings, exitFor, makeBreathPlan, radialAngle } from '../js/breath.js';

function game(size, breath, overrides = {}) {
  const elements = Array.from({ length: size }, (_, i) => ({ id: String(i), type: 'dynamic', ...overrides[i] }));
  elements.push({ id: 'background', type: 'static' }, { id: 'hidden', type: 'dynamic', hidden: true },
    { id: 'off', type: 'dynamic', breathEnabled: false });
  return { elements, breath };
}

test('group sizes are balanced and every visible participant appears once', () => {
  for (const [size, count, grouping, expected] of [
    [20, 5, 'random', [4, 4, 4, 4, 4]], [15, 4, 'sequence', [4, 4, 4, 3]]
  ]) {
    const draft = game(size, { grouping, count });
    const copy = structuredClone(draft);
    const plan = makeBreathPlan(draft, () => 0.3);
    assert.deepEqual(plan.groups.map(group => group.length), expected);
    assert.equal(new Set(plan.groups.flat().map(item => item.id)).size, size);
    assert.equal(plan.warnings.length, 0);
    assert.deepEqual(draft, copy);
  }
});

test('overlarge group counts warn and never create empty actions', () => {
  const plan = makeBreathPlan(game(3, { count: 10, grouping: 'random' }));
  assert.deepEqual(plan.groups.map(group => group.length), [1, 1, 1]);
  assert.match(plan.warnings[0], /больше/);
});

test('sequence has an explicit order independent of the scene stacking order', () => {
  const plan = makeBreathPlan(game(5, { grouping: 'sequence', count: 2, order: ['4', '2'] }));
  assert.deepEqual(plan.groups.map(group => group.map(item => item.id)), [['4', '2', '0'], ['1', '3']]);
});

test('manual groups respect explicit membership, allocate unassigned items and skip empty numbers', () => {
  const overrides = [{ breathGroup: 3 }, { breathGroup: 1 }, { breathGroup: 3 }, { breathGroup: 1 }];
  const assigned = makeBreathPlan(game(4, { grouping: 'manual', count: 3 }, overrides));
  assert.deepEqual(assigned.groups.map(group => group.map(item => item.id)), [['1', '3'], ['0', '2']]);
  assert.match(assigned.warnings[0], /Пустые номера пропущены/);
  const extended = makeBreathPlan(game(5, { grouping: 'manual', count: 3 }, overrides));
  assert.deepEqual(extended.groups.map(group => group.map(item => item.id)), [['1', '3'], ['4'], ['0', '2']]);
});

test('object selection has one action per item and inherits missing exit fields', () => {
  const draft = game(3, { mode: 'object', count: 50, effect: { kind: 'up', speed: 2 } }, [
    { breathExit: { kind: 'replace', asset: 'new-art' } }
  ]);
  assert.deepEqual(makeBreathPlan(draft).groups.map(group => group.length), [1, 1, 1]);
  assert.deepEqual(exitFor(draft.elements[0], breathSettings(draft)), { kind: 'replace', speed: 2, duration: 0.55, smoothness: 65, asset: 'new-art' });
});

test('group clicks use explicit breath groups regardless of configured count or order', () => {
  const draft = game(5, { mode: 'group', grouping: 'random', count: 1 }, {
    0: { breathGroup: 41 }, 1: { breathGroup: 6 }, 2: { breathGroup: 41 }, 3: { breathGroup: 150 }
  });
  const plan = makeBreathPlan(draft);
  assert.deepEqual(plan.groups.map(group => group.map(item => item.id)), [['0', '2'], ['1'], ['3']]);
  assert.equal(plan.numbers.get('2'), plan.numbers.get('0'));
  assert.equal(plan.numbers.has('4'), false);
  assert.match(plan.warnings.join(' '), /без группы/);
  const old = makeBreathPlan({ ...draft, breath: { mode: 'object' } });
  assert.equal(old.groups.length, 5);
  assert.ok(old.groups.every(group => group.length === 1));
});

test('outward flight uses the field aspect and handles the exact center', () => {
  const center = { x: 50, y: 50 };
  assert.equal(radialAngle({ x: 60, y: 30 }, center, 2, 0), -Math.PI / 4);
  assert.equal(radialAngle({ x: 40, y: 50 }, center, 2, 0), Math.PI);
  assert.equal(radialAngle(center, center, 2, 1.5), 1.5);
});
