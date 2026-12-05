export const historyLimit = 100;
const ignoredRoot = new Set(['updatedAt', 'editorCollection']);

export function emptyHistory() {
  return { entries: [], cursor: 0 };
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function equal(a, b) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

// Patches keep asset IDs and changing values only. Blobs stay in the image store.
export function projectPatch(before, after) {
  const changes = [];
  function visit(a, b, path) {
    if (a === b) return;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length === b.length) {
        for (let i = 0; i < a.length; i++) visit(a[i], b[i], [...path, i]);
      } else {
        let start = 0, end = 0;
        while (start < Math.min(a.length, b.length) && equal(a[start], b[start])) start++;
        while (end < Math.min(a.length, b.length) - start && equal(a[a.length - end - 1], b[b.length - end - 1])) end++;
        changes.push({ path, start, before: a.slice(start, a.length - end), after: b.slice(start, b.length - end) });
      }
      return;
    }
    if (object(a) && object(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (!path.length && ignoredRoot.has(key)) continue;
        const previous = Object.hasOwn(a, key), next = Object.hasOwn(b, key);
        if (previous && next) visit(a[key], b[key], [...path, key]);
        else changes.push({
          path: [...path, key],
          before: previous ? { value: a[key] } : null,
          after: next ? { value: b[key] } : null
        });
      }
      return;
    }
    changes.push({ path, before: { value: a }, after: { value: b } });
  }
  visit(before, after, []);
  return structuredClone(changes);
}

function applyPatch(project, patch, forward) {
  for (const change of patch) {
    const { path, start } = change;
    const value = forward ? change.after : change.before;
    if (start !== undefined) {
      const target = path.reduce((node, key) => node[key], project);
      const old = forward ? change.before : change.after;
      target.splice(start, old.length, ...structuredClone(value));
      continue;
    }
    const node = path.slice(0, -1).reduce((parent, key) => parent[key], project);
    const key = path.at(-1);
    if (value) Object.defineProperty(node, key, {
      value: structuredClone(value.value), enumerable: true, writable: true, configurable: true
    });
    else delete node[key];
  }
}

export function recordHistory(history, before, after, label, selectionBefore = [], selectionAfter = []) {
  const patch = projectPatch(before, after);
  if (!patch.length) return history;
  const entries = history.entries.slice(0, history.cursor);
  entries.push({ label, at: Date.now(), patch, selectionBefore, selectionAfter });
  const retained = entries.slice(-historyLimit);
  return { entries: retained, cursor: retained.length };
}

export function travelHistory(project, history, target) {
  if (!Number.isInteger(target) || target < 0 || target > history.entries.length || target === history.cursor) return null;
  const game = structuredClone(project);
  const forward = target > history.cursor;
  let selected;
  for (let i = history.cursor; i !== target; i += forward ? 1 : -1) {
    const entry = history.entries[forward ? i : i - 1];
    applyPatch(game, entry.patch, forward);
    selected = forward ? entry.selectionAfter : entry.selectionBefore;
  }
  return { game, selected, history: { ...history, cursor: target } };
}
