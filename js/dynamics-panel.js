import { imageUrl } from './images.js';
import { escape } from './scene.js';
import { areas, boundaries, directions, effects, isDynamic, motionNumbers } from './dynamics.js';

function options(values, selected) {
  return Object.entries(values).map(([id, name]) =>
    `<option value="${id}" ${id === selected ? 'selected' : ''}>${name}</option>`).join('');
}

function select(label, field, key, values, selected) {
  return `<label>${label}<select data-${field}="${key}">${options(values, selected)}</select></label>`;
}

function number(label, field, key, value, min, max) {
  return `<label>${label}<input type="number" data-${field}="${key}" value="${Number(value)}" min="${min}" max="${max}"></label>`;
}

export function scalePanel(scale) {
  return `<section class="dynamics-section dynamics-content"><h3>Масштаб объектов</h3>
        <label><span data-scale-label>${scale}%</span><input type="range" min="10" max="200" value="${scale}" aria-label="Общий масштаб объектов" data-dynamic-scale></label>
        <div class="row"><button class="button secondary" data-action="scale-all">Масштабировать все</button>
        <button class="button secondary" data-action="scale-selected">Масштабировать выделенные</button></div>
        <p>Размеры меняются пропорционально. Закреплённые объекты сохраняют размер.</p>
      </section>`;
}

export function populationPanel(game, config, open) {
  const moving = game.elements.filter(isDynamic);
  // One representative per uploaded asset, including the built-in dynamic object.
  const sources = new Map();
  for (const item of moving) {
    const key = item.asset ?? 'sample';
    if (!sources.has(key) || config.sources.includes(item.id)) sources.set(key, item);
  }
  return `<details class="dynamics-section" data-dynamics-panel="population" ${open ? 'open' : ''}>
    <summary>Автоматическое размножение и размещение</summary>
    <div class="dynamics-content">
      <p>На поле: ${moving.length}. Выберите исходные изображения и количество. «Перемешать» меняет расположение, а «Применить размеры и углы» меняет размеры и поворот без перемещения.</p>
      <div class="dynamics-grid">
        ${number('Всего объектов', 'population', 'count', config.count, 0, 150)}
        ${select('Распределение изображений', 'population', 'distribution', { even: 'Равномерное', random: 'Случайное' }, config.distribution)}
        ${number('Размер копий, %', 'population', 'size', config.size, 5, 100)}
        ${number('Разброс размеров, %', 'population', 'spread', config.spread, 0, 90)}
      </div>
      <label class="dynamics-check"><input type="checkbox" data-population="randomAngle" ${config.randomAngle ? 'checked' : ''}> Случайный начальный угол</label>
      <fieldset><legend>Изображения для размножения</legend>
        ${[...sources.values()].map(item => `<label class="dynamics-check">
          <input type="checkbox" data-source="${escape(item.id)}" ${config.sources.includes(item.id) ? 'checked' : ''}>
          ${item.asset ? `<img class="population-thumbnail" src="${escape(imageUrl(item.asset))}" alt="">` : ''}<span>${escape(item.text)}</span></label>`).join('') || '<p>Загрузите изображения или добавьте объект из материалов.</p>'}
      </fieldset>
      <div class="row"><button class="button primary" data-action="populate">Применить количество</button>
      <button class="button secondary" data-action="shuffle">Перемешать объекты</button>
      <button class="button secondary" data-action="resize-population">Применить размеры и углы</button></div>
    </div>
  </details>`;
}

export function motionPanel(config, open, drawing, selected) {
  return `<details class="dynamics-section" data-dynamics-panel="motion" ${open ? 'open' : ''}>
    <summary>Настройка движения</summary>
    <div class="dynamics-content">
      <p>Перемещение и эффекты можно сочетать. Движение видно в предпросмотре.</p>
      <div class="dynamics-grid">
        ${select('Перемещение', 'kinetics', 'direction', directions, config.direction)}
        ${select('У границы', 'kinetics', 'boundary', boundaries, config.boundary)}
        ${select('Область движения', 'kinetics', 'area', areas, config.area)}
        ${select('Вращение', 'kinetics', 'spinDirection', { clockwise: 'По часовой стрелке', counterclockwise: 'Против часовой стрелки' }, config.spinDirection)}
      </div>
      ${config.area === 'custom' ? `<button class="button secondary" data-action="draw-motion-area" aria-pressed="${drawing}">${drawing ? 'Завершить выделение' : 'Выделить область на поле'}</button>
        <p>Нарисуйте прямоугольник или перетащите его за центр или углы.</p>` : ''}
      <div class="dynamics-grid">${Object.entries(effects).map(([key, label]) =>
        `<label class="dynamics-check"><input type="checkbox" data-kinetics="${key}" ${config[key] ? 'checked' : ''}> ${label}</label>`).join('')}</div>
      <div class="dynamics-grid">${Object.entries(motionNumbers).map(([key, [label, min, max, step]]) =>
        `<label class="motion-slider"><span>${label}</span>
          <input type="range" aria-label="${label} — ползунок" data-kinetics="${key}" min="${min}" max="${max}" step="${step}" value="${Number(config[key])}">
          <input type="number" aria-label="${label}" data-kinetics="${key}" min="${min}" max="${max}" step="${step}" value="${Number(config[key])}">
        </label>`).join('')}</div>
      <div class="row">
        <button class="button primary" data-action="apply-motion-selected" ${selected ? '' : 'disabled'}>Применить к выбранным</button>
        <button class="button secondary" data-action="apply-motion-all">Применить ко всем</button>
        <button class="button secondary" data-action="reset-motion">Сбросить настройки движения</button>
      </div>
    </div>
  </details>`;
}

export function areaOverlay(rect, drawing) {
  return `<div class="motion-area-overlay ${drawing ? 'is-drawing' : ''}" aria-hidden="true">
    <div class="motion-area-rect" style="left:${rect.x}%;top:${rect.y}%;width:${rect.w}%;height:${rect.h}%">
      ${drawing ? '<span class="motion-area-grip" data-area-handle="move"></span>' +
        ['nw', 'ne', 'sw', 'se'].map(corner => `<i class="resize-handle resize-${corner}" data-area-handle="${corner}"></i>`).join('') : ''}
    </div>
  </div>`;
}
