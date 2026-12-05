import { cloud } from './cloud-client.js';
import { cardCloudStatus, enableProjectSync, markCloudMetadata, observeCloudSync, publishProject, scheduleCloudSync, unpublishProject } from './cloud-projects.js';
import { openPublicationLinks, publicationLinks } from './publication-links.js';
import { libraryUnpublishEnabled } from './cloud-config.js';
import { breathModes, breathSettings, makeBreathPlan } from './breath.js';
import { effectiveBreathMode } from './decor.js';
import { exportGame, importGame } from './game-archive.js';
import { assignDetails, descendantIds, detailsFor, duplicateGame, methodFields, renameGame } from './game-library-store.js';
import { icon } from './icons.js';
import { imageAccept, imageUrl, prepareImages, readImage, saveImages } from './images.js';
import { escape, scene } from './scene.js';
import { eraseFromTrash, games, libraryState, updateLibrary } from './storage.js';

const fields = { description: 'Краткое описание', comments: 'Личные комментарии', category: 'Категория', ...methodFields };
const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'medium' });
const date = value => value && Number.isFinite(Date.parse(value)) ? dateFormat.format(new Date(value)) : '—';
const changedAt = (game, details) => [game.updatedAt, details.modifiedAt].filter(Boolean).sort().at(-1);
const russian = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
const option = (value, label, active) => `<option value="${escape(value)}" ${value === active ? 'selected' : ''}>${escape(label)}</option>`;
const textButton = (action, label) => `<button type="button" class="button secondary" data-library-action="${action}">${label}</button>`;

function folderOptions(folders, active = '') {
  const values = [option('', 'Общий раздел', active)];
  function walk(parent, prefix = '', seen = new Set()) {
    for (const folder of Object.values(folders).filter(item => item.parent === parent).sort((a, b) => russian.compare(a.name, b.name))) {
      if (seen.has(folder.id)) continue;
      seen.add(folder.id);
      values.push(option(folder.id, prefix + folder.name, active));
      walk(folder.id, prefix + '— ', seen);
    }
  }
  walk('');
  return values.join('');
}

function cover(game, details) {
  const src = imageUrl(details.coverAsset);
  if (details.cover === 'custom' && src) return `<img class="library-cover" src="${escape(src)}" alt="">`;
  if (details.cover === 'standard') return `<div class="library-cover library-standard" aria-hidden="true">${icon('wind', 56)}</div>`;
  return `<div class="library-cover library-auto" aria-hidden="true">${scene(game)}</div>`;
}

function gameCard(game, details, checked, trash, publication, cloudState) {
  const mode = game.breath ? effectiveBreathMode(game, breathSettings(game).mode) : 'button';
  const breathCount = game.breath ? makeBreathPlan({ ...game, breath: { ...game.breath, mode } }, () => .5).groups.length :
    Math.max(1, ...game.elements.filter(item => ['dynamic', 'reward'].includes(item.type) || item.motion !== 'none' || item.exit !== 'none')
      .map(item => Number(item.breaths) || 1));
  const gameUrl = encodeURIComponent(game.id);
  return `<article class="card library-game" data-game-id="${escape(game.id)}">
    ${cover(game, details)}
    <div class="game-card-body">
      <div class="library-meta"><span class="library-status">${publication ? 'Опубликована' : 'Черновик'}</span>${!trash ? `<small data-card-cloud>${escape(cloudState || 'Локально')}</small>` : ''}${details.category ? `<span>${escape(details.category)}</span>` : ''}
        ${trash ? '' : `<label class="library-select"><input type="checkbox" data-library-select ${checked ? 'checked' : ''} aria-label="Выбрать игру ${escape(game.title)}"></label>`}</div>
      <h2>${escape(game.title)}</h2>
      ${details.description ? `<p class="library-description">${escape(details.description)}</p>` : ''}
      ${details.comments ? `<p class="library-comment"><strong>Личные комментарии</strong> ${escape(details.comments)}</p>` : ''}
      ${details.tags ? `<p class="library-comment"><strong>Теги</strong> ${escape(details.tags)}</p>` : ''}
      <dl class="library-facts">
        <div><dt>Создана</dt><dd>${date(game.createdAt)}</dd></div><div><dt>Изменена</dt><dd>${date(changedAt(game, details))}</dd></div>
        <div><dt>Объекты</dt><dd>${game.elements.filter(item => item.type === 'dynamic').length}</dd></div>
        <div><dt>Выдохи</dt><dd>${breathCount}</dd></div><div><dt>Управление</dt><dd>${breathModes[mode]}</dd></div>
      </dl>
      <div class="library-actions">${trash ? textButton('restore', 'Восстановить') + textButton('erase', 'Удалить навсегда') :
        `<a class="button primary" href="./game.html?id=${gameUrl}">${icon('play', 16)} Играть</a>
        <a class="button secondary" href="#editor/${gameUrl}">Редактировать</a>
        ${publication ? `<a class="button secondary" href="./game.html?play=${encodeURIComponent(publication.public_id)}">Публичная игра</a>` : ''}
        <button type="button" class="icon-button library-favorite" data-library-action="favorite" aria-pressed="${!!details.favorite}" aria-label="В избранное">${icon('star', 20)}</button>
        ${cloud?.session ? `<div class="library-actions library-publication-actions">
          ${textButton('publish', publication ? 'Обновить публикацию' : 'Опубликовать')}
          ${publication ? textButton('copy-public-link', 'Копировать ссылку') + textButton('embed-code', 'Код для Genially') : ''}
        </div>` : ''}
        <details class="library-more"><summary>Управление игрой</summary><div>
          ${textButton('rename', 'Переименовать')}${textButton('duplicate', 'Дублировать')}${textButton('cover', 'Изменить обложку')}
          ${textButton('metadata', 'Описание и методическая карточка')}${textButton('move', 'Переместить в папку')}
          ${publication && libraryUnpublishEnabled && cloud?.session ? textButton('unpublish', 'Снять с публикации') : ''}
          ${textButton('export', 'Экспортировать копию')}${textButton('trash', 'В корзину')}
        </div></details>`}</div>
    </div></article>`;
}

function download(file, title) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title.replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 100)}.veterok.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function mountLibrary(root) {
  let state, items = [], closed = false, busy = false;
  let section = 'all', folder = '*', search = '', category = '', status = '', sort = 'updatedAt';
  let message = '';
  let published = new Map();
  const cloudStates = new Map();
  const unobserve = observeCloudSync((id, status) => {
    cloudStates.set(id, status);
    const card = [...root.querySelectorAll('[data-game-id]')].find(item => item.dataset.gameId === id);
    const label = card?.querySelector('[data-card-cloud]');
    if (label) label.textContent = status;
  });
  let publicationDialog;
  let dialog;
  const selected = new Set();
  root.innerHTML = `<div class="page-heading"><div><h1>Мои игры</h1><p>Локальная библиотека дыхательных упражнений</p></div>
    <div class="library-actions"><label class="button secondary library-import">Импортировать<input type="file" data-library-import accept=".json,application/json"></label>
    <a class="button primary" href="#editor/new" data-create-game>${icon('plus', 18)} Создать игру</a></div></div>
    <p data-library-status role="status">Загрузка библиотеки…</p>
    <section class="card library-toolbar" data-library-toolbar hidden>
      <div class="library-tabs" aria-label="Разделы библиотеки">
        ${textButton('all', 'Все игры')}${textButton('favorite-section', 'Избранное')}${textButton('trash-section', 'Корзина')}
      </div>
      <div class="library-filters">
        <label>Поиск<input type="search" data-library-filter="search" placeholder="Название, описание, комментарии"></label>
        <label>Категория<select aria-label="Категория" data-library-filter="category"></select></label>
        <label>Статус<select aria-label="Статус" data-library-filter="status"><option value="">Все статусы</option><option value="draft">Черновик</option><option value="published">Опубликована</option></select></label>
        <label>Сортировка<select aria-label="Сортировка" data-library-filter="sort"><option value="updatedAt">По последнему изменению</option><option value="createdAt">По дате создания</option><option value="title">По названию</option></select></label>
        <label>Вид<select aria-label="Вид" data-library-filter="layout"><option value="cards">Карточки</option><option value="list">Список</option></select></label>
      </div><div data-library-folders class="library-actions"></div><div data-library-bulk class="library-actions"></div>
    </section>
    <div data-library-list></div>`;
  const query = selector => root.querySelector(selector);
  const report = value => {
    message = value;
    query('[data-library-status]').textContent = message;
  };

  function renderItems() {
    const term = search.trim().toLocaleLowerCase('ru');
    const filtered = items.filter(game => {
      const details = detailsFor(state, game.id);
      return (section !== 'favorites' || details.favorite) && (folder === '*' || folder === (details.folder ?? '')) &&
        (!category || category === details.category) && (!status || (status === 'published') === published.has(game.id)) &&
        (!term || [game.title, details.description, details.comments, details.tags].some(value => value?.toLocaleLowerCase('ru').includes(term)));
    }).sort((a, b) => sort === 'title' ? russian.compare(a.title, b.title) :
      (sort === 'updatedAt' ?
        (changedAt(b, detailsFor(state, b.id)) ?? '').localeCompare(changedAt(a, detailsFor(state, a.id)) ?? '') :
        (b.createdAt ?? '').localeCompare(a.createdAt ?? '')) || russian.compare(a.title, b.title));
    const list = query('[data-library-list]');
    list.className = state.layout === 'list' ? 'library-list' : 'library-cards';
    list.innerHTML = filtered.length ? filtered.map(game => gameCard(game, detailsFor(state, game.id), selected.has(game.id), section === 'trash', published.get(game.id), cloudStates.get(game.id))).join('') :
      `<p class="card library-empty">${section === 'trash' ? 'В корзине нет игр по этому запросу.' : 'Нет игр по этому запросу.'}</p>`;
    query('[data-library-bulk]').innerHTML = section === 'trash' && items.length ? textButton('empty-trash', 'Очистить корзину') :
      selected.size ? `<span>Выбрано игр: ${selected.size}</span>${textButton('bulk-move', 'Переместить выбранные')}${textButton('clear-selection', 'Снять выделение')}` : '';
  }

  function render() {
    if (closed) return;
    query('[data-library-toolbar]').hidden = false;
    for (const [action, value] of [['all', 'all'], ['favorite-section', 'favorites'], ['trash-section', 'trash']]) {
      query(`[data-library-action=${action}]`).setAttribute('aria-pressed', String(section === value));
    }
    const names = new Set(items.map(item => detailsFor(state, item.id).category).filter(Boolean));
    if (category && !names.has(category)) category = '';
    query('[data-library-filter=category]').innerHTML = option('', 'Все категории', category) +
      [...names].sort(russian.compare).map(name => option(name, name, category)).join('');
    query('[data-library-filter=layout]').value = state.layout;
    query('[data-library-folders]').innerHTML = section === 'all' ?
      `<label>Папка<select aria-label="Папка" data-library-filter="folder">${option('*', 'Все папки', folder)}${folderOptions(state.folders, folder)}</select></label>
        ${textButton('new-folder', 'Новая папка')}${folder && folder !== '*' ? textButton('rename-folder', 'Переименовать папку') + textButton('delete-folder', 'Удалить папку') : ''}` : '';
    if (section === 'all') query('[data-library-filter=folder]').value = folder;
    renderItems();
  }

  async function refresh(nextMessage = '') {
    [state, items] = await Promise.all([libraryState(), games.list({ trash: section === 'trash' })]);
    if (cloud?.session) {
      try {
        const [projects, active] = await Promise.all([cloud.rows('games', 'select=local_id,public_id'), cloud.rows('publication_current', 'select=public_id,revision')]);
        const releases = new Map(active.map(row => [row.public_id, row]));
        published = new Map(projects.filter(row => releases.has(row.public_id)).map(row => [row.local_id, releases.get(row.public_id)]));
      } catch { /* The local library remains available offline. */ }
    }
    await Promise.all(items.map(async game => {
      try { cloudStates.set(game.id, await cardCloudStatus(game)); } catch { /* Local fallback. */ }
    }));
    if (folder && folder !== '*' && !Object.hasOwn(state.folders, folder)) folder = '*';
    if (closed) return;
    await prepareImages(items, items.map(game => detailsFor(state, game.id).coverAsset));
    if (closed) return;
    const ids = new Set(items.map(game => game.id));
    for (const id of selected) if (!ids.has(id)) selected.delete(id);
    report(nextMessage);
    render();
  }

  async function run(action, success = '') {
    if (busy || closed) return;
    busy = true;
    const locked = [...root.querySelectorAll('[data-library-toolbar], [data-library-list]')];
    for (const element of locked) element.inert = true;
    try {
      await action();
      if (!closed) await refresh(success);
      return true;
    } catch (error) {
      if (!closed) report(error?.message || 'Не удалось сохранить данные библиотеки.');
    } finally {
      busy = false;
      for (const element of locked) element.inert = false;
    }
  }

  function form(title, content, submit, label = 'Сохранить') {
    dialog?.close();
    dialog = document.createElement('dialog');
    dialog.className = 'card library-dialog';
    dialog.innerHTML = `<form><h2>${title}</h2>${content}<div class="library-actions">
      <button class="button primary" type="submit">${label}</button><button type="button" class="button secondary" data-cancel>Отмена</button>
      </div><p role="status"></p></form>`;
    const current = dialog;
    root.append(current);
    current.addEventListener('close', () => current.remove(), { once: true });
    current.querySelector('[data-cancel]').onclick = () => current.close();
    current.querySelector('form').onsubmit = async event => {
      event.preventDefault();
      if (busy) return;
      const submitButton = current.querySelector('[type=submit]');
      submitButton.disabled = true;
      if (await run(() => submit(new FormData(event.target)), 'Изменения сохранены.')) current.close();
      else current.querySelector('[role=status]').textContent = message;
      submitButton.disabled = false;
    };
    current.showModal();
  }

  const textField = (key, label, value, max = 120) =>
    `<label>${label}<input required name="${key}" maxlength="${max}" value="${escape(value ?? '')}" pattern=".*\\S.*"></label>`;

  function editMetadata(game, details) {
    const controls = Object.entries(fields).map(([key, label]) => {
      const value = escape(details[key] ?? '');
      return ['category', 'age', 'tags'].includes(key) ? `<label>${label}<input name="${key}" value="${value}" maxlength="120"></label>` :
        `<label>${label}<textarea name="${key}" maxlength="3000">${value}</textarea></label>`;
    }).join('');
    form('Методическая карточка', controls, async data => {
      await updateLibrary(state => assignDetails(state, game.id, { ...Object.fromEntries([...data].map(([key, value]) => [key, value.trim()])), modifiedAt: new Date().toISOString() }));
      markCloudMetadata(game.id).catch(() => {});
    });
  }

  function editCover(game, details) {
    form('Обложка игры', `<label>Тип обложки<select name="cover" aria-label="Тип обложки">${[['auto', 'Снимок игрового поля'], ['custom', 'Своё изображение'], ['standard', 'Стандартная обложка']]
      .map(([value, name]) => option(value, name, details.cover ?? 'auto')).join('')}</select></label>
      <label>Загрузить или заменить изображение<input type="file" name="file" accept="${imageAccept}"></label>
      ${details.coverAsset ? '<label class="checkbox"><input type="checkbox" name="remove"> Удалить загруженную обложку</label>' : ''}`, async data => {
      const file = data.get('file');
      let cover = data.get('cover'), coverAsset = details.coverAsset ?? null;
      if (data.has('remove')) {
        coverAsset = null;
        if (cover === 'custom') cover = 'auto';
      }
      if (file.size) {
        [{ asset: coverAsset }] = await saveImages([await readImage(file, { pixels: false })]);
        cover = 'custom';
      }
      if (cover === 'custom' && !coverAsset) throw new Error('Загрузите изображение для обложки.');
      await updateLibrary(state => assignDetails(state, game.id, { cover, coverAsset, modifiedAt: new Date().toISOString() }));
      markCloudMetadata(game.id).catch(() => {});
    });
  }

  function move(ids) {
    form('Переместить игры', `<label>Папка назначения<select name="folder" aria-label="Папка назначения">${folderOptions(state.folders, detailsFor(state, ids[0]).folder ?? '')}</select></label>`,
      data => updateLibrary(state => {
        const destination = data.get('folder');
        if (destination && !Object.hasOwn(state.folders, destination)) throw new Error('Папка недоступна.');
        for (const id of ids) assignDetails(state, id, { folder: destination });
        selected.clear();
      }), 'Переместить');
  }

  function changeFolder(edit) {
    const current = edit ? state.folders[folder] : null;
    form(edit ? 'Переименовать папку' : 'Новая папка', textField('name', 'Название папки', current?.name, 80) +
      (edit ? '' : `<label>Родительская папка<select name="parent" aria-label="Родительская папка">${folderOptions(state.folders, folder === '*' ? '' : folder)}</select></label>`), data =>
      updateLibrary(state => {
        const id = current?.id ?? crypto.randomUUID();
        const parent = current?.parent ?? data.get('parent');
        if (parent && !Object.hasOwn(state.folders, parent)) throw new Error('Родительская папка недоступна.');
        state.folders[id] = { id, parent, name: data.get('name').trim() };
        folder = id;
      }));
  }

  function deleteFolder() {
    form('Удалить папку и вложенные папки?', `<p>Выберите, куда переместить игры из всех этих папок.</p>
      <label>Действие<select name="destination"><option value="">Переместить в общий раздел</option><option value="trash">Переместить игры в корзину</option></select></label>`,
      data => updateLibrary(state => {
        const ids = descendantIds(state.folders, folder);
        for (const [id, details] of Object.entries(state.details)) {
          if (!ids.has(details.folder)) continue;
          assignDetails(state, id, { folder: '', trashedAt: details.trashedAt || (data.get('destination') === 'trash' ? new Date().toISOString() : null) });
        }
        for (const id of ids) delete state.folders[id];
        folder = '';
        selected.clear();
      }), 'Удалить папку');
  }

  root.addEventListener('click', event => {
    const button = event.target.closest('[data-library-action]');
    if (!button || !state || busy) return;
    const id = button.closest('[data-game-id]')?.dataset.gameId;
    const game = items.find(item => item.id === id);
    const details = detailsFor(state, id);
    switch (button.dataset.libraryAction) {
      case 'publish': {
        const previous = published.has(id);
        if (!confirm(previous ? 'Обновить публичную версию игры по прежнему адресу?' :
          'Опубликовать игру? Она будет доступна каждому, кто получит ссылку.')) break;
        run(async () => {
          const publicId = await publishProject(id);
          if (!closed) publicationDialog = openPublicationLinks(publicId, previous ? 'Публикация обновлена' : 'Игра опубликована');
        }, previous ? 'Публикация обновлена.' : 'Игра опубликована.');
        break;
      }
      case 'copy-public-link': {
        const release = published.get(id);
        if (!release) break;
        const show = () => { if (!closed) publicationDialog = openPublicationLinks(release.public_id, 'Публичная ссылка и код'); };
        if (navigator.clipboard) navigator.clipboard.writeText(publicationLinks(release.public_id).link)
          .then(() => { if (!closed) report('Ссылка скопирована.'); }, show);
        else show();
        break;
      }
      case 'embed-code': {
        const release = published.get(id);
        if (release) publicationDialog = openPublicationLinks(release.public_id, 'Код для Genially');
        break;
      }
      case 'unpublish': {
        const release = published.get(id);
        if (!libraryUnpublishEnabled || !release?.revision ||
          !confirm('Снять игру с публикации? Черновик сохранится, а публичная игра станет недоступна.')) break;
        run(async () => {
          await unpublishProject(id, release.revision);
          published.delete(id);
        }, 'Игра снята с публикации.');
        break;
      }
      case 'all': case 'favorite-section': case 'trash-section': {
        const action = button.dataset.libraryAction;
        section = action === 'all' ? 'all' : action === 'favorite-section' ? 'favorites' : 'trash';
        category = status = '';
        query('[data-library-filter=status]').value = '';
        folder = '*';
        selected.clear();
        run(async () => {});
        break;
      }
      case 'new-folder': changeFolder(false); break;
      case 'rename-folder': changeFolder(true); break;
      case 'delete-folder': deleteFolder(); break;
      case 'rename': form('Переименовать игру', textField('title', 'Название игры', game.title), async data => {
        await renameGame(id, data.get('title').trim());
        scheduleCloudSync(id);
      }); break;
      case 'metadata': editMetadata(game, details); break;
      case 'cover': editCover(game, details); break;
      case 'move': move([id]); break;
      case 'bulk-move': move([...selected]); break;
      case 'clear-selection': selected.clear(); renderItems(); break;
      case 'duplicate': run(async () => { const copy = await duplicateGame(game, details); await enableProjectSync(copy.id); }, 'Копия игры создана.'); break;
      case 'favorite': run(() => updateLibrary(state => assignDetails(state, id, { favorite: !details.favorite }))); break;
      case 'trash': run(() => updateLibrary(state => assignDetails(state, id, { trashedAt: new Date().toISOString() })), 'Игра перемещена в корзину.'); break;
      case 'restore': run(() => updateLibrary(state => assignDetails(state, id, { trashedAt: null })), 'Игра восстановлена.'); break;
      case 'export': run(async () => download(await exportGame(game, details), game.title)); break;
      case 'erase':
        if (confirm(`Окончательно удалить игру «${game.title}»?`)) run(() => eraseFromTrash([id]), 'Игра удалена.');
        break;
      case 'empty-trash':
        if (confirm(`Окончательно удалить все игры из корзины (${items.length})?`)) run(() => eraseFromTrash(items.map(item => item.id)), 'Корзина очищена.');
        break;
    }
  });
  root.addEventListener('input', event => {
    if (event.target.dataset.libraryFilter !== 'search' || !state) return;
    search = event.target.value;
    renderItems();
  });
  root.addEventListener('change', event => {
    const field = event.target;
    if (field.hasAttribute('data-library-import')) {
      const file = field.files[0];
      field.value = '';
      if (file) run(async () => { const imported = await importGame(file); await enableProjectSync(imported.id); }, 'Игра импортирована.');
    } else if (field.hasAttribute('data-library-select')) {
      const id = field.closest('[data-game-id]').dataset.gameId;
      if (field.checked) selected.add(id);
      else selected.delete(id);
      renderItems();
    } else if (field.dataset.libraryFilter === 'layout') run(() => updateLibrary(state => { state.layout = field.value; }));
    else if (field.dataset.libraryFilter === 'folder') {
      folder = field.value;
      selected.clear();
      render();
    } else if (['category', 'status', 'sort'].includes(field.dataset.libraryFilter)) {
      if (field.dataset.libraryFilter === 'category') category = field.value;
      if (field.dataset.libraryFilter === 'status') status = field.value;
      if (field.dataset.libraryFilter === 'sort') sort = field.value;
      renderItems();
    }
  });
  run(async () => {});
  return () => { closed = true; unobserve(); dialog?.close(); publicationDialog?.close(); };
}
