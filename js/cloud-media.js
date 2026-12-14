import { digestBytes } from './media-digest.js';
import { limitRequests, publicRequest } from './public-network.js';

const pathPattern = /^[0-9a-f-]{36}\/(private|release)\/[0-9a-f]{64}$/;
export function resourceKey(resource, scope) {
  const match = pathPattern.exec(resource?.path ?? '');
  if (!match || match[1] !== scope || !/^[0-9a-f]{64}$/.test(resource.hash) ||
      !resource.path.endsWith('/' + resource.hash) || !Number.isSafeInteger(resource.size) || resource.size < 1 ||
      typeof resource.mime !== 'string' || /[\r\n]/.test(resource.mime)) throw new Error('В описании файла обнаружена ошибка.');
  return resource.path;
}

export async function verifyBlob(blob, resource, scope) {
  resourceKey(resource, scope);
  if (!blob || blob.size !== resource.size || await digestBytes(await blob.arrayBuffer()) !== resource.hash) {
    throw new Error('Файл в облаке не прошёл проверку целостности.');
  }
  return blob.slice(0, blob.size, resource.mime);
}

const confirmed = new Map();

export async function uploadMedia(client, owner, blob, scope) {
  if (!blob?.size) throw new Error('В проекте отсутствует один из исходных файлов.');
  const hash = await digestBytes(await blob.arrayBuffer());
  const resource = { path: `${owner}/${scope}/${hash}`, hash, size: blob.size, mime: blob.type || 'application/octet-stream' };
  const path = resourceKey(resource, scope);
  if (!confirmed.has(path)) {
    const operation = (async () => {
      // Content-addressed files are immutable. Reuse an existing verified file
      // instead of uploading its bytes again after a reload or game duplication.
      let stored;
      try { stored = await client.read(path); }
      catch (error) {
        // Storage can report missing objects as either 400 or 404.
        if (![400, 404].includes(error.status)) throw error;
        try { await client.upload(path, blob); }
        catch (uploadError) {
          // A concurrent save may have created the object in the meantime.
          if (![400, 409].includes(uploadError.status)) throw uploadError;
        }
        stored = await client.read(path);
      }
      return verifyBlob(stored, resource, scope);
    })().catch(error => { confirmed.delete(path); throw error; });
    confirmed.set(path, operation);
  }
  await confirmed.get(path);
  return resource;
}

function publicSigner(client) {
  let timer;
  const waiting = new Map();
  return path => new Promise((resolve, reject) => {
    if (!waiting.has(path)) waiting.set(path, []);
    waiting.get(path).push({ resolve, reject });
    timer ??= setTimeout(async () => {
      timer = undefined;
      const batch = [...waiting];
      waiting.clear();
      for (let i = 0; i < batch.length; i += 50) {
        const chunk = batch.slice(i, i + 50);
        try {
          const rows = await publicRequest(signal => client.signPublic(chunk.map(([path]) => path), signal));
          const urls = new Map(Array.isArray(rows) ? rows.map(row => [row.path, row.signedURL]) : []);
          for (const [path, tasks] of chunk) for (const task of tasks) task.resolve(urls.get(path));
        } catch (error) {
          for (const [, tasks] of chunk) for (const task of tasks) {
            if ([400, 404, 405, 501].includes(error.status)) task.resolve(null);
            else task.reject(error);
          }
        }
      }
    }, 20);
  });
}

export function publicMediaReader(client, resources, origin) {
  const requests = new Map();
  const sign = publicSigner(client);
  const download = limitRequests(6);
  let openCache;
  return id => {
    const resource = Object.hasOwn(resources, id) ? resources[id] : null;
    if (!resource) return Promise.resolve(null);
    const path = resourceKey(resource, 'release');
    const key = `${resource.hash}/${resource.size}/${resource.mime}`;
    if (!requests.has(key)) {
      const reading = (async () => {
        openCache ??= globalThis.caches?.open('veterok-released-media-v1').catch(() => null);
        const cache = await openCache;
        const cacheKey = `${origin}/veterok-release-cache/${resource.hash}`;
        const hit = await cache?.match(cacheKey).catch(() => null);
        if (hit && Date.now() - Number(hit.headers.get('X-Veterok-Cached')) < 7 * 86400_000) {
          try { return await verifyBlob(await hit.blob(), resource, 'release'); } catch { /* Re-fetch invalid cached data. */ }
        }
        const signed = await sign(path);
        const bytes = await download(async () => {
          if (signed) {
            try { return await publicRequest(signal => client.downloadSigned(signed, path, signal), 25000); }
            catch (error) {
              // An expired or rejected URL gets a fresh signature once.
              if (![400, 401, 403, 404].includes(error.status)) throw error;
            }
          }
          return publicRequest(signal => client.signed(path, signal), 25000);
        });
        const blob = await verifyBlob(bytes, resource, 'release');
        if (cache && blob.size <= 4 * 1024 * 1024) {
          cache.put(cacheKey, new Response(blob, { headers: { 'Content-Type': blob.type, 'X-Veterok-Cached': String(Date.now()) } }))
            .then(async () => {
              const keys = await cache.keys();
              await Promise.all(keys.slice(0, Math.max(0, keys.length - 96)).map(key => cache.delete(key)));
            }).catch(() => {});
        }
        return blob;
      })().catch(error => { requests.delete(key); throw error; });
      requests.set(key, reading);
    }
    return requests.get(key);
  };
}
