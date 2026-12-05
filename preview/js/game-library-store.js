import { games, insertLibraryProject } from './storage.js';
import { recordHistory } from './project-history.js';

export const collectionTypes = ['dynamic', 'static'];
export const methodFields = {
  goal: 'Цель упражнения', age: 'Возраст ребёнка', instruction: 'Инструкция для ребёнка',
  advice: 'Рекомендации логопеду', notes: 'Личные методические заметки', tags: 'Теги'
};

export function detailsFor(state, id) {
  return Object.hasOwn(state.details, id) ? state.details[id] : {};
}

export function assignDetails(state, id, fields) {
  Object.defineProperty(state.details, id, {
    value: { ...detailsFor(state, id), ...fields }, writable: true, enumerable: true, configurable: true
  });
}

export async function renameGame(id, title) {
  const { game, history } = await games.open(id);
  if (!game) throw new Error('Игра недоступна.');
  if (game.title === title) return;
  const next = { ...game, title };
  await games.checkpoint(next, recordHistory(history, game, next, 'Переименование игры')).saved;
}

export async function addProject(source, details, collections, title) {
  const now = new Date().toISOString();
  const project = { ...structuredClone(source), id: crypto.randomUUID(), title, createdAt: now, updatedAt: now };
  delete project.editorCollection;
  delete project.publishedAt;
  return insertLibraryProject(project, { ...details, trashedAt: null },
    Object.fromEntries(collectionTypes.map(type => [type, collections[type]])));
}

export async function duplicateGame(source, details = {}, title = `${source.title} (копия)`) {
  const collections = Object.fromEntries(await Promise.all(collectionTypes.map(async type =>
    [type, await games.collection(source.id, type)])));
  return addProject(source, details, collections, title);
}

export function descendantIds(folders, parent) {
  const ids = new Set([parent]);
  const children = [...Object.values(folders)];
  for (const id of ids) for (const child of children) if (child.parent === id) ids.add(child.id);
  return ids;
}
