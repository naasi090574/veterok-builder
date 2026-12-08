import { clamp, motionDefaults, resolveArea } from './dynamics.js';

const radians = Math.PI / 180;
const tau = 2 * Math.PI;
const headings = { up: -Math.PI / 2, down: Math.PI / 2, right: 0, left: Math.PI, diagonal: -Math.PI / 4 };

function seedFor(id) {
  let hash = 2166136261;
  for (const character of id) hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
  return (hash >>> 0) / 4294967296;
}

export function visualExtents(width, height, angle, scale = 1) {
  const cos = Math.abs(Math.cos(angle * radians)), sin = Math.abs(Math.sin(angle * radians));
  return { x: (width * cos + height * sin) * scale / 2, y: (width * sin + height * cos) * scale / 2 };
}

export function createMotion(item, common) {
  const options = { ...motionDefaults, ...item.kinetics };
  const seed = options.synchronized ? 0.25 : seedFor(item.id);
  const heading = headings[options.direction] ?? seed * tau;
  return { item, options, area: resolveArea(options, common), seed, heading, initial: heading, elapsed: 0 };
}

function limits(start, end, radius, wrap) {
  if (wrap) return [start - radius, end + radius];
  return end - start >= 2 * radius ? [start + radius, end - radius] : [(start + end) / 2, (start + end) / 2];
}

function wrapAxis(next, velocity, min, max) {
  if (next < min && velocity < -1e-8) return max;
  if (next > max && velocity > 1e-8) return min;
  return clamp(next, min, max);
}

const angleDelta = (target, current) => Math.atan2(Math.sin(target - current), Math.cos(target - current));

export function advanceMotion(state, dt, geometry) {
  const { item, options, area, seed } = state;
  const { width, height, pieceWidth, pieceHeight } = geometry;
  const length = Math.min(width, height);
  const region = { l: area.x * width / 100, r: (area.x + area.w) * width / 100,
    t: area.y * height / 100, b: (area.y + area.h) * height / 100 };
  const time = state.elapsed += dt;
  const phase = tau * (seed + time * options.frequency);
  const speedFactor = options.synchronized ? 1 : 1 + (2 * seed - 1) * options.spread / 100;
  const spin = options.spin ? time * options.spinSpeed * speedFactor * (options.spinDirection === 'counterclockwise' ? -1 : 1) : 0;
  const angle = item.rotation + spin % 360 + (options.sway ? options.swayAmplitude * Math.sin(phase) : 0);
  const scale = options.pulse ? 1 + options.pulseDepth * Math.sin(phase + 0.7) / 100 : 1;
  const jump = options.jump ? length * options.jumpAmplitude * (1 - Math.cos(phase)) / 200 : 0;
  const wrappable = options.boundary === 'wrap' && options.direction !== 'none';
  const extent = visualExtents(pieceWidth, pieceHeight, angle, scale);
  const [left, right] = limits(region.l, region.r, extent.x, wrappable);
  const [top, bottom] = limits(region.t, region.b, extent.y, wrappable);
  const [innerL, innerR] = limits(region.l, region.r, extent.x, false);
  const [innerT, innerB] = limits(region.t, region.b, extent.y, false);
  const home = { x: clamp(width * item.x / 100, innerL, innerR), y: clamp(height * item.y / 100, innerT, innerB) };
  state.x ??= home.x;
  state.y ??= home.y;
  const speed = options.speed * length / 100 * speedFactor;
  if (options.direction !== 'none' && !state.stopped) {
    if (state.returning) {
      const t = Math.min(1, (time - state.returning.time) / 1.15);
      const ease = t * t * (3 - 2 * t);
      state.x = state.returning.x + (home.x - state.returning.x) * ease;
      state.y = state.returning.y + (home.y - state.returning.y) * ease;
      if (t === 1) {
        state.returning = null;
        state.heading = state.initial;
      }
    } else {
      const smoothing = 0.12 + options.smoothness * 0.012;
      let vx = Math.cos(state.heading), vy = Math.sin(state.heading);
      const margin = Math.max(2, speed * (0.25 + smoothing * 0.55));
      const nearX = (vx < 0 && state.x <= left + margin) || (vx > 0 && state.x >= right - margin);
      const nearY = (vy < 0 && state.y <= top + margin) || (vy > 0 && state.y >= bottom - margin);
      if (options.boundary === 'turn' && (nearX || nearY) && state.turnTarget === undefined) {
        state.turnTarget = Math.atan2(nearY ? -vy : vy, nearX ? -vx : vx);
      }
      if (state.turnTarget !== undefined) {
        const change = angleDelta(state.turnTarget, state.heading);
        state.heading += change * Math.min(1, dt * 5 / smoothing);
        if (Math.abs(change) < 0.06) delete state.turnTarget;
      } else if (options.direction === 'wander') {
        state.heading += dt * (Math.sin(time * 0.81 + seed * 31) + 0.6 * Math.sin(time * 1.21 + seed * 73)) / smoothing;
      }
      vx = Math.cos(state.heading);
      vy = Math.sin(state.heading);
      const nextX = state.x + vx * speed * dt, nextY = state.y + vy * speed * dt;
      if (wrappable) {
        // Rotation can move an edge past the current position. Only wrap when
        // travel is outward at that edge, never back on the next frame.
        state.x = wrapAxis(nextX, vx, left, right);
        state.y = wrapAxis(nextY, vy, top, bottom);
      } else {
        const hitX = right > left && (nextX < left || nextX > right);
        const hitY = bottom > top && (nextY < top || nextY > bottom);
        state.x = clamp(nextX, left, right);
        state.y = clamp(nextY, top, bottom);
        if (options.boundary === 'bounce' && (hitX || hitY)) state.heading = Math.atan2(hitY ? -vy : vy, hitX ? -vx : vx);
        if (options.boundary === 'return' && (hitX || hitY)) state.returning = { x: state.x, y: state.y, time };
        if (options.boundary === 'stop' && (hitX || hitY)) state.stopped = true;
      }
    }
  }
  return {
    x: clamp(state.x, left, right), y: clamp(state.y - jump, top, bottom), angle, scale, region,
    clip: wrappable || 2 * extent.x > region.r - region.l || 2 * extent.y > region.b - region.t
  };
}

function areaClip(frame, { pieceWidth, pieceHeight }) {
  const { x, y, angle, scale, region: { l, r, t, b } } = frame;
  const cos = Math.cos(angle * radians), sin = Math.sin(angle * radians);
  return `polygon(${[[l,t], [r,t], [r,b], [l,b]].map(([px,py]) => {
    const dx = px - x, dy = py - y;
    return `${(dx * cos + dy * sin) / scale + pieceWidth / 2}px ${(dy * cos - dx * sin) / scale + pieceHeight / 2}px`;
  }).join(',')})`;
}

export function animateMotion(stage, elements, nodes, common) {
  const active = elements.filter(item => item.type === 'dynamic' && item.kinetics && nodes.has(item.id) &&
    (item.kinetics.direction !== 'none' || ['sway', 'spin', 'jump', 'pulse'].some(key => item.kinetics[key])));
  if (!active.length) return { reset() {}, pause() {}, freeze() {}, visibility() {}, dispose() {} };
  const tracks = active.map(item => ({ item, node: nodes.get(item.id), state: createMotion(item, common) }));
  const byNode = new Map(tracks.map(track => [track.node, track]));
  for (const { node } of tracks) node.classList.add('is-animated');
  function measure(entries) {
    const width = stage.clientWidth, height = stage.clientHeight;
    if (!width || !height) return;
    const updated = !entries || entries.some(({ target }) => target === stage) ?
      tracks : entries.map(({ target }) => byNode.get(target)).filter(Boolean);
    for (const track of updated) {
      const prior = track.geometry;
      const pieceWidth = track.node.offsetWidth, pieceHeight = track.node.offsetHeight;
      if (!pieceWidth || !pieceHeight) continue;
      if (prior && (width !== prior.width || height !== prior.height)) {
        const state = track.state;
        if (state.x !== undefined) state.x *= width / prior.width;
        if (state.y !== undefined) state.y *= height / prior.height;
        if (state.returning) {
          state.returning.x *= width / prior.width;
          state.returning.y *= height / prior.height;
        }
      }
      track.geometry = { width, height, pieceWidth, pieceHeight };
    }
  }
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(stage);
  for (const { node } of tracks) observer.observe(node);
  let previous, request;
  let paused = false, visible = true, disposed = false;
  const frozen = new Set();

  function schedule() {
    const running = !disposed && visible && !paused && frozen.size < tracks.length;
    if (running && request === undefined) request = requestAnimationFrame(frame);
    else if (!running && request !== undefined) {
      cancelAnimationFrame(request);
      request = previous = undefined;
    }
  }

  function frame(now) {
    request = undefined;
    const dt = Math.min(0.05, (now - (previous ?? now)) / 1000);
    previous = now;
    for (const { item, node, state, geometry } of tracks) {
      if (frozen.has(item.id) || !geometry?.width || !geometry.height) continue;
      const value = advanceMotion(state, dt, geometry);
      node.style.setProperty('--move-x', `${value.x - item.x * geometry.width / 100}px`);
      node.style.setProperty('--move-y', `${value.y - item.y * geometry.height / 100}px`);
      if (state.options.spin || state.options.sway) node.style.setProperty('--move-angle', `${value.angle - item.rotation}deg`);
      if (state.options.pulse) node.style.setProperty('--move-scale', value.scale);
      // The field already clips its own edges. Avoid a changing polygon per
      // snowflake when its motion region matches the whole field.
      const { l, r, t, b } = value.region;
      if (value.clip && (l || t || r !== geometry.width || b !== geometry.height)) node.style.clipPath = areaClip(value, geometry);
      else if (node.style.clipPath) node.style.clipPath = '';
    }
    schedule();
  }
  const trackIds = new Set(tracks.map(track => track.item.id));
  schedule();
  return {
    reset() {
      frozen.clear();
      for (const track of tracks) track.state = createMotion(track.item, common);
      previous = undefined;
      schedule();
    },
    pause(value) { paused = value; schedule(); },
    visibility(value) { visible = value; schedule(); },
    freeze(id, value) {
      if (!trackIds.has(id)) return;
      if (value) frozen.add(id); else frozen.delete(id);
      schedule();
    },
    dispose() { disposed = true; observer.disconnect(); schedule(); }
  };
}
