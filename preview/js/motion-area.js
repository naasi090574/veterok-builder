import { clamp } from './dynamics.js';

export function bindMotionArea(root, getRect, update) {
  let drag;
  function down(event) {
    const overlay = event.target.closest('.motion-area-overlay.is-drawing');
    if (!overlay || event.button !== 0 || drag) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = overlay.getBoundingClientRect();
    const point = pointer => ({
      x: clamp((pointer.clientX - bounds.left) * 100 / bounds.width, 0, 100),
      y: clamp((pointer.clientY - bounds.top) * 100 / bounds.height, 0, 100)
    });
    drag = {
      id: event.pointerId, point, first: point(event), rect: { ...getRect() },
      action: event.target.dataset.areaHandle ?? 'draw'
    };
    root.setPointerCapture(event.pointerId);
  }
  function move(event) {
    if (drag?.id !== event.pointerId) return;
    const { point, first, rect, action } = drag;
    const { x, y } = point(event);
    if (action === 'move') {
      update({ ...rect, x: clamp(rect.x + x - first.x, 0, 100 - rect.w), y: clamp(rect.y + y - first.y, 0, 100 - rect.h) });
      return;
    }
    const fixed = action === 'draw' ? first : {
      x: action.endsWith('w') ? rect.x + rect.w : rect.x,
      y: action.startsWith('n') ? rect.y + rect.h : rect.y
    };
    const left = Math.min(fixed.x, x, 98), top = Math.min(fixed.y, y, 98);
    update({ x: left, y: top, w: Math.max(2, Math.max(x, fixed.x) - left), h: Math.max(2, Math.max(y, fixed.y) - top) });
  }
  function end(event) {
    if (drag?.id !== event.pointerId) return;
    if (event.type === 'pointercancel') update(drag.rect);
    drag = undefined;
  }
  const listeners = { pointerdown: down, pointermove: move, pointerup: end, pointercancel: end, lostpointercapture: end };
  for (const [type, handler] of Object.entries(listeners)) root.addEventListener(type, handler, true);
  return () => {
    for (const [type, handler] of Object.entries(listeners)) root.removeEventListener(type, handler, true);
  };
}
