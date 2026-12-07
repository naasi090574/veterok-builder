import { insideMarquee, paintedBounds, pickCanvasPiece } from './selection-geometry.js';
import { pieceStyle } from './scene.js';
import { transformComposition } from './composition-groups.js';
import { rotationGesture } from './rotation.js';

const bounds = (a, b) => ({
  left: Math.min(a.x, b.x), right: Math.max(a.x, b.x),
  top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y)
});
const point = event => ({ x: event.clientX, y: event.clientY });

function position(node, box, stage) {
  Object.assign(node.style, {
    left: `${box.left - stage.left}px`, top: `${box.top - stage.top}px`,
    width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px`
  });
}

export function paintCompositionFrame(stage) {
  const frame = stage?.querySelector('[data-composition-frame]');
  if (!frame) return;
  const boxes = [...stage.querySelectorAll('.piece[aria-pressed=true]')].map(node => node.getBoundingClientRect());
  frame.hidden = !boxes.length;
  if (!boxes.length) return;
  position(frame, {
    left: Math.min(...boxes.map(box => box.left)), right: Math.max(...boxes.map(box => box.right)),
    top: Math.min(...boxes.map(box => box.top)), bottom: Math.max(...boxes.map(box => box.bottom))
  }, stage.getBoundingClientRect());
}

export function bindCanvasSelection(root, { blocked, composition, clear, select, commit }) {
  let drag;
  const repaint = () => paintCompositionFrame(root.querySelector('.canvas-stage .scene'));
  const resizeObserver = new ResizeObserver(repaint);
  resizeObserver.observe(root);

  function start(event) {
    if (drag || event.button !== 0 || blocked()) return;
    const stage = event.target.closest('.canvas-stage .scene');
    if (!stage) return;
    const handle = event.target.closest('[data-composition-handle]');
    if (!handle && (event.target.closest('[data-decoration], [data-rotate], [data-resize]') ||
      pickCanvasPiece(stage, event.clientX, event.clientY))) return;
    const rect = stage.getBoundingClientRect(), from = point(event);
    const items = handle && composition();
    if (handle && (!items.length || items.some(item => item.locked))) return;
    const center = items && {
      x: rect.left + rect.width * items.reduce((sum, item) => sum + item.x, 0) / items.length / 100,
      y: rect.top + rect.height * items.reduce((sum, item) => sum + item.y, 0) / items.length / 100
    };
    const mode = handle?.dataset.compositionHandle;
    const rotate = mode === 'rotate' ? rotationGesture(center, from) : null;
    const frame = handle ? null : Object.assign(document.createElement('span'), { className: 'selection-marquee' });
    if (frame) { frame.hidden = true; stage.append(frame); }
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    const individual = event.altKey;
    if (frame && !additive) {
      clear();
      for (const node of stage.querySelectorAll('.piece[aria-pressed=true]')) node.setAttribute('aria-pressed', 'false');
      stage.classList.add('marquee-replacing');
    }
    drag = { stage, rect, from, items, center, frame, mode, rotate, additive, individual, pointer: event.pointerId };
    stage.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function move(event) {
    if (event.pointerId !== drag?.pointer) return;
    const to = point(event);
    if (!drag.moved && Math.hypot(to.x - drag.from.x, to.y - drag.from.y) < 4) return;
    drag.moved = true;
    if (drag.frame) {
      drag.frame.hidden = false;
      position(drag.frame, bounds(drag.from, to), drag.rect);
      return;
    }
    const { center, from, rotate, items, rect, stage } = drag;
    const next = transformComposition(items, {
      aspect: rect.width / rect.height,
      ...(rotate ? { angle: rotate(to, event.shiftKey ? 15 : 1) } :
        { scale: Math.hypot(to.x - center.x, to.y - center.y) / Math.max(1, Math.hypot(from.x - center.x, from.y - center.y)) })
    });
    if (!next) return;
    drag.changes = next;
    paint(stage, next);
  }

  function paint(stage, items) {
    const byId = new Map(items.map(item => [item.id, item]));
    for (const node of stage.querySelectorAll('[data-piece]')) {
      const item = byId.get(node.dataset.piece);
      if (item) node.setAttribute('style', pieceStyle(item));
    }
    paintCompositionFrame(stage);
  }

  function finish(event) {
    if (event.pointerId !== drag?.pointer) return;
    const { stage, frame, from, moved, mode, items, changes, additive, individual } = drag;
    drag = null;
    frame?.remove();
    if (event.type !== 'pointerup') {
      if (items) paint(stage, items);
      else if (!additive) select([], false);
      return;
    }
    if (!frame) {
      if (changes) commit(changes, mode);
      return;
    }
    const box = bounds(from, point(event));
    const hits = moved ? [...stage.querySelectorAll('[data-piece]')]
      .filter(node => {
        const area = node.getBoundingClientRect();
        return area.right >= box.left && area.left <= box.right && area.bottom >= box.top &&
          area.top <= box.bottom && insideMarquee(paintedBounds(node), box);
      }).map(node => node.dataset.piece) : [];
    select(hits, additive, individual);
  }

  root.addEventListener('pointerdown', start);
  root.addEventListener('pointermove', move);
  root.addEventListener('lostpointercapture', finish);
  root.addEventListener('load', repaint, true);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  return () => {
    resizeObserver.disconnect();
    root.removeEventListener('load', repaint, true);
    root.removeEventListener('pointerdown', start);
    root.removeEventListener('pointermove', move);
    root.removeEventListener('lostpointercapture', finish);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
  };
}
