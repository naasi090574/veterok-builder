import { audioBlob, inspectAudio, saveAudio } from './audio-store.js';
import { imageBlob, projectImageIds, readImage, saveImages, saveFont } from './images.js';
import { addProject, collectionTypes, methodFields } from './game-library-store.js';
import { games } from './storage.js';
import { categories, formats } from './model.js';

const limit = 128 * 1024 * 1024;
const signature = 'veterok-game';
const imageExt = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
const encoder = new TextEncoder();
const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))),
  byte => byte.toString(16).padStart(2, '0')).join('');

function archiveDetails(details) {
  return Object.fromEntries(['description', 'comments', 'category', 'cover', 'coverAsset', ...Object.keys(methodFields)]
    .filter(key => typeof details[key] === 'string').map(key => [key, details[key].slice(0, 3000)]));
}

export function base64(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return btoa(binary);
}

export const unbase64 = value => Uint8Array.fromBase64 ? Uint8Array.fromBase64(value, { lastChunkHandling: 'strict' }) :
  Uint8Array.from(atob(value), char => char.charCodeAt(0));
const arrays = { Uint8Array, Uint8ClampedArray, Uint16Array, Int16Array, Uint32Array, Int32Array };

async function encode(value, binaries) {
  if (ArrayBuffer.isView(value)) {
    if (!binaries.has(value)) binaries.set(value, binaries.size);
    return { $array: binaries.get(value) };
  }
  if (value instanceof Blob) return {
    $file: base64(new Uint8Array(await value.arrayBuffer())), type: value.type, name: value.name ?? ''
  };
  if (Array.isArray(value)) return Promise.all(value.map(item => encode(item, binaries)));
  if (value && typeof value === 'object') return Object.fromEntries(await Promise.all(
    Object.entries(value).map(async ([key, item]) => [key, await encode(item, binaries)])));
  return value;
}

function decode(value, binaries, depth = 0) {
  if (depth > 30) throw new Error('Некорректная структура резервной копии.');
  if (Array.isArray(value)) return value.map(item => decode(item, binaries, depth + 1));
  if (!value || typeof value !== 'object') return value;
  if (Object.hasOwn(value, '$array')) {
    if (!Number.isInteger(value.$array) || !binaries[value.$array]) throw new Error('Повреждена маска изображения.');
    return binaries[value.$array];
  }
  if (Object.hasOwn(value, '$file')) {
    if (typeof value.$file !== 'string' || typeof value.name !== 'string' || typeof value.type !== 'string') throw new Error('Повреждён файл в архиве.');
    const { $file, type, name } = value;
    return new File([unbase64($file)], name, { type });
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('В резервной копии есть недопустимое поле.');
    return [key, decode(item, binaries, depth + 1)];
  }));
}

function references(project, details) {
  return {
    images: new Set([...projectImageIds(project), details.coverAsset].filter(Boolean)),
    fonts: new Set(Object.keys(project.decor?.fonts ?? {})),
    audio: new Set((project.audio?.library ?? []).map(item => item.asset))
  };
}

export async function exportGame(project, metadata) {
  const details = archiveDetails(metadata);
  const refs = references(project, details);
  const media = {};
  let bytes = 0;
  for (const [kind, ids] of Object.entries(refs)) {
    media[kind] = {};
    for (const id of ids) {
      const file = await (kind === 'audio' ? audioBlob(id) : imageBlob(id));
      if (!file) throw new Error('Часть материалов недоступна в этом браузере.');
      const original = kind === 'images' ? await imageBlob(`original:${id}`) : null;
      bytes += file.size + (original?.size ?? 0);
      if (bytes > limit * .7) throw new Error('Резервная копия превышает 128 МБ.');
      media[kind][id] = { file, original };
    }
  }
  const collections = Object.fromEntries(await Promise.all(collectionTypes.map(async type => [type, await games.collection(project.id, type)])));
  for (const state of Object.values(collections)) {
    bytes += (state?.file?.size ?? 0) + (state?.pieces ?? []).reduce((total, item) => total + item.blob.size, 0);
  }
  if (bytes > limit * .7) throw new Error('Резервная копия превышает 128 МБ.');
  const binaries = new Map();
  const data = await encode({ project, details, media, collections }, binaries);
  for (const array of binaries.keys()) bytes += array.byteLength;
  if (bytes > limit * .7) throw new Error('Резервная копия превышает 128 МБ.');
  const payload = JSON.stringify({ data, arrays: [...binaries.keys()].map(array =>
    ({ type: array.constructor.name, bytes: base64(new Uint8Array(array.buffer, array.byteOffset, array.byteLength)) })) });
  const file = new Blob([JSON.stringify({ signature, version: 1, checksum: await digest(payload), payload })], { type: 'application/json' });
  if (file.size > limit) throw new Error('Резервная копия превышает 128 МБ.');
  return file;
}

function validate(project) {
  if (!project || project.schemaVersion !== 1 || typeof project.title !== 'string' || !project.title.trim() ||
      !Object.hasOwn(formats, project.format) || !Array.isArray(project.elements) || project.elements.length > 2000 ||
      project.elements.some(item => !item || typeof item.id !== 'string' || !Object.hasOwn(categories, item.type) ||
        typeof item.text !== 'string' || ['x', 'y', 'size', 'rotation', 'opacity'].some(key => !Number.isFinite(item[key]))) ||
      new Set(project.elements.map(item => item.id)).size !== project.elements.length ||
      (project.audio?.library !== undefined && !Array.isArray(project.audio.library))) throw new Error('Формат проекта не поддерживается.');
}

function replaceAssets(project, ids) {
  function replace(record, keys) {
    for (const key of keys) if (ids.has(record?.[key])) record[key] = ids.get(record[key]);
  }
  replace(project.backdrop, ['asset']);
  replace(project.breath?.effect, ['asset']);
  if (project.decor?.fonts) {
    project.decor.fonts = Object.fromEntries(Object.entries(project.decor.fonts).map(([id, name]) => [ids.get(id), name]));
  }
  for (const slot of Object.values(project.decor ?? {})) replace(slot, ['image', 'imageOff', 'font']);
  for (const item of project.elements) {
    replace(item, ['asset']);
    replace(item.breathExit, ['asset']);
    replace(item.textStyle, ['font']);
  }
  for (const sound of project.audio?.library ?? []) replace(sound, ['asset']);
  return project;
}

async function validateCollection(state) {
  if (!state) return;
  if (state.version !== 1 || !(state.file instanceof File) || !Array.isArray(state.pieces) || state.pieces.length > 2000 ||
      state.pieces.some(piece => !(piece?.blob instanceof Blob) || !piece.box ||
        ['x', 'y', 'w', 'h'].some(key => !Number.isFinite(piece.box[key])))) throw new Error('Некорректная коллекция изображений.');
  await readImage(state.file, { pixels: false });
  for (const piece of state.pieces) await readImage(new File([piece.blob], 'fragment.png'), { pixels: false });
}

export async function importGame(file) {
  if (file.size > limit) throw new Error('Резервная копия превышает 128 МБ.');
  let raw;
  try { raw = JSON.parse(await file.text()); }
  catch { throw new Error('Файл резервной копии не читается.'); }
  if (raw?.signature !== signature || raw.version !== 1 || typeof raw.payload !== 'string' ||
      await digest(raw.payload) !== raw.checksum) throw new Error('Формат резервной копии не поддерживается или файл повреждён.');
  const packed = JSON.parse(raw.payload);
  if (!Array.isArray(packed?.arrays) || packed.arrays.length > 2000) throw new Error('Повреждена структура резервной копии.');
  const binaries = packed.arrays.map(entry => {
    if (!Object.hasOwn(arrays, entry?.type) || typeof entry.bytes !== 'string') throw new Error('Повреждена маска изображения.');
    const bytes = unbase64(entry.bytes);
    return new arrays[entry.type](bytes.buffer);
  });
  const { project, details: rawDetails, media, collections = {} } = decode(packed.data, binaries);
  validate(project);
  const details = archiveDetails(rawDetails ?? {});
  for (const type of collectionTypes) await validateCollection(collections[type]);
  const ids = new Map();
  const incoming = [];
  for (const [kind, oldIds] of Object.entries(references(project, details))) {
    for (const id of oldIds) {
      const entry = media?.[kind]?.[id];
      if (typeof id !== 'string' || !entry || !(entry.file instanceof Blob) || ids.has(id)) throw new Error('В резервной копии отсутствует материал.');
      ids.set(id, null);
      const { file, original } = entry;
      if (kind === 'images') {
        const ext = imageExt[file.type] ?? 'png';
        const image = await readImage(new File([file], `image.${ext}`), { pixels: false });
        if (original instanceof File && original.size) {
          const originalExt = imageExt[original.type] || (/\.svg$/i.test(original.name) ? 'svg' : null);
          if (!originalExt) throw new Error('В архиве повреждён оригинал изображения.');
          await readImage(new File([original], `original.${originalExt}`), { pixels: false });
          image.original = original;
        }
        incoming.push({ id, kind, value: image });
      } else if (kind === 'audio') {
        incoming.push({ id, kind, value: await inspectAudio(file) });
      } else {
        if (file.size > 10 * 1024 * 1024) throw new Error('Шрифт превышает 10 МБ.');
        await new FontFace('archive-check', await file.arrayBuffer()).load();
        incoming.push({ id, kind, value: new File([file], project.decor.fonts[id]) });
      }
    }
  }
  for (const { id, kind, value } of incoming) {
    if (kind === 'images') ids.set(id, (await saveImages([value], { optimize: false }))[0].asset);
    if (kind === 'fonts') ids.set(id, await saveFont(value));
    if (kind === 'audio') {
      await saveAudio([value]);
      ids.set(id, value.asset);
    }
  }
  if (details.coverAsset) details.coverAsset = ids.get(details.coverAsset);
  return addProject(replaceAssets(project, ids), details, collections, project.title.slice(0, 120));
}
