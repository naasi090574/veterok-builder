import { mergeBounds } from './selection-geometry.js';
import { normalizeRotation } from './rotation.js';

export function groupNumber(item) {
  const number = Number(item.breathGroup);
  return Number.isInteger(number) && number >= 1 && number <= 150 ? number : null;
}

export function singleMarqueeGroup(elements, ids) {
  const hits = new Set(ids);
  const numbers = new Set(elements.filter(item => hits.has(item.id)).map(groupNumber));
  return numbers.size === 1 ? numbers.values().next().value : null;
}

export function centeredMarqueeGroup(elements, areas, box) {
  const centered = [];
  for (const [number, items] of groupMembers(elements)) {
    const area = mergeBounds(items.map(item => areas.get(item.id)));
    if (!area) continue;
    const x = (area.left + area.right) / 2;
    const y = (area.top + area.bottom) / 2;
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) centered.push(number);
  }
  return centered.length === 1 ? centered[0] : null;
}

export function groupMembers(elements) {
  const groups = new Map();
  for (const item of elements) {
    const number = groupNumber(item);
    if (!number) continue;
    if (!groups.has(number)) groups.set(number, []);
    groups.get(number).push(item);
  }
  return groups;
}

export function nextGroup(elements) {
  const used = groupMembers(elements);
  for (let number = 1; number <= 150; number++) if (!used.has(number)) return number;
  return null;
}

export function groupLabel(game, number) {
  return game.breathGroupNames?.[number] || `Группа ${number}`;
}

export function cloneComposition(items, number, createId = () => crypto.randomUUID()) {
  const offset = axis => {
    const coords = items.map(item => item[axis]);
    return Math.max(...coords) <= 97 ? 3 : Math.min(...coords) >= 3 ? -3 : 0;
  };
  const x = offset('x'), y = offset('y');
  return items.map(item => {
    const copy = { ...structuredClone(item), id: createId(), x: item.x + x, y: item.y + y };
    if (number) copy.breathGroup = number;
    else delete copy.breathGroup;
    return copy;
  });
}

export function transformComposition(items, { scale = 1, angle = 0, aspect = 1 } = {}) {
  const center = key => items.reduce((sum, item) => sum + item[key], 0) / items.length;
  const centerX = center('x'), centerY = center('y');
  const radians = angle * Math.PI / 180;
  const cos = Math.cos(radians), sin = Math.sin(radians);
  const changes = items.map(item => {
    const dx = (item.x - centerX) * aspect, dy = item.y - centerY;
    return { ...item, x: centerX + scale * (dx * cos - dy * sin) / aspect,
      y: centerY + scale * (dx * sin + dy * cos), size: item.size * scale,
      rotation: angle ? normalizeRotation(item.rotation + angle) : item.rotation };
  });
  return changes.every(item => item.x >= 0 && item.x <= 100 && item.y >= 0 && item.y <= 100 &&
    item.size >= 5 && item.size <= 100) ? changes : null;
}
