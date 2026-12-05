export const directions = {
  none: 'Без перемещения', wander: 'Хаотичное движение', up: 'Вверх', down: 'Вниз',
  right: 'Вправо', left: 'Влево', diagonal: 'По диагонали вверх-вправо'
};

export const areas = {
  shared: 'Общая область', full: 'Всё игровое поле', top: 'Верхняя половина',
  bottom: 'Нижняя половина', left: 'Левая половина', right: 'Правая половина', custom: 'Прямоугольник'
};

export const boundaries = {
  turn: 'Плавная смена направления', bounce: 'Отталкивание', wrap: 'Появление с другой стороны',
  return: 'Плавное возвращение к началу', stop: 'Остановка'
};

export const motionDefaults = Object.freeze({
  direction: 'none', sway: false, spin: false, jump: false, pulse: false,
  speed: 12, spread: 25, swayAmplitude: 8, frequency: 0.7, spinSpeed: 30,
  spinDirection: 'clockwise', jumpAmplitude: 5, pulseDepth: 12, smoothness: 60,
  synchronized: false, boundary: 'turn', area: 'shared', rect: { x: 15, y: 15, w: 70, h: 70 }
});

export const motionNumbers = {
  speed: ['Скорость перемещения, % поля/с', 0, 100, 1],
  spread: ['Разброс скорости, %', 0, 90, 1],
  swayAmplitude: ['Амплитуда покачивания, °', 0, 45, 1],
  frequency: ['Частота эффектов, Гц', 0.1, 4, 0.1],
  spinSpeed: ['Скорость вращения, °/с', 0, 360, 1],
  jumpAmplitude: ['Высота подпрыгивания, % поля', 0, 20, 1],
  pulseDepth: ['Интенсивность пульсации, %', 0, 50, 1],
  smoothness: ['Плавность смены направления, %', 0, 100, 1]
};

export const effects = {
  sway: 'Покачивание', spin: 'Вращение', jump: 'Подпрыгивание', pulse: 'Пульсация',
  synchronized: 'Синхронизировать фазу и скорость'
};

export const populationDefaults = { count: 8, distribution: 'even', size: 18, spread: 25, randomAngle: true, sources: [] };
export const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
export const isDynamic = item => item.type === 'dynamic';

export function resolveArea(setting = {}, common = {}) {
  const { area, rect } = setting.area === 'shared' || !setting.area ? common : setting;
  switch (area) {
    case 'custom': return rect ?? motionDefaults.rect;
    case 'top': return { x: 0, y: 0, w: 100, h: 50 };
    case 'bottom': return { x: 0, y: 50, w: 100, h: 50 };
    case 'left': return { x: 0, y: 0, w: 50, h: 100 };
    case 'right': return { x: 50, y: 0, w: 50, h: 100 };
    default: return { x: 0, y: 0, w: 100, h: 100 };
  }
}

export function inheritedMotion(game) {
  return game.motionDefaults ? { kinetics: { ...game.motionDefaults, area: 'shared' } } : {};
}

export function positionIn(area, random = Math.random) {
  const coordinate = (origin, length) => Math.round((origin + length * (0.12 + random() * 0.76)) * 100) / 100;
  return { x: coordinate(area.x, area.w), y: coordinate(area.y, area.h) };
}

export function makeCopies(game, options, count, random = Math.random, makeId = () => crypto.randomUUID()) {
  const sourceIds = new Set(options.sources);
  const sources = game.elements.filter(item => isDynamic(item) && sourceIds.has(item.id));
  if (!sources.length) return [];
  return Array.from({ length: count }, (_, index) => {
    const source = sources[options.distribution === 'random' ? Math.floor(random() * sources.length) : index % sources.length];
    const copy = structuredClone(source);
    copy.id = makeId();
    copy.locked = false;
    copy.hidden = false;
    copy.size = Math.round(clamp(options.size * (1 + (2 * random() - 1) * options.spread / 100), 5, 100));
    if (options.randomAngle) copy.rotation = Math.round(random() * 359);
    if (!copy.kinetics) Object.assign(copy, inheritedMotion(game));
    return Object.assign(copy, positionIn(resolveArea(copy.kinetics, game.motionDefaults), random));
  });
}
