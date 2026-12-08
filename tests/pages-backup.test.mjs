import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseRelease, verifyRelease } from '../js/cloud-player.js';

test('a responsive cloud release wins over an older Pages copy', async () => {
  const online = {};
  assert.equal(await chooseRelease(Promise.resolve(online), Promise.resolve({})), online);
});

test('a dropped or stalled cloud request permits a Pages copy', async () => {
  const backup = {};
  assert.equal(await chooseRelease(Promise.reject(new TypeError('network')), Promise.resolve(backup)), backup);
  assert.equal(await chooseRelease(new Promise(() => {}), Promise.resolve(backup), 10), backup);
});

test('authoritative unpublish never falls through to a Pages snapshot', async () => {
  await assert.rejects(chooseRelease(Promise.resolve(null), Promise.resolve({})), { unavailable: true });
});

test('a failed download cannot pass a resource from another release', () => {
  const hash = 'a'.repeat(64), uuid = '11111111-2222-3333-4444-555555555555';
  const base = { version: 1, game: { elements: [] } };
  const make = path => ({ ...base, resources: { a: { path, hash, mime: 'image/png', size: 1 } } });
  assert.doesNotThrow(() => verifyRelease(make(`${uuid}/release/${hash}`), uuid));
  assert.throws(() => verifyRelease(make(`${uuid}/private/${hash}`), uuid));
  assert.throws(() => verifyRelease(make(`aaaaaaaa-2222-3333-4444-555555555555/release/${hash}`), uuid));
});
