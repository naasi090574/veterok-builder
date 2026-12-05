import { escape } from './scene.js';
import { imageAccept } from './images.js';

export function objectCategory(type) {
  return type === 'dynamic' || type === 'static';
}

export function uploadControl(label, target, multiple = false) {
  return `<label class="upload-label">${label}<input type="file" data-upload="${target}" accept="${imageAccept}" ${multiple ? 'multiple' : ''}></label>`;
}

export function imageOptions(category, backdrop) {
  if (category === 'background') {
    const fit = backdrop?.fit ?? 'contain';
    return `<div class="image-tools" data-drop="background">
      ${uploadControl(backdrop?.kind === 'image' ? 'Заменить фон' : 'Загрузить фон', 'background')}
      <label>Цвет фона<input aria-label="Цвет фона" type="color" data-color value="${escape(backdrop?.color ?? '#e4f4eb')}"></label>
      <button class="button secondary" data-action="solid">Однотонный фон</button>
      <button class="button secondary" data-action="clear-background">Удалить фон / прозрачный фон</button>
      ${backdrop?.kind === 'image' ? `<label>Масштабирование<select data-fit>
        <option value="contain" ${fit === 'contain' ? 'selected' : ''}>Вписать целиком</option>
        <option value="cover" ${fit === 'cover' ? 'selected' : ''}>Заполнить поле</option>
      </select></label><label>Масштаб фона, %<input type="number" min="25" max="200" value="${Number(backdrop.scale) || 100}" data-background-scale></label>` : ''}
    </div>`;
  }
  if (!objectCategory(category)) return '';
  return `<div class="image-tools" data-drop="${category}">
    ${uploadControl('Загрузить изображения', category, true)}
    <p>Можно перетащить файлы сюда или на игровое поле.</p>
    <button class="button secondary" data-action="collection">Разделить коллекцию</button>
  </div>`;
}

export function layers(elements, selected, multi) {
  if (!elements.length) return '';
  return `<div class="panel-section"><h3>Слои</h3>
    <label class="multi-select"><input type="checkbox" data-multi ${multi ? 'checked' : ''}> Выбирать несколько</label>
    <p>Также можно выбирать с Shift или Ctrl.</p>
    <div class="layer-list library-options">${[...elements].reverse().map(element => {
      const id = escape(element.id);
      const name = escape(element.text);
      return `<div class="layer-row">
        <button type="button" data-piece="${id}" aria-pressed="${selected.has(element.id)}">${name}</button>
        <button class="icon-button" data-layer="rename" data-id="${id}" aria-label="Переименовать: ${name}">Имя</button>
        <button class="icon-button" data-layer="up" data-id="${id}" aria-label="Выше: ${name}" title="Выше">↑</button>
        <button class="icon-button" data-layer="down" data-id="${id}" aria-label="Ниже: ${name}" title="Ниже">↓</button>
        <button class="icon-button" data-layer="hidden" data-id="${id}" aria-pressed="${!!element.hidden}" aria-label="Скрыть: ${name}">${element.hidden ? 'Показать' : 'Скрыть'}</button>
        <button class="icon-button" data-layer="locked" data-id="${id}" aria-pressed="${!!element.locked}" aria-label="Закрепить: ${name}">${element.locked ? 'Открепить' : 'Закрепить'}</button>
      </div>`;
    }).join('')}</div></div>`;
}
