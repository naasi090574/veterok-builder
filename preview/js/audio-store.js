const key = 'veterok-preview-audio';
let database;
export const audioAccept = '.mp3,.wav,.ogg';

function open() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(key, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('files');
      request.result.createObjectStore('catalog', { keyPath: 'asset' });
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); database = undefined; };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch(error => { database = undefined; throw error; });
  return database;
}

async function transaction(names, mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, mode, mode === 'readwrite' ? { durability: 'strict' } : {});
    const request = action(tx);
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(tx.error);
  });
}

export function audioBlob(id) {
  return transaction(['files'], 'readonly', tx => tx.objectStore('files').get(id));
}

export function audioCatalog() {
  return transaction(['catalog'], 'readonly', tx => tx.objectStore('catalog').getAll());
}

export async function inspectAudio(file) {
  if (file.size > 32 * 1024 * 1024) throw new Error('Файл превышает 32 МБ.');
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const head = String.fromCharCode(...bytes);
  const mime = head.startsWith('OggS') ? 'audio/ogg' : head.startsWith('RIFF') && head.slice(8) === 'WAVE' ? 'audio/wav'
    : head.startsWith('ID3') || (bytes[0] === 255 && (bytes[1] & 224) === 224) ? 'audio/mpeg' : '';
  if (!mime) throw new Error('Выберите аудиофайл MP3, WAV или OGG.');
  const blob = file.slice(0, file.size, mime);
  const url = URL.createObjectURL(blob);
  const element = new Audio();
  try {
    const duration = await new Promise((resolve, reject) => {
      element.preload = 'metadata';
      element.onloadedmetadata = () => {
        if (Number.isFinite(element.duration) && element.duration > 0) resolve(element.duration);
        else reject(new Error('Не удалось определить длительность файла.'));
      };
      element.onerror = () => reject(new Error('Браузер не смог открыть аудиофайл.'));
      element.src = url;
    });
    return { asset: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, '').slice(0, 120), duration, blob };
  } finally {
    element.removeAttribute('src');
    element.load();
    URL.revokeObjectURL(url);
  }
}

export function saveAudio(records) {
  return transaction(['files', 'catalog'], 'readwrite', tx => {
    for (const { blob, ...meta } of records) {
      tx.objectStore('files').put(blob, meta.asset);
      tx.objectStore('catalog').put(meta);
    }
  });
}
