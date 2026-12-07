import { breathModes, breathOrders, breathSettings, exitEffects, exitFor, makeBreathPlan, orderedBreath, radialExit } from './breath.js';
import { imageAccept, imageUrl } from './images.js';
import { escape } from './scene.js';

function choices(options, value) {
  return Object.entries(options).map(([id, label]) => `<option value="${escape(id)}" ${value === id ? 'selected' : ''}>${escape(label)}</option>`).join('');
}

function checkbox(label, key, value) {
  return `<label class="breath-check"><input type="checkbox" data-breath="${key}" ${value ? 'checked' : ''}> ${label}</label>`;
}

function number(label, key, value, min, max, step = 1) {
  return `<label>${label}<input type="number" ${key} min="${min}" max="${max}" step="${step}" value="${Number(value)}"></label>`;
}

function effects(label, effect, scope, materials, groupClick) {
  const prop = key => `data-exit="${key}" data-scope="${scope}"`;
  return `<fieldset class="breath-settings"><legend>${label}</legend>
    <label>Эффект<select ${prop('kind')}>${choices(groupClick || effect.kind === 'radial' ? { ...exitEffects, radial: radialExit } : exitEffects, effect.kind)}</select></label>
    ${effect.kind === 'instant' ? '' : `
      ${number('Продолжительность, с', prop('duration'), effect.duration, 0.1, 8, 0.05)}
      ${number('Скорость, ×', prop('speed'), effect.speed, 0.25, 4, 0.05)}
      ${number('Плавность, %', prop('smoothness'), effect.smoothness, 0, 100)}`}
    ${effect.kind === 'replace' ? `
      ${imageUrl(effect.asset) ? `<img class="breath-image" src="${escape(imageUrl(effect.asset))}" alt="Изображение для замены">` : '<p>Загрузите изображение для замены.</p>'}
      <label>Загруженное изображение<select ${prop('asset')}>${choices({
        '': 'Выберите изображение', ...materials,
        ...(effect.asset && !(effect.asset in materials) ? { [effect.asset]: 'Текущее изображение замены' } : {})
      }, effect.asset ?? '')}</select></label>
      <label>Изображение для замены<input type="file" data-breath-upload="${scope}" accept="${imageAccept}"></label>` : ''}
    ${scope === 'selected' ? '<button class="button secondary" data-action="breath-use-common">Использовать общий эффект</button>' : ''}
  </fieldset>`;
}

export function editorBreathPlan(game) {
  return makeBreathPlan(game, () => 0.5);
}

export function breathPanel(game, selected) {
  const settings = breathSettings(game);
  const items = orderedBreath(game, settings);
  const selectedItems = game.elements.filter(item => item.type === 'dynamic' && selected.has(item.id));
  const plan = editorBreathPlan(game);
  const materials = Object.fromEntries(game.elements.filter(item => item.asset).map(item => [item.asset, item.text]));
  const groupClick = settings.mode === 'group';
  const sequential = settings.mode === 'button' || settings.mode === 'field';
  const manual = sequential && settings.grouping === 'manual';
  return `<section class="panel-section breath-settings" aria-label="Механика выдохов">
    <h3>Механика выдохов</h3>
    ${game.breath ? '' : '<p>В этом черновике действует прежний сценарий. Измените настройки или включите новый режим.</p><button class="button primary" data-action="breath-enable">Включить механику</button>'}
    <label>Управление<select data-breath="mode">${choices(breathModes, settings.mode)}</select></label>
    ${sequential ? `
      ${number('Количество выдохов', 'data-breath="count"', settings.count, 1, 150)}
      <label>Порядок исчезновения<select data-breath="grouping">${choices(breathOrders, settings.grouping)}</select></label>
      ${checkbox('Блокировать повторные нажатия до конца анимации', 'block', settings.block)}`
      : groupClick ? '<p>Нажмите на любой объект группы выдоха. Группы можно выбирать в любом порядке.</p>' : '<p>Каждое нажатие обрабатывает один объект. Пустое поле не реагирует.</p>'}
    ${number('Интервал, мс · 0 — без задержки', 'data-breath="interval"', settings.interval, 0, 10000, 50)}
    <p>${groupClick ? 'Групп выдоха' : 'Действий'}: ${plan.groups.length} · объектов: ${plan.numbers.size}</p>
    ${sequential && settings.grouping === 'random' ? '<p>Случайные группы формируются заново в каждом прохождении.</p>' : ''}
    ${plan.warnings.map(warning => `<p class="breath-warning">${escape(warning)}</p>`).join('')}
    ${selectedItems.length ? `
      <div class="breath-settings"><strong>Выбрано объектов: ${selectedItems.length}</strong>
      <button class="button secondary" data-action="breath-toggle-selected">${selectedItems.every(item => item.breathEnabled === false) ? 'Включить выбранные' : 'Исключить выбранные'}</button>
      ${(groupClick || manual) ? `
        ${number('Номер выдоха для выбранных', 'data-breath-group-input', Math.min(selectedItems[0].breathGroup ?? 1, groupClick ? 150 : settings.count), 1, groupClick ? 150 : settings.count)}
        <button class="button secondary" data-action="breath-assign">Назначить группу</button>
        <button class="button secondary" data-action="breath-auto-group">${groupClick ? 'Убрать из группы' : 'Распределять автоматически'}</button>` : ''}
      </div>` : '<p>Выберите динамические объекты на поле или в списке слоёв для индивидуальной настройки.</p>'}
    ${sequential && settings.grouping === 'sequence' && items.length ? `<ol class="breath-order" aria-label="Последовательность объектов">
      ${items.map((item, index) => `<li><span>${escape(item.text)} · ${plan.numbers.get(item.id)}</span>
        <button type="button" class="icon-button" data-breath-order="-1" data-id="${escape(item.id)}" aria-label="Раньше: ${escape(item.text)}" ${index ? '' : 'disabled'}>↑</button>
        <button type="button" class="icon-button" data-breath-order="1" data-id="${escape(item.id)}" aria-label="Позже: ${escape(item.text)}" ${index < items.length - 1 ? '' : 'disabled'}>↓</button></li>`).join('')}
    </ol>` : ''}
    ${effects('Общий эффект', settings.effect, 'common', materials, groupClick)}
    ${selectedItems.length ? effects('Эффект выбранных', exitFor(selectedItems[0], settings), 'selected', materials, groupClick) : ''}
    <fieldset class="breath-settings"><legend>Интерфейс и завершение</legend>
      ${checkbox('Показывать счётчик', 'counter', settings.counter)}
      ${checkbox('Показывать кнопку отмены', 'undo', settings.undo)}
      ${checkbox('Показывать «Молодец!»', 'reward', settings.reward)}
      ${checkbox('Показывать повтор упражнения', 'restart', settings.restart)}
      ${checkbox('Скрывать заменённые изображения после завершения', 'clean', settings.clean)}
    </fieldset>
    ${!game.breath && selectedItems.length ? `<fieldset class="breath-settings"><legend>Параметры прежнего сценария</legend>
      ${number('Выдохов для выбранного объекта', 'data-property="breaths"', selectedItems[0].breaths, 1, 20)}
      <label>Перемещение по выдоху<select data-property="motion">${choices({ none: 'Нет', rise: 'Вверх', right: 'Вправо' }, selectedItems[0].motion)}</select></label>
      <label>Исчезновение<select data-property="exit">${choices({ none: 'Нет', fade: 'Растворение' }, selectedItems[0].exit)}</select></label></fieldset>` : ''}
  </section>`;
}
