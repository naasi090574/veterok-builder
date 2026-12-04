import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyHistory, projectPatch, recordHistory, travelHistory } from '../js/project-history.js';

test('changes restore added, deleted, moved and ordered objects with asset references', () => {
  const a = { id: 'a', asset: 'first', x: 0, rotation: 20, kinetics: { direction: 'left' } };
  const b = { id: 'b', asset: 'second', x: 75, rotation: -12, breathGroup: 3 };
  const initial = { elements: [a, b], backdrop: { asset: 'old', scale: 100 }, future: { mode: 'old' } };
  const moved = { ...initial, elements: [{ ...b, x: 45 }, a], backdrop: { asset: 'new', scale: 50 } };
  const deleted = { ...moved, elements: [a], future: { mode: 'new' } };
  let history = recordHistory(emptyHistory(), initial, moved, 'Группа', ['a', 'b'], ['b']);
  history = recordHistory(history, moved, deleted, 'Удаление', ['b'], []);
  const first = travelHistory(deleted, history, 0);
  assert.deepEqual(first.game, initial);
  assert.deepEqual(first.selected, ['a', 'b']);
  assert.deepEqual(travelHistory(first.game, first.history, 2).game, deleted);
});

test('one continuous property edit retains one entry and can return to its baseline', () => {
  const base = { elements: [{ id: 'x', opacity: 100 }] };
  const end = { elements: [{ id: 'x', opacity: 67 }] };
  const initial = emptyHistory();
  let history = initial;
  for (let opacity = 100; opacity >= 67; opacity--) {
    history = recordHistory(initial, base, { elements: [{ id: 'x', opacity }] }, 'Прозрачность');
  }
  assert.equal(history.entries.length, 1);
  assert.deepEqual(travelHistory(end, history, 0).game, base);
  assert.deepEqual(recordHistory(initial, base, base, 'Прозрачность'), initial);
});

test('100 actions are retained and a new edit after undo replaces redo', () => {
  let history = emptyHistory();
  for (let n = 0; n < 110; n++) history = recordHistory(history, { n }, { n: n + 1 }, String(n + 1));
  assert.equal(history.entries.length, 100);
  const start = travelHistory({ n: 110 }, history, 0);
  assert.equal(start.game.n, 10);
  const branch = recordHistory(start.history, start.game, { n: 999 }, 'Новая настройка');
  assert.equal(branch.entries.length, 1);
  assert.equal(branch.cursor, 1);
  assert.equal(travelHistory({ n: 999 }, branch, 0).game.n, 10);
});

test('metadata and preview-only UI state do not enter project history', () => {
  const old = { id: 'game', updatedAt: '2026-01-01', editorCollection: 'dynamic', elements: [] };
  const next = { id: 'game', updatedAt: '2026-03-01', elements: [] };
  assert.deepEqual(projectPatch(old, next), []);
});
