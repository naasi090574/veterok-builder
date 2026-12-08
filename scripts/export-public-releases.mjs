import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { playerProject } from '../js/cloud-public-project.js';
import { cloudConfig } from '../js/cloud-config.js';
import { verifyBlob } from '../js/cloud-media.js';
import { verifyRelease } from '../js/cloud-player.js';
import { digestBytes } from '../js/media-digest.js';
import { limitRequests, publicRequest } from '../js/public-network.js';

const destination = process.argv[2];
const { VETEROK_PAGES_EXPORT_TOKEN: token, VETEROK_PAGES_BASE: base, GITHUB_SHA: commit } = process.env;
if (!destination || !token || !base || !commit) throw new Error('Параметры экспорта не настроены.');
const pages = new URL('./public-releases/', base);
const storage = cloudConfig.url + '/storage/v1/object/sign/veterok-media';
const headers = { apikey: cloudConfig.publishableKey, 'Content-Type': 'application/json' };

function rpc(name, payload) {
  return publicRequest(async signal => {
    const response = await fetch(`${cloudConfig.url}/rest/v1/rpc/veterok_${name}`, {
      method: 'POST', headers, body: JSON.stringify(payload), redirect: 'error', signal
    });
    if (!response.ok) throw Object.assign(new Error(`Запрос экспорта завершился с HTTP ${response.status}.`), { status: response.status });
    return response.json();
  });
}

async function currentIndex() {
  const rows = await rpc('pages_index', { p_token: token });
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  if (!Array.isArray(rows) || rows.some(row => !uuid.test(row.public_id) || !uuid.test(row.revision))) {
    throw new Error('Список публикаций недействителен.');
  }
  return rows.sort((a, b) => a.public_id.localeCompare(b.public_id));
}

async function oldState() {
  try {
    const response = await fetch(new URL('state.json', pages), { cache: 'no-cache', signal: AbortSignal.timeout(3500) });
    return response.ok ? response.json() : null;
  } catch { return null; }
}

const index = await currentIndex();
const serialized = JSON.stringify(index);
const fingerprint = await digestBytes(new TextEncoder().encode(serialized));
const state = await oldState().catch(() => null);
if (destination === '--verify') {
  if (state?.fingerprint !== fingerprint || state.commit !== commit || !(Date.parse(state.expiresAt) > Date.now())) {
    throw new Error('В Pages пока нет актуальной выгрузки.');
  }
  const download = limitRequests(8);
  const copies = await Promise.all(index.map(({ public_id }) => download(() => publicRequest(async signal => {
    const response = await fetch(new URL(`${public_id}.json`, pages), { cache: 'no-cache', signal });
    if (!response.ok) throw Object.assign(new Error('Резервная публикация недоступна на Pages.'), { status: response.status });
    const envelope = await response.json();
    if (envelope.expiresAt !== state.expiresAt) throw new Error('В Pages смешаны версии выгрузки.');
    const release = verifyRelease(envelope.manifest, public_id);
    const background = release.game.backdrop;
    if (background?.kind === 'image' && !Object.hasOwn(release.resources, background.asset)) {
      throw new Error('В резерве отсутствует начальный фон.');
    }
    return Object.values(release.resources);
  }))));
  const media = new Map(copies.flat().map(resource => [resource.hash, resource]));
  await Promise.all([...media.values()].map(resource => download(() => publicRequest(async signal => {
    const response = await fetch(new URL(`media/${resource.hash}.bin`, pages), { signal });
    if (!response.ok) throw Object.assign(new Error('Резервный файл недоступен на Pages.'), { status: response.status });
    await verifyBlob(await response.blob(), resource, 'release');
  }))));
  console.log(`Проверено через публичный Pages: ${copies.length} игр, ${media.size} файлов.`);
  process.exit(0);
}

if (state?.fingerprint === fingerprint && state.commit === commit && Date.parse(state.expiresAt) > Date.now() + 12 * 3600_000) {
  console.log('Резерв уже актуален.');
  if (process.env.GITHUB_OUTPUT) await output(false);
  process.exit(0);
}

const releases = join(destination, 'public-releases');
await mkdir(join(releases, 'media'), { recursive: true });
const exportRequest = limitRequests(6);
const manifests = await Promise.all(index.map(({ public_id }) => exportRequest(async () => {
  const published = verifyRelease(await rpc('public_game', { p_id: public_id }), public_id);
  const { game, images, audio } = playerProject(published.game);
  const resources = Object.fromEntries([...new Set([...images, ...audio])].map(id => {
    if (!Object.hasOwn(published.resources, id)) throw new Error('В публичной версии отсутствует файл.');
    return [id, published.resources[id]];
  }));
  return [public_id, { version: 1, game, resources }];
})));
const resources = new Map();
for (const [, manifest] of manifests) {
  for (const resource of Object.values(manifest.resources)) {
    if (resources.has(resource.hash) && resources.get(resource.hash).size !== resource.size) throw new Error('Размер ресурса не совпадает.');
    resources.set(resource.hash, resource);
  }
}
const bytes = [...resources.values()].reduce((sum, item) => sum + item.size, 0);
if (bytes > 750 * 1024 * 1024) throw new Error('Суммарный размер резервных ресурсов превышает 750 МиБ.');

async function fromExistingPages(resource) {
  try {
    const response = await fetch(new URL(`media/${resource.hash}.bin`, pages), {
      redirect: 'error', signal: AbortSignal.timeout(5000)
    });
    if (response.ok) return await verifyBlob(await response.blob(), resource, 'release');
  } catch { /* Re-fetch absent or invalid content from Storage. */ }
  return null;
}

async function fromStorage(resource) {
  return publicRequest(async signal => {
    const sign = await fetch(`${storage}/${resource.path}`, {
      method: 'POST', headers, body: JSON.stringify({ expiresIn: 120 }), redirect: 'error', signal
    });
    if (!sign.ok) throw Object.assign(new Error('Не удалось получить публичный файл.'), { status: sign.status });
    const { signedURL } = await sign.json();
    if (typeof signedURL !== 'string' || !signedURL.startsWith('/')) throw new Error('Недопустимый адрес ресурса.');
    const url = new URL(signedURL.startsWith('/storage/v1/') ? signedURL : `/storage/v1${signedURL}`, cloudConfig.url);
    if (url.origin !== cloudConfig.url || url.pathname !== `/storage/v1/object/sign/veterok-media/${resource.path}`) {
      throw new Error('Недопустимый адрес ресурса.');
    }
    const response = await fetch(url, { signal, redirect: 'error' });
    if (!response.ok) throw Object.assign(new Error('Не удалось получить публичный файл.'), { status: response.status });
    return verifyBlob(await response.blob(), resource, 'release');
  }, 25000);
}

await Promise.all([...resources.values()].map(resource => exportRequest(async () => {
  const blob = (await fromExistingPages(resource)) ?? await fromStorage(resource);
  await writeFile(join(releases, 'media', `${resource.hash}.bin`), Buffer.from(await blob.arrayBuffer()));
})));
if (JSON.stringify(await currentIndex()) !== serialized) throw new Error('Список изменился во время выгрузки. Следующая сборка возьмёт актуальный список.');
const expiresAt = new Date(Date.now() + 24 * 3600_000).toISOString();
for (const [id, manifest] of manifests) {
  await writeFile(join(releases, `${id}.json`), JSON.stringify({ expiresAt, manifest }));
}
await writeFile(join(releases, 'state.json'), JSON.stringify({ expiresAt, fingerprint, commit }));
await output(true);
console.log(`Экспортировано публикаций: ${manifests.length}, файлов: ${resources.size}, байт: ${bytes}.`);

async function output(changed) {
  const path = process.env.GITHUB_OUTPUT;
  if (path) await writeFile(path, `changed=${changed}\n`, { flag: 'a' });
}
