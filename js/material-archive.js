import { base64, unbase64 } from './game-archive.js';
import { descendantIds } from './game-library-store.js';
import { digestBytes, materialCategories, materialFilename, materialHashes, materialOriginal, storeMaterial, validateMaterial } from './material-store.js';
import { updateMaterials } from './storage.js';
import { zipFiles } from './zip.js';

const limit = 128 * 1024 * 1024;
const hash = text => digestBytes(new TextEncoder().encode(text));

export async function materialDownload(items) {
  const files = [];
  const names = new Set();
  for (const item of items) {
    const blob = await materialOriginal(item);
    if (!blob) throw new Error('Файл материала недоступен.');
    const filename = await materialFilename(item, blob);
    const dot = filename.lastIndexOf('.');
    let name = filename;
    for (let count = 2; names.has(name); count++) name = `${filename.slice(0, dot)} (${count})${filename.slice(dot)}`;
    names.add(name);
    files.push({ name, blob });
  }
  return files.length === 1 ? files[0] : { name: 'Материалы.zip', blob: await zipFiles(files) };
}

export async function exportMaterials(state, folder) {
  const subset = folder ? descendantIds(state.folders, folder) : null;
  const folders = Object.values(state.folders).filter(item => !subset || subset.has(item.id));
  const items = Object.values(state.items).filter(item => !subset || subset.has(item.folder));
  const files = [];
  const indexes = new Map();
  const records = [];
  let size = 0;
  for (const item of items) {
    const key = `${item.kind}:${item.asset}`;
    if (!indexes.has(key)) {
      const file = await materialOriginal(item);
      if (!file) throw new Error('Файл материала недоступен.');
      size += file.size;
      if (size > limit * .7) throw new Error('Архив превышает 128 МБ. Экспортируйте папки по отдельности.');
      indexes.set(key, files.length);
      files.push({ name: await materialFilename(item, file), data: base64(new Uint8Array(await file.arrayBuffer())) });
    }
    const { name, category, tags, favorite, folder } = item;
    records.push({ name, category, tags, favorite, folder, file: indexes.get(key) });
  }
  const payload = JSON.stringify({ folders, items: records, files });
  return new Blob([JSON.stringify({ type: 'veterok-materials', version: 1, checksum: await hash(payload), payload })], { type: 'application/json' });
}

export async function importMaterials(file) {
  if (file.size > limit) throw new Error('Архив превышает 128 МБ.');
  let archive;
  try { archive = JSON.parse(await file.text()); } catch { throw new Error('Архив не читается.'); }
  if (archive?.type !== 'veterok-materials' || archive.version !== 1 || typeof archive.payload !== 'string' ||
      await hash(archive.payload) !== archive.checksum) throw new Error('Архив повреждён или его версия не поддерживается.');
  const { folders, items, files } = JSON.parse(archive.payload);
  if (![folders, items, files].every(list => Array.isArray(list) && list.length <= 10000)) throw new Error('Неверная структура архива.');
  const folderIds = new Map();
  for (const folder of folders) {
    if (typeof folder?.id !== 'string' || typeof folder.name !== 'string' || typeof folder.parent !== 'string' ||
        folderIds.has(folder.id)) throw new Error('Повреждены сведения о папках.');
    folderIds.set(folder.id, crypto.randomUUID());
  }
  if (items.some(item => !item || typeof item.name !== 'string' || typeof item.tags !== 'string' ||
      !Object.hasOwn(materialCategories, item.category) || !Number.isInteger(item.file) || !files[item.file])) throw new Error('Повреждены сведения о материалах.');
  const originalFolders = new Map(folders.map(folder => [folder.id, folder]));
  for (const folder of folders) {
    const visited = new Set([folder.id]);
    let parent = folder.parent;
    while (originalFolders.has(parent)) {
      if (visited.has(parent)) throw new Error('Повреждена структура вложенных папок.');
      visited.add(parent);
      parent = originalFolders.get(parent).parent;
    }
  }
  const verified = [];
  for (const entry of files) {
    if (typeof entry?.name !== 'string' || typeof entry.data !== 'string') throw new Error('Повреждён файл в архиве.');
    verified.push(await validateMaterial(new File([unbase64(entry.data)], entry.name)));
  }
  const hashes = await materialHashes();
  const stored = [];
  for (const item of verified) stored.push(await storeMaterial(item, hashes));
  await updateMaterials(state => {
    for (const folder of folders) {
      const id = folderIds.get(folder.id);
      state.folders[id] = { id, name: folder.name.slice(0, 120), parent: folderIds.get(folder.parent) ?? '' };
    }
    state.files ??= {};
    for (const item of items) {
      const id = crypto.randomUUID();
      const entry = stored[item.file];
      state.files[entry.hash] = entry;
      state.items[id] = { ...entry, id, name: item.name.slice(0, 120), category: item.category, tags: item.tags.slice(0, 300),
        favorite: !!item.favorite, folder: folderIds.get(item.folder) ?? '', createdAt: new Date().toISOString() };
    }
  });
}
