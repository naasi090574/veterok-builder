const key = 'veterok-preview:v1:';

export function readLocal(name, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key + name)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeLocal(name, value) {
  localStorage.setItem(key + name, JSON.stringify(value));
}

const pendingPrefix = key + 'pending:';
let database;
let lastRevision = 0;

function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('veterok-preview-projects', 1);
    request.onupgradeneeded = () => {
      for (const name of ['projects', 'preferences', 'collections']) request.result.createObjectStore(name);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch(error => {
    database = undefined;
    throw error;
  });
  return database;
}

async function access(store, mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode, mode === 'readwrite' ? { durability: 'strict' } : {});
    const request = operation(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function readBundle(id) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['projects', 'preferences'], 'readonly');
    const project = transaction.objectStore('projects').get(id);
    const history = transaction.objectStore('preferences').get(`history:${id}`);
    transaction.oncomplete = () => resolve({ stored: project.result, record: history.result });
    transaction.onabort = () => reject(transaction.error);
  });
}

function pending(id) {
  return readLocal('pending:' + id, null);
}

function latest(records) {
  return records.filter(Boolean).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0];
}

function legacyGames() {
  const list = readLocal('games', []);
  return Array.isArray(list) ? list : [];
}

function journals() {
  try {
    return Object.keys(localStorage).filter(name => name.startsWith(pendingPrefix))
      .map(name => pending(name.slice(pendingPrefix.length))).filter(Boolean);
  } catch {
    return [];
  }
}

const libraryKey = 'game-library';
const emptyLibrary = () => ({ folders: {}, details: {}, removed: {}, layout: 'cards' });

export async function libraryState() {
  return await access('preferences', 'readonly', store => store.get(libraryKey)) ?? emptyLibrary();
}

export async function updateLibrary(update) {
  let result, failure;
  try {
    await access('preferences', 'readwrite', store => {
      const request = store.get(libraryKey);
      request.onsuccess = () => {
        result = request.result ?? emptyLibrary();
        try {
          update(result);
          store.put(result, libraryKey);
        } catch (error) {
          failure = error;
          store.transaction.abort();
        }
      };
      return request;
    });
  } catch (error) {
    throw failure ?? error;
  }
  return result;
}

export async function insertLibraryProject(project, details, collections) {
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['projects', 'preferences', 'collections'], 'readwrite', { durability: 'strict' });
    const preferences = tx.objectStore('preferences');
    const request = preferences.get(libraryKey);
    request.onsuccess = () => {
      const library = request.result ?? emptyLibrary();
      library.details[project.id] = details;
      preferences.put(library, libraryKey);
      tx.objectStore('projects').add(project, project.id);
      for (const [type, state] of Object.entries(collections)) {
        if (state) tx.objectStore('collections').put(state, `${project.id}:${type}`);
      }
    };
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  return project;
}

export async function eraseFromTrash(ids) {
  const erased = new Set();
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction(['projects', 'preferences', 'collections'], 'readwrite', { durability: 'strict' });
    const preferences = transaction.objectStore('preferences');
    const request = preferences.get(libraryKey);
    request.onsuccess = () => {
      const library = request.result ?? emptyLibrary();
      for (const id of ids) {
        if (!Object.hasOwn(library.details, id) || !library.details[id].trashedAt) continue;
        Object.defineProperty(library.removed, id, { value: true, enumerable: true });
        erased.add(id);
        delete library.details[id];
        transaction.objectStore('projects').delete(id);
        preferences.delete(`history:${id}`);
        preferences.delete(`backups:${id}`);
        for (const type of ['dynamic', 'static']) transaction.objectStore('collections').delete(`${id}:${type}`);
      }
      preferences.put(library, libraryKey);
    };
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
  try {
    for (const id of erased) {
      localStorage.removeItem(pendingPrefix + id);
      localStorage.removeItem(key + 'pending-history:' + id);
    }
    const legacy = legacyGames();
    if (legacy.some(item => erased.has(item.id))) writeLocal('games', legacy.filter(item => !erased.has(item.id)));
    if (erased.has(readLocal('last-project', null))) localStorage.removeItem(key + 'last-project');
  } catch { /* IndexedDB tombstones exclude inaccessible legacy rows. */ }
}

function unavailable(library, id) {
  return Object.hasOwn(library.removed, id) ||
    (Object.hasOwn(library.details, id) && !!library.details[id].trashedAt);
}

// IndexedDB stores the complete project. A synchronous metadata journal
// bridges navigation or reload before the IndexedDB transaction completes.
export const games = {
  async list({ trash = false } = {}) {
    const [records, library] = await Promise.all([access('projects', 'readonly', store => store.getAll()), libraryState()]);
    const byId = new Map();
    for (const item of [...legacyGames(), ...records, ...journals()]) {
      if (Object.hasOwn(library.removed, item.id) || unavailable(library, item.id) !== trash) continue;
      byId.set(item.id, latest([item, byId.get(item.id)]));
    }
    return [...byId.values()].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  },
  async open(id) {
    if (unavailable(await libraryState(), id)) return { blocked: true };
    const [{ stored, record }, { emptyHistory, recordHistory }] = await Promise.all([
      readBundle(id).catch(() => ({})), import('./project-history.js')
    ]);
    const game = latest([stored, pending(id), legacyGames().find(item => item.id === id)]);
    const inTransit = readLocal('pending-history:' + id, null);
    const compatible = record?.updatedAt === stored?.updatedAt;
    let history = compatible ? record?.history ?? emptyHistory() : emptyHistory();
    if (game && inTransit?.updatedAt === game.updatedAt) history = inTransit.history;
    else if (stored && game && game !== stored) history = recordHistory(history, stored, game, 'Восстановление автосохранения');
    return { game, history, needsCheckpoint: !!game && game !== stored,
      historyChangedElsewhere: !!record && !compatible && inTransit?.updatedAt !== game?.updatedAt };
  },
  async get(id) {
    if (unavailable(await libraryState(), id)) return null;
    const stored = await access('projects', 'readonly', store => store.get(id)).catch(() => null);
    return latest([stored, pending(id), legacyGames().find(item => item.id === id)]);
  },
  async last() {
    const id = readLocal('last-project', null) ??
      await access('preferences', 'readonly', store => store.get('last')).catch(() => null);
    if (id && !unavailable(await libraryState(), id)) return id;
    return (await this.list())[0]?.id;
  },
  async remember(id) {
    try { writeLocal('last-project', id); } catch { /* IndexedDB is the fallback. */ }
    await access('preferences', 'readwrite', store => store.put(id, 'last'));
  },
  checkpoint(game, history) {
    lastRevision = Math.max(Date.now(), lastRevision + 1, (Date.parse(game.updatedAt) || 0) + 1, (Date.parse(pending(game.id)?.updatedAt) || 0) + 1);
    const snapshot = { ...structuredClone(game), updatedAt: new Date(lastRevision).toISOString() };
    const record = history ? { updatedAt: snapshot.updatedAt, history: structuredClone(history) } : null;
    const historyKey = 'pending-history:' + game.id;
    let journaled = false;
    try {
      writeLocal('pending:' + game.id, snapshot);
      if (record) writeLocal(historyKey, record);
      journaled = true;
    } catch { /* IndexedDB is authoritative when the journal has no room. */ }
    const saved = openDatabase().then(db => new Promise((resolve, reject) => {
      const transaction = db.transaction(['projects', 'preferences'], 'readwrite', { durability: 'strict' });
      const projects = transaction.objectStore('projects');
      const library = transaction.objectStore('preferences').get(libraryKey);
      const previous = projects.get(snapshot.id);
      previous.onsuccess = () => {
        if (Object.hasOwn(library.result?.removed ?? {}, snapshot.id)) {
          transaction.abort();
          return;
        }
        if (!previous.result || latest([snapshot, previous.result]) === snapshot) {
          projects.put(snapshot, snapshot.id);
          if (record) transaction.objectStore('preferences').put(record, `history:${snapshot.id}`);
        }
      };
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
    })).then(() => {
      try {
        if (pending(game.id)?.updatedAt === snapshot.updatedAt) localStorage.removeItem(pendingPrefix + game.id);
        if (readLocal(historyKey, null)?.updatedAt === snapshot.updatedAt) localStorage.removeItem(key + historyKey);
      } catch { /* Leave the recovery journal. */ }
      return snapshot;
    });
    return { journaled, saved };
  },
  async backups(id) {
    return await access('preferences', 'readonly', store => store.get(`backups:${id}`)) ?? [];
  },
  async backup(game, label, selected = []) {
    const copy = { id: crypto.randomUUID(), game: structuredClone(game), label, selected: [...selected], at: Date.now() };
    await access('preferences', 'readwrite', store => {
      const name = `backups:${game.id}`;
      const previous = store.get(name);
      previous.onsuccess = () => store.put([copy, ...(previous.result ?? [])].slice(0, 10), name);
      return previous;
    });
    return copy;
  },
  collection(id, type) {
    return access('collections', 'readonly', store => store.get(`${id}:${type}`));
  },
  saveCollection(id, type, state) {
    return access('collections', 'readwrite', store => store.put(state, `${id}:${type}`));
  }
};

export function storePreview(game) {
  sessionStorage.setItem(key + 'preview', JSON.stringify(game));
}

export function getPreview() {
  try {
    return JSON.parse(sessionStorage.getItem(key + 'preview'));
  } catch {
    return null;
  }
}

const emptyMaterials = () => ({ items: {}, folders: {}, files: {}, layout: 'cards' });
export async function readMaterials() {
  return await access('preferences', 'readonly', store => store.get('material-library')) ?? emptyMaterials();
}

export async function updateMaterials(update) {
  let result, failure;
  try {
    await access('preferences', 'readwrite', store => {
      const request = store.get('material-library');
      request.onsuccess = () => {
        const state = request.result ?? emptyMaterials();
        try {
          result = update(state);
          store.put(state, 'material-library');
        } catch (error) {
          failure = error;
          store.transaction.abort();
        }
      };
      return request;
    });
  } catch (error) { throw failure ?? error; }
  return result;
}

// Per-account sync checkpoints are separate from the local game and its undo history.
export function cloudCheckpoint(owner, project) {
  return access('preferences', 'readonly', store => store.get(`cloud:${owner}:${project}`));
}

export function saveCloudCheckpoint(owner, project, checkpoint) {
  return access('preferences', 'readwrite', store => store.put(checkpoint, `cloud:${owner}:${project}`));
}
