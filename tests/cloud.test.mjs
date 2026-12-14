import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudClient, validCloudConfig } from '../js/cloud-client.js';
import { playerProject } from '../js/cloud-public-project.js';
import { resourceKey, verifyBlob, uploadMedia } from '../js/cloud-media.js';
import { digestBytes } from '../js/media-digest.js';

const config = { url: 'https://fixture.supabase.co', publishableKey: 'sb_publishable_fixture' };

test('only client keys and recognized project origins are accepted', () => {
  assert.equal(validCloudConfig(config), true);
  assert.equal(validCloudConfig({ ...config, publishableKey: 'sb_secret_fixture' }), false);
  assert.equal(validCloudConfig({ ...config, url: 'https://example.net' }), false);
  const jwt = claims => `eyJ.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.fixture`;
  assert.equal(validCloudConfig({ ...config, publishableKey: jwt({ role: 'anon' }) }), true);
  assert.equal(validCloudConfig({ ...config, publishableKey: jwt({ role: 'service_role' }) }), false);
});

test('signin persists a session, refresh coalesces, public player omits owner token', async () => {
  let stored;
  const calls = [];
  const user = { id: 'fixture-owner', email: 'fixture@example.com', phone: 'removed' };
  const make = () => createCloudClient(config, {
    loadSession: () => stored,
    saveSession: value => { stored = value; },
    fetcher: async (url, options) => {
      calls.push({ url, options });
      if (url.includes('grant_type=password')) return Response.json({ user, access_token: 'login', refresh_token: 'refresh' });
      if (url.includes('grant_type=refresh_token')) return Response.json({ user, access_token: 'next', refresh_token: 'rotated' });
      if (url.includes('/logout')) return new Response(null, { status: 204 });
      return Response.json({});
    }
  });
  const first = make();
  await first.signIn('fixture@example.com', 'fixture-password');
  assert.equal(stored.user.phone, undefined);
  stored.expires = 0;
  const next = make();
  await Promise.all([next.current(), next.current()]);
  assert.equal(calls.filter(item => item.url.includes('grant_type=refresh_token')).length, 1);
  await next.rpc('public_game', { p_id: 'game' }, true);
  assert.equal(calls.at(-1).options.headers.Authorization, undefined);
  await next.signOut();
  assert.equal(stored, null);
});

test('public projection removes private metadata and unused assets', () => {
  const project = {
    title: 'Игра', comments: 'private', backups: ['private'], id: 'local-id',
    elements: [{ id: 'one', type: 'dynamic', asset: 'used', notes: 'private', audioCue: { ref: 'custom:played' } },
      { id: 'two', type: 'dynamic', asset: 'hidden', hidden: true }],
    audio: { library: [{ id: 'played', asset: 'sample', name: 'Private filename' }, { id: 'unused', asset: 'ignored' }] },
    decor: { fonts: { other: 'Unused font' } }
  };
  const result = playerProject(project);
  assert.deepEqual(result.images, ['used']);
  assert.deepEqual(result.audio, ['sample']);
  assert.deepEqual(result.game.audio.library, [{ id: 'played', asset: 'sample' }]);
  assert.doesNotMatch(JSON.stringify(result), /private|hidden|ignored|local-id/i);
});

test('immutable resource descriptor detects incorrect scope, size or content', async () => {
  const blob = new Blob(['fixture'], { type: 'image/png' });
  const hash = await digestBytes(await blob.arrayBuffer());
  const descriptor = { path: `11111111-1111-4111-8111-111111111111/release/${hash}`, hash, size: blob.size, mime: 'image/png' };
  assert.equal(resourceKey(descriptor, 'release'), descriptor.path);
  assert.throws(() => resourceKey(descriptor, 'private'));
  await assert.rejects(verifyBlob(new Blob(['invalid']), descriptor, 'release'), /целостности/);
  assert.equal((await verifyBlob(blob, descriptor, 'release')).size, blob.size);
});

test('recovery sends a PKCE challenge without placing the verifier in the redirect', async () => {
  const values = new Map();
  const messages = [];
  const client = createCloudClient(config, {
    loadSession: () => null,
    saveSession: () => {},
    recoveryStorage: () => ({
      setItem: (key, value) => values.set(key, value),
      getItem: key => values.get(key),
      removeItem: key => values.delete(key)
    }),
    fetcher: async (url, options) => {
      messages.push({ url, body: JSON.parse(options.body) });
      return Response.json(url.includes('grant_type=pkce') ?
        { user: { id: 'fixture' }, access_token: 'login', refresh_token: 'refresh' } : {});
    }
  });
  const redirect = 'https://example.test/index.html?veterok-recovery=1';
  await client.recovery('fixture@example.test', redirect);
  assert.equal(new URL(messages[0].url).searchParams.get('redirect_to'), redirect);
  const verifier = [...values.values()][0];
  const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString('base64url');
  assert.equal(messages[0].body.code_challenge, challenge);
  assert.doesNotMatch(messages[0].url, new RegExp(verifier));
  await client.exchangeRecovery('fixture-code');
  assert.equal(messages[1].body.code_verifier, verifier);
  assert.equal(values.size, 0);
});

test('cloud media reuses verified files after reload and uploads missing files', async () => {
  const blob = new Blob(['existing image'], { type: 'image/png' });
  const calls = [];
  const existing = {
    read: async () => { calls.push('read'); return blob; },
    upload: async () => { calls.push('upload'); }
  };
  await uploadMedia(existing, '22222222-2222-4222-8222-222222222222', blob, 'private');
  assert.deepEqual(calls, ['read']);
  const missingCalls = [];
  let stored;
  const missing = {
    read: async () => {
      missingCalls.push('read');
      if (!stored) throw Object.assign(new Error('missing'), { status: 404 });
      return stored;
    },
    upload: async (_, value) => { missingCalls.push('upload'); stored = value; }
  };
  await uploadMedia(missing, '33333333-3333-4333-8333-333333333333', blob, 'private');
  assert.deepEqual(missingCalls, ['read', 'upload', 'read']);
});

test('cloud media never reuses corrupted data or retries denied reads as uploads', async () => {
  const blob = new Blob(['correct image'], { type: 'image/png' });
  let uploads = 0;
  const owner = '44444444-4444-4444-8444-444444444444';
  await assert.rejects(uploadMedia({
    read: async () => new Blob(['wrong']),
    upload: async () => { uploads++; }
  }, owner, blob, 'private'), /целостности/);
  await assert.rejects(uploadMedia({
    read: async () => { throw Object.assign(new Error('denied'), { status: 403 }); },
    upload: async () => { uploads++; }
  }, owner, blob, 'private'), /denied/);
  assert.equal(uploads, 0);
});
