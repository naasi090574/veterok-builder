import { digestBytes } from './media-digest.js';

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
    const operation = client.upload(path, blob).catch(error => {
      // Storage versions return either 400 or 409 for a duplicate.
      if (![400, 409].includes(error.status)) throw error;
    }).then(() => client.read(path)).then(stored => verifyBlob(stored, resource, scope))
      .catch(error => { confirmed.delete(path); throw error; });
    confirmed.set(path, operation);
  }
  await confirmed.get(path);
  return resource;
}

export function publicMediaReader(client, resources, origin) {
  const requests = new Map();
  return id => {
    const resource = Object.hasOwn(resources, id) ? resources[id] : null;
    if (!resource) return Promise.resolve(null);
    const path = resourceKey(resource, 'release');
    if (!requests.has(path)) {
      const reading = (async () => {
        const cache = await globalThis.caches?.open('veterok-preview-released-media-v1').catch(() => null);
        const cacheKey = `${origin}/veterok-release-cache/${path}`;
        const hit = await cache?.match(cacheKey).catch(() => null);
        if (hit && Date.now() - Number(hit.headers.get('X-Veterok-Cached')) < 7 * 86400_000) {
          try { return await verifyBlob(await hit.blob(), resource, 'release'); } catch { /* Re-fetch invalid cached data. */ }
        }
        const blob = await verifyBlob(await client.signed(path), resource, 'release');
        if (cache && blob.size <= 4 * 1024 * 1024) {
          cache.put(cacheKey, new Response(blob, { headers: { 'Content-Type': blob.type, 'X-Veterok-Cached': String(Date.now()) } }))
            .then(async () => {
              const keys = await cache.keys();
              await Promise.all(keys.slice(0, Math.max(0, keys.length - 96)).map(key => cache.delete(key)));
            }).catch(() => {});
        }
        return blob;
      })().catch(error => { requests.delete(path); throw error; });
      requests.set(path, reading);
    }
    return requests.get(path);
  };
}
