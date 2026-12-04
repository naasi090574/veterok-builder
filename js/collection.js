import { bitmapCanvas, imageAccept, png, readImage } from './images.js';
import { escape } from './scene.js';
import { zipPng } from './zip.js';

function regions(canvas) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  const seen = new Uint8Array(width * height);
  const queue = new Uint32Array(width * height);
  const boxes = [];
  for (let first = 0; first < seen.length; first++) {
    if (seen[first] || !data[first * 4 + 3]) continue;
    let count = 1;
    let minX = width, minY = height, maxX = 0, maxY = 0;
    seen[first] = 1;
    queue[0] = first;
    for (let index = 0; index < count; index++) {
      const pixel = queue[index];
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const next = ny * width + nx;
          if (seen[next] || !data[next * 4 + 3]) continue;
          seen[next] = 1;
          queue[count++] = next;
        }
      }
    }
    boxes.push({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 });
    if (boxes.length > 150) return [];
  }
  if (boxes.length < 2 || boxes.some((a, i) => boxes.slice(i + 1).some(b =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h))) return [];
  return boxes;
}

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

export function collectionDialog(type, addImages) {
  const dialog = document.createElement('dialog');
  dialog.className = 'collection-dialog';
  dialog.innerHTML = `
    <div class="row"><h2>Разделить коллекцию</h2><form method="dialog"><button class="button secondary">Закрыть</button></form></div>
    <p>Загрузите изображение с отдельными предметами. Если они соприкасаются, выделите области вручную.</p>
    <div class="row"><label>Изображение коллекции <input type="file" accept="${imageAccept}"></label>
    <button class="button secondary" data-command="auto" disabled>Найти отдельные объекты</button></div>
    <p role="status"></p><div class="crop-stage checker"></div>
    <div class="row crop-dimensions" hidden>
      <label>X<input type="number" min="0" data-coordinate="x"></label>
      <label>Y<input type="number" min="0" data-coordinate="y"></label>
      <label>Ширина<input type="number" min="1" data-coordinate="w"></label>
      <label>Высота<input type="number" min="1" data-coordinate="h"></label>
      <label class="crop-clean"><input type="checkbox" data-clear-edge> Убрать однотонный фон по краю</label>
      <button class="button secondary" data-command="crop">Сохранить область</button>
    </div>
    <div class="crop-list"></div>
    <div class="row"><button class="button primary" data-command="add" disabled>Добавить выбранные на поле</button>
    <button class="button secondary" data-command="download" disabled>Скачать все PNG (ZIP)</button></div>`;
  document.body.append(dialog);
  dialog.showModal();
  const status = dialog.querySelector('[role=status]');
  const stage = dialog.querySelector('.crop-stage');
  const dimensions = dialog.querySelector('.crop-dimensions');
  const list = dialog.querySelector('.crop-list');
  const results = [];
  let source;
  let rectangle;
  let editing = -1;
  let start;
  let busy = false;
  let serial = 0;

  function showResults() {
    list.innerHTML = results.map((item, index) => `<div class="crop-card">
      <img class="checker" src="${escape(item.url)}" alt="">
      <label><input type="checkbox" data-index="${index}" ${item.selected ? 'checked' : ''}> ${escape(item.name)}</label>
      <button class="button secondary" data-command="edit" data-index="${index}">Область</button>
      <button class="button secondary" data-command="png" data-index="${index}">PNG</button>
      <button class="button secondary" data-command="remove" data-index="${index}">Удалить</button>
    </div>`).join('');
    updateButtons();
  }

  function updateButtons() {
    dialog.querySelector('[data-command=add]').disabled = busy || !results.some(item => item.selected);
    dialog.querySelector('[data-command=download]').disabled = busy || !results.length;
    dialog.querySelector('[data-command=auto]').disabled = busy || !source;
    dialog.querySelector('[data-command=crop]').disabled = busy || !rectangle;
    dialog.querySelector('input[type=file]').disabled = busy;
  }

  function setRectangle(box) {
    const { width, height } = source.canvas;
    const clamp = (value, min, max) => Math.min(max, Math.max(min, Math.round(value)));
    const x = clamp(box.x, 0, width - 1), y = clamp(box.y, 0, height - 1);
    rectangle = { x, y, w: clamp(box.w, 1, width - x), h: clamp(box.h, 1, height - y) };
    for (const field of dimensions.querySelectorAll('[data-coordinate]')) field.value = rectangle[field.dataset.coordinate];
    const frame = stage.querySelector('.crop-frame');
    Object.assign(frame.style, { left: `${100 * x / width}%`, top: `${100 * y / height}%`,
      width: `${100 * rectangle.w / width}%`, height: `${100 * rectangle.h / height}%` });
  }

  async function fragment(box, name, clearEdge = false) {
    const canvas = bitmapCanvas(box.w, box.h);
    canvas.getContext('2d').drawImage(source.canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    if (clearEdge) clearEdgeColor(canvas);
    const blob = await png(canvas);
    return { blob, url: URL.createObjectURL(blob), name, box, clearEdge, selected: true };
  }

  function clearResults() {
    for (const item of results.splice(0)) URL.revokeObjectURL(item.url);
    editing = -1;
    serial = 0;
    showResults();
  }

  async function run(operation) {
    if (busy) return;
    busy = true;
    updateButtons();
    try {
      await operation();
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
    if (field.type === 'file' && field.files.length) run(async () => {
      source = await readImage(field.files[0]);
      clearResults();
      stage.replaceChildren(source.canvas, Object.assign(document.createElement('i'), { className: 'crop-frame' }));
      dimensions.hidden = false;
      setRectangle({ x: 0, y: 0, w: source.canvas.width, h: source.canvas.height });
      status.textContent = 'Запустите поиск или выделите прямоугольник мышью. Координаты можно уточнить в полях.';
    });
    if (field.dataset.coordinate) setRectangle({ ...rectangle, [field.dataset.coordinate]: field.valueAsNumber || 0 });
    if (field.dataset.index !== undefined) {
      results[Number(field.dataset.index)].selected = field.checked;
      updateButtons();
    }
  });

  function point(event) {
    const bounds = stage.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) * source.canvas.width / bounds.width,
      y: (event.clientY - bounds.top) * source.canvas.height / bounds.height };
  }
  stage.addEventListener('pointerdown', event => {
    if (!source || busy || event.button !== 0) return;
    start = point(event);
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointermove', event => {
    if (!start) return;
    const end = point(event);
    setRectangle({ x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y) });
  });
  stage.addEventListener('lostpointercapture', () => { start = null; });

  dialog.addEventListener('click', event => {
    const button = event.target.closest('[data-command]');
    if (!button || busy) return;
    const index = Number(button.dataset.index);
    const item = results[index];
    switch (button.dataset.command) {
      case 'auto':
        run(async () => {
          const boxes = regions(source.canvas);
          if (!boxes.length) {
            status.textContent = 'Отдельные области не определены. Обведите каждый предмет вручную. Для однотонного фона можно включить удаление цвета по краю.';
            return;
          }
          clearResults();
          for (const box of boxes) results.push(await fragment(box, `Фрагмент ${++serial}`));
          status.textContent = `Найдено областей: ${boxes.length}. Проверьте результаты: соприкасающиеся предметы могли попасть в одну область.`;
          showResults();
        });
        break;
      case 'crop':
        run(async () => {
          const previous = results[editing];
          if (!previous && results.length >= 150) throw new Error('В одной коллекции можно подготовить до 150 фрагментов.');
          const clearEdge = dialog.querySelector('[data-clear-edge]').checked;
          const next = await fragment(rectangle, previous?.name ?? `Фрагмент ${++serial}`, clearEdge);
          if (previous) {
            URL.revokeObjectURL(previous.url);
            results[editing] = { ...next, selected: previous.selected };
          } else results.push(next);
          editing = -1;
          status.textContent = 'Область сохранена. Можно выделить следующую.';
          showResults();
        });
        break;
      case 'edit':
        editing = index;
        setRectangle(item.box);
        dialog.querySelector('[data-clear-edge]').checked = item.clearEdge;
        status.textContent = 'Уточните область и нажмите «Сохранить область».';
        stage.scrollIntoView({ block: 'nearest' });
        break;
      case 'remove':
        URL.revokeObjectURL(item.url);
        results.splice(index, 1);
        editing = -1;
        showResults();
        break;
      case 'png': download(item.blob, `${item.name}.png`); break;
      case 'download': run(async () => download(await zipPng(results), 'Коллекция.zip')); break;
      case 'add': run(async () => {
        await addImages(results.filter(result => result.selected), type);
        dialog.close();
      }); break;
    }
  });
  dialog.addEventListener('close', () => {
    clearResults();
    dialog.remove();
  }, { once: true });
  return dialog;
}
