const key = 'veterok:v1:';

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
    const request = indexedDB.open('veterok-projects', 1);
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

// IndexedDB stores the complete project. A synchronous metadata journal
// bridges navigation or reload before the IndexedDB transaction completes.
export const games = {
  async list() {
    const records = await access('projects', 'readonly', store => store.getAll()).catch(() => []);
    const byId = new Map();
    for (const item of [...legacyGames(), ...records, ...journals()]) {
      byId.set(item.id, latest([item, byId.get(item.id)]));
    }
    return [...byId.values()].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  },
  async open(id) {
    const stored = await access('projects', 'readonly', store => store.get(id)).catch(() => null);
    const game = latest([stored, pending(id), legacyGames().find(item => item.id === id)]);
    return { game, needsCheckpoint: !!game && game !== stored };
  },
  async get(id) {
    return (await this.open(id)).game;
  },
  async last() {
    const id = readLocal('last-project', null) ??
      await access('preferences', 'readonly', store => store.get('last')).catch(() => null);
    if (id) return id;
    return (await this.list())[0]?.id;
  },
  async remember(id) {
    try { writeLocal('last-project', id); } catch { /* IndexedDB is the fallback. */ }
    await access('preferences', 'readwrite', store => store.put(id, 'last'));
  },
  checkpoint(game) {
    lastRevision = Math.max(Date.now(), lastRevision + 1, (Date.parse(game.updatedAt) || 0) + 1, (Date.parse(pending(game.id)?.updatedAt) || 0) + 1);
    const snapshot = { ...structuredClone(game), updatedAt: new Date(lastRevision).toISOString() };
    let journaled = false;
    try {
      writeLocal('pending:' + game.id, snapshot);
      journaled = true;
    } catch { /* The full project is still written to IndexedDB. */ }
    const saved = access('projects', 'readwrite', store => {
      const previous = store.get(snapshot.id);
      previous.onsuccess = () => {
        if (!previous.result || latest([snapshot, previous.result]) === snapshot) store.put(snapshot, snapshot.id);
      };
      return previous;
    }).then(() => {
      if (pending(game.id)?.updatedAt === snapshot.updatedAt) {
        try { localStorage.removeItem(pendingPrefix + game.id); } catch { /* Leave the recovery journal. */ }
      }
      return snapshot;
    });
    return { journaled, saved };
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
