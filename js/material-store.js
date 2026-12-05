import { audioBlob, inspectAudio, saveAudio } from './audio-store.js';
import { imageBlob, projectImageIds, readImage, saveFont, saveImages } from './images.js';
import { games, libraryState, readMaterials, updateMaterials } from './storage.js';

export const materialCategories = {
  background: 'Фоны', dynamic: 'Динамические объекты', static: 'Статические объекты',
  characters: 'Герои', decorations: 'Декорации', buttons: 'Кнопки',
  sound: 'Звуки', music: 'Фоновая музыка', voice: 'Голосовые инструкции',
  fonts: 'Шрифты', reward: 'Поощрения', other: 'Прочие материалы'
};
export const materialAccept = '.png,.jpg,.jpeg,.webp,.svg,.mp3,.ogg,.wav,.ttf,.otf,.woff,.woff2';
const imageTypes = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
const soundTypes = { 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/ogg': 'ogg' };
export const categoryFor = kind => ({ image: 'other', audio: 'sound', font: 'fonts' })[kind];
export const materialBlob = item => item.kind === 'audio' ? audioBlob(item.asset) : imageBlob(item.asset);

export async function materialOriginal(item) {
  return (item.kind === 'image' && await imageBlob(`original:${item.asset}`)) || await materialBlob(item);
}

export async function digestBytes(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    byte => byte.toString(16).padStart(2, '0')).join('');
}

function extension(blob, kind) {
  const ext = imageTypes[blob.type] ?? soundTypes[blob.type];
  if (ext || kind !== 'font') return ext ?? 'svg';
  return blob.slice(0, 4).arrayBuffer().then(buffer =>
    ({ OTTO: 'otf', wOFF: 'woff', wOF2: 'woff2' })[String.fromCharCode(...new Uint8Array(buffer))] ?? 'ttf');
}

export async function materialFilename(item, blob) {
  const name = item.name.replace(/[^\p{L}\p{N} _.-]/gu, '_').replace(/^\.+/, '').slice(0, 100) || 'Материал';
  return `${name}.${await extension(blob, item.kind)}`;
}

export async function validateMaterial(file) {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...head);
  const name = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 120) || 'Материал';
  if (['OTTO', 'true', 'wOFF', 'wOF2', '\x00\x01\x00\x00'].some(value => signature.startsWith(value))) {
    if (file.size > 10 * 1024 * 1024) throw new Error('Шрифт превышает 10 МБ.');
    await new FontFace('material-check', await file.arrayBuffer()).load();
    return { kind: 'font', file, name };
  }
  if (/^(OggS|RIFF....WAVE|ID3)/s.test(signature) || (head[0] === 255 && (head[1] & 224) === 224 && head[1] !== 216)) {
    const audio = await inspectAudio(file);
    return { kind: 'audio', audio, name };
  }
  const format = signature.startsWith('\x89PNG\r\n\x1a\n') ? 'png' : head[0] === 255 && head[1] === 216 ? 'jpg' :
    signature.startsWith('RIFF') && signature.slice(8) === 'WEBP' ? 'webp' : 'svg';
  const image = await readImage(new File([file], `${name}.${format}`), { pixels: false });
  return { kind: 'image', image, name };
}

export async function storeMaterial(valid, byHash, { optimize = true, intent = 'object' } = {}) {
  const { kind } = valid;
  const blob = valid.image?.original ?? valid.image?.blob ?? valid.audio?.blob ?? valid.file;
  const variant = kind === 'image' && (!optimize ? 'original' : intent === 'background' ? 'background' : '');
  const hash = `${variant ? `${kind}-${variant}` : kind}:${await digestBytes(await blob.arrayBuffer())}`;
  if (byHash.has(hash)) return { ...byHash.get(hash), name: valid.name };
  let asset;
  if (kind === 'font') asset = await saveFont(valid.file);
  if (kind === 'image') [{ asset }] = await saveImages([valid.image], { optimize, intent });
  if (kind === 'audio') {
    await saveAudio([valid.audio]);
    asset = valid.audio.asset;
  }
  const entry = { asset, kind, hash, name: valid.name, duration: valid.audio?.duration };
  byHash.set(hash, entry);
  return entry;
}

export async function materialHashes() {
  const { files, items } = await readMaterials();
  return new Map([...Object.entries(files ?? {}), ...Object.values(items).filter(item => item.hash).map(item => [item.hash, item])]);
}

export async function addMaterials(entries, { category, tags = '', folder = '', newFolder } = {}) {
  return updateMaterials(state => {
    if (newFolder) {
      const id = crypto.randomUUID();
      state.folders[id] = { id, name: newFolder.slice(0, 120), parent: state.folders[folder] ? folder : '' };
      folder = id;
    }
    const ids = [];
    for (const entry of entries) {
      const item = { ...entry, category: entry.category ?? (category || categoryFor(entry.kind)), tags: entry.tags ?? tags,
        folder: state.folders[folder] ? folder : '', createdAt: new Date().toISOString(), favorite: false };
      if (item.hash) {
        state.files ??= {};
        state.files[item.hash] = { asset: item.asset, kind: item.kind, hash: item.hash, duration: item.duration };
      }
      const existing = Object.values(state.items).find(other => other.asset === item.asset &&
        other.folder === item.folder && other.category === item.category && other.name === item.name);
      const id = existing?.id ?? crypto.randomUUID();
      if (!existing) state.items[id] = { ...item, id };
      ids.push(id);
    }
    return ids;
  });
}

export function projectMaterials(game) {
  const entries = new Map();
  const add = (kind, asset, name, category, duration) => {
    if (asset && !entries.has(`${kind}:${asset}`)) entries.set(`${kind}:${asset}`, { kind, asset, name, category, duration });
  };
  add('image', game.backdrop?.asset, 'Фон игры', 'background');
  for (const item of game.elements) add('image', item.asset, item.text, materialCategories[item.type] ? item.type : 'other');
  for (const [slot, value] of Object.entries(game.decor ?? {})) {
    const category = slot === 'reward' ? 'reward' : 'buttons';
    add('image', value?.image, `Оформление · ${({ breath: 'Подуть', restart: 'Начать заново', sound: 'Звук', counter: 'Счётчик', reward: 'Поощрение' })[slot] ?? 'Изображение'}`, category);
    add('image', value?.imageOff, 'Оформление · Неактивное состояние', category);
  }
  for (const id of projectImageIds(game)) add('image', id, 'Изображение замены', 'other');
  for (const [asset, name] of Object.entries(game.decor?.fonts ?? {})) add('font', asset, name, 'fonts');
  for (const sound of game.audio?.library ?? []) {
    const ref = `custom:${sound.id}`;
    const category = game.audio?.events?.music?.ref === ref ? 'music' :
      Object.values(game.audio?.events ?? {}).some(cue => cue?.ref === ref && cue.voice) ? 'voice' : 'sound';
    add('audio', sound.asset, sound.name, category, sound.duration);
  }
  return [...entries.values()];
}

export async function registerProjectMaterials(entries, options) {
  const prepared = await Promise.all(entries.map(async entry => {
    const blob = await materialOriginal(entry);
    if (!blob) throw new Error('Один из файлов проекта недоступен.');
    return { ...entry, hash: `${entry.kind}:${await digestBytes(await blob.arrayBuffer())}` };
  }));
  return addMaterials(prepared, options);
}

export async function materialUsage(entries) {
  const keys = new Set(entries.map(item => `${item.kind}:${item.asset}`));
  const [active, trash, library] = await Promise.all([games.list(), games.list({ trash: true }), libraryState()]);
  return [...active, ...trash].filter(game => projectMaterials(game).some(item => keys.has(`${item.kind}:${item.asset}`)) ||
    keys.has(`image:${library.details[game.id]?.coverAsset}`)).map(game => game.title);
}
