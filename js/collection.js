import { bitmapCanvas, imageAccept, png, readImage } from './images.js';
import { escape } from './scene.js';
import { zipPng } from './zip.js';

import { alphaProfile, collectionDefaults, searchCollection } from './collection-search.js';

// Remove a uniform color connected to the crop boundary. Interior colors
// separated by the object's contour are left intact.
function clearEdgeColor(canvas) {
  const { width, height } = canvas;
  const context = canvas.getContext('2d');
  const pixels = context.getImageData(0, 0, width, height);
  const { data } = pixels;
  const [red, green, blue, alpha] = data;
  if (!alpha) return;
  const queue = new Uint32Array(width * height);
  let length = 0;
  function enqueue(index) {
    const i = index * 4;
    if (!data[i + 3] || Math.max(Math.abs(data[i] - red), Math.abs(data[i + 1] - green), Math.abs(data[i + 2] - blue)) > 22) return;
    data[i + 3] = 0;
    queue[length++] = index;
  }
  for (let x = 0; x < width; x++) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }
  for (let i = 0; i < length; i++) {
    const pixel = queue[i], x = pixel % width;
    if (x > 0) enqueue(pixel - 1);
    if (x < width - 1) enqueue(pixel + 1);
    if (pixel >= width) enqueue(pixel - width);
    if (pixel < (height - 1) * width) enqueue(pixel + width);
  }
  context.putImageData(pixels, 0, 0);
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function collectionDialog(type, addImages, persistence) {
  const dialog = document.createElement('dialog');
  dialog.className = 'collection-dialog';
  dialog.setAttribute('aria-labelledby', 'collection-title');
  dialog.innerHTML = `
    <div class="row"><h2 id="collection-title">Разделить коллекцию</h2><form method="dialog"><button class="button secondary">Закрыть</button></form></div>
    <p>Загрузите коллекцию и проверьте рамки. Если два предмета попали в одну область, разделите её по линии.</p>
    <div class="row"><label>Изображение коллекции <input type="file" accept="${imageAccept}"></label>
    <button class="button secondary" data-command="auto" disabled>Найти отдельные объекты</button></div>
    <details class="crop-search">
      <summary>Настройки поиска</summary>
      <div class="row crop-search-fields">
        <label>Чувствительность определения объектов<select data-option="sensitivity"><option value="low">Низкая · меньше следов</option><option value="normal" selected>Обычная</option><option value="high">Высокая · больше мягких краёв</option></select></label>
        <label>Порог прозрачности (альфа 1–255)<input type="number" min="1" max="255" value="${collectionDefaults.threshold}" data-option="threshold"></label>
        <label>Минимальный размер объекта, пикселей<input type="number" min="1" max="1000000" value="${collectionDefaults.minArea}" data-option="minArea"></label>
        <label>Расстояние между объектами, пикселей<input type="number" min="0" max="6" value="${collectionDefaults.separation}" data-option="separation"></label>
        <label>Прозрачный отступ, пикселей<input type="number" min="0" max="64" value="${collectionDefaults.padding}" data-option="padding"></label>
      </div>
      <p>Повышайте порог или расстояние, если соседние предметы сливаются. Для тонких объектов уменьшите минимальный размер или расстояние. Успешный повторный поиск заменит текущие области.</p>
    </details>
    <p data-alpha></p><div class="row"><p data-collection-save aria-live="polite"></p><button class="button secondary" data-command="retry-save" hidden>Повторить сохранение</button></div><p role="status"></p><div class="crop-stage checker"></div>
    <div class="row crop-dimensions" hidden>
      <label>X<input type="number" min="0" data-coordinate="x"></label>
      <label>Y<input type="number" min="0" data-coordinate="y"></label>
      <label>Ширина<input type="number" min="1" data-coordinate="w"></label>
      <label>Высота<input type="number" min="1" data-coordinate="h"></label>
      <label class="crop-clean"><input type="checkbox" data-clear-edge> Убрать однотонный фон по краю</label>
      <label class="crop-clean" data-mask-option hidden><input type="checkbox" data-keep-mask checked> Сохранять контур поиска</label>
      <button class="button secondary" data-command="crop">Сохранить область</button>
    </div>
    <div class="row crop-split" hidden>
      <label>Линия разреза<select data-axis><option value="x">Вертикальная</option><option value="y">Горизонтальная</option></select></label>
      <label>Положение линии<input type="range" min="1" max="99" value="50" data-cut></label>
      <button class="button secondary" data-command="split-apply">Разделить на два</button>
      <button class="button secondary" data-command="split-cancel">Отмена</button>
    </div>
    <div class="row crop-selection">
      <strong data-count>Областей: 0</strong>
      <button class="button secondary" data-command="select-all" disabled>Выбрать все</button>
      <button class="button secondary" data-command="select-none" disabled>Снять выделение</button>
    </div>
    <div class="crop-list"></div>
    <section class="crop-zoom" hidden>
      <div class="row"><strong data-zoom-title></strong><button class="button secondary" data-command="zoom-close">Закрыть увеличение</button></div>
      <div class="checker"><img alt=""></div>
    </section>
    <div class="row">${addImages ? '<button class="button primary" data-command="add" disabled>Добавить выбранные на поле</button>' : ''}
    ${persistence.material ? `<label>Новая папка для коллекции<input data-material-folder maxlength="120" placeholder="Например, Куриные пёрышки"></label>
    <button class="button secondary" data-command="material" disabled>Сохранить выбранные в материалы</button>
    ${addImages ? '<button class="button secondary" data-command="both" disabled>Добавить на поле и сохранить в материалы</button>' : ''}` : ''}
    <button class="button secondary" data-command="download" disabled>Скачать все PNG (ZIP)</button></div>`;
  document.body.append(dialog);
  dialog.showModal();
  const status = dialog.querySelector('[role=status]');
  const stage = dialog.querySelector('.crop-stage');
  const dimensions = dialog.querySelector('.crop-dimensions');
  const list = dialog.querySelector('.crop-list');
  const results = [];
  let source;
  let sourceFile;
  let restoring = true;
  let saveRevision = 0;
  let savePending = false;
  let saveFailed = false;
  let rectangle;
  let editing = -1;
  let start;
  let busy = false;
  let serial = 0;
  let profile;
  let splitting = -1;
  let searched = false;
  const zoom = dialog.querySelector('.crop-zoom');
  const split = dialog.querySelector('.crop-split');

  const saveStatus = dialog.querySelector('[data-collection-save]');
  dialog.hasPendingSave = () => busy || savePending || saveFailed;

  function checkpoint() {
    if (!sourceFile || restoring) return;
    const revision = ++saveRevision;
    const options = Object.fromEntries([...dialog.querySelectorAll('[data-option]')]
      .filter(field => field.value && field.checkValidity()).map(field => [field.dataset.option, field.value]));
    const pieces = results.map(({ url, ...item }) => item);
    const state = {
      frameVisible: !stage.querySelector('.crop-frame')?.hidden,
      version: 1, file: sourceFile, pieces, options, rectangle, editing, serial, searched,
      keepMask: dialog.querySelector('[data-keep-mask]').checked,
      clearEdge: dialog.querySelector('[data-clear-edge]').checked,
      splitting, axis: split.querySelector('[data-axis]').value, cut: split.querySelector('[data-cut]').value
    };
    savePending = true;
    saveStatus.textContent = 'Сохранение...';
    dialog.querySelector('[data-command=retry-save]').hidden = true;
    persistence.save(state).then(() => {
      if (revision !== saveRevision) return;
      savePending = false;
      saveFailed = false;
      saveStatus.textContent = 'Все изменения сохранены';
    }, () => {
      if (revision !== saveRevision) return;
      savePending = false;
      saveFailed = true;
      saveStatus.textContent = 'Не удалось сохранить коллекцию. Повторите сохранение или скачайте PNG.';
      dialog.querySelector('[data-command=retry-save]').hidden = false;
    });
  }

  async function showSource(file) {
    source = await readImage(file);
    sourceFile = file;
    clearResults();
    searched = false;
    profile = alphaProfile(source.canvas.getContext('2d').getImageData(0, 0, source.canvas.width, source.canvas.height));
    const format = new Intl.NumberFormat('ru', { style: 'percent', maximumFractionDigits: 2 });
    dialog.querySelector('[data-alpha]').textContent = `Альфа: ${profile.min}–${profile.max} из 255 · прозрачные пиксели: ${format.format(profile.transparent)} · полупрозрачные: ${format.format(profile.partial)}.`;
    const overlay = Object.assign(document.createElement('div'), { className: 'crop-overlay' });
    overlay.setAttribute('aria-hidden', 'true');
    stage.replaceChildren(source.canvas, overlay,
      Object.assign(document.createElement('i'), { className: 'crop-frame' }),
      Object.assign(document.createElement('i'), { className: 'crop-cut', hidden: true }));
    dimensions.hidden = false;
    setRectangle({ x: 0, y: 0, w: source.canvas.width, h: source.canvas.height });
  }

  async function restore() {
    try {
      const state = await persistence.load();
      if (!state?.file || !dialog.open) return;
      await showSource(state.file);
      if (!dialog.open) return;
      for (const field of dialog.querySelectorAll('[data-option]')) {
        if (state.options?.[field.dataset.option] !== undefined) field.value = state.options[field.dataset.option];
      }
      for (const piece of state.pieces ?? []) results.push({ ...piece, url: URL.createObjectURL(piece.blob) });
      searched = !!state.searched;
      serial = state.serial ?? results.length;
      editing = results[state.editing] ? state.editing : -1;
      if (state.rectangle) setRectangle(state.rectangle);
      dialog.querySelector('[data-clear-edge]').checked = !!state.clearEdge;
      dialog.querySelector('[data-keep-mask]').checked = state.keepMask ?? true;
      dialog.querySelector('[data-mask-option]').hidden = !results[editing]?.mask;
      if (results[state.splitting]) {
        splitting = state.splitting;
        split.hidden = false;
        dimensions.hidden = true;
        split.querySelector('[data-axis]').value = state.axis;
        split.querySelector('[data-cut]').value = state.cut;
        showCut();
      } else if (results.length && editing < 0 && !state.frameVisible) stage.querySelector('.crop-frame').hidden = true;
      status.textContent = 'Коллекция восстановлена.';
      saveStatus.textContent = 'Все изменения сохранены';
    } catch {
      status.textContent = 'Не удалось восстановить коллекцию.';
    } finally {
      restoring = false;
      showResults();
    }
  }

  function percent({ x, y, w, h }) {
    const { width, height } = source.canvas;
    return { left: `${100 * x / width}%`, top: `${100 * y / height}%`,
      width: `${100 * w / width}%`, height: `${100 * h / height}%` };
  }

  function paintFrames() {
    const overlay = stage.querySelector('.crop-overlay');
    if (!overlay) return;
    overlay.replaceChildren(...results.map((item, index) => {
      const frame = document.createElement('span');
      frame.className = item.selected ? 'crop-detected selected' : 'crop-detected';
      Object.assign(frame.style, percent(item.box));
      frame.textContent = index + 1;
      return frame;
    }));
  }

  function count() {
    const picked = results.filter(item => item.selected).length;
    dialog.querySelector('[data-count]').textContent = `Областей: ${results.length} · выбрано: ${picked}`;
    dialog.querySelector('[data-command=select-all]').disabled = busy || picked === results.length;
    dialog.querySelector('[data-command=select-none]').disabled = busy || !picked;
  }

  function closeZoom() {
    zoom.hidden = true;
    zoom.querySelector('img').removeAttribute('src');
  }

  function clearSplit() {
    splitting = -1;
    split.hidden = true;
    dimensions.hidden = !source;
    const guide = stage.querySelector('.crop-cut');
    if (guide) guide.hidden = true;
  }

  function cutPosition(box) {
    const axis = split.querySelector('[data-axis]').value;
    const size = axis === 'x' ? box.w : box.h;
    const ratio = split.querySelector('[data-cut]').valueAsNumber / 100;
    return { axis, size, offset: Math.max(1, Math.min(size - 1, Math.round(size * ratio))) };
  }

  function showCut() {
    const box = results[splitting].box;
    const { axis, size, offset } = cutPosition(box);
    const guide = stage.querySelector('.crop-cut');
    guide.hidden = size < 2;
    split.querySelector('[data-command=split-apply]').disabled = size < 2;
    const line = axis === 'x' ? { ...box, x: box.x + offset, w: 0 } : { ...box, y: box.y + offset, h: 0 };
    Object.assign(guide.style, percent(line));
    guide.classList.toggle('horizontal', axis === 'y');
  }

  function showResults() {
    list.innerHTML = results.map((item, index) => `<div class="crop-card">
      <button class="crop-thumbnail checker" data-command="zoom" data-index="${index}" aria-label="Увеличить область ${index + 1}"><img src="${escape(item.url)}" alt=""></button>
      <label><input type="checkbox" data-index="${index}" ${item.selected ? 'checked' : ''}> ${index + 1}. ${escape(item.name)}</label>
      <button class="button secondary" data-command="edit" data-index="${index}">Область</button>
      <button class="button secondary" data-command="split" data-index="${index}">Разделить</button>
      <button class="button secondary" data-command="png" data-index="${index}">PNG</button>
      <button class="button secondary" data-command="remove" data-index="${index}">Удалить</button>
    </div>`).join('');
    paintFrames();
    updateButtons();
  }

  function updateButtons() {
    for (const control of dialog.querySelectorAll('[data-command=add], [data-command=material], [data-command=both]')) {
      control.disabled = busy || !results.some(item => item.selected);
    }
    dialog.querySelector('[data-command=download]').disabled = busy || !results.length;
    dialog.querySelector('[data-command=auto]').disabled = busy || !source;
    dialog.querySelector('[data-command=crop]').disabled = busy || !rectangle || splitting >= 0;
    dialog.querySelector('input[type=file]').disabled = busy || restoring;
    dialog.querySelector('[data-command=auto]').textContent = searched ? 'Повторить поиск' : 'Найти отдельные объекты';
    count();
  }

  function setRectangle(box) {
    const { width, height } = source.canvas;
    const clamp = (value, min, max) => Math.min(max, Math.max(min, Math.round(value)));
    const x = clamp(box.x, 0, width - 1), y = clamp(box.y, 0, height - 1);
    rectangle = { x, y, w: clamp(box.w, 1, width - x), h: clamp(box.h, 1, height - y) };
    for (const field of dimensions.querySelectorAll('[data-coordinate]')) field.value = rectangle[field.dataset.coordinate];
    const frame = stage.querySelector('.crop-frame');
    frame.hidden = false;
    Object.assign(frame.style, percent(rectangle));
  }

  async function fragment(box, name, { clearEdge = false, mask, padding = 0 } = {}) {
    const crop = bitmapCanvas(box.w, box.h);
    const context = crop.getContext('2d');
    context.drawImage(source.canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    if (mask) {
      const image = context.getImageData(0, 0, box.w, box.h);
      const width = source.canvas.width;
      let visible = false;
      for (let y = 0; y < box.h; y++) {
        const sourceRow = (box.y + y) * width + box.x;
        for (let x = 0; x < box.w; x++) {
          const index = (y * box.w + x) * 4 + 3;
          if (mask.labels[sourceRow + x] !== mask.label) image.data[index] = 0;
          else if (image.data[index]) visible = true;
        }
      }
      if (!visible) throw new Error('В выбранной части нет пикселей объекта. Уточните границу или положение линии.');
      context.putImageData(image, 0, 0);
    }
    if (clearEdge && !mask) clearEdgeColor(crop);
    const canvas = padding ? bitmapCanvas(box.w + 2 * padding, box.h + 2 * padding) : crop;
    if (padding) canvas.getContext('2d').drawImage(crop, padding, padding);
    const blob = await png(canvas);
    return { blob, url: URL.createObjectURL(blob), name, box, clearEdge, mask, padding, selected: true };
  }

  function readOptions() {
    const options = {};
    for (const field of dialog.querySelectorAll('[data-option]')) {
      if (!field.checkValidity() || !field.value) throw new Error('Проверьте значения в настройках поиска.');
      options[field.dataset.option] = field.type === 'number' ? field.valueAsNumber : field.value;
    }
    return options;
  }

  async function autoSearch() {
    const options = readOptions();
    const image = source.canvas.getContext('2d').getImageData(0, 0, source.canvas.width, source.canvas.height);
    const thresholdField = dialog.querySelector('[data-option=threshold]');
    if (options.threshold === collectionDefaults.threshold && profile.max < options.threshold && profile.max > profile.min) {
      options.threshold = Math.max(profile.min + 1, Math.round(profile.max * 0.55));
      thresholdField.value = options.threshold;
    }
    let found = searchCollection(image, profile, options);
    // If the default threshold yields one joined silhouette, try stricter
    // thresholds before asking the user to cut the joined region.
    if (found.boxes.length < 2 && options.threshold === collectionDefaults.threshold && profile.min < options.threshold) {
      for (const threshold of [64, 96, 128, 160, 192]) {
        if (threshold > profile.max) break;
        const candidate = searchCollection(image, profile, { ...options, threshold });
        if (candidate.boxes.length < 2 || candidate.covered < (found.covered ?? 0) * 0.6) continue;
        found = candidate;
        options.threshold = threshold;
        thresholdField.value = threshold;
        break;
      }
    }
    searched = true;
    if (!found.boxes.length) {
      const reasons = {
        threshold: profile.min === 255 ? 'Файл полностью непрозрачен: альфа всех пикселей равна 255.' : 'С этим порогом фон и предметы не разделяются по альфа-каналу.',
        many: 'Найдено слишком много мелких областей. Увеличьте минимальный размер или порог.',
        small: 'Нет областей заданного размера. Уменьшите порог или минимальный размер.'
      };
      status.textContent = `${reasons[found.reason]} Можно нарисовать область вручную.`;
      return;
    }
    clearResults();
    stage.querySelector('.crop-frame').hidden = true;
    for (const box of found.boxes) {
      const mask = { labels: found.labels, label: box.label };
      results.push(await fragment(box, `Фрагмент ${++serial}`, { mask, padding: options.padding }));
    }
    status.textContent = found.reason === 'single'
      ? 'Найдена одна общая область. Попробуйте увеличить порог или расстояние, либо разделите область по линии.'
      : `Найдено областей: ${results.length}. Порог альфы: ${options.threshold}. Проверьте рамки и миниатюры в местах соприкосновения.`;
    showResults();
  }

  function clearResults() {
    for (const item of results.splice(0)) URL.revokeObjectURL(item.url);
    editing = -1;
    serial = 0;
    dialog.querySelector('[data-mask-option]').hidden = true;
    clearSplit();
    closeZoom();
    showResults();
  }

  async function run(operation, persist = true) {
    if (busy) return;
    busy = true;
    updateButtons();
    try {
      await operation();
      if (persist) checkpoint();
    } catch (error) {
      status.textContent = error.message || 'Не удалось обработать изображение.';
    } finally {
      busy = false;
      if (!dialog.open) clearResults();
      updateButtons();
    }
  }

  dialog.addEventListener('change', event => {
    const field = event.target;
    if (field.type === 'file' && field.files.length) {
      const file = field.files[0];
      field.value = '';
      run(async () => {
        await showSource(file);
        status.textContent = 'Запустите поиск или выделите прямоугольник мышью. Координаты можно уточнить в полях.';
      });
    }
    if (field.dataset.coordinate) setRectangle({ ...rectangle, [field.dataset.coordinate]: field.valueAsNumber || 0 });
    if (field.dataset.index !== undefined) {
      results[Number(field.dataset.index)].selected = field.checked;
      paintFrames();
      updateButtons();
    }
    if (field.hasAttribute('data-axis') && splitting >= 0) showCut();
    if (field.type !== 'file') checkpoint();
  });
  split.addEventListener('input', () => { if (splitting >= 0) showCut(); });

  function point(event) {
    const bounds = stage.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) * source.canvas.width / bounds.width,
      y: (event.clientY - bounds.top) * source.canvas.height / bounds.height };
  }
  stage.addEventListener('pointerdown', event => {
    if (!source || busy || splitting >= 0 || event.button !== 0) return;
    start = point(event);
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointermove', event => {
    if (!start) return;
    const end = point(event);
    setRectangle({ x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y) });
  });
  stage.addEventListener('lostpointercapture', () => {
    start = null;
    checkpoint();
  });

  dialog.addEventListener('click', event => {
    const button = event.target.closest('[data-command]');
    if (!button || busy) return;
    const index = Number(button.dataset.index);
    const item = results[index];
    const command = button.dataset.command;
    switch (command) {
      case 'auto': run(autoSearch); break;
      case 'retry-save': checkpoint(); break;
      case 'crop':
        run(async () => {
          const previous = results[editing];
          if (!previous && results.length >= 150) throw new Error('В одной коллекции можно подготовить до 150 фрагментов.');
          const clearEdge = dialog.querySelector('[data-clear-edge]').checked;
          const mask = dialog.querySelector('[data-keep-mask]').checked ? previous?.mask : undefined;
          const next = await fragment(rectangle, previous?.name ?? `Фрагмент ${++serial}`, { clearEdge, mask, padding: previous?.padding });
          if (previous) {
            URL.revokeObjectURL(previous.url);
            results[editing] = { ...next, selected: previous.selected };
          } else results.push(next);
          editing = -1;
          dialog.querySelector('[data-mask-option]').hidden = true;
          status.textContent = 'Область сохранена. Можно выделить следующую.';
          showResults();
        });
        break;
      case 'edit':
        clearSplit();
        editing = index;
        dialog.querySelector('[data-mask-option]').hidden = !item.mask;
        dialog.querySelector('[data-keep-mask]').checked = !!item.mask;
        setRectangle(item.box);
        dialog.querySelector('[data-clear-edge]').checked = item.clearEdge;
        status.textContent = 'Уточните область и нажмите «Сохранить область».';
        stage.scrollIntoView({ block: 'nearest' });
        checkpoint();
        break;
      case 'select-all':
      case 'select-none':
        for (const result of results) result.selected = button.dataset.command === 'select-all';
        showResults();
        checkpoint();
        break;
      case 'zoom':
        zoom.hidden = false;
        zoom.querySelector('[data-zoom-title]').textContent = `Область ${index + 1}`;
        zoom.querySelector('img').src = item.url;
        zoom.scrollIntoView({ block: 'nearest' });
        zoom.querySelector('button').focus({ preventScroll: true });
        break;
      case 'zoom-close': closeZoom(); break;
      case 'split':
        editing = -1;
        splitting = index;
        split.hidden = false;
        dialog.querySelector('[data-mask-option]').hidden = true;
        setRectangle(item.box);
        dimensions.hidden = true;
        showCut();
        updateButtons();
        status.textContent = 'Выберите направление линии, уточните её положение и разделите область.';
        stage.scrollIntoView({ block: 'nearest' });
        checkpoint();
        break;
      case 'split-cancel': clearSplit(); updateButtons(); checkpoint(); break;
      case 'split-apply':
        run(async () => {
          if (results.length >= 150) throw new Error('В одной коллекции можно подготовить до 150 фрагментов.');
          const original = results[splitting];
          const { axis, offset, size } = cutPosition(original.box);
          if (size < 2) return;
          const dimension = axis === 'x' ? 'w' : 'h';
          const a = { ...original.box, [dimension]: offset };
          const b = { ...original.box, [axis]: original.box[axis] + offset, [dimension]: size - offset };
          const first = await fragment(a, original.name, original);
          let second;
          try {
            second = await fragment(b, `Фрагмент ${++serial}`, original);
          } catch (error) {
            URL.revokeObjectURL(first.url);
            throw error;
          }
          first.selected = second.selected = original.selected;
          URL.revokeObjectURL(original.url);
          results.splice(splitting, 1, first, second);
          clearSplit();
          closeZoom();
          stage.querySelector('.crop-frame').hidden = true;
          status.textContent = 'Область разделена на две. Остальные фрагменты сохранены.';
          showResults();
        });
        break;
      case 'remove':
        clearSplit();
        closeZoom();
        URL.revokeObjectURL(item.url);
        results.splice(index, 1);
        editing = -1;
        showResults();
        checkpoint();
        break;
      case 'png': download(item.blob, `${item.name}.png`); break;
      case 'download': run(async () => download(await zipPng(results), 'Коллекция.zip'), false); break;
      case 'material':
      case 'both': run(async () => {
        await persistence.material(results.filter(result => result.selected), dialog.querySelector('[data-material-folder]').value.trim(), command === 'both');
        status.textContent = 'Выбранные изображения сохранены в материалах.';
        if (command === 'both') dialog.close();
      }, false); break;
      case 'add': run(async () => {
        await addImages(results.filter(result => result.selected), type);
        dialog.close();
      }); break;
    }
  });
  function preventLeave(event) {
    if (busy || restoring || savePending) event.preventDefault();
    else if (saveFailed && !confirm('Коллекция ещё не сохранена. Закрыть её?')) event.preventDefault();
  }
  dialog.addEventListener('cancel', preventLeave);
  dialog.addEventListener('submit', preventLeave);
  dialog.addEventListener('close', () => {
    if (!busy) clearResults();
    persistence.close?.();
    dialog.remove();
  }, { once: true });
  updateButtons();
  restore();
  return dialog;
}
