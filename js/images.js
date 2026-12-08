const urls = new Map();
const remoteUrls = new WeakMap();
let remoteImage;
export function useRemoteImages(reader) { remoteImage = reader; }
let database;
const maxPixels = 16_000_000;
export const imageAccept = '.png,.jpg,.jpeg,.webp,.svg';

function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('veterok-images', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    database = undefined;
    throw error;
  });
  return database;
}

async function access(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('images', mode);
    const request = operation(transaction.objectStore('images'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export function imageUrl(id) {
  return urls.get(id) ?? '';
}

function register(id, blob) {
  if (blob && !urls.has(id)) urls.set(id, URL.createObjectURL(blob));
}

const registeredFonts = new Map();
export async function prepareFont(id) {
  if (!registeredFonts.has(id) && imageUrl(id)) {
    const face = new FontFace(`veterok-${id}`, `url("${imageUrl(id)}")`);
    registeredFonts.set(id, face.load().then(font => document.fonts.add(font)).catch(error => {
      registeredFonts.delete(id);
      throw error;
    }));
  }
  return registeredFonts.get(id);
}

export async function saveFont(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error('Шрифт должен занимать не более 10 МБ.');
  const bytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const signature = String.fromCharCode(...bytes);
  if (!['OTTO', 'true', 'wOFF', 'wOF2', '\x00\x01\x00\x00'].includes(signature)) throw new Error('Выберите шрифт TTF, OTF, WOFF или WOFF2.');
  await new FontFace('veterok-test-font', await file.arrayBuffer()).load();
  const [{ asset }] = await saveImages([{ blob: file, name: file.name }]);
  await prepareFont(asset);
  return asset;
}

export function imageBlob(id) {
  return access('readonly', store => store.get(id));
}

export function projectImageIds(game) {
  return [game.backdrop?.asset, game.breath?.effect?.asset,
    ...Object.values(game.decor ?? {}).flatMap(slot => [slot?.image, slot?.imageOff]),
    ...game.elements.flatMap(element => [element.asset, element.breathExit?.asset])].filter(Boolean);
}

const pendingImages = new Map();
export async function prepareImageIds(ids, fonts = []) {
  await Promise.all([...new Set(ids)].filter(id => id && !urls.has(id)).map(id => {
    if (!pendingImages.has(id)) pendingImages.set(id, (remoteImage ? remoteImage(id) : imageBlob(id))
      .then(blob => {
        if (!remoteImage) return register(id, blob);
        if (!blob) throw new Error('В описании публикации отсутствует материал.');
        if (!remoteUrls.has(blob)) remoteUrls.set(blob, URL.createObjectURL(blob));
        urls.set(id, remoteUrls.get(blob));
      }).finally(() => pendingImages.delete(id)));
    return pendingImages.get(id);
  }));
  await Promise.allSettled([...new Set(fonts)].map(prepareFont));
}

export async function prepareImages(games, extraIds = []) {
  const fonts = [...new Set(games.flatMap(game => Object.keys(game.decor?.fonts ?? {})))];
  await prepareImageIds([...fonts, ...extraIds, ...games.flatMap(projectImageIds)], fonts);
}

export async function restoreCloudImage(id, blob, original, variant) {
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('images', 'readwrite', { durability: 'strict' });
    const store = tx.objectStore('images');
    const insert = (key, value) => {
      const exists = store.getKey(key);
      exists.onsuccess = () => { if (!exists.result) store.add(value, key); };
    };
    insert(id, blob);
    if (original) insert(`original:${id}`, original);
    if (variant) insert(`variant:${id}`, variant);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}

export async function imageVariant(id) {
  return access('readonly', store => store.get(`variant:${id}`));
}

export async function saveImages(images, { intent = 'object', optimize = true } = {}) {
  const optimizer = optimize && images.some(({ blob }) => /^image\//.test(blob.type)) ?
    await import('./image-optimization.js') : null;
  const records = [];
  for (const image of images) {
    const { blob, original } = image;
    const eligible = /^image\//.test(blob.type);
    const variant = eligible && optimizer ? await optimizer.optimizedImage(blob, intent).catch(() => blob) : blob;
    records.push({ ...image, blob: variant, original: original ?? (variant !== blob ? blob : undefined),
      id: crypto.randomUUID(), variant: eligible ? { optimized: optimize, intent } : null });
  }
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction('images', 'readwrite');
    const store = transaction.objectStore('images');
    for (const { id, blob, original, variant } of records) {
      store.put(blob, id);
      if (variant) store.put(variant, `variant:${id}`);
      if (original) store.put(original, `original:${id}`);
    }
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
  return records.map(({ id, blob, name }) => {
    register(id, blob);
    return { asset: id, name };
  });
}

const svgTags = new Set('svg g path circle ellipse rect line polyline polygon defs linearGradient radialGradient stop clipPath mask title desc'.split(' '));
const svgAttributes = new Set(('xmlns viewBox width height x y x1 y1 x2 y2 cx cy r rx ry fx fy fr d points transform ' +
  'fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-opacity stroke-miterlimit stroke-dasharray ' +
  'stroke-dashoffset opacity id clip-path clip-rule mask gradientUnits gradientTransform spreadMethod offset stop-color stop-opacity ' +
  'preserveAspectRatio maskUnits maskContentUnits clipPathUnits color').split(' '));

async function safeSvg(file) {
  const source = await file.text();
  const document = new DOMParser().parseFromString(source, 'image/svg+xml');
  const root = document.documentElement;
  const svgNamespace = 'http://www.w3.org/2000/svg';
  if (/<!DOCTYPE|<\?/i.test(source.replace(/^\s*<\?xml[^?]*\?>/, '')) || root.localName !== 'svg' || root.namespaceURI !== svgNamespace) {
    throw new Error('Некорректный SVG.');
  }
  for (const node of [root, ...root.querySelectorAll('*')]) {
    if (node.namespaceURI !== svgNamespace || !svgTags.has(node.localName)) throw new Error('SVG содержит неподдерживаемые элементы.');
    for (const { name, value } of node.attributes) {
      if (!svgAttributes.has(name) || (/url\s*\(/i.test(value) && !/^url\(#[\w.-]+\)$/i.test(value.trim()))) {
        throw new Error('SVG содержит внешние ссылки или неподдерживаемые атрибуты.');
      }
    }
  }
  return new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' });
}

export function png(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob);
    else reject(new Error('Не удалось создать PNG.'));
  }, 'image/png'));
}

export function bitmapCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export async function readImage(file, { pixels = true } = {}) {
  if (file.size > 20 * 1024 * 1024) throw new Error('Размер файла превышает 20 МБ.');
  const extension = file.name.split('.').pop().toLowerCase();
  const types = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...bytes);
  const detected = signature.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png'
    : bytes[0] === 255 && bytes[1] === 216 ? 'image/jpeg'
    : signature.startsWith('RIFF') && signature.slice(8) === 'WEBP' ? 'image/webp' : '';
  if (extension !== 'svg' && (!detected || detected !== types[extension])) throw new Error('Поддерживаются PNG, JPG, WebP и безопасные SVG.');
  const blob = extension === 'svg' ? await safeSvg(file) : file.slice(0, file.size, detected);
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > maxPixels ||
        Math.max(image.naturalWidth, image.naturalHeight) > 8192) {
      throw new Error('Изображение слишком большое: до 16 мегапикселей и 8192 пикселей по стороне.');
    }
    const name = file.name.replace(/\.[^.]+$/, '');
    if (!pixels && extension !== 'svg') return { blob, name };
    const canvas = bitmapCanvas(image.naturalWidth, image.naturalHeight);
    canvas.getContext('2d').drawImage(image, 0, 0);
    return { canvas, blob: extension === 'svg' ? await png(canvas) : blob, original: extension === 'svg' ? file : undefined, name };
  } finally {
    URL.revokeObjectURL(url);
  }
}
