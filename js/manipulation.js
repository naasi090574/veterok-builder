import { pickCanvasPiece } from './selection-geometry.js';
import { paintCompositionFrame } from './canvas-selection.js';
import { groupNumber } from './composition-groups.js';
import { pieceStyle } from './scene.js';
import { normalizeRotation, rotationGesture } from './rotation.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round = value => Math.round(value * 100) / 100;

export function bindManipulation(root, getElements, getSelection, commit, showRotation, selectionForPiece) {
  let gesture;
  let suppressClick = false;

  function pointerDown(event) {
    if (gesture || event.button !== 0) return;
    suppressClick = false;
    const handle = event.target.closest('.canvas-stage [data-rotate]');
    if (!handle && (event.shiftKey || event.ctrlKey || event.metaKey)) return;
    const target = handle ?? event.target.closest('.canvas-stage [data-piece]');
    if (!target) return;
    const stage = target.closest('.scene');
    const nodes = new Map([...stage.querySelectorAll('[data-piece]')].map(node => [node.dataset.piece, node]));
    const handles = new Map([...stage.querySelectorAll('[data-rotate]')].map(node => [node.dataset.rotate, node]));
    const piece = handle ? nodes.get(handle.dataset.rotate) :
      event.target.closest('[data-resize]') ? target : pickCanvasPiece(stage, event.clientX, event.clientY);
    if (!piece) return;
    const id = piece.dataset.piece;
    const selected = selectionForPiece?.(id, event) ?? getSelection();
    const all = getElements();
    const element = all.find(item => item.id === id);
    if (!element || element.locked || !['dynamic', 'static', 'text'].includes(element.type)) return;
    const chosen = selected.has(id) ? all.filter(item => selected.has(item.id)) : [element];
    const group = groupNumber(element);
    const groupMove = !handle && !event.target.dataset.resize && group && chosen.length > 1 &&
      chosen.every(item => groupNumber(item) === group);
    if (groupMove && chosen.some(item => item.locked)) return;
    const members = all.filter(item => !item.locked && (!item.hidden || handle || groupMove) &&
      (selected.has(id) ? selected.has(item.id) : item.id === id) &&
      (!handle || ['dynamic', 'static', 'text'].includes(item.type)));
    const bounds = stage.getBoundingClientRect();
    const x = event.clientX, y = event.clientY;
    let rotate;
    if (handle) {
      const box = piece.getBoundingClientRect();
      rotate = rotationGesture({ x: box.left + box.width / 2, y: box.top + box.height / 2 }, { x, y });
      event.preventDefault();
      root.setPointerCapture(event.pointerId);
    }
    gesture = {
      id, pointer: event.pointerId, bounds, members, element, x, y, rotate, groupMove, selected,
      corner: event.target.dataset.resize, height: piece.offsetHeight, width: piece.offsetWidth, nodes, handles, stage
    };
  }

  function paint(items, nodes, handles) {
    for (const item of items) {
      const style = pieceStyle(item);
      nodes.get(item.id)?.setAttribute('style', style);
      handles.get(item.id)?.setAttribute('style', style);
    }
  }

  function pointerMove(event) {
    if (!gesture || event.pointerId !== gesture.pointer) return;
    const { bounds, element, members, corner, height, width, nodes, handles, rotate, groupMove } = gesture;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (!suppressClick && Math.hypot(dx, dy) < 3) return;
    if (!suppressClick && !rotate) root.setPointerCapture(event.pointerId);
    suppressClick = true;
    if (rotate) {
      const delta = rotate({ x: event.clientX, y: event.clientY }, event.shiftKey ? 15 : 1);
      gesture.changes = members.map(item => ({ ...item, rotation: delta ? normalizeRotation(item.rotation + delta) : item.rotation }));
      showRotation(gesture.changes);
    } else if (corner) {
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
      gesture.changes = members.map(item => ({ ...item, x: groupMove ? item.x + x : round(item.x + x),
        y: groupMove ? item.y + y : round(item.y + y) }));
    }
    paint(gesture.changes, nodes, handles);
    paintCompositionFrame(gesture.stage);
  }

  function finish(event) {
    if (!gesture || event.pointerId !== gesture.pointer) return;
    const { id, changes, members, nodes, handles, rotate, corner, selected } = gesture;
    gesture = undefined;
    if (event.type === 'pointerup' && changes) commit(id, changes, rotate ? 'rotate' : corner ? 'resize' : 'move', selected);
    else {
      paint(members, nodes, handles);
      paintCompositionFrame(root.querySelector('.canvas-stage .scene'));
      if (rotate) showRotation(members);
    }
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
  root.addEventListener('lostpointercapture', finish);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  root.addEventListener('click', click, true);
  return () => {
    root.removeEventListener('pointerdown', pointerDown);
    root.removeEventListener('pointermove', pointerMove);
    root.removeEventListener('lostpointercapture', finish);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    root.removeEventListener('click', click, true);
  };
}
