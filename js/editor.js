import { pickCanvasPiece } from './selection-geometry.js';
import { bindCanvasSelection, paintCompositionFrame } from './canvas-selection.js';
import { centeredMarqueeGroup, cloneComposition, groupLabel, groupMembers, groupNumber, singleMarqueeGroup, nextGroup } from './composition-groups.js';
import { openPublicationLinks } from './publication-links.js';
import { cloud, cloudEnabled } from './cloud-client.js';
import { cloudStatus, enableProjectSync, observeCloudSync, publishProject, scheduleCloudSync, syncProject } from './cloud-projects.js';
import { estimateWeight, paintWeight } from './game-weight.js';
import { optimizedImage } from './image-optimization.js';
import { chooseMaterials, collectMaterials } from './material-library.js';
import { materialBlob, materialOriginal, projectMaterials, registerProjectMaterials } from './material-store.js';
import { detailsFor, duplicateGame } from './game-library-store.js';
import { decoration, decorationMarkup, effectiveBreathMode, paintCounter } from './decor.js';
import { decorPanel, textPanel } from './decor-panel.js';
import { audioSettings, defaultCue, removeSound } from './audio.js';
import { createAudioEngine } from './audio-engine.js';
import { audioCatalog, inspectAudio, saveAudio } from './audio-store.js';
import { audioPanel } from './audio-panel.js';
import { emptyHistory, recordHistory, travelHistory } from './project-history.js';
import { historyPanel } from './history-panel.js';
import { breathSettings, orderedBreath } from './breath.js';
import { breathPanel, editorBreathPlan } from './breath-panel.js';
import { inheritedMotion, isDynamic, makeCopies, motionDefaults, populationDefaults, positionIn, resolveArea } from './dynamics.js';
import { areaOverlay, motionPanel, populationPanel, scalePanel } from './dynamics-panel.js';
import { bindMotionArea } from './motion-area.js';
import { normalizeRotation } from './rotation.js';
import { createAutosave } from './autosave.js';
import { imageBlob, imageVariant, prepareFont, prepareImages, readImage, saveImages, saveFont } from './images.js';
import { collectionDialog } from './collection.js';
import { bindManipulation } from './manipulation.js';
import { imageOptions, layers, objectCategory, uploadControl } from './editor-images.js';
import { icon } from './icons.js';
import { backgrounds, categories, createElement, createGame, demoGame, formats } from './model.js';
import { escape, scene } from './scene.js';
import { games, libraryState, getPreview, readLocal, storePreview } from './storage.js';

function control(label, key, value, min, max) {
  return `<label>${label}<input type="number" data-property="${key}" min="${min}" max="${max}" ${key === 'size' ? 'step="any"' : ''} value="${Number(value)}"></label>`;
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
  let materialDialog;
  let dynamicScale = 100;
  let optimizeUploads = true;
  let weightOpen = false;
  let importing = false;
  let category = 'background';
  let decorTab = 'breath';
  let textStyleOpen = false;
  let catalog = [];
  let audioPreview;
  let audioIndex = 1;
  const audioOpen = new Set(['library', 'events']);
  let status = '';
  let left = true;
  let right = true;
  let current = true;
  let timeline = emptyHistory();
  let backups = [];
  let historyOpen = false;
  let inputBase;
  let restoring = 0;
  let protecting = false;
  const autosave = createAutosave(snapshot => {
    const checkpoint = games.checkpoint(snapshot, timeline);
    if (cloudEnabled) checkpoint.saved.then(() => scheduleCloudSync(snapshot.id)).catch(() => {});
    return checkpoint;
  }, message => {
    const indicator = current && root.querySelector('[data-save-status]');
    if (indicator) indicator.textContent = message;
  });
  const unobserveCloud = observeCloudSync((id, message) => {
    if (current && game?.id === id) {
      const field = root.querySelector('[data-cloud-save]');
      if (field) field.textContent = message;
    }
  });
  let inputField;
  let population = { ...populationDefaults };
  let motionForm = structuredClone(motionDefaults);
  let populationOpen = false;
  const openGroups = new Set();
  let motionOpen = false;
  let drawingArea = false;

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
    let saveInitial = false, created = false;
    try {
      const implicit = !routeId || routeId === 'new';
      const resume = new URL(location.href).searchParams.has('resume') ? getPreview() : null;
      const id = createNew ? null : implicit ? await games.last() ?? resume?.id : decodeURIComponent(routeId);
      const opened = id ? await games.open(id) : {};
      timeline = opened.history ?? emptyHistory();
      if (opened.historyChangedElsewhere) status = 'Черновик изменён другой версией редактора. История продолжится с сохранённого состояния.';
      game = opened.game ?? (!opened.blocked && resume?.id === id ? resume : null);
      saveInitial = opened.needsCheckpoint || (!!game && !opened.game);
      if (!game && id === 'demo' && !opened.blocked) game = demoGame();
      if (!game && !id && (implicit || createNew)) {
        game = defaults();
        created = saveInitial = true;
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
    if (saveInitial) saveLocalProject(created);
    identify();
    await Promise.all([
      prepareImages([game]).catch(() => { status = 'Не удалось прочитать изображения черновика.'; }),
      games.backups(game.id).then(copies => { backups = copies; }).catch(() => {})
    ]);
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
    dialog = collectionDialog(type, (images, kind) => addImages(images, kind, undefined, 'crop'), {
      load: () => games.collection(id, type),
      save: state => games.saveCollection(id, type, state),
      material: async (results, folder, applyToGame) => {
        const entries = await collectMaterials(results, type, folder);
        if (applyToGame) await addExistingImages(entries, type);
      },
      close: () => {
        if (!current || game.id !== id) return;
        delete game.editorCollection;
        autosave.save(game);
      }
    });
  }

  async function protect(label, message, action) {
    if (protecting || importing) return;
    if (!confirm(message)) return;
    protecting = true;
    root.inert = true;
    let backedUp = false;
    try {
      const copy = await games.backup(game, label, selected);
      backedUp = true;
      if (!current) return;
      backups = [copy, ...backups].slice(0, 10);
      await action();
    } catch {
      status = backedUp ? 'Не удалось завершить действие. Резервная копия доступна в истории.'
        : 'Не удалось создать резервную копию. Действие отменено.';
    } finally {
      protecting = false;
      root.inert = false;
      if (current) render();
    }
  }

  function saveLocalProject(created = false) {
    const id = game.id;
    const saved = autosave.save(game);
    if (created) saved.then(ok => { if (ok) return enableProjectSync(id); }).catch(() => {});
    return saved;
  }

  async function newGame() {
    await protect('Перед созданием новой игры', 'Создать новую игру? Текущий черновик останется в разделе «Мои игры».', async () => {
      if (!await autosave.flush() || !current) return;
      game = defaults();
      selected = new Set();
      timeline = emptyHistory();
      backups = [];
      inputField = inputBase = null;
      category = 'background';
      audioIndex = 1;
      stopAudioPreview();
      loadDynamics();
      status = '';
      saveLocalProject(true);
      identify();
    });
  }

  function showHistory() {
    const panel = root.querySelector('[data-history-panel]');
    if (panel) panel.innerHTML = historyOpen ? historyPanel(timeline, backups) : '';
  }

  function apply(change, refresh = true, field = null, label = 'Изменение настроек проекта') {
    const before = { game: structuredClone(game), selected: [...selected], timeline };
    change(game);
    if (JSON.stringify(before.game) === JSON.stringify(game)) return;
    if (!field || inputField !== field) inputBase = field ? before : null;
    inputField = field;
    const base = inputBase ?? before;
    timeline = recordHistory(base.timeline, base.game, game, label, base.selected, [...selected]);
    status = '';
    autosave.save(game);
    if (refresh) render();
    else {
      root.querySelector('[data-action="undo"]').disabled = !timeline.cursor;
      root.querySelector('[data-action="redo"]').disabled = timeline.cursor === timeline.entries.length;
      root.querySelector('[data-editor-status]').textContent = '';
      showHistory();
    }
  }

  function refreshRestoredAssets() {
    const revision = ++restoring;
    const snapshot = game;
    prepareImages([snapshot]).then(() => {
      if (current && revision === restoring && game === snapshot) render();
    }).catch(() => {
      if (current && game === snapshot) {
        status = 'Не удалось прочитать некоторые изображения восстановленной версии.';
        render();
      }
    });
  }

  function travel(target) {
    const restored = travelHistory(game, timeline, target);
    if (!restored) return;
    stopAudioPreview();
    ({ game, history: timeline } = restored);
    selected = new Set(restored.selected);
    inputField = inputBase = null;
    loadDynamics();
    status = '';
    autosave.save(game);
    render();
    refreshRestoredAssets();
  }

  async function restoreBackup(id) {
    const copy = backups.find(item => item.id === id);
    if (!copy) return;
    await protect('Перед восстановлением копии', 'Восстановить выбранную копию? Текущее состояние будет сохранено отдельно.', () => {
      apply(draft => {
        for (const key of Object.keys(draft)) {
          if (!['id', 'updatedAt', 'editorCollection'].includes(key)) delete draft[key];
        }
        const { id, updatedAt, editorCollection, ...restored } = structuredClone(copy.game);
        Object.assign(draft, restored);
        selected = new Set(copy.selected ?? []);
        loadDynamics();
      }, true, null, 'Восстановление резервной копии');
      refreshRestoredAssets();
    });
  }

  function library() {
    const options = ['breath', 'decor'].includes(category) || (category === 'sound' && game.breath) ? '' : category === 'background'
      ? Object.entries(backgrounds).map(([id, label]) => `<button data-background="${id}" aria-pressed="${game.background === id}" type="button"><i class="swatch ${id}"></i>${label}</button>`).join('')
      : `<button data-action="add" type="button">${icon('plus', 16)} ${categories[category].sample}</button>`;
    return `<aside class="editor-panel library" aria-label="Материалы редактора">
      <div class="panel-heading"><h2>Материалы</h2><button class="icon-button" data-action="left" aria-label="Свернуть материалы">${icon('panel', 17)}</button></div>
      <div class="category-list">${Object.entries(categories).map(([key, item]) =>
        `<button type="button" data-category="${key}" aria-pressed="${key === category}">${icon(item.icon, 17)}${item.label}</button>`).join('')}
        <button data-category="decor" aria-pressed="${category === 'decor'}" type="button">${icon('settings', 17)}Оформление игры</button>
        <button class="breath-nav" data-category="breath" aria-pressed="${category === 'breath'}" type="button">${icon('wind', 17)}Механика выдохов</button>
      </div>
      ${category === 'breath' ? breathPanel(game, selected) : category === 'decor' ? '' : `<div class="panel-section"><h3>${categories[category].label}</h3><div class="library-options">${options}</div>
        ${category === 'sound' ? '<p>Загрузка, прослушивание и назначение звуков находятся в разделе «Звуки» под игровым полем.</p>' : ''}
        ${imageOptions(category, game.backdrop)}</div>`}
      ${layers(game, selected, multi, openGroups)}
    </aside>`;
  }

  function selectedComposition() {
    const items = game.elements.filter(item => selected.has(item.id));
    const number = items.length ? groupNumber(items[0]) : null;
    const complete = number && game.elements.filter(item => groupNumber(item) === number).length === items.length &&
      items.every(item => groupNumber(item) === number);
    return { items, number: complete ? number : null };
  }

  function selectionToolbar() {
    const { items, number } = selectedComposition();
    const button = (action, text, disabled = false, group = false) =>
      `<button type="button" class="button secondary" ${group ? 'data-group-action' : 'data-action'}="${action}" ${disabled ? 'disabled' : ''}>${text}</button>`;
    return `<section class="selection-toolbar" aria-label="Действия с выделением">
      <div class="row">
        ${button('select-all', 'Выделить всё', !game.elements.some(item => !item.hidden))}
        ${button('select-none', 'Снять выделение', !items.length)}
        ${button('create', 'Создать группу', items.length < 2 || number, true)}
        ${number ? button('duplicate', 'Дублировать', false, true) : button('duplicate', 'Дублировать', !items.length)}
        ${button('ungroup', 'Разгруппировать', !number, true)}
        ${button('remove', 'Удалить выделенное', !items.some(item => !item.locked))}
      </div>
      <small>${items.length ? `${number ? escape(groupLabel(game, number)) + ' · ' : ''}Выбрано: ${items.length} · Alt + нажатие — один объект` :
        'Потяните рамку из пустого места. Обведите центр головки, чтобы выделить группу. Alt — отдельные объекты.'}</small>
      ${number ? `<details class="group-extra"><summary>Настройки группы</summary><div class="row">
        ${button('rename', 'Назвать группу', false, true)}
        ${button('hidden', items.every(item => item.hidden) ? 'Показать группу' : 'Скрыть группу', false, true)}
        ${button('locked', items.every(item => item.locked) ? 'Открепить группу' : 'Закрепить группу', false, true)}
        ${game.breath?.mode !== 'group' && (!game.breath || game.breath.grouping !== 'manual' || game.breath.mode === 'object') ?
          button('manual', 'Разлетаться по группам', false, true) : ''}
      </div></details>` : ''}
    </section>`;
  }

  function expandSelection(ids) {
    const groups = groupMembers(game.elements);
    const numbers = new Map(game.elements.map(item => [item.id, groupNumber(item)]));
    return new Set(ids.flatMap(id => (groups.get(numbers.get(id)) ?? [{ id }]).map(item => item.id)));
  }

  async function actOnGroup(action) {
    const { items, number } = selectedComposition();
    if (items.length < 2 && !number) return;
    const ids = new Set(items.map(item => item.id));
    const message = value => { status = value; render(); };
    if (action === 'create' || action === 'duplicate') {
      const free = nextGroup(game.elements);
      if (!free) { message('Все 150 номеров групп заняты.'); return; }
      openGroups.add(free);
      apply(draft => {
        if (draft.breathGroupNames) delete draft.breathGroupNames[free];
        if (action === 'create') {
          for (const item of draft.elements) if (ids.has(item.id)) item.breathGroup = free;
        } else {
          const copies = cloneComposition(items, free);
          draft.elements.push(...copies);
          selected = new Set(copies.map(item => item.id));
        }
      }, true, null, action === 'create' ? 'Создание группы' : 'Дублирование группы');
      return;
    }
    if (!number) return;
    if (action === 'rename') {
      const name = prompt('Название группы', groupLabel(game, number))?.trim();
      if (name) apply(draft => {
        draft.breathGroupNames = { ...draft.breathGroupNames, [number]: name.slice(0, 100) };
      }, true, null, 'Название группы');
      return;
    }
    if (action === 'manual') {
      changeBreath((draft, settings) => {
        settings.grouping = 'manual';
        if (settings.mode === 'object') settings.mode = 'field';
        settings.count = Math.max(1, groupMembers(draft.elements.filter(isDynamic)).size);
      }, 'Разлёт по группам');
      return;
    }
    const value = !items.every(item => item[action]);
    apply(draft => {
      for (const item of draft.elements) if (ids.has(item.id)) {
        if (action === 'ungroup') delete item.breathGroup;
        else if (action === 'hidden' || action === 'locked') item[action] = value;
      }
      if (action === 'ungroup') delete draft.breathGroupNames?.[number];
    }, true, null, ({ hidden: 'Видимость группы', locked: 'Закрепление группы', ungroup: 'Разгруппирование' })[action]);
  }

  function inspector(element) {
    const group = game.elements.filter(item => selected.has(item.id));
    const multiple = group.length > 1;
    const canEdit = group.some(item => !item.locked);
    const images = group.some(item => objectCategory(item.type) && !item.locked);
    const operations = (images || group.some(item => item.type === 'text' && !item.locked)) ? `<div class="image-tools">
      ${images ? `<button class="button secondary" data-action="flip-x">Отразить по горизонтали</button>
      <button class="button secondary" data-action="flip-y">Отразить по вертикали</button>` : ''}
      <button class="button secondary" data-action="front">На передний план</button>
      <button class="button secondary" data-action="back">На задний план</button>
      ${images && !multiple ? uploadControl('Заменить изображение', 'replace') : ''}
    </div>` : '';
    const settings = element ? `
      <div class="panel-section">${multiple ? `<p>Выбрано: ${group.length}</p>` : `<label>${element.type === 'text' ? `Текст<textarea data-property="text" maxlength="600">${escape(element.text)}</textarea>` : `Название<input data-property="text" maxlength="120" value="${escape(element.text)}">`}</label>`}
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
      ${operations}${!multiple && element.type === 'text' ? textPanel(game, element, textStyleOpen) : ''}</fieldset></div>
      <div class="panel-section"><fieldset class="object-fields" ${canEdit ? '' : 'disabled'}><legend>Поведение</legend>
      ${!multiple ? `<button class="button danger" data-action="remove">${icon('trash', 16)} Удалить элемент</button>` : ''}</fieldset></div>` :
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
    const { items } = selectedComposition();
    const composition = items.length > 1;
    const frame = composition ? `<div data-composition-frame class="composition-frame" hidden>
      ${!drawingArea && !items.some(item => item.locked) ? ['nw', 'ne', 'sw', 'se', 'rotate'].map(handle =>
        `<span class="composition-handle composition-${handle}" data-composition-handle="${handle}" title="${handle === 'rotate' ? 'Повернуть композицию' : 'Изменить размер композиции'}"></span>`).join('') : ''}
    </div>` : '';
    const overlay = frame + (motionOpen ? areaOverlay(resolveArea(motionForm, game.motionDefaults), drawingArea) : '') +
      ['breath', 'restart', 'sound', 'counter', ...(category === 'decor' && decorTab === 'reward' ? ['reward'] : [])]
        .map(key => decorationMarkup(game, key, {
          selected: category === 'decor' && decorTab === key,
          muted: game.audio?.muted || readLocal('settings', {}).sound === false
        })).join('');
    let breathNumbers;
    if (category === 'breath' && game.breath) {
      const settings = breathSettings(game);
      if (settings.mode === 'group' || (settings.mode !== 'object' && settings.grouping !== 'random')) {
        breathNumbers = editorBreathPlan(game).numbers;
        if (settings.grouping === 'manual' || settings.mode === 'group') {
          for (const item of orderedBreath(game)) if (item.breathGroup && (settings.mode !== 'group' || breathNumbers.has(item.id))) breathNumbers.set(item.id, item.breathGroup);
        }
      }
    }
    const markup = scene(game, { editor: true, selected, composition, overlay, breathNumbers });
    if (decoration(game, 'counter').mode === 'none') return markup;
    const template = document.createElement('template');
    template.innerHTML = markup;
    const config = decoration(game, 'counter');
    const settings = game.breath && breathSettings(game);
    const total = game.breath ? editorBreathPlan({ ...game, breath: { ...settings, mode: effectiveBreathMode(game, settings.mode) } }).groups.length : 6;
    paintCounter(template.content.querySelector('[data-decoration=counter]'), config, 0, total);
    return template.innerHTML;
  }

  async function updatePopulation(action) {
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
    const label = action === 'shuffle' ? 'Перемешивание объектов' : action === 'populate' ? 'Изменение количества объектов' : 'Размеры и углы группы';
    const update = () => apply(draft => {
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
    }, true, null, label);
    if (removeCount) await protect('Перед уменьшением количества объектов',
      `Удалить динамические объекты: ${removeCount}? Перед удалением будет создана резервная копия.`, update);
    else update();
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
    }, true, null, action === 'reset-motion' ? 'Сброс движения' : all ? 'Общее движение и область' : 'Движение и область выбранных объектов');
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
        <input class="game-title" aria-label="Название игры" data-title maxlength="100" value="${escape(game.title)}">
        <div class="toolbar-actions">
          <button class="button secondary" data-action="undo" title="Ctrl + Z" ${timeline.cursor ? '' : 'disabled'}>${icon('undo', 18)} Отменить действие</button>
          <button class="button secondary" data-action="redo" title="Ctrl + Y / Ctrl + Shift + Z" ${timeline.cursor < timeline.entries.length ? '' : 'disabled'}>${icon('redo', 18)} Повторить действие</button>
          <button class="button secondary" data-action="history" aria-expanded="${historyOpen}" aria-controls="editor-history">История изменений</button>
          <button class="button secondary" data-action="preview">${icon('play', 16)} Предпросмотр</button>
          <button class="button secondary" data-action="save">Сохранить</button>
          <button class="button secondary" data-action="save-as">Сохранить как</button>
          ${cloud?.session ? '<button class="button secondary" data-action="cloud-sync">В облако</button><button class="button primary" data-action="publish-cloud">Опубликовать</button>' : ''}
        </div>
      </div>
      <div class="row editor-project-actions">
        <button class="button secondary" data-action="new">Новая игра</button>
        <button class="button secondary" data-action="save-materials">Сохранить материалы игры</button>
        <button class="button secondary" data-action="clear-field">Очистить игровое поле</button>
        <button class="button secondary" data-action="reset-settings">Сбросить настройки</button>
      </div>
      <label class="checkbox editor-optimize-uploads"><input type="checkbox" data-optimize-uploads ${optimizeUploads ? 'checked' : ''}> Оптимизировать загружаемые изображения</label>
      <div id="editor-history" data-history-panel>${historyOpen ? historyPanel(timeline, backups) : ''}</div>
      <div class="editor-grid ${left ? '' : 'left-closed'} ${right ? '' : 'right-closed'}">
        ${left ? library() : ''}
        <section class="canvas card">
          <div class="canvas-heading"><div class="row">${!left ? '<button class="button secondary" data-action="left">Материалы</button>' : ''}<h2>Игровое поле</h2></div>
          <div class="row">${select('Формат', 'format', game.format, Object.fromEntries(Object.keys(formats).map(key => [key, key])), 'data-game')}
          ${drawingArea ? '<button class="button secondary" data-action="draw-motion-area">Готово</button>' : ''}
          ${!right ? '<button class="button secondary" data-action="right">Настройки</button>' : ''}</div></div>
          ${selectionToolbar()}
          <div class="canvas-stage">${canvasView()}</div>
          <div class="canvas-foot"><div><p role="status" data-save-status>${escape(autosave.state)}</p>${cloudEnabled ? `<p data-cloud-save role="status">${escape(cloudStatus(game.id) || 'Сохранено локально')}</p>` : ''}<p data-editor-status aria-live="polite">${escape(status)}</p></div><button class="button secondary" data-action="preview">${icon('play', 16)} Предпросмотр</button></div>
          ${category === 'decor' ? decorPanel(game, decorTab) : ''}
          ${category === 'sound' ? audioPanel(game, selected, catalog, audioOpen, audioIndex) : ''}
          <details class="dynamics-section" data-weight-panel ${weightOpen ? 'open' : ''}>
            <summary>Вес игровых материалов<span data-weight-total></span></summary>
            <div class="dynamics-content"><div data-weight-details aria-live="polite"></div>
            <button type="button" class="button secondary" data-action="optimize-game">Оптимизировать материалы игры</button></div>
          </details>
          ${scalePanel(dynamicScale)}
          ${populationPanel(game, population, populationOpen)}
          ${motionPanel(motionForm, motionOpen, drawingArea, game.elements.some(item => selected.has(item.id) && isDynamic(item)))}
        </section>
        ${right ? inspector(element) : ''}
      </div>`;
    paintCompositionFrame(root.querySelector('.canvas-stage .scene'));
    for (const field of root.querySelectorAll('input[type=file][data-upload], input[data-breath-upload], input[data-decor-upload], input[data-audio-upload]')) {
      const picker = document.createElement('button');
      picker.type = 'button';
      picker.className = 'button secondary material-source-picker';
      picker.textContent = 'Выбрать из моих материалов';
      picker.dataset.action = 'choose-materials';
      const label = field.closest('label');
      if (label) {
        field.setAttribute('aria-label', `Загрузить с компьютера · ${label.firstChild.textContent.trim()}`);
        const hint = document.createElement('span');
        hint.className = 'material-upload-hint';
        hint.textContent = 'Загрузить с компьютера';
        field.before(hint);
        label.after(picker);
      }
    }
    const weightPanel = root.querySelector('[data-weight-panel]');
    estimateWeight(game).then(files => {
      if (weightPanel.isConnected) paintWeight(weightPanel, files);
    }).catch(() => {});
    if (property) root.querySelector(`[data-property="${property}"]`)?.focus();
  }

  function changeBreath(update, label = 'Механика выдохов') {
    apply(draft => {
      draft.breath = breathSettings(draft);
      update(draft, draft.breath);
    }, true, null, label);
  }

  function selectedBreath(draft) {
    return draft.elements.filter(element => isDynamic(element) && selected.has(element.id));
  }

  function setBreathImage(asset, scope, ids = selected) {
    changeBreath((draft, settings) => {
      if (scope === 'common') Object.assign(settings.effect, { kind: 'replace', asset });
      else for (const item of draft.elements.filter(element => isDynamic(element) && ids.has(element.id))) {
        item.breathExit = { ...item.breathExit, kind: 'replace', asset };
      }
    }, 'Изображение для эффекта');
  }

  function setProjectFont(font, name, scope, ids = selected) {
    apply(draft => {
      draft.decor ??= {};
      draft.decor.fonts = { ...draft.decor.fonts, [font]: name };
      if (scope !== 'text') draft.decor[scope] = { ...draft.decor[scope], font };
      else for (const item of draft.elements) {
        if (ids.has(item.id) && !item.locked && item.type === 'text') item.textStyle = { ...item.textStyle, font };
      }
    }, true, null, 'Добавление шрифта');
  }

  function setProjectSounds(metadata, replacing) {
    stopAudioPreview();
    changeAudio((draft, config) => {
      if (replacing) {
        const previous = config.library.find(sound => sound.id === replacing);
        if (previous) config.library = config.library.map(sound => sound.id === replacing ?
          { ...metadata[0], id: replacing, name: previous.name } : sound);
      } else config.library.push(...metadata.map(sound => ({ ...sound, id: crypto.randomUUID() })));
    }, replacing ? 'Замена аудиофайла' : 'Добавление звуков');
  }

  function pickMaterials(button) {
    const field = button.previousElementSibling?.querySelector('input[type=file]');
    if (!field) return;
    const { upload, breathUpload, decorUpload, audioUpload, id } = field.dataset;
    const scope = field.closest('[data-decor-scope]')?.dataset.decorScope;
    const kind = audioUpload ? 'audio' : decorUpload === 'font' ? 'font' : 'image';
    materialDialog = chooseMaterials({
      multiple: field.multiple,
      accept: item => item.kind === kind,
      choose: async items => {
        if (!current || !items.length) return;
        const [item] = items;
        if (kind === 'image' || kind === 'font') await prepareImages([], items.map(entry => entry.asset));
        const blob = await (decorUpload && kind === 'image' ? materialOriginal(item) : materialBlob(item));
        if (!blob) throw new Error('Файл материала недоступен.');
        if (decorUpload && kind === 'image' && blob.type !== 'image/png') throw new Error('Для оформления выберите изображение PNG.');
        if (!current) return;
        if (upload) await addExistingImages(items, upload, [...selected][0]);
        else if (breathUpload) setBreathImage(item.asset, breathUpload);
        else if (audioUpload) setProjectSounds(items.map(({ asset, name, duration }) => ({ asset, name, duration })), id);
        else if (kind === 'font') {
          await prepareFont(item.asset);
          if (current) setProjectFont(item.asset, item.name, scope);
        } else changeDecor(scope, { [decorUpload]: item.asset }, 'Оформление из материалов');
      }
    });
  }

  function saveProjectMaterials() {
    const items = projectMaterials(game);
    if (!items.length) { status = 'Сначала загрузите в игру изображения, звуки или шрифты.'; render(); return; }
    const modal = document.createElement('dialog');
    modal.className = 'card library-dialog';
    modal.innerHTML = `<form><h2>Сохранить материалы игры</h2>
      <label>Новая папка для выбранных файлов<input name="folder" value="${escape(game.title)}" maxlength="120"></label>
      <div class="material-project-choices">${items.map((item, index) =>
        `<label class="checkbox"><input type="checkbox" name="item" value="${index}" checked> ${escape(item.name)}</label>`).join('')}</div>
      <div class="row"><button class="button primary">Сохранить выбранные</button><button type="button" class="button secondary">Отмена</button></div><p role="status"></p></form>`;
    materialDialog = modal;
    document.body.append(modal);
    modal.querySelector('[type=button]').onclick = () => modal.close();
    modal.addEventListener('close', () => modal.remove(), { once: true });
    modal.querySelector('form').onsubmit = async event => {
      event.preventDefault();
      const data = new FormData(event.target);
      const group = data.getAll('item').map(index => items[Number(index)]);
      const feedback = modal.querySelector('[role=status]');
      if (!group.length) { feedback.textContent = 'Выберите хотя бы один материал.'; return; }
      const submit = modal.querySelector('.primary');
      submit.disabled = true;
      importing = true;
      try {
        await registerProjectMaterials(group, { newFolder: data.get('folder').trim() });
        modal.close();
        status = `Сохранено в «Мои материалы»: ${group.length}.`;
      } catch {
        feedback.textContent = 'Не удалось сохранить материалы.';
      } finally {
        importing = false;
        submit.disabled = false;
        if (current) render();
      }
    };
    modal.showModal();
  }

  async function optimizeGame() {
    await protect('Перед оптимизацией изображений', 'Оптимизировать изображения этой игры? Исходники сохранятся. Перед изменениями будет создана резервная копия.', async () => {
      const replacements = new Map();
      for (const item of projectMaterials(game).filter(item => item.kind === 'image')) {
        const { asset } = item;
        if (await imageVariant(asset)) continue;
        const blob = await imageBlob(asset);
        if (!blob) continue;
        const intent = item.category === 'background' ? 'background' : ['buttons', 'reward'].includes(item.category) ? 'overlay' : 'object';
        const variant = await optimizedImage(blob, intent).catch(() => blob);
        if (variant === blob) continue;
        const original = await imageBlob(`original:${asset}`) ?? blob;
        const [record] = await saveImages([{ blob: variant, original, name: item.name }], { intent, optimize: false });
        replacements.set(asset, record.asset);
      }
      if (!replacements.size) { status = 'Подходящих изображений для оптимизации нет.'; return; }
      await prepareImages([], [...replacements.values()]);
      apply(draft => {
        const set = (item, key) => {
          if (replacements.has(item?.[key])) item[key] = replacements.get(item[key]);
        };
        set(draft.backdrop, 'asset');
        set(draft.breath?.effect, 'asset');
        for (const item of draft.elements) { set(item, 'asset'); set(item.breathExit, 'asset'); }
        for (const slot of Object.values(draft.decor ?? {})) { set(slot, 'image'); set(slot, 'imageOff'); }
      }, true, null, 'Оптимизация материалов игры');
      status = `Оптимизировано изображений: ${replacements.size}. Оригиналы сохранены.`;
    });
  }


  function scaleDynamic(action) {
    const items = game.elements.filter(item => isDynamic(item) && !item.locked &&
      (action === 'scale-all' || selected.has(item.id)));
    if (!items.length) { status = 'Выберите незакреплённые динамические объекты.'; render(); return; }
    const minimum = Math.max(...items.map(item => 5 / item.size));
    const maximum = Math.min(...items.map(item => 100 / item.size));
    const factor = Math.min(maximum, Math.max(minimum, dynamicScale / 100));
    const ids = new Set(items.map(item => item.id));
    const limited = factor !== dynamicScale / 100;
    dynamicScale = 100;
    apply(draft => {
      for (const item of draft.elements) if (ids.has(item.id)) item.size = Math.min(100, Math.max(5, item.size * factor));
    }, true, null, 'Общий масштаб объектов');
    if (limited) { status = `Масштаб ограничен диапазоном размеров: ${Math.round(factor * 100)}%.`; render(); }
  }

  async function importBreathAsset(file, scope) {
    if (!file || importing) return;
    importing = true;
    const ids = new Set(selected);
    try {
      const { blob, original, name } = await readImage(file, { pixels: false });
      const [{ asset }] = await saveImages([{ blob, original, name }], { intent: 'overlay', optimize: optimizeUploads });
      if (!current) return;
      setBreathImage(asset, scope, ids);
    } catch (error) {
      status = error.message || 'Не удалось сохранить изображение для замены.';
      if (current) render();
    } finally { importing = false; }
  }

  function changeAudio(update, label, refresh = true, field = null) {
    apply(draft => {
      draft.audio = audioSettings(draft);
      update(draft, draft.audio);
    }, refresh, field, label);
  }

  async function refreshAudioCatalog() {
    try {
      catalog = await audioCatalog();
      if (current && category === 'sound' && !importing) render();
    } catch { /* The built-in library is still available. */ }
  }

  async function importSounds(files, replacing) {
    if (!files.length || importing) return;
    importing = true;
    const records = [];
    const failed = [];
    try {
      for (const file of replacing ? files.slice(0, 1) : files) {
        try { records.push(await inspectAudio(file)); }
        catch (error) { failed.push(`${file.name}: ${error.message}`); }
      }
      if (records.length) {
        await saveAudio(records);
        if (!current) return;
        setProjectSounds(records.map(({ blob, ...record }) => record), replacing);
        catalog = await audioCatalog();
      }
      status = failed.join(' ') || `Звуков загружено: ${records.length}.`;
    } catch {
      status = 'Не удалось сохранить аудиофайлы.';
    } finally {
      importing = false;
      if (current) render();
    }
  }

  function stopAudioPreview() {
    audioPreview?.close();
    audioPreview = undefined;
  }

  function listen(ref) {
    stopAudioPreview();
    const preview = createAudioEngine({ library: audioSettings(game).library, volumes: { master: 55, action: 80 },
      onError: () => {
        if (current) root.querySelector('[data-editor-status]').textContent = 'Не удалось прослушать звук.';
      }
    });
    audioPreview = preview;
    preview.unlock().then(ready => {
      if (ready && audioPreview === preview) preview.play(ref);
    });
  }

  function applyAudioCue(button, action) {
    const fieldset = button.closest('[data-cue]');
    const value = key => fieldset.querySelector(`[data-cue-field="${key}"]`);
    if (!value('delay').reportValidity()) return;
    const ref = value('ref').value;
    const cue = { ref, timing: value('timing').value, delay: value('delay').valueAsNumber || 0, voice: value('voice').checked };
    changeAudio((draft, config) => {
      if (action === 'audio-apply-breath') {
        if (ref === '@inherit') delete config.breaths[audioIndex];
        else config.breaths[audioIndex] = cue;
      } else {
        for (const item of draft.elements) {
          if (!isDynamic(item) || (action === 'audio-apply-selected' && !selected.has(item.id))) continue;
          if (ref === '@inherit') delete item.audioCue;
          else item.audioCue = { ...cue };
        }
      }
    }, action === 'audio-apply-breath' ? 'Звук отдельного выдоха' : 'Назначение звуков объектам');
  }

  function editAudioField(field) {
    if (!field.checkValidity()) return;
    const { audioEvent, audioKey, audioSetting, audioButton, audioMusic, audioName } = field.dataset;
    const value = field.type === 'checkbox' ? field.checked : field.type === 'number' ? field.valueAsNumber : field.value;
    if (field.type === 'number' && !Number.isFinite(value)) return;
    changeAudio((draft, config) => {
      if (audioEvent) {
        if (value === '@inherit') delete config.events[audioEvent];
        else config.events[audioEvent] = { ...defaultCue, ...config.events[audioEvent], [audioKey]: value };
      } else if (audioSetting) config[audioSetting] = value;
      else if (audioButton) config.button[audioButton] = value;
      else if (audioMusic) config.music[audioMusic] = value;
      else if (audioName) {
        const sound = config.library.find(item => item.id === audioName);
        if (sound && value.trim()) config.library = config.library.map(item => item.id === audioName ? { ...item, name: value.trim() } : item);
      }
    }, audioName ? 'Переименование звука' : 'Настройки звука');
  }

  function changeDecor(scope, values, label = 'Оформление игры') {
    apply(draft => {
      if (scope === 'text') {
        for (const item of draft.elements) {
          if (selected.has(item.id) && !item.locked && item.type === 'text') item.textStyle = { ...item.textStyle, ...values };
        }
      } else {
        draft.decor ??= {};
        draft.decor[scope] = { ...draft.decor[scope], ...values };
      }
    }, true, null, label);
  }

  async function importDecor(file, scope, key) {
    if (!file || importing) return;
    const project = game.id;
    const ids = new Set(selected);
    importing = true;
    try {
      if (key === 'font') {
        const font = await saveFont(file);
        if (!current || game.id !== project) return;
        setProjectFont(font, file.name, scope, ids);
      } else {
        const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
        if (signature.join(',') !== '137,80,78,71,13,10,26,10') throw new Error('Выберите изображение PNG.');
        const [{ asset }] = await saveImages([await readImage(file, { pixels: false })], { intent: 'overlay', optimize: optimizeUploads });
        if (current && game.id === project) changeDecor(scope, { [key]: asset }, 'Загрузка оформления');
      }
    } catch (error) {
      status = error.message || 'Не удалось сохранить файл оформления.';
    } finally {
      importing = false;
      if (current) render();
    }
  }

  root.addEventListener('pointerdown', event => {
    const node = event.target.closest('.decor-editing');
    if (!node || event.button !== 0 || !game || protecting || drawingArea) return;
    const scope = node.dataset.decoration;
    const origin = decoration(game, scope);
    const rect = node.closest('.scene').getBoundingClientRect();
    const limit = value => Math.round(Math.max(0, Math.min(100, value)) * 100) / 100;
    let position;
    const move = next => {
      if (Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) < 3 && !position) return;
      position = { x: limit(origin.x + 100 * (next.clientX - event.clientX) / rect.width),
        y: limit(origin.y + 100 * (next.clientY - event.clientY) / rect.height) };
      node.style.setProperty('--hud-x', `${position.x}%`);
      node.style.setProperty('--hud-y', `${position.y}%`);
    };
    const finish = next => {
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', finish);
      node.removeEventListener('pointercancel', finish);
      if (next.type === 'pointerup') {
        category = 'decor';
        decorTab = scope;
        if (position) changeDecor(scope, position, 'Перемещение оформления');
        else render();
      } else if (position) render();
    };
    event.preventDefault();
    node.setPointerCapture(event.pointerId);
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', finish);
    node.addEventListener('pointercancel', finish);
  });

  async function click(event) {
    const button = event.target.closest('button');
    if (!button || !game || protecting) return;
    if (button.matches('.decor-editing')) {
      if (!drawingArea) {
        category = 'decor';
        decorTab = button.dataset.decoration;
        render();
        root.querySelector(`.decor-editing[data-decoration="${decorTab}"]`)?.focus();
      }
      return;
    }
    if (button.dataset.selectGroup) {
      const number = Number(button.dataset.selectGroup);
      selected = new Set((groupMembers(game.elements).get(number) ?? []).map(item => item.id));
      openGroups.add(number);
      loadMotionForm();
      render();
      return;
    }
    if (button.dataset.groupAction) { await actOnGroup(button.dataset.groupAction); return; }
    if (button.dataset.decorTab) { decorTab = button.dataset.decorTab; render(); return; }
    if (button.dataset.decorRemove) {
      changeDecor(button.closest('[data-decor-scope]').dataset.decorScope, { [button.dataset.decorRemove]: null }, 'Удаление оформления');
      return;
    }
    if (button.dataset.audioPreview) { listen(button.dataset.audioPreview); return; }
    if (button.dataset.audioRemove) {
      stopAudioPreview();
      changeAudio(draft => removeSound(draft, button.dataset.audioRemove), 'Удаление звука');
      return;
    }
    if (button.dataset.historyIndex !== undefined) {
      travel(Number(button.dataset.historyIndex));
      return;
    }
    if (button.dataset.historyBackup) {
      await restoreBackup(button.dataset.historyBackup);
      return;
    }
    const { piece, background, action, layer, id } = button.dataset;
    if (button.dataset.breathOrder) {
      changeBreath((draft, settings) => {
        const ids = orderedBreath(draft).map(item => item.id);
        const index = ids.indexOf(id);
        const next = index + Number(button.dataset.breathOrder);
        if (index >= 0 && ids[next]) [ids[index], ids[next]] = [ids[next], ids[index]];
        settings.order = ids;
      }, 'Порядок выдохов');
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
      }, true, null, ({ up: 'Слой выше', down: 'Слой ниже', hidden: 'Видимость слоя', locked: 'Закрепление слоя' })[layer]);
      return;
    }
    if (piece) {
      const stage = button.closest('.canvas-stage .scene');
      const target = stage && event.detail ? pickCanvasPiece(stage, event.clientX, event.clientY) : button;
      if (!target) return;
      const id = target.dataset.piece;
      const picked = stage && !event.altKey ? expandSelection([id]) : new Set([id]);
      if (!event.altKey && ((multi && picked.size === 1) || event.shiftKey || event.ctrlKey || event.metaKey)) {
        const remove = [...picked].every(id => selected.has(id));
        for (const member of picked) {
          if (remove) selected.delete(member);
          else selected.add(member);
        }
      } else selected = picked;
      loadMotionForm();
      render();
    } else if (background) {
      apply(draft => { draft.background = background; delete draft.backdrop; }, true, null, 'Выбор фона');
    } else if (button.dataset.category) {
      category = button.dataset.category;
      if (category !== 'sound') stopAudioPreview();
      render();
      if (category === 'sound') refreshAudioCatalog();
    } else {
      switch (action) {
        case 'select-all':
          selected = expandSelection(game.elements.filter(item => !item.hidden).map(item => item.id));
          loadMotionForm();
          render();
          break;
        case 'select-none':
          selected.clear();
          loadMotionForm();
          render();
          break;
        case 'audio-stop': stopAudioPreview(); break;
        case 'audio-reuse': {
          const asset = root.querySelector('[data-audio-reuse]')?.value;
          const item = catalog.find(sound => sound.asset === asset);
          if (item) changeAudio((draft, config) => { config.library.push({ ...item, id: crypto.randomUUID() }); }, 'Добавление сохранённого звука');
          break;
        }
        case 'audio-apply-selected':
        case 'audio-apply-all':
        case 'audio-apply-breath': applyAudioCue(button, action); break;
        case 'breath-enable': changeBreath(() => {}); break;
        case 'breath-toggle-selected':
          changeBreath(draft => {
            const items = selectedBreath(draft);
            const enable = items.every(item => item.breathEnabled === false);
            for (const item of items) item.breathEnabled = enable;
          }, 'Участие объектов в выдохах');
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
          }, action === 'breath-assign' ? 'Назначение группы выдохов' : 'Автораспределение выдохов');
          break;
        }
        case 'breath-use-common':
          changeBreath(draft => { for (const item of selectedBreath(draft)) delete item.breathExit; }, 'Общий эффект исчезновения');
          break;
        case 'optimize-game': await optimizeGame(); break;
        case 'choose-materials': pickMaterials(button); break;
        case 'save-materials': saveProjectMaterials(); break;
        case 'scale-all':
        case 'scale-selected': scaleDynamic(action); break;
        case 'populate':
        case 'shuffle':
        case 'resize-population':
          await updatePopulation(action);
          break;
        case 'apply-motion-selected':
        case 'apply-motion-all':
          updateMotion(action);
          break;
        case 'reset-motion':
          await protect('Перед сбросом движения', 'Сбросить настройки движения? Перед сбросом будет создана резервная копия.',
            () => updateMotion(action));
          break;
        case 'draw-motion-area':
          drawingArea = !drawingArea;
          render();
          if (drawingArea) root.querySelector('.canvas-stage').scrollIntoView({ block: 'center' });
          break;
        case 'left': left = !left; render(); break;
        case 'right': right = !right; render(); break;
        case 'undo': travel(timeline.cursor - 1); break;
        case 'redo': travel(timeline.cursor + 1); break;
        case 'history':
          historyOpen = !historyOpen;
          render();
          if (historyOpen) root.querySelector('.history-panel button')?.focus();
          else root.querySelector('.editor-toolbar [data-action=history]')?.focus();
          break;
        case 'add': {
          const element = { ...createElement(category), ...(category === 'dynamic' ? inheritedMotion(game) : {}) };
          if (category === 'dynamic' && !population.sources.length) population.sources = [element.id];
          apply(draft => {
            selected = new Set([element.id]);
            draft.elements.push(element);
          }, true, null, 'Добавление объекта');
          break;
        }
        case 'remove': {
          const count = game.elements.filter(element => selected.has(element.id) && !element.locked).length;
          const remove = () => apply(draft => {
            draft.elements = draft.elements.filter(element => !selected.has(element.id) || element.locked);
            selected = new Set(draft.elements.filter(element => selected.has(element.id)).map(element => element.id));
          }, true, null, count > 1 ? `Удаление объектов (${count})` : 'Удаление объекта');
          if (count > 1) await protect('Перед массовым удалением', `Удалить выбранные объекты: ${count}? Будет создана резервная копия.`, remove);
          else remove();
          break;
        }
        case 'rotate-step':
        case 'rotate-reset':
          editSelected(item => {
            if (objectCategory(item.type)) {
              item.rotation = action === 'rotate-reset' ? 0 : normalizeRotation(item.rotation + Number(button.dataset.degrees));
            }
          }, true, false, null, action === 'rotate-reset' ? 'Сброс угла поворота' : 'Шаговый поворот');
          break;
        case 'flip-x':
        case 'flip-y': {
          const key = action === 'flip-x' ? 'flipX' : 'flipY';
          editSelected(item => { if (objectCategory(item.type)) item[key] = !item[key]; }, true, false, null, 'Отражение объектов');
          break;
        }
        case 'front':
        case 'back':
          apply(draft => {
            const chosen = draft.elements.filter(item => selected.has(item.id) && !item.locked);
            const rest = draft.elements.filter(item => !chosen.includes(item));
            draft.elements = action === 'front' ? [...rest, ...chosen] : [...chosen, ...rest];
          }, true, null, action === 'front' ? 'На передний план' : 'На задний план');
          break;
        case 'duplicate':
          apply(draft => {
            const items = draft.elements.filter(item => selected.has(item.id) && !item.locked);
            if (!items.length) return;
            const copies = cloneComposition(items);
            selected = new Set(copies.map(item => item.id));
            draft.elements.push(...copies);
          }, true, null, 'Дублирование объектов');
          break;
        case 'solid':
        case 'clear-background':
          apply(draft => {
            draft.backdrop = action === 'solid' ? { kind: 'color', color: draft.backdrop?.color ?? '#e4f4eb' } : { kind: 'transparent' };
          }, true, null, action === 'solid' ? 'Однотонный фон' : 'Удаление фона');
          break;
        case 'collection': openCollection(category); break;
        case 'new': await newGame(); break;
        case 'clear-field':
          await protect('Перед очисткой поля', 'Удалить все объекты и фон с игрового поля? Будет создана резервная копия.', () => {
            apply(draft => { draft.elements = []; draft.backdrop = { kind: 'transparent' }; selected.clear(); }, true, null, 'Очистка игрового поля');
          });
          break;
        case 'reset-settings':
          await protect('Перед сбросом настроек', 'Сбросить параметры поля, движения, выдохов и объектов? Название, фон, изображения и порядок слоёв сохранятся.', () => {
            apply(draft => {
              const initialGame = defaults();
              draft.format = initialGame.format;
              if (draft.backdrop?.kind === 'image') Object.assign(draft.backdrop, { fit: 'contain', scale: 100 });
              delete draft.motionDefaults;
              delete draft.population;
              if (draft.breath) draft.breath = initialGame.breath;
              if (draft.audio) draft.audio = { ...initialGame.audio, library: draft.audio.library };
              for (const item of draft.elements) {
                const { size, rotation, opacity, motion, breaths, exit } = createElement(item.type);
                Object.assign(item, { size, rotation, opacity, motion, breaths, exit, flipX: false, flipY: false, hidden: false, locked: false });
                delete item.kinetics;
                delete item.breathGroup;
                delete item.breathEnabled;
                delete item.breathExit;
                delete item.audioCue;
              }
              loadDynamics();
            }, true, null, 'Сброс настроек');
          });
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
        case 'cloud-sync':
        case 'publish-cloud': {
          if (!cloud?.session || importing || !await autosave.flush() || !current) break;
          const publish = action === 'publish-cloud';
          if (publish && !confirm('Опубликовать текущую версию? Игра будет доступна каждому, кто получит ссылку.')) break;
          importing = true;
          try {
            if (publish) {
              const publicId = await publishProject(game.id);
              if (current) materialDialog = openPublicationLinks(publicId);
            } else await syncProject(game.id, { transfer: true, approveConflict: remote =>
              confirm(`Облачная игра «${remote.payload.game.title}» изменилась. Заменить её локальной версией?`) });
          } catch (error) {
            status = error.message || 'Ошибка синхронизации.';
          } finally {
            importing = false;
            if (current) render();
          }
          break;
        }
        case 'save-as': {
          const title = prompt('Название копии игры', `${game.title} (копия)`)?.trim();
          if (!title || importing || !await autosave.flush() || !current) break;
          importing = true;
          try {
            const copy = await duplicateGame(game, detailsFor(await libraryState(), game.id), title.slice(0, 120));
            enableProjectSync(copy.id).catch(() => {});
            if (current) location.hash = `editor/${encodeURIComponent(copy.id)}`;
          } catch {
            status = 'Не удалось сохранить копию игры.';
            if (current) render();
          } finally { importing = false; }
          break;
        }
      }
    }
  }

  function editSelected(update, refresh = true, includeLocked = false, field = null, label = 'Настройки выбранных объектов') {
    apply(draft => {
      for (const item of draft.elements) {
        if (selected.has(item.id) && (includeLocked || !item.locked)) update(item);
      }
    }, refresh, field, label);
  }

  async function addImages(images, type, replaceId, intent = type === 'background' ? 'background' : 'object') {
    return addExistingImages(await saveImages(images, { intent, optimize: optimizeUploads }), type, replaceId);
  }

  async function addExistingImages(assets, type, replaceId) {
    await prepareImages([], assets.map(item => item.asset));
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
    }, true, null, type === 'background' ? 'Загрузка или замена фона' :
      type === 'replace' ? 'Замена изображения объекта' : `Добавление изображений (${assets.length})`);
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
    if (field.hasAttribute('data-optimize-uploads')) {
      optimizeUploads = field.checked;
    } else if (field.dataset.decorUpload) {
      importDecor(field.files[0], field.closest('[data-decor-scope]').dataset.decorScope, field.dataset.decorUpload);
      field.value = '';
    } else if (field.dataset.decorField) {
      if (!field.checkValidity() || (field.type === 'number' && field.value === '')) { render(); return; }
      const scope = field.closest('[data-decor-scope]').dataset.decorScope;
      const value = field.type === 'checkbox' ? field.checked : field.type === 'number' ? field.valueAsNumber : field.value;
      changeDecor(scope, { [field.dataset.decorField]: value }, scope === 'text' ? 'Стиль надписи' : 'Оформление игры');
    } else if (field.dataset.audioUpload) {
      importSounds([...field.files], field.dataset.id);
      field.value = '';
    } else if (field.hasAttribute('data-audio-breath-index')) {
      if (field.value && field.checkValidity()) audioIndex = field.valueAsNumber;
      render();
    } else if (field.dataset.audioVolume) {
      inputField = inputBase = null;
    } else if (field.matches('[data-audio-event], [data-audio-setting], [data-audio-button], [data-audio-music], [data-audio-name]')) {
      editAudioField(field);
    } else if (field.dataset.breathUpload) {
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
      }, field.dataset.exit ? 'Эффект исчезновения' : 'Настройки выдохов');
    } else if (field.dataset.source) {
      const sources = new Set(population.sources);
      if (field.checked) sources.add(field.dataset.source);
      else sources.delete(field.dataset.source);
      population.sources = [...sources];
      apply(draft => { draft.population = structuredClone(population); }, false, null, 'Параметры размножения');
    } else if (field.dataset.population) {
      if (!field.checkValidity() || (field.type === 'number' && !field.value)) {
        field.value = population[field.dataset.population];
        return;
      }
      population[field.dataset.population] = field.type === 'checkbox' ? field.checked :
        field.type === 'number' ? field.valueAsNumber : field.value;
      apply(draft => { draft.population = structuredClone(population); }, false, null, 'Параметры размножения');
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
      inputField = inputBase = null;
    }
  }

  function updateField(field, typing) {
    if (field.hasAttribute('data-color')) {
      apply(draft => { draft.backdrop = { kind: 'color', color: field.value }; }, true, null, 'Цвет фона');
    } else if (field.hasAttribute('data-background-scale')) {
      if (field.value && field.checkValidity()) apply(draft => { draft.backdrop.scale = field.valueAsNumber; }, !typing, typing ? field : null, 'Масштаб фона');
      else if (!typing) field.value = game.backdrop.scale ?? 100;
      if (typing) root.querySelector('.canvas-stage').innerHTML = canvasView();
      paintCompositionFrame(root.querySelector('.canvas-stage .scene'));
    } else if (field.hasAttribute('data-fit')) {
      apply(draft => { draft.backdrop.fit = field.value; }, true, null, 'Режим заполнения фона');
    } else if (field.matches('[data-title]')) {
      apply(draft => { draft.title = field.value.trim() || 'Новая игра'; }, false, typing ? field : null, 'Название игры');
      if (!typing) field.value = game.title;
    } else if (field.dataset.game) {
      apply(draft => { draft[field.dataset.game] = field.value; }, true, null, 'Формат игрового поля');
    } else if (field.dataset.property) {
      const key = field.dataset.property;
      const element = inspectedElement();
      if (element?.locked && key !== 'text') return;
      if (!element) return;
      if (field.checkValidity() && (field.type !== 'number' || field.value !== '')) {
        const value = field.type === 'number' ? field.valueAsNumber : field.value.trim() || categories[element.type].sample;
        const actionLabel = ({ text: 'Название слоя', size: 'Размер объектов', rotation: 'Поворот объектов',
          x: 'Положение объектов', y: 'Положение объектов', opacity: 'Прозрачность объектов' })[key] ?? 'Поведение объектов';
        editSelected(item => { item[key] = value; }, false, key === 'text', typing ? field : null, actionLabel);
        root.querySelector('.canvas-stage').innerHTML = canvasView();
      paintCompositionFrame(root.querySelector('.canvas-stage .scene'));
        const label = [...root.querySelectorAll('.layer-list [data-piece]')].find(button => button.dataset.piece === element.id);
        if (label && key === 'text') {
          label.querySelector('[data-layer-name]').textContent = element.text;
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
    if (field.hasAttribute('data-dynamic-scale')) {
      dynamicScale = field.valueAsNumber;
      root.querySelector('[data-scale-label]').textContent = `${dynamicScale}%`;
    }
    if (field.dataset.audioVolume) {
      changeAudio((draft, config) => { config.volumes[field.dataset.audioVolume] = field.valueAsNumber; },
        'Изменение громкости', false, field);
      field.nextElementSibling.textContent = `${field.value}%`;
    }
    if (field.matches('input[type=range][data-kinetics]')) updateMotionField(field);
    if (field.matches('input[data-title], input[data-property], textarea[data-property], input[data-background-scale]')) updateField(field, true);
  }

  function toggle(event) {
    const panel = event.target;
    if (!root.contains(panel)) return;
    if (panel.hasAttribute('data-weight-panel') && root.contains(panel)) weightOpen = panel.open;
    if (panel.hasAttribute('data-decor-text')) textStyleOpen = panel.open;
    if (panel.dataset.audioSection) {
      if (panel.open) audioOpen.add(panel.dataset.audioSection);
      else audioOpen.delete(panel.dataset.audioSection);
    }
    if (panel.dataset.groupDetails) {
      const number = Number(panel.dataset.groupDetails);
      if (panel.open) openGroups.add(number);
      else openGroups.delete(number);
    }
    if (panel.dataset.dynamicsPanel === 'population') populationOpen = panel.open;
    if (panel.dataset.dynamicsPanel === 'motion' && motionOpen !== panel.open) {
      motionOpen = panel.open;
      if (!motionOpen) drawingArea = false;
      root.querySelector('.canvas-stage').innerHTML = canvasView();
      paintCompositionFrame(root.querySelector('.canvas-stage .scene'));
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
  const detachManipulation = bindManipulation(root, () => game?.elements ?? [], () => selected, (id, changes, kind, picked) => {
    selected = picked ?? new Set([id]);
    const updates = new Map(changes.map(item => [item.id, item]));
    apply(draft => { draft.elements = draft.elements.map(item => updates.get(item.id) ?? item); }, true, null,
      ({ rotate: 'Поворот объектов', resize: 'Размер объектов', move: 'Перемещение объектов' })[kind]);
  }, changes => {
    const field = root.querySelector('[data-property=rotation]');
    const item = changes.find(element => element.id === inspectedElement()?.id);
    if (field && item) field.value = item.rotation;
  }, (id, event) => {
    if (event.altKey) return new Set([id]);
    return selected.has(id) ? selected : expandSelection([id]);
  });
  const detachSelection = bindCanvasSelection(root, {
    blocked: () => !game || protecting || drawingArea,
    composition: () => selectedComposition().items,
    clear() { selected.clear(); },
    select(ids, additive, individual, box, areas) {
      const focused = !individual && !additive && box && centeredMarqueeGroup(game.elements, areas, box);
      const group = !individual && (focused || singleMarqueeGroup(game.elements, ids));
      const hits = group ? game.elements.filter(item => groupNumber(item) === group).map(item => item.id) : ids;
      selected = new Set(additive ? [...selected, ...hits] : hits);
      loadMotionForm();
      render();
    },
    commit(changes, mode) {
      const updates = new Map(changes.map(item => [item.id, item]));
      apply(draft => { draft.elements = draft.elements.map(item => updates.get(item.id) ?? item); },
        true, null, mode === 'rotate' ? 'Поворот композиции' : 'Масштаб композиции');
    }
  });
  function shortcuts(event) {
    if (!game || protecting || dialog?.open || event.altKey || !(event.ctrlKey || event.metaKey)) return;
    const field = event.target.closest?.('input, textarea, select, [contenteditable]');
    if (field && !field.matches('[data-title], [data-property], [data-background-scale], [data-breath], [data-exit], [data-population], [data-audio-volume], [data-audio-name], [data-color], [data-fit], [data-game], [data-decor-field]')) return;
    if (event.code !== 'KeyZ' && event.code !== 'KeyY') return;
    event.preventDefault();
    travel(timeline.cursor + (event.code === 'KeyY' || event.shiftKey ? 1 : -1));
  }
  window.addEventListener('keydown', shortcuts);

  function beforeUnload(event) {
    if (!protecting && !autosave.volatile && !importing && !dialog?.hasPendingSave?.()) return;
    event.preventDefault();
    event.returnValue = '';
  }
  window.addEventListener('beforeunload', beforeUnload);
  const listeners = { click, change, input, dragover, dragleave, drop };
  for (const [type, handler] of Object.entries(listeners)) root.addEventListener(type, handler);
  load();
  function dispose() {
    current = false;
    stopAudioPreview();
    unobserveCloud();
    window.removeEventListener('beforeunload', beforeUnload);
    window.removeEventListener('keydown', shortcuts);
    dialog?.close();
    materialDialog?.close();
    detachArea();
    root.removeEventListener('toggle', toggle, true);
    detachManipulation();
    detachSelection();
    for (const [type, handler] of Object.entries(listeners)) root.removeEventListener(type, handler);
  }
  dispose.flush = () => {
    if (protecting || importing || dialog?.hasPendingSave?.()) {
      status = 'Дождитесь сохранения материалов перед переходом.';
      const feedback = root.querySelector('[data-editor-status]');
      if (feedback) feedback.textContent = status;
      return Promise.resolve(false);
    }
    return autosave.flush();
  };
  dispose.projectHash = () => game ? `#editor/${encodeURIComponent(game.id)}` : '#editor';
  return dispose;
}
