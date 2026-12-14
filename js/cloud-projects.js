import { audioBlob, saveAudio } from './audio-store.js';
import { cloud, CloudError } from './cloud-client.js';
import { uploadMedia, verifyBlob } from './cloud-media.js';
import { playerProject } from './cloud-public-project.js';
import { addProject, detailsFor } from './game-library-store.js';
import { imageBlob, imageVariant, projectImageIds, restoreCloudImage } from './images.js';
import { materialCategories } from './material-store.js';
import { digestBytes } from './media-digest.js';
import { cloudCheckpoint, games, insertLibraryProject, libraryState, readMaterials, saveCloudCheckpoint, updateLibrary, updateMaterials } from './storage.js';

const encoder = new TextEncoder();
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const fingerprint = value => digestBytes(encoder.encode(JSON.stringify(canonical(value))));
const forId = id => new URLSearchParams({ local_id: `eq.${id}`, limit: '1' }).toString();
const queue = new Map();
const timers = new Map();
const states = new Map();
const stateListeners = new Set();

export function observeCloudSync(listener) {
  stateListeners.add(listener);
  return () => stateListeners.delete(listener);
}
export function cloudStatus(id) { return states.get(id) ?? ''; }
function status(id, value) {
  states.set(id, value);
  for (const listener of stateListeners) listener(id, value);
}

function serial(id, action) {
  const operation = (queue.get(id) ?? Promise.resolve()).catch(() => {}).then(action);
  queue.set(id, operation);
  return operation.finally(() => { if (queue.get(id) === operation) queue.delete(id); });
}

async function assertOwner(owner) {
  if ((await cloud.current())?.user.id !== owner) throw new CloudError(401, 'Учётная запись изменилась.');
}

async function projectPayload(project, details, owner, progress) {
  const { updatedAt, editorCollection, ...game } = project;
  const { cover, coverAsset, ...notes } = details;
  const coverRecord = { cover, coverAsset };
  const assets = [...new Set([...projectImageIds(project), ...Object.keys(project.decor?.fonts ?? {}), coverAsset].filter(Boolean))];
  const audio = [...new Set((project.audio?.library ?? []).map(item => item.asset))];
  const images = {}, sounds = {};
  let count = 0;
  progress(0, assets.length + audio.length);
  for (const id of assets) {
    await assertOwner(owner);
    const [blob, original, variant] = await Promise.all([imageBlob(id), imageBlob(`original:${id}`), imageVariant(id)]);
    images[id] = { file: await uploadMedia(cloud, owner, blob, 'private') };
    if (variant) images[id].variant = variant;
    if (original) images[id].original = await uploadMedia(cloud, owner, original, 'private');
    progress(++count, assets.length + audio.length);
  }
  for (const id of audio) {
    await assertOwner(owner);
    sounds[id] = await uploadMedia(cloud, owner, await audioBlob(id), 'private');
    progress(++count, assets.length + audio.length);
  }
  return { payload: { game, images, sounds }, notes, coverRecord };
}

async function saveDraft(id, owner, { transfer = false, approveConflict, progress = () => {} } = {}) {
  await assertOwner(owner);
  const local = await cloudCheckpoint(owner, id);
  if (!local && !transfer) return null;
  const [project, library] = await Promise.all([games.get(id), libraryState()]);
  if (!project) throw new Error('Локальный проект недоступен.');
  if (!transfer && local.updatedAt === project.updatedAt && !local.pending) {
    status(id, 'Сохранено в облаке');
    return local.version;
  }
  status(id, 'Сохранение в облако…');
  // Persist the intent before uploading media. The editor can close during transfer.
  await saveCloudCheckpoint(owner, id, { ...local, version: local?.version ?? 0, pending: true });
  const { payload, notes, coverRecord } = await projectPayload(project, detailsFor(library, id), owner, progress);
  const digest = await fingerprint({ payload, notes, coverRecord });
  const send = async version => {
    await assertOwner(owner);
    return cloud.rpc('save_draft', { p_id: id, p_version: version, p_hash: digest, p_payload: payload,
      p_cover: coverRecord, p_notes: notes });
  };
  let version;
  try { version = await send(local?.version ?? 0); }
  catch (error) {
    if (error.status !== 409 || !approveConflict) throw error;
    const [remote] = await cloud.rows('drafts', forId(id));
    if (!remote || !await approveConflict(remote)) throw error;
    version = await send(remote.version);
  }
  if (!Number.isInteger(version) || version < 1) throw new Error('Облако не подтвердило версию черновика.');
  await saveCloudCheckpoint(owner, id, { version, updatedAt: project.updatedAt, pending: false });
  if ((await games.get(id))?.updatedAt === project.updatedAt) status(id, 'Сохранено в облаке');
  else scheduleCloudSync(id);
  return version;
}

export function syncProject(id, options) {
  const owner = cloud?.session?.user.id;
  if (!owner) return Promise.reject(new Error('Войдите в личный кабинет.'));
  return serial(id, () => saveDraft(id, owner, options)).catch(error => {
    status(id, error.status === 409 ? 'Конфликт версий · сохранено локально' : 'Ошибка синхронизации · сохранено локально');
    throw error;
  });
}

export function scheduleCloudSync(id) {
  const owner = cloud?.session?.user.id;
  if (!owner) return;
  status(id, 'Сохранено локально · ожидает синхронизации');
  clearTimeout(timers.get(id));
  timers.set(id, setTimeout(async () => {
    timers.delete(id);
    if (cloud.session?.user.id !== owner) return;
    try {
      const checkpoint = await cloudCheckpoint(owner, id);
      if (!checkpoint) { status(id, 'Сохранено локально'); return; }
      if (navigator.onLine === false) status(id, 'Сохранено локально · нет соединения');
      else await syncProject(id);
    } catch { /* The local checkpoint survives any cloud failure. */ }
  }, 1400));
}

export async function enableProjectSync(id) {
  const owner = cloud?.session?.user.id;
  if (!owner) return;
  await serial(id, async () => {
    if (cloud.session?.user.id !== owner) return;
    const checkpoint = await cloudCheckpoint(owner, id);
    if (!checkpoint) await saveCloudCheckpoint(owner, id, { version: 0, pending: true });
    scheduleCloudSync(id);
  });
}

export async function cardCloudStatus(game) {
  const owner = cloud?.session?.user.id;
  if (!owner) return 'Локально';
  const checkpoint = await cloudCheckpoint(owner, game.id);
  if (!checkpoint) return 'Локально';
  return cloudStatus(game.id) ||
    (!checkpoint.pending && checkpoint.updatedAt === game.updatedAt ? 'Сохранено в облаке' : 'Сохранено локально');
}

export async function unpublishProject(id, revision) {
  const owner = cloud?.session?.user.id;
  if (!owner) throw new Error('Войдите в личный кабинет.');
  return serial(id, async () => {
    await assertOwner(owner);
    if (await cloud.rpc('unpublish', { p_id: id, p_revision: revision }) !== true) {
      throw new Error('Снятие с публикации не подтверждено.');
    }
  });
}

export async function markCloudMetadata(id) {
  const owner = cloud?.session?.user.id;
  if (!owner) return;
  await serial(id, async () => {
    const current = await cloudCheckpoint(owner, id);
    if (!current) return;
    await saveCloudCheckpoint(owner, id, { ...current, pending: true });
    scheduleCloudSync(id);
  });
}

export async function resumeCloudSync() {
  const owner = cloud?.session?.user.id;
  if (!owner) return;
  for (const game of await games.list()) {
    if (await cloudCheckpoint(owner, game.id)) scheduleCloudSync(game.id);
  }
}

async function readMedia(resource, owner) {
  if (!resource?.path?.startsWith(`${owner}/private/`)) throw new Error('Файл принадлежит другой учётной записи.');
  return verifyBlob(await cloud.read(resource.path), resource, 'private');
}

async function restoreAsset(id, file, owner, kind, name, original, duration, variant) {
  const existing = await (kind === 'audio' ? audioBlob(id) : imageBlob(id));
  if (existing && await digestBytes(await existing.arrayBuffer()) !== file.hash) {
    throw new Error('Локальный файл с таким идентификатором отличается от облачного.');
  }
  const blob = existing ?? await readMedia(file, owner);
  if (kind === 'audio') {
    if (!existing) await saveAudio([{ asset: id, name, duration, blob }]);
    return;
  }
  let source;
  if (original) {
    source = await imageBlob(`original:${id}`);
    if (source && await digestBytes(await source.arrayBuffer()) !== original.hash) {
      throw new Error('Локальный оригинал отличается от облачного.');
    }
    source ??= await readMedia(original, owner);
  }
  await restoreCloudImage(id, blob, source, variant);
}

export async function restoreDraft(row, { copy = false, progress = () => {} } = {}) {
  const owner = (await cloud.current())?.user.id;
  if (!owner || row.owner_id !== owner || row.payload?.game?.id !== row.local_id) throw new Error('Проект недоступен.');
  const id = row.local_id;
  if (!copy && await games.get(id)) throw new CloudError(409, 'Черновик уже есть на этом устройстве. Загрузите облачную версию как отдельную копию.');
  const [{ game, images, sounds }, [cover], [notes]] = await Promise.all([
    row.payload, cloud.rows('covers', forId(id)), cloud.rows('method_cards', forId(id))
  ]);
  if (await fingerprint({ payload: row.payload, notes: notes?.payload ?? {}, coverRecord: cover?.payload ?? {} }) !== row.fingerprint) {
    throw new Error('Облачный проект изменился при загрузке. Обновите список и повторите.');
  }
  const total = Object.keys(images).length + Object.keys(sounds).length;
  let completed = 0;
  progress(0, total);
  for (const [asset, entry] of Object.entries(images)) {
    await restoreAsset(asset, entry.file, owner, 'image', '', entry.original, undefined, entry.variant);
    progress(++completed, total);
  }
  for (const [asset, entry] of Object.entries(sounds)) {
    const sound = game.audio?.library.find(item => item.asset === asset);
    await restoreAsset(asset, entry, owner, 'audio', sound?.name ?? 'Звук', null, sound?.duration);
    progress(++completed, total);
  }
  const details = { ...notes?.payload, ...cover?.payload };
  if (copy || await games.get(id)) return addProject(game, details, {}, `${game.title} (облако)`);
  const localLibrary = await libraryState();
  if (localLibrary.removed[id] || localLibrary.details[id]?.trashedAt) return addProject(game, details, {}, `${game.title} (облако)`);
  const saved = await insertLibraryProject({ ...game, updatedAt: new Date().toISOString() }, { ...details, trashedAt: null }, {});
  await saveCloudCheckpoint(owner, id, { version: row.version, updatedAt: saved.updatedAt });
  return saved;
}

export async function pushCatalog(progress = () => {}, approveConflict) {
  const { user } = await cloud.current();
  const [library, data] = await Promise.all([libraryState(), readMaterials()]);
  const entries = {};
  const items = Object.values(data.items);
  let index = 0;
  progress(index, items.length);
  for (const item of items) {
    const blob = await (item.kind === 'audio' ? audioBlob(item.asset) : imageBlob(item.asset));
    const file = await uploadMedia(cloud, user.id, blob, 'private');
    const original = item.kind === 'image' ? await imageBlob(`original:${item.asset}`) : null;
    entries[item.id] = { ...item, file, ...(original ? { original: await uploadMedia(cloud, user.id, original, 'private') } : {}) };
    progress(++index, items.length);
  }
  const folders = ['games', 'materials'].flatMap(scope => Object.values(scope === 'games' ? library.folders : data.folders)
    .map(folder => ({ ...folder, scope })));
  const categories = [...Object.values(library.details).map(item => item.category).filter(Boolean).map(id => ({ id, scope: 'games' })),
    ...Object.keys(materialCategories).map(id => ({ id, scope: 'materials' }))];
  await assertOwner(user.id);
  const payload = { p_materials: entries, p_folders: folders, p_categories: categories };
  try { await cloud.rpc('merge_catalog', payload); }
  catch (error) {
    if (error.status !== 409 || !approveConflict?.()) throw error;
    await assertOwner(user.id);
    await cloud.rpc('merge_catalog', { ...payload, p_replace: true });
  }
}

export async function pullCatalog(progress = () => {}) {
  const { user } = await cloud.current();
  const [materials, folders] = await Promise.all([cloud.rows('materials'), cloud.rows('folders')]);
  const entries = [];
  let count = 0;
  for (const { payload: item } of materials) {
    const { file, original, ...record } = item;
    await restoreAsset(record.asset, file, user.id, record.kind, record.name, original, record.duration);
    entries.push(record);
    progress(++count, materials.length);
  }
  await updateMaterials(state => {
    for (const { scope, payload } of folders) if (scope === 'materials' && !state.folders[payload.id]) state.folders[payload.id] = payload;
    for (const entry of entries) if (!state.items[entry.id]) state.items[entry.id] = entry;
  });
  await updateLibrary(state => {
    for (const { scope, payload } of folders) if (scope === 'games' && !state.folders[payload.id]) state.folders[payload.id] = payload;
  });
}

export async function publishProject(id) {
  const owner = cloud?.session?.user.id;
  if (!owner) throw new Error('Войдите в личный кабинет.');
  return serial(id, async () => {
    // A synchronized draft already has a verified cloud version.
    const existing = await cloudCheckpoint(owner, id);
    const version = await saveDraft(id, owner, { transfer: !existing });
    const project = await games.get(id);
    const checkpoint = await cloudCheckpoint(owner, id);
    if (checkpoint.updatedAt !== project.updatedAt) throw new CloudError(409, 'Черновик изменился. Повторите публикацию.');
    const [{ public_id: publicId }] = await cloud.rows('games', forId(id));
    const { game, images, audio } = playerProject(project);
    const resources = {};
    for (const asset of images) resources[asset] = await uploadMedia(cloud, publicId, await imageBlob(asset), 'release');
    for (const asset of audio) resources[asset] = await uploadMedia(cloud, publicId, await audioBlob(asset), 'release');
    await assertOwner(owner);
    if ((await games.get(id))?.updatedAt !== project.updatedAt) throw new CloudError(409, 'Черновик изменился. Повторите публикацию.');
    return cloud.rpc('publish', { p_id: id, p_version: version, p_manifest: { version: 1, game, resources } });
  });
}
