import { collectionDialog } from './collection.js';
import { exportMaterials, importMaterials, materialDownload } from './material-archive.js';
import { addMaterials, materialAccept, materialBlob, materialCategories, materialHashes, materialUsage, storeMaterial, validateMaterial } from './material-store.js';
import { imageUrl, prepareFont, prepareImages } from './images.js';
import { escape } from './scene.js';
import { family } from './decor.js';
import { games, readMaterials, updateMaterials } from './storage.js';

const button = (action, label) => `<button class="button secondary" type="button" data-material-action="${action}">${label}</button>`;
const option = (id, name) => `<option value="${escape(id)}">${escape(name)}</option>`;
const categories = Object.entries(materialCategories).map(([id, name]) => option(id, name)).join('');
const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });

function foldersFor(state) {
  function branch(parent, prefix = '', seen = new Set()) {
    return Object.values(state.folders).filter(item => item.parent === parent && !seen.has(item.id)).sort((a, b) =>
      collator.compare(a.name, b.name)).map(item => {
      seen.add(item.id);
      return option(item.id, prefix + item.name) + branch(item.id, prefix + '— ', seen);
    }).join('');
  }
  return option('', 'Общий раздел') + branch('');
}

function download({ name, blob }) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function collectMaterials(results, category, newFolder) {
  const hashes = await materialHashes();
  const entries = [];
  for (const { name, blob } of results) entries.push(await storeMaterial({ kind: 'image', image: { name, blob }, name }, hashes, { intent: 'crop' }));
  const ids = await addMaterials(entries, { category, newFolder });
  return ids.map((id, index) => ({ ...entries[index], id }));
}

function preview(item) {
  if (item.kind === 'image') return `<div class="material-preview checker"><img src="${escape(imageUrl(item.asset))}" alt=""></div>`;
  if (item.kind === 'font') return `<div class="material-preview material-font" style="font-family:${escape(family(item.asset))}">Ветерок · Аа Бб Вв</div>`;
  return '<div class="material-preview material-audio">Аудиофайл</div>';
}

function mountCatalog(root, { accept, multiple = true, choose } = {}) {
  const picking = !!choose;
  let state, closed = false, busy = false, modal, collection, sound, soundUrl;
  let selected = new Set();
  root.innerHTML = `
    <div class="page-heading"><div><h1>${picking ? 'Выбрать из моих материалов' : 'Мои материалы'}</h1>
    <p>Изображения, звуки и шрифты для повторного использования</p></div>
    ${picking ? button('close', 'Закрыть') : '<div class="library-actions">' + button('upload', 'Загрузить с компьютера') +
      button('split', 'Разделить коллекцию') + '</div>'}</div>
    <p data-material-status role="status">Загрузка…</p>
    <section class="card library-toolbar" data-material-tools>
      ${picking ? '' : `<div class="library-actions">${button('folder', 'Новая папка')}${button('export', 'Резервная копия библиотеки')}
        ${button('export-folder', 'Экспорт папки')}<label class="button secondary library-import">Импорт библиотеки<input type="file" data-material-import accept=".json,application/json"></label></div>`}
      <div class="library-filters"><label>Поиск<input data-material-filter="q" type="search" placeholder="Название или теги"></label>
      <label>Категория<select aria-label="Категория" data-material-filter="category">${option('', 'Все категории')}${categories}</select></label>
      <label>Папка<select aria-label="Папка" data-material-filter="folder"></select></label>
      <label>Сортировка<select aria-label="Сортировка" data-material-filter="sort">${option('recent', 'Сначала новые')}${option('title', 'По названию')}${option('category', 'По категории')}</select></label>
      <label>Вид<select aria-label="Вид" data-material-filter="layout">${option('cards', 'Миниатюры')}${option('list', 'Список')}</select></label></div>
      <div class="library-actions"><label><input type="checkbox" data-material-filter="favorite"> Только избранное</label>
      <span data-material-selected></span>${picking ? button('choose', 'Добавить выбранные') :
      button('move', 'Переместить выбранные') + button('download', 'Скачать выбранные') + button('delete', 'Удалить выбранные')}</div>
    </section>
    <div data-material-list class="library-cards"></div>`;
  const q = selector => root.querySelector(selector);
  const filter = name => q(`[data-material-filter="${name}"]`);
  const report = value => { if (!closed) q('[data-material-status]').textContent = value; };

  function stop() {
    sound?.pause();
    if (soundUrl) URL.revokeObjectURL(soundUrl);
    sound = soundUrl = null;
  }

  function render() {
    if (closed) return;
    const term = filter('q').value.trim().toLocaleLowerCase('ru');
    const folder = filter('folder').value, category = filter('category').value, sort = filter('sort').value;
    const items = Object.values(state.items).filter(item => (!accept || accept(item)) &&
      (folder === '*' || item.folder === folder) && (!category || category === item.category) &&
      (!filter('favorite').checked || item.favorite) && (!term || `${item.name} ${item.tags}`.toLocaleLowerCase('ru').includes(term)));
    items.sort((a, b) => sort === 'recent' ? b.createdAt.localeCompare(a.createdAt) :
      sort === 'category' ? collator.compare(materialCategories[a.category], materialCategories[b.category]) || collator.compare(a.name, b.name) :
      collator.compare(a.name, b.name));
    const list = q('[data-material-list]');
    list.className = filter('layout').value === 'list' ? 'library-list' : 'library-cards';
    list.innerHTML = items.map(item => `<article class="card library-game material-card" data-material-id="${item.id}">
      ${preview(item)}<div class="game-card-body"><h2>${escape(item.name)}</h2><p>${materialCategories[item.category]} ${item.tags ? '· ' + escape(item.tags) : ''}</p>
      <div class="library-actions"><label><input type="${picking && !multiple ? 'radio' : 'checkbox'}" name="material-choice" data-material-check
        aria-label="Выбрать ${escape(item.name)}" ${selected.has(item.id) ? 'checked' : ''}> Выбрать</label>
      ${item.kind === 'audio' ? button('play', 'Слушать') + button('stop', 'Остановить') : button('preview', 'Просмотр')}
      ${picking ? '' : button('edit', 'Изменить') + button('one-download', 'Скачать') + button('one-delete', 'Удалить') +
        `<button class="button secondary" type="button" data-material-action="favorite" aria-pressed="${item.favorite}">${item.favorite ? '★ В избранном' : '☆ В избранное'}</button>`}
      </div></div></article>`).join('') || '<p class="card library-empty">Нет материалов по этому запросу.</p>';
    selection();
  }

  function selection() {
    q('[data-material-selected]').textContent = `Выбрано: ${selected.size}`;
    for (const key of ['choose', 'move', 'download', 'delete']) {
      const control = q(`[data-material-action=${key}]`);
      if (control) control.disabled = !selected.size;
    }
  }

  async function refresh() {
    state = await readMaterials();
    if (closed) return;
    const previous = filter('folder').value || (filter('folder').options.length ? '' : '*');
    filter('folder').innerHTML = option('*', 'Все папки') + foldersFor(state);
    filter('folder').value = previous === '*' || !previous || state.folders[previous] ? previous : '*';
    if (!picking) filter('layout').value = state.layout;
    const files = Object.values(state.items);
    await prepareImages([], files.filter(item => item.kind !== 'audio').map(item => item.asset));
    await Promise.allSettled(files.filter(item => item.kind === 'font').map(item => prepareFont(item.asset)));
    selected = new Set([...selected].filter(id => state.items[id]));
    render();
  }

  async function run(action, message = '', reload = true) {
    if (closed || busy) return false;
    busy = true;
    try {
      await action();
      if (reload) await refresh();
      report(message);
      return true;
    } catch (error) {
      report(error?.message || 'Не удалось сохранить материалы.');
      return false;
    } finally { busy = false; }
  }

  function form(title, content, submit) {
    modal?.close();
    const dialog = document.createElement('dialog');
    modal = dialog;
    dialog.className = 'card library-dialog';
    dialog.innerHTML = `<form><h2>${title}</h2>${content}<div class="library-actions"><button class="button primary">Сохранить</button>
      ${button('cancel-form', 'Отмена')}</div><p role="status"></p></form>`;
    document.body.append(dialog);
    dialog.querySelector('[data-material-action=cancel-form]').onclick = () => dialog.close();
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.querySelector('form').onsubmit = async event => {
      event.preventDefault();
      const submitButton = dialog.querySelector('.primary');
      submitButton.disabled = true;
      if (await run(() => submit(new FormData(event.target)), 'Изменения сохранены.')) dialog.close();
      else dialog.querySelector('[role=status]').textContent = q('[data-material-status]').textContent;
      submitButton.disabled = false;
    };
    dialog.showModal();
    return dialog;
  }

  const itemFields = (item = {}, required = true) =>
    `<label>Название<input name="name" maxlength="120" value="${escape(item.name ?? '')}" ${required ? 'required' : ''}></label>
     <label>Теги<input name="tags" maxlength="300" value="${escape(item.tags ?? '')}"></label>
     <label>Категория<select name="category">${required ? '' : option('', 'Определить автоматически')}${categories}</select></label>`;

  function upload(dropped) {
    const dialog = form('Загрузить материалы', (dropped ? `<p>Выбрано файлов: ${dropped.length}</p>` :
      `<label>Файлы<input type="file" name="files" multiple required accept="${materialAccept}"></label>`) + itemFields({}, false) +
      '<label class="checkbox"><input type="checkbox" name="optimize" checked> Оптимизировать игровые изображения</label>', async data => {
      const files = dropped ?? data.getAll('files');
      const hashes = await materialHashes();
      const entries = [];
      const failures = [];
      for (const file of files) {
        try {
          const entry = await storeMaterial(await validateMaterial(file), hashes, { optimize: data.has('optimize'), intent: data.get('category') === 'background' ? 'background' : 'object' });
          const title = data.get('name').trim();
          if (title) entry.name = files.length === 1 ? title : `${title} · ${entry.name}`.slice(0, 120);
          entries.push(entry);
        } catch { failures.push(file.name); }
      }
      if (!entries.length) throw new Error(`Не удалось открыть файлы: ${failures.join(', ')}`);
      await addMaterials(entries, { tags: data.get('tags').trim(), category: data.get('category'), folder: filter('folder').value });
      if (failures.length) alert(`Часть файлов пропущена: ${failures.join(', ')}`);
    });
    dialog.querySelector('[name=category]').value = filter('category').value;
  }

  root.addEventListener('input', event => { if (event.target === filter('q') && state) render(); });
  root.addEventListener('change', event => {
    const field = event.target;
    if (field.hasAttribute('data-material-check')) {
      const id = field.closest('[data-material-id]').dataset.materialId;
      if (picking && !multiple) selected.clear();
      if (field.checked) selected.add(id);
      else selected.delete(id);
      selection();
    } else if (field.hasAttribute('data-material-import')) {
      const file = field.files[0];
      field.value = '';
      if (file) run(() => importMaterials(file), 'Архив добавлен отдельными записями.');
    } else if (state && field.dataset.materialFilter && field !== filter('q')) {
      if (!picking && field === filter('layout')) run(() => updateMaterials(state => { state.layout = field.value; }));
      else render();
    }
  });

  root.addEventListener('click', event => {
    const target = event.target.closest('[data-material-action]');
    if (!target || busy) return;
    const action = target.dataset.materialAction;
    if (action === 'close') { root.close(); return; }
    if (!state) return;
    const id = target.closest('[data-material-id]')?.dataset.materialId;
    const item = state.items[id];
    const group = [...selected].map(key => state.items[key]).filter(Boolean);
    switch (action) {
      case 'upload': upload(); break;
      case 'split':
        collection = collectionDialog('dynamic', null, { load: () => games.collection('material-library', 'dynamic'),
          save: state => games.saveCollection('material-library', 'dynamic', state),
          material: async (items, folder) => { await collectMaterials(items, 'dynamic', folder); await refresh(); } });
        break;
      case 'choose': run(async () => { await choose(group); root.close(); }, '', false); break;
      case 'folder':
        form('Новая папка', `<label>Название папки<input name="name" required maxlength="120"></label>
          <label>Родительская папка<select name="parent">${foldersFor(state)}</select></label>`, data => updateMaterials(state => {
          const id = crypto.randomUUID();
          state.folders[id] = { id, name: data.get('name').trim(), parent: data.get('parent') };
        })).querySelector('[name=parent]').value = filter('folder').value === '*' ? '' : filter('folder').value;
        break;
      case 'edit':
        form('Редактировать материал', itemFields(item), data => updateMaterials(state => {
          Object.assign(state.items[id], { name: data.get('name').trim() || item.name, tags: data.get('tags').trim(), category: data.get('category') });
        })).querySelector('[name=category]').value = item.category;
        break;
      case 'move':
        form('Переместить материалы', `<label>Папка назначения<select name="folder">${foldersFor(state)}</select></label>`, data =>
          updateMaterials(state => {
            for (const { id } of group) if (state.items[id]) state.items[id].folder = data.get('folder');
            selected.clear();
          }));
        break;
      case 'favorite': run(() => updateMaterials(state => { if (state.items[id]) state.items[id].favorite = !item.favorite; })); break;
      case 'one-delete': case 'delete': run(async () => {
        const entries = item ? [item] : group;
        const used = await materialUsage(entries);
        const warning = used.length ? ` Эти материалы используются в играх: ${used.slice(0, 8).join(', ')}. Файлы в играх сохранятся.` : '';
        if (!confirm(`Удалить выбранные материалы из библиотеки (${entries.length})?${warning}`)) return;
        await updateMaterials(state => { for (const { id } of entries) delete state.items[id]; });
        selected.clear();
      }); break;
      case 'play': run(async () => {
        stop();
        const file = await materialBlob(item);
        if (!file) throw new Error('Аудиофайл не найден.');
        soundUrl = URL.createObjectURL(file);
        sound = new Audio(soundUrl);
        await sound.play();
      }, '', false); break;
      case 'stop': stop(); break;
      case 'preview': {
        const dialog = document.createElement('dialog');
        modal = dialog;
        dialog.className = 'card library-dialog material-large';
        dialog.innerHTML = `<h2>${escape(item.name)}</h2>${preview(item)}<form method="dialog"><button class="button secondary">Закрыть</button></form>`;
        document.body.append(dialog);
        dialog.addEventListener('close', () => dialog.remove(), { once: true });
        dialog.showModal();
        break;
      }
      case 'download': case 'one-download': run(async () => download(await materialDownload(item ? [item] : group)), '', false); break;
      case 'export': case 'export-folder': run(async () => {
        const folder = filter('folder').value;
        if (action === 'export-folder' && (!folder || folder === '*')) throw new Error('Выберите папку для экспорта.');
        download({ name: 'Материалы.veterok.json', blob: await exportMaterials(state, action === 'export-folder' ? folder : undefined) });
      }, '', false); break;
    }
  });

  if (!picking) {
    root.addEventListener('dragover', event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); });
    root.addEventListener('drop', event => {
      if (!event.dataTransfer.files.length || !state) return;
      event.preventDefault();
      if (!busy) upload([...event.dataTransfer.files]);
    });
  }
  run(async () => {});
  return () => { closed = true; stop(); modal?.close(); collection?.close(); };
}

export function mountMaterials(root) { return mountCatalog(root); }

export function chooseMaterials(options) {
  const dialog = document.createElement('dialog');
  dialog.className = 'card material-picker';
  dialog.setAttribute('aria-label', 'Выбрать из моих материалов');
  document.body.append(dialog);
  const dispose = mountCatalog(dialog, options);
  dialog.addEventListener('close', () => { dispose(); dialog.remove(); }, { once: true });
  dialog.showModal();
  return dialog;
}
