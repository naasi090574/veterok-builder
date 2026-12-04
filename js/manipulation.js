import { pieceStyle } from './scene.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round = value => Math.round(value * 100) / 100;

export function bindManipulation(root, getElements, getSelection, commit) {
  let gesture;
  let suppressClick = false;

  function pointerDown(event) {
    suppressClick = false;
    const piece = event.target.closest('.canvas-stage [data-piece]');
    if (!piece || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey) return;
    const bounds = piece.closest('.scene').getBoundingClientRect();
    const id = piece.dataset.piece;
    const selected = getSelection();
    const all = getElements();
    const element = all.find(item => item.id === id);
    if (!element || element.locked || !['dynamic', 'static'].includes(element.type)) return;
    const members = all.filter(item => !item.locked && !item.hidden && (selected.has(id) ? selected.has(item.id) : item.id === id));
    gesture = {
      id, pointer: event.pointerId, bounds, members, element,
      x: event.clientX, y: event.clientY, corner: event.target.dataset.resize,
      height: piece.offsetHeight, width: piece.offsetWidth,
      nodes: new Map([...piece.closest('.scene').querySelectorAll('[data-piece]')].map(node => [node.dataset.piece, node]))
    };
  }

  function pointerMove(event) {
    if (!gesture || event.pointerId !== gesture.pointer) return;
    const { bounds, element, members, corner, height, width, nodes } = gesture;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (!suppressClick && Math.hypot(dx, dy) < 3) return;
    if (!suppressClick) root.setPointerCapture(event.pointerId);
    suppressClick = true;
    if (corner) {
      const angle = element.rotation * Math.PI / 180;
      const localX = dx * Math.cos(angle) + dy * Math.sin(angle);
      const localY = dy * Math.cos(angle) - dx * Math.sin(angle);
      const vx = width * (corner.endsWith('w') ? -1 : 1) / 2;
      const vy = height * (corner.startsWith('n') ? -1 : 1) / 2;
      const scale = 1 + (localX * vx + localY * vy) / (vx * vx + vy * vy);
      gesture.changes = members.map(item => ({ ...item, size: round(clamp(item.size * scale, 5, 100)) }));
    } else {
      const x = clamp(dx * 100 / bounds.width, -Math.min(...members.map(item => item.x)), 100 - Math.max(...members.map(item => item.x)));
      const y = clamp(dy * 100 / bounds.height, -Math.min(...members.map(item => item.y)), 100 - Math.max(...members.map(item => item.y)));
      gesture.changes = members.map(item => ({ ...item, x: round(item.x + x), y: round(item.y + y) }));
    }
    for (const item of gesture.changes) nodes.get(item.id)?.setAttribute('style', pieceStyle(item));
  }

  function finish(event) {
    if (!gesture || event.pointerId !== gesture.pointer) return;
    const { id, changes, members, nodes } = gesture;
    gesture = undefined;
    if (event.type === 'pointerup' && changes) commit(id, changes);
    else for (const item of members) nodes.get(item.id)?.setAttribute('style', pieceStyle(item));
  }

  function click(event) {
    if (!suppressClick) return;
    suppressClick = false;
    if (event.detail === 0) return;
    event.stopImmediatePropagation();
    event.preventDefault();
  }

  root.addEventListener('pointerdown', pointerDown);
  root.addEventListener('pointermove', pointerMove);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  root.addEventListener('click', click, true);
  return () => {
    root.removeEventListener('pointerdown', pointerDown);
    root.removeEventListener('pointermove', pointerMove);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    root.removeEventListener('click', click, true);
  };
}
