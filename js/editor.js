import { icon } from './icons.js';
import { backgrounds, categories, createElement, createGame, demoGame, formats } from './model.js';
import { escape, scene } from './scene.js';
import { games, getPreview, readLocal, storePreview } from './storage.js';

function control(label, key, value, min, max) {
  return `<label>${label}<input type="number" data-property="${key}" min="${min}" max="${max}" value="${Number(value)}"></label>`;
}

function select(label, key, value, options, attribute = 'data-property') {
  return `<label>${label}<select aria-label="${label}" ${attribute}="${key}">${Object.entries(options).map(([id, title]) =>
    `<option value="${id}" ${id === value ? 'selected' : ''}>${title}</option>`).join('')}</select></label>`;
}

export function mountEditor(root, routeId) {
  let game;
  let selected;
  let category = 'background';
  let status = '';
  let left = true;
  let right = true;
  let current = true;
  let saving = false;
  let savedSnapshot = '';
  const undo = [];
  const redo = [];

  async function load() {
    try {
      const url = new URL(location.href);
      const resume = url.searchParams.has('resume') ? getPreview() : null;
      if (url.searchParams.has('resume')) {
        url.searchParams.delete('resume');
        history.replaceState(null, '', url);
      }
      game = resume ?? (routeId === 'new' ? { ...createGame(), format: readLocal('settings', {}).format ?? '16:9' }
        : await games.get(decodeURIComponent(routeId)) ?? (routeId === 'demo' ? demoGame() : null));
    } catch {
      game = null;
    }
    if (!current) return;
    if (!game) {
      root.innerHTML = '<div class="content"><h1>Игра не найдена</h1><a class="button secondary" href="#games">Мои игры</a></div>';
      return;
    }
    selected = game.elements[0]?.id;
    savedSnapshot = game.updatedAt ? JSON.stringify(await games.get(game.id)) : JSON.stringify(game);
    if (current) render();
  }

  function apply(change, refresh = true) {
    const previous = structuredClone(game);
    change(game);
    if (JSON.stringify(previous) === JSON.stringify(game)) return;
    undo.push(previous);
    redo.length = 0;
    status = '';
    if (refresh) {
      render();
    } else {
      root.querySelector('[data-action="undo"]').disabled = false;
      root.querySelector('[data-action="redo"]').disabled = true;
      root.querySelector('[role=status]').textContent = 'Есть несохранённые изменения';
    }
  }

  function travel(from, to) {
    if (!from.length) return;
    to.push(game);
    game = from.pop();
    status = '';
    render();
  }

  function library() {
    const options = category === 'background'
      ? Object.entries(backgrounds).map(([id, label]) => `<button data-background="${id}" aria-pressed="${game.background === id}" type="button"><i class="swatch ${id}"></i>${label}</button>`).join('')
      : `<button data-action="add" type="button">${icon('plus', 16)} ${categories[category].sample}</button>`;
    return `<aside class="editor-panel library" aria-label="Материалы редактора">
      <div class="panel-heading"><h2>Материалы</h2><button class="icon-button" data-action="left" aria-label="Свернуть материалы">${icon('panel', 17)}</button></div>
      <div class="category-list">${Object.entries(categories).map(([key, item]) =>
        `<button type="button" data-category="${key}" aria-pressed="${key === category}">${icon(item.icon, 17)}${item.label}</button>`).join('')}</div>
      <div class="panel-section"><h3>${categories[category].label}</h3><div class="library-options">${options}</div></div>
      ${game.elements.length ? `<div class="panel-section"><h3>Элементы на поле</h3><div class="library-options">${game.elements.map(element =>
        `<button type="button" data-piece="${escape(element.id)}" aria-pressed="${selected === element.id}">${icon(categories[element.type].icon, 16)} ${escape(element.text)}</button>`).join('')}</div></div>` : ''}
    </aside>`;
  }

  function inspector(element) {
    const settings = element ? `
      <div class="panel-section"><label>Название<input data-property="text" maxlength="120" value="${escape(element.text)}"></label>
      <div class="field-grid">${control('Размер, %', 'size', element.size, 5, 100)}${control('Поворот, °', 'rotation', element.rotation, -360, 360)}
      ${control('Положение X, %', 'x', element.x, 0, 100)}${control('Положение Y, %', 'y', element.y, 0, 100)}</div>
      ${control('Прозрачность, %', 'opacity', element.opacity, 0, 100)}</div>
      <div class="panel-section"><h3>Поведение</h3>
      ${select('Движение', 'motion', element.motion, { none: 'Нет', rise: 'Вверх', right: 'Вправо' })}
      ${control('Механика выдохов · количество', 'breaths', element.breaths, 1, 20)}
      ${select('Анимация исчезновения', 'exit', element.exit, { none: 'Нет', fade: 'Плавное исчезновение' })}
      <button class="button danger" data-action="remove">${icon('trash', 16)} Удалить элемент</button></div>` :
      '<div class="panel-section"><p>Выберите элемент на поле или добавьте его из материалов.</p></div>';
    return `<aside class="editor-panel inspector" aria-label="Настройки элемента">
      <div class="panel-heading"><h2>Настройки элемента</h2><button class="icon-button" data-action="right" aria-label="Свернуть настройки">${icon('panel', 17)}</button></div>${settings}</aside>`;
  }

  function render() {
    const focus = document.activeElement;
    const property = root.contains(focus) ? focus.dataset.property : null;
    const element = game.elements.find(item => item.id === selected);
    root.innerHTML = `
      <div class="editor-toolbar">
        <a class="icon-button" href="#games" aria-label="Назад к списку игр" title="Назад">${icon('back')}</a>
        <a class="button secondary" href="https://naasi090574.github.io/logoped-studio/">Все конструкторы</a>
        <input class="game-title" aria-label="Название игры" data-title maxlength="100" value="${escape(game.title)}">
        <div class="toolbar-actions">
          <button class="icon-button" data-action="undo" aria-label="Отменить действие" title="Отменить действие" ${undo.length ? '' : 'disabled'}>${icon('undo', 18)}</button>
          <button class="icon-button" data-action="redo" aria-label="Повторить действие" title="Повторить действие" ${redo.length ? '' : 'disabled'}>${icon('redo', 18)}</button>
          <button class="button secondary" data-action="preview">${icon('play', 16)} Предпросмотр</button>
          <button class="button secondary" data-action="save" ${saving ? 'disabled' : ''}>Сохранить</button>
          <button class="button primary" data-action="publish">Опубликовать</button>
        </div>
      </div>
      <div class="editor-grid ${left ? '' : 'left-closed'} ${right ? '' : 'right-closed'}">
        ${left ? library() : ''}
        <section class="canvas card">
          <div class="canvas-heading"><div class="row">${!left ? '<button class="button secondary" data-action="left">Материалы</button>' : ''}<h2>Игровое поле</h2></div>
          <div class="row">${select('Формат', 'format', game.format, Object.fromEntries(Object.keys(formats).map(key => [key, key])), 'data-game')}
          ${!right ? '<button class="button secondary" data-action="right">Настройки</button>' : ''}</div></div>
          <div class="canvas-stage">${scene(game, { editor: true, selected })}</div>
          <div class="canvas-foot"><p role="status">${escape(status || (savedSnapshot === JSON.stringify(game) ? (game.updatedAt ? 'Черновик сохранён' : 'Черновик') : 'Есть несохранённые изменения'))}</p><button class="button secondary" data-action="preview">${icon('play', 16)} Предпросмотр</button></div>
        </section>
        ${right ? inspector(element) : ''}
      </div>`;
    if (property) root.querySelector(`[data-property="${property}"]`)?.focus();
  }

  async function save() {
    saving = true;
    const snapshot = game;
    const before = JSON.stringify(game);
    render();
    try {
      const result = await games.save(snapshot);
      if (JSON.stringify(game) === before) game = result;
      savedSnapshot = JSON.stringify(result);
      if (!current) return;
      history.replaceState(null, '', `#editor/${encodeURIComponent(result.id)}`);
      status = JSON.stringify(game) === savedSnapshot ? 'Черновик сохранён' : 'Есть несохранённые изменения';
    } catch {
      status = 'Не удалось сохранить черновик в браузере.';
    } finally {
      saving = false;
      if (current) render();
    }
  }

  async function click(event) {
    const button = event.target.closest('button');
    if (!button || !game) return;
    const { piece, background, action } = button.dataset;
    if (piece) {
      selected = piece;
      render();
    } else if (background) {
      apply(draft => { draft.background = background; });
    } else if (button.dataset.category) {
      category = button.dataset.category;
      render();
    } else {
      switch (action) {
        case 'left': left = !left; render(); break;
        case 'right': right = !right; render(); break;
        case 'undo': travel(undo, redo); break;
        case 'redo': travel(redo, undo); break;
        case 'add': {
          const element = createElement(category);
          selected = element.id;
          apply(draft => draft.elements.push(element));
          break;
        }
        case 'remove':
          apply(draft => { draft.elements = draft.elements.filter(element => element.id !== selected); });
          break;
        case 'preview':
          try {
            storePreview(game);
            location.href = './game.html?preview=1';
          } catch {
            status = 'Предпросмотр недоступен: браузер заблокировал временное хранилище.';
            render();
          }
          break;
        case 'save': if (!saving) await save(); break;
        case 'publish': status = 'Публикация и встраивание в Genially появятся на следующем этапе.'; render(); break;
      }
    }
  }

  function change(event) {
    const field = event.target;
    if (field.matches('[data-title]')) {
      apply(draft => { draft.title = field.value.trim() || 'Новая игра'; }, false);
      field.value = game.title;
    } else if (field.dataset.game) {
      apply(draft => { draft[field.dataset.game] = field.value; });
    } else if (field.dataset.property) {
      if (!field.checkValidity() || (field.type === 'number' && field.value === '')) {
        field.value = game.elements.find(item => item.id === selected)[field.dataset.property];
        return;
      }
      apply(draft => {
        const element = draft.elements.find(item => item.id === selected);
        element[field.dataset.property] = field.type === 'number' ? field.valueAsNumber : field.value.trim() || categories[element.type].sample;
      }, false);
      const element = game.elements.find(item => item.id === selected);
      field.value = element[field.dataset.property];
      root.querySelector('.canvas-stage').innerHTML = scene(game, { editor: true, selected });
      const label = root.querySelector('.library-options [aria-pressed="true"][data-piece]');
      if (label) label.innerHTML = icon(categories[element.type].icon, 16) + ' ' + escape(element.text);
    }
  }

  root.addEventListener('click', click);
  root.addEventListener('change', change);
  load();
  return () => {
    current = false;
    root.removeEventListener('click', click);
    root.removeEventListener('change', change);
  };
}
