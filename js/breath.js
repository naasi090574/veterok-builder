import { groupMembers } from './composition-groups.js';

export const breathModes = { button: 'Кнопка «Подуть»', field: 'Нажатие на игровое поле', object: 'Нажатие на отдельный объект', group: 'Нажатие на группу объектов' };
export const breathOrders = { random: 'Случайными группами', sequence: 'Последовательно', manual: 'Ручная группировка' };
export const exitEffects = {
  up: 'Улетает вверх', down: 'Улетает вниз', right: 'Улетает вправо', left: 'Улетает влево',
  diagonal: 'Улетает по диагонали', scatter: 'Разлетается в случайном направлении', pop: 'Лопается',
  fade: 'Плавно растворяется', shrink: 'Уменьшается', instant: 'Мгновенно исчезает',
  replace: 'Заменяется изображением'
};

export const radialExit = 'В разные стороны от центра группы';

export const defaultExit = Object.freeze({ kind: 'fade', duration: 0.55, speed: 1, smoothness: 65, asset: null });
export const defaultBreath = Object.freeze({
  mode: 'button', count: 3, grouping: 'random', block: true, interval: 0,
  counter: true, reward: true, restart: true, undo: false, clean: false, order: [], effect: defaultExit
});

export function breathSettings(game) {
  return { ...defaultBreath, ...game.breath, effect: { ...defaultExit, ...game.breath?.effect } };
}

export function eligibleBreath(item) {
  return item.type === 'dynamic' && !item.hidden && item.breathEnabled !== false;
}

export function orderedBreath(game, settings = breathSettings(game)) {
  const ranks = new Map(settings.order.map((id, rank) => [id, rank]));
  return game.elements.filter(eligibleBreath).sort((a, b) => (ranks.get(a.id) ?? settings.order.length) - (ranks.get(b.id) ?? settings.order.length));
}

export function exitFor(item, settings) {
  return { ...settings.effect, ...item.breathExit };
}

function shuffle(items, random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function makeBreathPlan(game, random = Math.random) {
  const settings = breathSettings(game);
  const items = orderedBreath(game, settings);
  if (!items.length) return { groups: [], numbers: new Map(), warnings: ['Добавьте видимые динамические объекты, участвующие в упражнении.'] };
  const max = Math.min(150, Math.max(1, Math.trunc(Number(settings.count)) || 1));
  const warnings = [];
  if (!['object', 'group'].includes(settings.mode) && max > items.length) warnings.push('Выдохов больше, чем объектов. Пустые выдохи пропущены.');
  let groups;
  if (settings.mode === 'object') groups = items.map(item => [item]);
  else if (settings.mode === 'group') {
    groups = [...groupMembers(items).values()];
    if (groups.flat().length < items.length) warnings.push('Назначьте номер группы выдоха объектам без группы, чтобы они реагировали на нажатие.');
  } else if (settings.grouping === 'manual') {
    const unassigned = [];
    const slots = Array.from({ length: Math.min(max, items.length) }, () => []);
    // Extra explicit groups are kept in numerical order, including numbers
    // above the suggested count after a later edit to that setting.
    const extra = new Map();
    for (const item of items) {
      const group = Number(item.breathGroup);
      if (!Number.isInteger(group) || group < 1 || group > 150) unassigned.push(item);
      else if (group <= slots.length) slots[group - 1].push(item);
      else {
        const previous = extra.get(group) ?? [];
        previous.push(item);
        extra.set(group, previous);
      }
    }
    const numbered = new Map(slots.map((slot, index) => [index + 1, slot]));
    for (const [number, slot] of extra) numbered.set(number, slot);
    const entries = [...numbered].sort(([a], [b]) => a - b);
    for (const item of unassigned) {
      const smallest = entries.reduce((a, b) => b[1].length < a[1].length ? b : a);
      smallest[1].push(item);
    }
    const used = entries.filter(([, slot]) => slot.length);
    groups = used.map(([, slot]) => slot);
    if ((groups.length !== max && max <= items.length) || used.some(([number], index) => number !== index + 1)) warnings.push(`По ручной разметке будет действий: ${groups.length}. Пустые номера пропущены.`);
  } else {
    const ordered = settings.grouping === 'random' ? shuffle(items, random) : items;
    const count = Math.min(max, items.length);
    let cursor = 0;
    groups = Array.from({ length: count }, (_, index) => {
      const size = Math.floor(items.length / count) + Number(index < items.length % count);
      const group = ordered.slice(cursor, cursor + size);
      cursor += size;
      return group;
    });
  }
  const numbers = new Map(groups.flatMap((group, index) => group.map(item => [item.id, index + 1])));
  if (groups.flat().some(item => {
    const effect = exitFor(item, settings);
    return effect.kind === 'replace' && !effect.asset;
  })) warnings.push('Для некоторых замен не выбрано изображение. Эти объекты будут растворяться.');
  return { groups, numbers, warnings };
}

export function radialAngle(item, center, aspect, fallback) {
  const x = (item.x - center.x) * aspect;
  const y = item.y - center.y;
  return Math.hypot(x, y) > 1e-8 ? Math.atan2(y, x) : fallback;
}
