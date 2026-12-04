import { decoration, fonts, labels, textDefaults } from './decor.js';
import { escape } from './scene.js';

function field(key, label, value, type, options) {
  const name = `data-decor-field="${key}"`;
  if (type === 'select') return `<label>${label}<select ${name}>${Object.entries(options).map(([id, title]) =>
    `<option value="${escape(id)}" ${id === value ? 'selected' : ''}>${escape(title)}</option>`).join('')}</select></label>`;
  if (type === 'checkbox') return `<label class="decor-check"><input ${name} type="checkbox" ${value ? 'checked' : ''}> ${label}</label>`;
  return `<label>${label}<input ${name} type="${type}" value="${escape(value)}" ${type === 'number' ? `min="${options[0]}" max="${options[1]}" step="any"` : 'maxlength="300"'}></label>`;
}
const asset = (key, label) => `<label>${label}<input data-decor-upload="${key}" type="file" accept="image/png"><button type="button" data-decor-remove="${key}">Убрать изображение</button></label>`;
function typography(config, game) {
  const f = (key, label, type, options) => field(key, label, config[key], type, options);
  return f('font', 'Шрифт', 'select', { ...fonts, ...game.decor?.fonts }) +
    f('size', 'Размер шрифта, % ширины поля', 'number', [.5, 20]) + f('color', 'Цвет', 'color') +
    f('bold', 'Полужирный', 'checkbox') + f('italic', 'Курсив', 'checkbox') +
    f('spacing', 'Межбуквенный интервал', 'number', [-1, 3]) + f('line', 'Межстрочный интервал, %', 'number', [50, 300]) +
    f('align', 'Выравнивание', 'select', { left: 'Слева', center: 'По центру', right: 'Справа' }) +
    f('outline', 'Толщина обводки текста', 'number', [0, 1]) + f('outlineColor', 'Цвет обводки', 'color') + f('shadow', 'Тень', 'checkbox') +
    '<label>Добавить шрифт<input type="file" data-decor-upload="font" accept=".ttf,.otf,.woff,.woff2"></label>';
}
export function textPanel(game, item, open) {
  return `<details class="decor-panel" data-decor-text ${open ? 'open' : ''}><summary>Стиль текста</summary><div class="decor-grid" data-decor-scope="text">${typography({ ...textDefaults, ...item.textStyle }, game)}</div></details>`;
}

export function decorPanel(game, key) {
  const config = decoration(game, key);
  const f = (key, label, type, options) => field(key, label, config[key], type, options);
  const button = ['breath', 'restart', 'sound'].includes(key);
  let fields = f('x', 'Положение X, %', 'number', [0, 100]) + f('y', 'Положение Y, %', 'number', [0, 100]) +
    f('width', 'Ширина, %', 'number', [3, 100]) + f('opacity', 'Непрозрачность, %', 'number', [0, 100]);
  if (button) fields += f('visible', 'Показывать кнопку', 'checkbox') + f('text', 'Надпись', 'text') + asset('image', 'Изображение кнопки PNG') +
    f('background', 'Цвет фона', 'color') + f('transparent', 'Прозрачный фон кнопки', 'checkbox') + f('shape', 'Форма кнопки', 'select', { rounded: 'Со скруглением', square: 'Прямоугольник', pill: 'Овальная' }) + f('radius', 'Скругление', 'number', [0, 50]) + f('border', 'Толщина рамки', 'number', [0, 1]) +
    f('hover', 'Анимация наведения', 'checkbox') + f('press', 'Анимация нажатия', 'checkbox');
  if (key === 'breath') fields += f('fallback', 'Выдох при скрытой кнопке', 'select', { field: 'Щелчок по полю', object: 'Щелчок по объекту' });
  if (key === 'sound') fields += f('mutedText', 'Надпись при выключенном звуке', 'text') + asset('imageOff', 'Изображение при выключенном звуке PNG');
  if (key === 'counter') fields += f('mode', 'Вид счётчика', 'select', { number: 'Числа', stars: 'Звёзды', circles: 'Круги', bar: 'Полоса прогресса', images: 'Свои изображения', none: 'Скрыть' }) +
    f('gap', 'Отступ между значками', 'number', [0, 10]) + (config.mode === 'images' ? asset('imageOff', 'Ожидающий выдох PNG') + asset('image', 'Выполненный выдох PNG') : '');
  if (key === 'reward') fields += f('mode', 'Содержимое', 'select', { none: 'Без надписи и изображения', text: 'Текст', image: 'Изображение', both: 'Текст и изображение' }) +
    f('text', 'Поздравление', 'text') + asset('image', 'Изображение награды PNG') +
    f('effect', 'Эффект', 'select', { none: 'Нет', confetti: 'Конфетти', stars: 'Звёзды', fireworks: 'Фейерверк' }) +
    f('entry', 'Появление', 'select', { instant: 'Сразу', fade: 'Плавное', grow: 'Увеличение', sway: 'Покачивание' }) +
    f('intensity', 'Количество частиц', 'number', [3, 100]) + f('delay', 'Задержка появления, с', 'number', [0, 30]) +
    f('duration', 'Длительность, с', 'number', [.1, 60]) + f('persist', 'Оставить до перезапуска', 'checkbox');
  return `<section class="panel-section decor-panel"><h3>Оформление игры</h3><div class="decor-tabs">${Object.entries(labels).map(([id, label]) =>
    `<button class="button secondary" type="button" data-decor-tab="${id}" aria-pressed="${id === key}">${label}</button>`).join('')}</div>
    <p>Положение можно изменить прямо на игровом поле.</p><div class="decor-grid" data-decor-scope="${key}">${fields}${typography(config, game)}</div></section>`;
}
