import test from 'node:test';
import assert from 'node:assert/strict';
import { createAutosave } from '../js/autosave.js';

function setup() {
  const calls = [];
  const notifications = [];
  const autosave = createAutosave(snapshot => {
    const { promise, resolve, reject } = Promise.withResolvers();
    calls.push({ snapshot, resolve, reject });
    return { journaled: !!snapshot.journaled, saved: promise };
  }, message => notifications.push(message));
  return { autosave, calls, notifications };
}

test('older writes cannot hide a pending update or its failure', async () => {
  const { autosave, calls, notifications } = setup();
  const first = autosave.save({ name: 'first', journaled: true });
  const second = autosave.save({ name: 'second', journaled: true });
  calls[0].resolve();
  assert.equal(await first, true);
  assert.equal(autosave.state, 'Сохранение...');
  calls[1].reject(new Error('quota'));
  assert.equal(await second, false);
  assert.equal(await autosave.flush(), false);
  assert.match(notifications.at(-1), /Не удалось сохранить/);
  assert.equal(autosave.volatile, false);
});

test('warn about navigation only while a write has no recoverable journal', async () => {
  const { autosave, calls } = setup();
  const result = autosave.save({ name: 'project', journaled: false });
  assert.equal(autosave.volatile, true);
  calls[0].resolve();
  assert.equal(await result, true);
  assert.equal(autosave.volatile, false);
  assert.equal(autosave.state, 'Все изменения сохранены');
});
