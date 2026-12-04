export const builtinSounds = {
  'breath-short': ['Мягкий короткий выдох', 0.42],
  'breath-long': ['Плавный продолжительный выдох', 1.42],
  'wind-light': ['Лёгкий порыв ветра', 0.76],
  'wind-strong': ['Сильный порыв ветра', 1.08],
  bubble: ['Лопающийся мыльный пузырёк', 0.23],
  balloon: ['Лопающийся воздушный шарик', 0.31],
  magic: ['Волшебное исчезновение', 1.27],
  bell: ['Колокольчик', 0.92],
  applause: ['Аплодисменты', 1.7],
  fanfare: ['Фанфары', 1.42],
  victory: ['Короткая победная мелодия', 1.78]
};

export const audioEvents = {
  start: 'Начало игры', breath: 'Выполнение выдоха', group: 'Исчезновение группы',
  object: 'Нажатие на объект', replacement: 'Замена изображения', finish: 'Завершение игры',
  button: 'Нажатие на кнопку', restart: 'Повторное прохождение', music: 'Фоновая музыка'
};

export const volumeLabels = {
  master: 'Общая громкость', action: 'Выдохи и игровые действия', object: 'Звуки отдельных объектов',
  finish: 'Звук завершения', music: 'Фоновая музыка', voice: 'Голосовые инструкции'
};

export const defaultCue = Object.freeze({ ref: '', timing: 'start', delay: 0, voice: false });

export const defaultAudio = Object.freeze({
  muted: false, volumes: { master: 65, action: 75, object: 75, finish: 70, music: 25, voice: 85 },
  button: { visible: false, position: 'top-right', size: 40 },
  music: { enabled: false, loop: true, continue: false, fade: 0.65 },
  library: [], events: {}, breaths: {}
});

export function audioSettings(game) {
  const saved = game.audio;
  return { ...defaultAudio, ...saved,
    volumes: { ...defaultAudio.volumes, ...saved?.volumes },
    button: { ...defaultAudio.button, ...saved?.button },
    music: { ...defaultAudio.music, ...saved?.music },
    events: { ...saved?.events }, breaths: { ...saved?.breaths },
    library: [...(saved?.library ?? [])] };
}

export function removeSound(game, id) {
  const ref = `custom:${id}`;
  const audio = game.audio;
  audio.library = audio.library.filter(sound => sound.id !== id);
  for (const map of [audio.events, audio.breaths]) {
    for (const cue of Object.values(map)) if (cue.ref === ref) cue.ref = '';
  }
  for (const item of game.elements) if (item.audioCue?.ref === ref) item.audioCue.ref = '';
}

export function actionCue(audio, group, index, objectMode) {
  const event = objectMode ? audio.events.object : audio.events.group;
  if (Object.hasOwn(audio.breaths, index)) return { cue: audio.breaths[index], bus: 'action' };
  const own = group.find(item => item.audioCue?.ref)?.audioCue;
  if (own) return { cue: own, bus: 'object' };
  const hasOverride = group.some(item => item.audioCue === undefined);
  if (!hasOverride && group.length) return { cue: null, bus: 'object' };
  return { cue: event ?? audio.events.breath, bus: objectMode && event ? 'object' : 'action' };
}
