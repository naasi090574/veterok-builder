import { cloud } from './cloud-client.js';
import { publicMediaReader, resourceKey, verifyBlob } from './cloud-media.js';
import { publicRequest } from './public-network.js';
import { useRemoteImages } from './images.js';

const backupBase = new URL('../public-releases/', import.meta.url);

const unavailable = () => Object.assign(new Error('Публичная игра недоступна.'), { unavailable: true });

export function verifyRelease(result, id) {
  if (result?.version !== 1 || !Array.isArray(result.game?.elements) || !result.resources) {
    throw new Error('В описании публикации обнаружена ошибка.');
  }
  for (const resource of Object.values(result.resources)) {
    if (!resourceKey(resource, 'release').startsWith(`${id}/release/`)) throw new Error('Ресурс принадлежит другой игре.');
  }
  return result;
}

export async function chooseRelease(primary, backup, preferenceMs = 700) {
  // Give an authoritative response priority before opening a Pages snapshot.
  const preferred = primary.then(result => {
    if (result == null) throw unavailable();
    return result;
  });
  const alternate = backup.then(async result => {
    if (!result) throw new Error('Резервная публикация недоступна.');
    let timer;
    try {
      return await Promise.race([
        preferred.catch(error => { if (error.unavailable) throw error; return result; }),
        new Promise(resolve => { timer = setTimeout(() => resolve(result), preferenceMs); })
      ]);
    } finally { clearTimeout(timer); }
  });
  // An explicit successful RPC with no active release takes precedence over a stale snapshot.
  const authority = preferred.catch(error => {
    if (error.unavailable) throw error;
    return alternate;
  });
  return Promise.race([authority, alternate.catch(() => authority)]);
}

async function pagesRelease(id) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(new URL(`${id}.json`, backupBase), {
      cache: 'no-cache', redirect: 'error', signal: controller.signal
    });
    if (!response.ok) return null;
    const { expiresAt, manifest } = await response.json();
    if (!(Date.parse(expiresAt) > Date.now())) return null;
    return verifyRelease(manifest, id);
  } catch { return null; }
  finally { clearTimeout(timer); }
}

function pagesReader(resources) {
  const reads = new Map();
  return id => {
    const resource = Object.hasOwn(resources, id) ? resources[id] : null;
    if (!resource) return Promise.resolve(null);
    const { hash, mime } = resource;
    const key = `${hash}/${mime}`;
    if (!reads.has(key)) {
      reads.set(key, publicRequest(async signal => {
        const response = await fetch(new URL(`media/${hash}.bin`, backupBase), { redirect: 'error', signal });
        if (!response.ok) throw Object.assign(new Error('Файл на GitHub Pages недоступен.'), { status: response.status });
        return verifyBlob(await response.blob(), resource, 'release');
      }, 5000).catch(error => { reads.delete(key); throw error; }));
    }
    return reads.get(key);
  };
}

export async function loadPublicGame(id) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw unavailable();
  const backup = pagesRelease(id);
  const primary = cloud ? publicRequest(signal => cloud.rpc('public_game', { p_id: id }, true, signal))
    .then(result => result == null ? null : verifyRelease(result, id)) : Promise.reject(new Error('Облако недоступно.'));
  const release = await chooseRelease(primary, backup);
  const fallback = pagesReader(release.resources);
  const live = cloud && publicMediaReader(cloud, release.resources, location.origin);
  const read = async asset => {
    const known = await backup;
    const resource = Object.hasOwn(release.resources, asset) ? release.resources[asset] : null;
    const cached = known && Object.hasOwn(known.resources, asset) ? known.resources[asset] : null;
    if (resource && cached?.hash === resource.hash && cached.size === resource.size) {
      try { return await fallback(asset); }
      catch (error) { if (!live) throw error; }
    }
    return live ? live(asset) : null;
  };
  useRemoteImages(read);
  return { game: release.game, read };
}
