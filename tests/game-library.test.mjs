import test from 'node:test';
import assert from 'node:assert/strict';
import { assignDetails, descendantIds, detailsFor } from '../js/game-library-store.js';
import { importGame } from '../js/game-archive.js';

test('folder deletion includes descendants and excludes siblings', () => {
  const folders = { a: { id: 'a', parent: '' }, b: { id: 'b', parent: 'a' }, c: { id: 'c', parent: 'b' },
    sibling: { id: 'sibling', parent: '' } };
  assert.deepEqual([...descendantIds(folders, 'a')], ['a', 'b', 'c']);
});

test('metadata stays separate for each project', () => {
  const state = { details: {} };
  assignDetails(state, 'original', { comments: 'Заметка', favorite: true });
  assignDetails(state, 'copy', detailsFor(state, 'original'));
  assignDetails(state, 'copy', { comments: 'Другая заметка' });
  assert.equal(detailsFor(state, 'original').comments, 'Заметка');
  assert.equal(detailsFor(state, 'copy').favorite, true);
  assert.deepEqual(detailsFor(state, 'missing'), {});
});

test('unreadable and modified archives fail before accessing local storage', async () => {
  await assert.rejects(importGame(new Blob(['{'])), /не читается/);
  const changed = { signature: 'veterok-game', version: 1, checksum: '0'.repeat(64), payload: '{}' };
  await assert.rejects(importGame(new Blob([JSON.stringify(changed)])), /повреждён/);
});
