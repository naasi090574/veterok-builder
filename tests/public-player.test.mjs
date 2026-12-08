import test from 'node:test';
import assert from 'node:assert/strict';
import { digestBytes } from '../js/media-digest.js';
import { publicMediaReader } from '../js/cloud-media.js';
import { publicRequest } from '../js/public-network.js';

test('public requests retry a temporary failure once and leave permanent errors alone', async () => {
  let attempts = 0;
  assert.equal(await publicRequest(async signal => {
    assert.equal(signal.aborted, false);
    if (++attempts === 1) throw Object.assign(new Error(), { status: 503 });
    return 'ready';
  }), 'ready');
  assert.equal(attempts, 2);
  await assert.rejects(publicRequest(async () => { attempts++; throw Object.assign(new Error(), { status: 403 }); }));
  assert.equal(attempts, 3);
});

test('release aliases share downloads and an expired signature is replaced', async () => {
  const blobs = [new Blob(['snow']), new Blob(['wind'])];
  const hashes = await Promise.all(blobs.map(async blob => digestBytes(await blob.arrayBuffer())));
  const files = hashes.map((hash, i) => ({
    path: `12345678-1234-1234-1234-123456789012/release/${hash}`, hash, size: blobs[i].size, mime: 'image/png'
  }));
  let batches = 0, downloads = 0, refreshes = 0;
  const client = {
    signPublic(paths) { batches++; return paths.map(path => ({ path, signedURL: path })); },
    downloadSigned(url, path) {
      downloads++;
      assert.equal(url, path);
      if (path === files[0].path) throw Object.assign(new Error(), { status: 400 });
      return blobs[1];
    },
    signed(path) { refreshes++; assert.equal(path, files[0].path); return blobs[0]; }
  };
  const read = publicMediaReader(client, { a: files[0], alias: files[0], b: files[1] }, 'https://example.test');
  const [a, alias, b] = await Promise.all([read('a'), read('alias'), read('b')]);
  assert.equal(a, alias);
  assert.equal(await b.text(), 'wind');
  assert.deepEqual([batches, downloads, refreshes], [1, 2, 1]);
});
