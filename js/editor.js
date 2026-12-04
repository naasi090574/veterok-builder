import { breathSettings, orderedBreath } from './breath.js';
import { breathPanel, editorBreathPlan } from './breath-panel.js';
import { inheritedMotion, isDynamic, makeCopies, motionDefaults, populationDefaults, positionIn, resolveArea } from './dynamics.js';
import { areaOverlay, motionPanel, populationPanel } from './dynamics-panel.js';
import { bindMotionArea } from './motion-area.js';
import { normalizeRotation } from './rotation.js';
import { createAutosave } from './autosave.js';
import { prepareImages, readImage, saveImages } from './images.js';
import { collectionDialog } from './collection.js';
import { bindManipulation } from './manipulation.js';
import { imageOptions, layers, objectCategory, uploadControl } from './editor-images.js';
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

export function mountEditor(root, routeId, { createNew = false } = {}) {
  let game;
  let selected = new Set();
  let multi = false;
  let dialog;
  let importing = false;
  let category = 'background';
  let status = '';
  let left = true;
  let right = true;
  let current = true;
  const autosave = createAutosave(snapshot => games.checkpoint(snapshot), message => {
    const indicator = current && root.querySelector('[data-save-status]');
    if (indicator) indicator.textContent = message;
  });
  let inputField;
  let starting = false;
  let population = { ...populationDefaults };
  let motionForm = structuredClone(motionDefaults);
  let populationOpen = false;
  let motionOpen = false;
  let drawingArea = false;
  const undo = [];
  const redo = [];

  function defaults() {
    return { ...createGame(), format: readLocal('settings', {}).format ?? '16:9' };
  }

  function identify() {
    const url = new URL(location.href);
    url.searchParams.delete('resume');
    url.hash = `editor/${encodeURIComponent(game.id)}`;
    history.replaceState(null, '', url);
    games.remember(game.id).catch(() => {
      if (current) {
        status = 'Не удалось сохранить выбор последнего проекта.';
        render();
      }
    });
  }

  async function load() {
    let saveInitial = false;
    try {
      const implicit = !routeId || routeId === 'new';
      const resume = new URL(location.href).searchParams.has('resume') ? getPreview() : null;
      const id = createNew ? null : implicit ? await games.last() ?? resume?.id : decodeURIComponent(routeId);
      const opened = id ? await games.open(id) : {};
      game = opened.game ?? (resume?.id === id ? resume : null);
      saveInitial = opened.needsCheckpoint || (!!game && !opened.game);
      if (!game && id === 'demo') game = demoGame();
      if (!game && !id && (implicit || createNew)) {
        game = defaults();
        saveInitial = true;
      }
    } catch {
      game = null;
    }
    if (!current) return;
    if (!game) {
      root.innerHTML = '<div class="content"><h1>Игра не найдена</h1><a class="button secondary" href="#games">Мои игры</a></div>';
      return;
    }
    // Establish a recoverable project before replacing the generic editor URL.
    if (saveInitial) autosave.save(game);
    identify();
    await prepareImages([game]).catch(() => { status = 'Не удалось прочитать изображения черновика.'; });
    if (!current) return;
    if (game.elements.length) selected.add(game.elements[0].id);
    loadDynamics();
    if (objectCategory(game.editorCollection)) category = game.editorCollection;
    render();
    if (objectCategory(game.editorCollection)) openCollection(game.editorCollection);
  }

  function openCollection(type) {
    const id = game.id;
    if (game.editorCollection !== type) {
      game.editorCollection = type;
      autosave.save(game);
    }
    dialog = collectionDialog(type, addImages, {
      load: () => games.collection(id, type),
      save: state => games.saveCollection(id, type, state),
      close: () => {
        if (!current || game.id !== id) return;
        delete game.editorCollection;
        autosave.save(game);
      }
    });
  }

  async function newGame() {
    if (starting || !confirm('Создать новую игру? Текущий черновик останется в разделе «Мои игры».')) return;
    starting = true;
    try {
      if (!await autosave.flush() || !current) return;
      game = defaults();
      selected = new Set();
      undo.length = 0;
      redo.length = 0;
      category = 'background';
      loadDynamics();
      status = '';
      autosave.save(game);
      identify();
      render();
    } finally {
      starting = false;
    }
  }

  function apply(change, refresh = true, field = null) {
    const previous = { game: structuredClone(game), selected: new Set(selected) };
    change(game);
    if (JSON.stringify(previous.game) === JSON.stringify(game)) return;
    if (!field || inputField !== field) undo.push(previous);
    inputField = field;
    if (undo.length > 100) undo.shift();
    redo.length = 0;
    status = '';
    autosave.save(game);
    if (refresh) {
      render();
    } else {
      root.querySelector('[data-action="undo"]').disabled = false;
      root.querySelector('[data-action="redo"]').disabled = true;
      root.querySelector('[data-editor-status]').textContent = '';
    }
  }

  function travel(from, to) {
    if (!from.length) return;
    to.push({ game, selected: new Set(selected) });
    const collection = game.editorCollection;
    ({ game, selected } = from.pop());
    if (collection) game.editorCollection = collection;
    else delete game.editorCollection;
    inputField = null;
    loadDynamics();
    status = '';
    autosave.save(game);
    render();
  }

  function library() {
    const options = category === 'breath' ? '' : category === 'background'
      ? Object.entries(backgrounds).map(([id, label]) => `<button data-background="${id}" aria-pressed="${game.background === id}" type="button"><i class="swatch ${id}"></i>${label}</button>`).join('')
      : `<button data-action="add" type="button">${icon('plus', 16)} ${categories[category].sample}</button>`;
    return `<aside class="editor-panel library" aria-label="Материалы редактора">
      <div class="panel-heading"><h2>Материалы</h2><button class="icon-button" data-action="left" aria-label="Свернуть материалы">${icon('panel', 17)}</button></div>
      <div class="category-list">${Object.entries(categories).map(([key, item]) =>
        `<button type="button" data-category="${key}" aria-pressed="${key === category}">${icon(item.icon, 17)}${item.label}</button>`).join('')}
        <button class="breath-nav" data-category="breath" aria-pressed="${category === 'breath'}" type="button">${icon('wind', 17)}Механика выдохов</button>
      </div>
      ${category === 'breath' ? breathPanel(game, selected) : `<div class="panel-section"><h3>${categories[category].label}</h3><div class="library-options">${options}</div>
        ${imageOptions(category, game.backdrop)}</div>`}
      ${layers(game.elements, selected, multi)}
    </aside>`;
  }

  function inspector(element) {
    const group = game.elements.filter(item => selected.has(item.id));
    const multiple = group.length > 1;
    const canEdit = group.some(item => !item.locked);
    const images = group.some(item => objectCategory(item.type) && !item.locked);
    const operations = images ? `<div class="image-tools">
      <button class="button secondary" data-action="flip-x">Отразить по горизонтали</button>
      <button class="button secondary" data-action="flip-y">Отразить по вертикали</button>
      <button class="button secondary" data-action="duplicate">Дублировать</button>
      <button class="button secondary" data-action="front">На передний план</button>
      <button class="button secondary" data-action="back">На задний план</button>
      ${!multiple ? uploadControl('Заменить изображение', 'replace') : ''}
    </div>` : '';
    const settings = element ? `
      <div class="panel-section">${multiple ? `<p>Выбрано: ${group.length}</p>` : `<label>Название<input data-property="text" maxlength="120" value="${escape(element.text)}"></label>`}
      <fieldset class="object-fields" ${canEdit ? '' : 'disabled'}>
      <div class="field-grid">${control('Размер, %', 'size', element.size, 5, 100)}${control('Поворот, °', 'rotation', element.rotation, -360, 360)}
      ${control('Положение X, %', 'x', element.x, 0, 100)}${control('Положение Y, %', 'y', element.y, 0, 100)}</div>
      ${control('Прозрачность, %', 'opacity', element.opacity, 0, 100)}
      ${images ? `<div class="rotation-tools" role="group" aria-label="Шаговый поворот">
        <button class="button secondary" data-action="rotate-step" data-degrees="-15" aria-label="Повернуть влево на 15°">−15°</button>
        <button class="button secondary" data-action="rotate-step" data-degrees="-1" aria-label="Повернуть влево на 1°">−1°</button>
        <button class="button secondary" data-action="rotate-step" data-degrees="1" aria-label="Повернуть вправо на 1°">+1°</button>
        <button class="button secondary" data-action="rotate-step" data-degrees="15" aria-label="Повернуть вправо на 15°">+15°</button>
        <button class="button secondary" data-action="rotate-reset">Сбросить угол</button>
      </div>` : ''}
      ${operations}</fieldset></div>
      <div class="panel-section"><fieldset class="object-fields" ${canEdit ? '' : 'disabled'}><legend>Поведение</legend>
      <button class="button danger" data-action="remove">${icon('trash', 16)} ${multiple ? 'Удалить выбранные' : 'Удалить элемент'}</button></fieldset></div>` :
      '<div class="panel-section"><p>Выберите элемент на поле или добавьте его из материалов.</p></div>';
    return `<aside class="editor-panel inspector" aria-label="Настройки элемента">
      <div class="panel-heading"><h2>Настройки элемента</h2><button class="icon-button" data-action="right" aria-label="Свернуть настройки">${icon('panel', 17)}</button></div>${settings}</aside>`;
  }

  function inspectedElement() {
    return game.elements.find(item => selected.has(item.id) && !item.locked && objectCategory(item.type)) ??
      game.elements.find(item => selected.has(item.id) && !item.locked) ??
      game.elements.find(item => selected.has(item.id));
  }

  function loadMotionForm() {
    const item = game.elements.find(element => selected.has(element.id) && isDynamic(element));
    motionForm = structuredClone({ ...motionDefaults, ...(item?.kinetics ?? game.motionDefaults) });
    drawingArea = false;
  }

  function loadDynamics() {
    population = { ...populationDefaults, ...game.population,
      sources: game.population?.sources ?? [...new Map(game.elements.filter(isDynamic)
        .map(item => [item.asset ?? 'sample', item.id])).values()] };
    loadMotionForm();
  }

  function canvasView() {
    const overlay = motionOpen ? areaOverlay(resolveArea(motionForm, game.motionDefaults), drawingArea) : '';
    let breathNumbers;
    if (category === 'breath' && game.breath) {
      const settings = breathSettings(game);
      if (settings.mode !== 'object' && settings.grouping !== 'random') {
        breathNumbers = editorBreathPlan(game).numbers;
        if (settings.grouping === 'manual') {
          for (const item of orderedBreath(game)) if (item.breathGroup) breathNumbers.set(item.id, item.breathGroup);
        }
      }
    }
    return scene(game, { editor: true, selected, overlay, breathNumbers });
  }

  function updatePopulation(action) {
    const moving = game.elements.filter(isDynamic);
    if (action === 'populate' && population.count > moving.length &&
        !moving.some(item => population.sources.includes(item.id))) {
      status = 'Выберите хотя бы одно изображение для размножения.';
      render();
      return;
    }
    const removeCount = action === 'populate' ? Math.max(0, moving.length - population.count) : 0;
    const sourceIds = new Set(population.sources);
    const candidates = moving.filter(item => !item.locked).reverse().sort((a, b) => Number(sourceIds.has(a.id)) - Number(sourceIds.has(b.id)));
    if (removeCount > candidates.length) {
      status = 'Сначала открепите часть объектов: закреплённые слои сохраняются.';
      render();
      return;
    }
    if (removeCount && !confirm(`Уменьшить количество? Будет удалено динамических объектов: ${removeCount}. Действие можно отменить.`)) return;
    apply(draft => {
      if (action === 'populate') {
        const remove = new Set(candidates.slice(0, removeCount).map(item => item.id));
        draft.elements = draft.elements.filter(item => !remove.has(item.id));
        const copies = makeCopies(draft, population, Math.max(0, population.count - moving.length));
        draft.elements.push(...copies);
        if (copies.length) selected = new Set(copies.map(item => item.id));
        else selected = new Set([...selected].filter(id => !remove.has(id)));
        population.sources = population.sources.filter(id => !remove.has(id));
      } else {
        for (const item of moving.filter(element => !element.locked)) {
          if (action === 'shuffle') Object.assign(item, positionIn(resolveArea(item.kinetics, draft.motionDefaults)));
          else {
            item.size = Math.min(100, Math.max(5, Math.round(population.size * (1 + (2 * Math.random() - 1) * population.spread / 100))));
            if (population.randomAngle) item.rotation = Math.round(Math.random() * 359);
          }
        }
      }
      draft.population = structuredClone(population);
    });
  }

  function updateMotion(action) {
    const all = action === 'apply-motion-all' || (action === 'reset-motion' && !game.elements.some(item => selected.has(item.id) && isDynamic(item)));
    const settings = action === 'reset-motion' ? structuredClone(motionDefaults) : structuredClone(motionForm);
    drawingArea = false;
    apply(draft => {
      if (all) {
        const keepArea = action !== 'reset-motion' && settings.area === 'shared';
        draft.motionDefaults = { ...settings,
          area: settings.area === 'shared' ? (keepArea ? draft.motionDefaults?.area ?? 'full' : 'full') : settings.area,
          rect: keepArea ? draft.motionDefaults?.rect ?? settings.rect : settings.rect };
      }
      for (const item of draft.elements) {
        if (isDynamic(item) && (all || selected.has(item.id))) {
          item.kinetics = structuredClone(all ? { ...settings, area: 'shared' } : settings);
        }
      }
    });
    if (action === 'reset-motion') loadMotionForm();
    render();
  }

  function render() {
    const focus = document.activeElement;
    const property = root.contains(focus) ? focus.dataset.property : null;
    const element = inspectedElement();
    root.innerHTML = `
      <div class="editor-toolbar">
        <a class="icon-button" href="#games" aria-label="Назад к списку игр" title="Назад">${icon('back')}</a>
        <a class="button secondary" href="https://naasi090574.github.io/logoped-studio/">Все конструкторы</a>
        <input class="game-title" aria-label="Название игры" data-title maxlength="100" value="${escape(game.title)}">
        <div class="toolbar-actions">
          <button class="icon-button" data-action="undo" aria-label="Отменить действие" title="Отменить действие" ${undo.length ? '' : 'disabled'}>${icon('undo', 18)}</button>
          <button class="icon-button" data-action="redo" aria-label="Повторить действие" title="Повторить действие" ${redo.length ? '' : 'disabled'}>${icon('redo', 18)}</button>
          <button class="button secondary" data-action="preview">${icon('play', 16)} Предпросмотр</button>
          <button class="button secondary" data-action="save">Сохранить</button>
          <button class="button primary" data-action="publish">Опубликовать</button>
        </div>
      </div>
      <div class="row editor-project-actions">
        <button class="button secondary" data-action="new">Новая игра</button>
        <button class="button secondary" data-action="clear-field">Очистить игровое поле</button>
        <button class="button secondary" data-action="reset-settings">Сбросить настройки</button>
      </div>
      <div class="editor-grid ${left ? '' : 'left-closed'} ${right ? '' : 'right-closed'}">
        ${left ? library() : ''}
        <section class="canvas card">
          <div class="canvas-heading"><div class="row">${!left ? '<button class="button secondary" data-action="left">Материалы</button>' : ''}<h2>Игровое поле</h2></div>
          <div class="row">${select('Формат', 'format', game.format, Object.fromEntries(Object.keys(formats).map(key => [key, key])), 'data-game')}
          ${drawingArea ? '<button class="button secondary" data-action="draw-motion-area">Готово</button>' : ''}
          ${!right ? '<button class="button secondary" data-action="right">Настройки</button>' : ''}</div></div>
          <div class="canvas-stage">${canvasView()}</div>
          <div class="canvas-foot"><div><p role="status" data-save-status>${escape(autosave.state)}</p><p data-editor-status aria-live="polite">${escape(status)}</p></div><button class="button secondary" data-action="preview">${icon('play', 16)} Предпросмотр</button></div>
          ${populationPanel(game, population, populationOpen)}
          ${motionPanel(motionForm, motionOpen, drawingArea, game.elements.some(item => selected.has(item.id) && isDynamic(item)))}
        </section>
        ${right ? inspector(element) : ''}
      </div>`;
    if (property) root.querySelector(`[data-property="${property}"]`)?.focus();
  }

  function changeBreath(update) {
    apply(draft => {
      draft.breath = breathSettings(draft);
      update(draft, draft.breath);
    });
  }

  function selectedBreath(draft) {
    return draft.elements.filter(element => isDynamic(element) && selected.has(element.id));
  }

  async function importBreathAsset(file, scope) {
    if (!file || importing) return;
    importing = true;
    const ids = new Set(selected);
    try {
      const { blob, original, name } = await readImage(file, { pixels: false });
      const [{ asset }] = await saveImages([{ blob, original, name }]);
      if (!current) return;
      changeBreath((draft, settings) => {
        if (scope === 'common') Object.assign(settings.effect, { kind: 'replace', asset });
        else for (const item of draft.elements.filter(element => isDynamic(element) && ids.has(element.id))) {
          item.breathExit = { ...item.breathExit, kind: 'replace', asset };
        }
      });
    } catch (error) {
      status = error.message || 'Не удалось сохранить изображение для замены.';
      if (current) render();
    } finally { importing = false; }
  }

  async function click(event) {
    const button = event.target.closest('button');
    if (!button || !game) return;
    const { piece, background, action, layer, id } = button.dataset;
    if (button.dataset.breathOrder) {
      changeBreath((draft, settings) => {
        const ids = orderedBreath(draft).map(item => item.id);
        const index = ids.indexOf(id);
        const next = index + Number(button.dataset.breathOrder);
        if (index >= 0 && ids[next]) [ids[index], ids[next]] = [ids[next], ids[index]];
        settings.order = ids;
      });
      return;
    }
    if (layer === 'rename') {
      selected = new Set([id]);
      loadMotionForm();
      right = true;
      render();
      const name = root.querySelector('[data-property=text]');
      name?.focus();
      name?.select();
      return;
    }
    if (layer) {
      apply(draft => {
        const index = draft.elements.findIndex(element => element.id === id);
        const item = draft.elements[index];
        if (layer === 'up' || layer === 'down') {
          const next = index + (layer === 'up' ? 1 : -1);
          if (draft.elements[next]) [draft.elements[index], draft.elements[next]] = [draft.elements[next], item];
        } else item[layer] = !item[layer];
      });
      return;
    }
    if (piece) {
      if (multi || event.shiftKey || event.ctrlKey || event.metaKey) {
        if (selected.has(piece)) selected.delete(piece);
        else selected.add(piece);
      } else selected = new Set([piece]);
      loadMotionForm();
      render();
    } else if (background) {
      apply(draft => { draft.background = background; delete draft.backdrop; });
    } else if (button.dataset.category) {
      category = button.dataset.category;
      render();
    } else {
      switch (action) {
        case 'breath-enable': changeBreath(() => {}); break;
        case 'breath-toggle-selected':
          changeBreath(draft => {
            const items = selectedBreath(draft);
            const enable = items.every(item => item.breathEnabled === false);
            for (const item of items) item.breathEnabled = enable;
          });
          break;
        case 'breath-assign':
        case 'breath-auto-group': {
          const field = root.querySelector('[data-breath-group-input]');
          if (action === 'breath-assign' && (!field.value || !field.reportValidity())) break;
          changeBreath(draft => {
            for (const item of selectedBreath(draft)) {
              if (action === 'breath-assign') item.breathGroup = field.valueAsNumber;
              else delete item.breathGroup;
            }
          });
          break;
        }
        case 'breath-use-common':
          changeBreath(draft => { for (const item of selectedBreath(draft)) delete item.breathExit; });
          break;
        case 'populate':
        case 'shuffle':
        case 'resize-population':
          updatePopulation(action);
          break;
        case 'apply-motion-selected':
        case 'apply-motion-all':
        case 'reset-motion':
          updateMotion(action);
          break;
        case 'draw-motion-area':
          drawingArea = !drawingArea;
          render();
          if (drawingArea) root.querySelector('.canvas-stage').scrollIntoView({ block: 'center' });
          break;
        case 'left': left = !left; render(); break;
        case 'right': right = !right; render(); break;
        case 'undo': travel(undo, redo); break;
        case 'redo': travel(redo, undo); break;
        case 'add': {
          const element = { ...createElement(category), ...(category === 'dynamic' ? inheritedMotion(game) : {}) };
          if (category === 'dynamic' && !population.sources.length) population.sources = [element.id];
          apply(draft => {
            selected = new Set([element.id]);
            draft.elements.push(element);
          });
          break;
        }
        case 'remove':
          apply(draft => {
            draft.elements = draft.elements.filter(element => !selected.has(element.id) || element.locked);
            selected = new Set(draft.elements.filter(element => selected.has(element.id)).map(element => element.id));
          });
          break;
        case 'rotate-step':
        case 'rotate-reset':
          editSelected(item => {
            if (objectCategory(item.type)) {
              item.rotation = action === 'rotate-reset' ? 0 : normalizeRotation(item.rotation + Number(button.dataset.degrees));
            }
          });
          break;
        case 'flip-x':
        case 'flip-y': {
          const key = action === 'flip-x' ? 'flipX' : 'flipY';
          editSelected(item => { if (objectCategory(item.type)) item[key] = !item[key]; });
          break;
        }
        case 'front':
        case 'back':
          apply(draft => {
            const chosen = draft.elements.filter(item => selected.has(item.id) && !item.locked);
            const rest = draft.elements.filter(item => !chosen.includes(item));
            draft.elements = action === 'front' ? [...rest, ...chosen] : [...chosen, ...rest];
          });
          break;
        case 'duplicate':
          apply(draft => {
            const copies = draft.elements.filter(item => selected.has(item.id) && !item.locked).map(item =>
              ({ ...item, id: crypto.randomUUID(), x: Math.min(100, item.x + 3), y: Math.min(100, item.y + 3) }));
            selected = new Set(copies.map(item => item.id));
            draft.elements.push(...copies);
          });
          break;
        case 'solid':
        case 'clear-background':
          apply(draft => {
            draft.backdrop = action === 'solid' ? { kind: 'color', color: draft.backdrop?.color ?? '#e4f4eb' } : { kind: 'transparent' };
          });
          break;
        case 'collection': openCollection(category); break;
        case 'new': await newGame(); break;
        case 'clear-field':
          if (confirm('Удалить все объекты и фон с игрового поля? Действие можно отменить в этой вкладке.')) {
            apply(draft => { draft.elements = []; draft.backdrop = { kind: 'transparent' }; selected.clear(); });
          }
          break;
        case 'reset-settings':
          if (confirm('Вернуть стандартный формат, масштаб и настройки объектов? Название, фон, изображения и порядок слоёв сохранятся.')) {
            apply(draft => {
              draft.format = defaults().format;
              if (draft.backdrop?.kind === 'image') Object.assign(draft.backdrop, { fit: 'contain', scale: 100 });
              for (const item of draft.elements) {
                const initial = createElement(item.type);
                const { size, rotation, opacity, motion, breaths, exit } = initial;
                Object.assign(item, { size, rotation, opacity, motion, breaths, exit, flipX: false, flipY: false, hidden: false, locked: false });
              }
            });
          }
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
        case 'save': await autosave.save(game); break;
        case 'publish': status = 'Публикация и встраивание в Genially появятся на следующем этапе.'; render(); break;
      }
    }
  }

  function editSelected(update, refresh = true, includeLocked = false, field = null) {
    apply(draft => {
      for (const item of draft.elements) {
        if (selected.has(item.id) && (includeLocked || !item.locked)) update(item);
      }
    }, refresh, field);
  }

  async function addImages(images, type, replaceId) {
    const assets = await saveImages(images);
    if (!current) return;
    apply(draft => {
      if (type === 'background') {
        draft.backdrop = { kind: 'image', asset: assets[0].asset, fit: draft.backdrop?.fit ?? 'contain', scale: draft.backdrop?.scale ?? 100 };
      } else if (type === 'replace') {
        const element = draft.elements.find(item => item.id === replaceId && !item.locked);
        if (element) element.asset = assets[0].asset;
      } else {
        const items = assets.map(({ asset, name }, index) => ({
          ...createElement(type), ...(type === 'dynamic' ? inheritedMotion(draft) : {}), asset, text: name.slice(0, 120), x: 40 + index % 5 * 5, y: 38 + Math.floor(index / 5) % 5 * 6
        }));
        selected = new Set(items.map(item => item.id));
        if (type === 'dynamic' && !draft.population) population.sources.push(...selected);
        draft.elements.push(...items);
      }
    });
  }

  async function importFiles(files, type) {
    if (importing || !files.length) return;
    const replaceId = [...selected][0];
    const valid = [];
    const failed = [];
    importing = true;
    try {
      for (const file of type === 'replace' || type === 'background' ? files.slice(0, 1) : files) {
        try {
          const { blob, original, name } = await readImage(file, { pixels: false });
          valid.push({ blob, original, name });
        } catch (error) {
          failed.push(`${file.name}: ${error.message}`);
        }
      }
      if (valid.length && current) await addImages(valid, type, replaceId);
      status = failed.join(' ') || `Загружено изображений: ${valid.length}.`;
    } catch {
      status = 'Не удалось сохранить изображения в браузере.';
    } finally {
      importing = false;
      if (current) render();
    }
  }

  function change(event) {
    const field = event.target;
    if (field.dataset.breathUpload) {
      importBreathAsset(field.files[0], field.dataset.breathUpload);
      field.value = '';
    } else if (field.dataset.breath || field.dataset.exit) {
      if (!field.checkValidity() || (field.type === 'number' && !field.value)) {
        render();
        return;
      }
      const value = field.type === 'checkbox' ? field.checked : field.type === 'number' ? field.valueAsNumber : field.value;
      changeBreath((draft, settings) => {
        if (field.dataset.breath) settings[field.dataset.breath] = value;
        else if (field.dataset.scope === 'common') settings.effect[field.dataset.exit] = value;
        else for (const item of selectedBreath(draft)) item.breathExit = { ...item.breathExit, [field.dataset.exit]: value };
      });
    } else if (field.dataset.source) {
      const sources = new Set(population.sources);
      if (field.checked) sources.add(field.dataset.source);
      else sources.delete(field.dataset.source);
      population.sources = [...sources];
      apply(draft => { draft.population = structuredClone(population); }, false);
    } else if (field.dataset.population) {
      if (!field.checkValidity() || (field.type === 'number' && !field.value)) {
        field.value = population[field.dataset.population];
        return;
      }
      population[field.dataset.population] = field.type === 'checkbox' ? field.checked :
        field.type === 'number' ? field.valueAsNumber : field.value;
      apply(draft => { draft.population = structuredClone(population); }, false);
    } else if (field.dataset.kinetics) {
      updateMotionField(field);
      if (field.dataset.kinetics === 'area') {
        drawingArea = false;
        render();
      }
    } else if (field.dataset.upload) {
      importFiles([...field.files], field.dataset.upload);
      field.value = '';
    } else if (field.hasAttribute('data-multi')) {
      multi = field.checked;
    } else {
      updateField(field, false);
      inputField = null;
    }
  }

  function updateField(field, typing) {
    if (field.hasAttribute('data-color')) {
      apply(draft => { draft.backdrop = { kind: 'color', color: field.value }; });
    } else if (field.hasAttribute('data-background-scale')) {
      if (field.value && field.checkValidity()) apply(draft => { draft.backdrop.scale = field.valueAsNumber; }, !typing, typing ? field : null);
      else if (!typing) field.value = game.backdrop.scale ?? 100;
      if (typing) root.querySelector('.canvas-stage').innerHTML = canvasView();
    } else if (field.hasAttribute('data-fit')) {
      apply(draft => { draft.backdrop.fit = field.value; });
    } else if (field.matches('[data-title]')) {
      apply(draft => { draft.title = field.value.trim() || 'Новая игра'; }, false, typing ? field : null);
      if (!typing) field.value = game.title;
    } else if (field.dataset.game) {
      apply(draft => { draft[field.dataset.game] = field.value; });
    } else if (field.dataset.property) {
      const key = field.dataset.property;
      const element = inspectedElement();
      if (element?.locked && key !== 'text') return;
      if (!element) return;
      if (field.checkValidity() && (field.type !== 'number' || field.value !== '')) {
        const value = field.type === 'number' ? field.valueAsNumber : field.value.trim() || categories[element.type].sample;
        editSelected(item => { item[key] = value; }, false, key === 'text', typing ? field : null);
        root.querySelector('.canvas-stage').innerHTML = canvasView();
        const label = [...root.querySelectorAll('.layer-list [data-piece]')].find(button => button.dataset.piece === element.id);
        if (label && key === 'text') {
          label.textContent = element.text;
          for (const action of label.parentElement.querySelectorAll('[data-layer]')) {
            const prefix = action.getAttribute('aria-label').split(':', 1)[0];
            action.setAttribute('aria-label', `${prefix}: ${element.text}`);
          }
        }
      }
      if (!typing) field.value = element[key];
    }
  }

  function updateMotionField(field) {
    const key = field.dataset.kinetics;
    if (!field.checkValidity() || (field.type === 'number' && !field.value)) return;
    motionForm[key] = field.type === 'checkbox' ? field.checked : ['number', 'range'].includes(field.type) ? field.valueAsNumber : field.value;
    for (const paired of root.querySelectorAll(`input[data-kinetics="${key}"]`)) {
      if (paired !== field) paired.value = motionForm[key];
    }
  }

  function input(event) {
    const field = event.target;
    if (field.matches('input[type=range][data-kinetics]')) updateMotionField(field);
    if (field.matches('input[data-title], input[data-property], input[data-background-scale]')) updateField(field, true);
  }

  function toggle(event) {
    const panel = event.target;
    if (!root.contains(panel)) return;
    if (panel.dataset.dynamicsPanel === 'population') populationOpen = panel.open;
    if (panel.dataset.dynamicsPanel === 'motion' && motionOpen !== panel.open) {
      motionOpen = panel.open;
      if (!motionOpen) drawingArea = false;
      root.querySelector('.canvas-stage').innerHTML = canvasView();
    }
  }

  function dropTarget(event) {
    return event.target.closest('[data-drop], .canvas-stage');
  }

  function dragover(event) {
    const target = dropTarget(event);
    if (!target || !event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    target.classList.add('drop-ready');
  }

  function dragleave(event) {
    const target = dropTarget(event);
    if (target && !(event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) target.classList.remove('drop-ready');
  }

  function drop(event) {
    const target = dropTarget(event);
    if (!target || !event.dataTransfer.files.length) return;
    event.preventDefault();
    target.classList.remove('drop-ready');
    importFiles([...event.dataTransfer.files], target.dataset.drop ?? (objectCategory(category) ? category : 'dynamic'));
  }

  const detachArea = bindMotionArea(root, () => motionForm.rect, rect => {
    motionForm.rect = rect;
    const frame = root.querySelector('.motion-area-rect');
    if (frame) Object.assign(frame.style, { left: `${rect.x}%`, top: `${rect.y}%`, width: `${rect.w}%`, height: `${rect.h}%` });
  });
  root.addEventListener('toggle', toggle, true);
  const detachManipulation = bindManipulation(root, () => game?.elements ?? [], () => selected, (id, changes) => {
    if (!selected.has(id)) selected = new Set([id]);
    const updates = new Map(changes.map(item => [item.id, item]));
    apply(draft => { draft.elements = draft.elements.map(item => updates.get(item.id) ?? item); });
  }, changes => {
    const field = root.querySelector('[data-property=rotation]');
    const item = changes.find(element => element.id === inspectedElement()?.id);
    if (field && item) field.value = item.rotation;
  });
  function beforeUnload(event) {
    if (!autosave.volatile && !importing && !dialog?.hasPendingSave?.()) return;
    event.preventDefault();
    event.returnValue = '';
  }
  window.addEventListener('beforeunload', beforeUnload);
  const listeners = { click, change, input, dragover, dragleave, drop };
  for (const [type, handler] of Object.entries(listeners)) root.addEventListener(type, handler);
  load();
  return () => {
    current = false;
    window.removeEventListener('beforeunload', beforeUnload);
    dialog?.close();
    detachArea();
    root.removeEventListener('toggle', toggle, true);
    detachManipulation();
    for (const [type, handler] of Object.entries(listeners)) root.removeEventListener(type, handler);
  };
}
