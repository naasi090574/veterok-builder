import { audioEvents, audioSettings, builtinSounds, defaultCue, volumeLabels } from './audio.js';
import { audioAccept } from './audio-store.js';
import { escape } from './scene.js';

function choices(values, selected) {
  return Object.entries(values).map(([id, label]) => `<option value="${escape(id)}" ${id === selected ? 'selected' : ''}>${escape(label)}</option>`).join('');
}

function checkbox(label, attrs, value) {
  return `<label class="audio-check"><input type="checkbox" ${attrs} ${value ? 'checked' : ''}> ${label}</label>`;
}

function soundChoices(config, value, inherit = false) {
  return `${inherit ? choices({ '@inherit': 'По умолчанию' }, value) : ''}${choices({ '': 'Без звука' }, value)}
    <optgroup label="Встроенные">${choices(Object.fromEntries(Object.entries(builtinSounds).map(([id, [name]]) => [`builtin:${id}`, name])), value)}</optgroup>
    <optgroup label="Мои звуки">${choices(Object.fromEntries(config.library.map(sound => [`custom:${sound.id}`, sound.name])), value)}</optgroup>`;
}

function cueFields(config, saved, type, inherit) {
  const cue = { ...defaultCue, ...saved };
  const attrs = key => type.startsWith('event:') ? `data-audio-event="${type.slice(6)}" data-audio-key="${key}"` : `data-cue-field="${key}"`;
  return `<label>Звук<select ${attrs('ref')}>${soundChoices(config, saved ? cue.ref : inherit ? '@inherit' : '', inherit)}</select></label>
    ${type === 'event:music' ? '' : `
      <label>Момент<select ${attrs('timing')}>${choices({ start: 'В начале', end: 'В конце', delay: 'С задержкой' }, cue.timing)}</select></label>
      <label>Задержка, мс<input type="number" min="0" max="15000" step="50" value="${Number(cue.delay)}" ${attrs('delay')}></label>
      ${checkbox('Голосовая инструкция', attrs('voice'), cue.voice)}`}`;
}

function duration(seconds) {
  if (seconds < 10) return `${seconds.toFixed(2).replace('.', ',')} с`;
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function preview(ref) {
  return `<button class="button secondary" data-audio-preview="${escape(ref)}">Прослушать</button>
    <button class="button secondary" data-action="audio-stop">Остановить</button>`;
}

export function audioPanel(game, selected, catalog, open, breathIndex) {
  const config = audioSettings(game);
  const localAssets = new Set(config.library.map(sound => sound.asset));
  const reusable = catalog.filter(sound => !localAssets.has(sound.asset));
  const chosen = game.elements.filter(item => item.type === 'dynamic' && selected.has(item.id));
  const sections = {
    library: ['Мои звуки и инструкции', `<label>Загрузить MP3, WAV или OGG<input type="file" data-audio-upload="add" accept="${audioAccept}" multiple></label>
      ${reusable.length ? `<label>Ранее загруженные<select data-audio-reuse><option value="">Выберите файл</option>
        ${choices(Object.fromEntries(reusable.map(sound => [sound.asset, sound.name])), '')}</select></label>
        <button class="button secondary" data-action="audio-reuse">Добавить в игру</button>` : ''}
      ${config.library.map(sound => `<div class="audio-file">
        <label>Название<input data-audio-name="${escape(sound.id)}" maxlength="120" value="${escape(sound.name)}"></label>
        <span>${duration(sound.duration)}</span>
        ${preview(`custom:${sound.id}`)}
        <label>Заменить файл<input type="file" data-audio-upload="replace" data-id="${escape(sound.id)}" accept="${audioAccept}"></label>
        <button class="button danger" data-audio-remove="${escape(sound.id)}">Удалить</button></div>`).join('') || '<p>Здесь появятся звуки текущей игры.</p>'}`],
    builtins: ['Встроенная библиотека', `<div class="audio-library-grid">${Object.entries(builtinSounds).map(([id, [name, seconds]]) =>
      `<div class="audio-file"><strong>${name}</strong><span>${duration(seconds)}</span>${preview(`builtin:${id}`)}</div>`).join('')}</div>`],
    events: ['События игры', `<p>Для одного группового выдоха используется одна основная дорожка. Звук замены можно назначить отдельно.</p>
      <div class="audio-event-grid">${Object.entries(audioEvents).map(([key, name]) =>
      `<fieldset class="audio-cue"><legend>${name}</legend>${cueFields(config, config.events[key], `event:${key}`, key === 'group' || key === 'object')}</fieldset>`).join('')}</div>`],
    assignments: ['Выбранные объекты и отдельные выдохи', `
      <div class="audio-event-grid"><fieldset class="audio-cue" data-cue="objects">
        <legend>Динамические объекты</legend><p>Выбрано: ${chosen.length}.</p>
        ${cueFields(config, chosen[0]?.audioCue, 'objects', true)}
        <button class="button secondary" data-action="audio-apply-selected" ${chosen.length ? '' : 'disabled'}>Применить к выбранным</button>
        <button class="button secondary" data-action="audio-apply-all" ${game.elements.some(item => item.type === 'dynamic') ? '' : 'disabled'}>Применить ко всем</button>
      </fieldset>
      <fieldset class="audio-cue" data-cue="breath">
        <legend>Отдельный выдох</legend>
        <label>Номер выдоха<input type="number" data-audio-breath-index min="1" max="150" value="${breathIndex}"></label>
        ${cueFields(config, config.breaths[breathIndex], 'breath', true)}
        <button class="button secondary" data-action="audio-apply-breath">Назначить выдоху</button>
      </fieldset></div>`],
    levels: ['Громкость, музыка и кнопка звука', `
      ${checkbox('Отключить все звуки', 'data-audio-setting="muted"', config.muted)}
      <div class="audio-event-grid">${Object.entries(volumeLabels).map(([key, name]) => `<label class="audio-level">
        <span>${name}</span><input type="range" min="0" max="100" step="1" data-audio-volume="${key}" value="${Number(config.volumes[key])}">
        <output>${Number(config.volumes[key])}%</output></label>`).join('')}</div>
      <fieldset class="audio-cue"><legend>Фоновая музыка</legend>
        ${checkbox('Включить фоновую музыку', 'data-audio-music="enabled"', config.music.enabled)}
        ${checkbox('Повторять по кругу', 'data-audio-music="loop"', config.music.loop)}
        ${checkbox('Продолжать после завершения', 'data-audio-music="continue"', config.music.continue)}
        <label>Нарастание и затихание, с<input type="number" min="0.05" max="5" step="0.05" data-audio-music="fade" value="${Number(config.music.fade)}"></label>
      </fieldset>
      <fieldset class="audio-cue"><legend>Кнопка в игровом режиме</legend>
        ${checkbox('Показывать кнопку звука', 'data-audio-button="visible"', config.button.visible)}
        <label>Расположение<select data-audio-button="position">${choices({
          'top-left': 'Вверху слева', 'top-right': 'Вверху справа',
          'bottom-left': 'Внизу слева', 'bottom-right': 'Внизу справа'
        }, config.button.position)}</select></label>
        <label>Размер, пикселей<input type="number" min="28" max="72" data-audio-button="size" value="${Number(config.button.size)}"></label>
        <p>Клавиша M включает и отключает звук.</p>
      </fieldset>`]
  };
  return `<section class="audio-panel" aria-label="Звуки игры"><h2>Звуки</h2>
    ${Object.entries(sections).map(([key, [title, content]]) =>
      `<details data-audio-section="${key}" ${open.has(key) ? 'open' : ''}><summary>${title}</summary><div class="audio-section">${content}</div></details>`).join('')}
  </section>`;
}
