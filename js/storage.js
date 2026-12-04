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

// A remote adapter can implement this same async interface.
export const games = {
  async list() {
    return readLocal('games', []).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async get(id) {
    return (await this.list()).find(game => game.id === id);
  },
  async save(game) {
    const saved = { ...game, updatedAt: new Date().toISOString() };
    const others = (await this.list()).filter(item => item.id !== saved.id);
    writeLocal('games', [saved, ...others]);
    return saved;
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
