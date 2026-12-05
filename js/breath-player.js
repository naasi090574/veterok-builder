import { watchPlayerVisibility } from './player-visibility.js';
import { decoration, decorationMarkup, effectiveBreathMode, paintCounter, rewardEnabled, rewardPlayer, soundFace } from './decor.js';
import { breathSettings, exitFor, makeBreathPlan } from './breath.js';
import { prepareImageIds, imageUrl } from './images.js';
import { animateMotion } from './motion.js';
import { escape, scene } from './scene.js';

function flight(kind, stage, node) {
  const directions = { up: -90, down: 90, left: 180, right: 0, diagonal: -45 };
  const degrees = kind === 'scatter' ? Math.random() * 360 : directions[kind];
  if (degrees === undefined) return null;
  const distance = Math.hypot(stage.clientWidth, stage.clientHeight) + Math.max(node.offsetWidth, node.offsetHeight);
  const angle = degrees * Math.PI / 180;
  return `translate(${Math.cos(angle) * distance}px,${Math.sin(angle) * distance}px)`;
}

function exitFrames(effect, stage, node, replace) {
  const style = getComputedStyle(node);
  const base = style.transform === 'none' ? 'translate(0px,0px)' : style.transform;
  const opacity = Number(style.opacity);
  const first = { transform: base, opacity };
  const path = flight(effect.kind, stage, node);
  if (path) return [first, { transform: `${path} ${base}`, opacity: 0 }];
  if (effect.kind === 'pop') return [first, { transform: `${base} scale(1.2)`, opacity, offset: 0.28 },
    { transform: `${base} scale(.05)`, opacity: 0 }];
  if (effect.kind === 'shrink') return [first, { transform: `${base} scale(0)`, opacity: 0 }];
  return [first, { transform: base, opacity: replace ? opacity * 0.2 : 0 }];
}

export function startBreathGame(root, game, { back, preview, embedded, gameAudio, readAudio }) {
  const settings = breathSettings(game);
  settings.mode = effectiveBreathMode(game, settings.mode);
  const planGame = { ...game, breath: settings };
  let plan = makeBreathPlan(planGame);
  const objectMode = settings.mode === 'object';
  const fieldMode = settings.mode === 'field';
  const targets = objectMode ? new Set(plan.groups.flatMap(group => group.map(item => item.id))) : undefined;
  document.title = `${game.title} · Ветерок`;
  root.innerHTML = `${embedded ? '' : `<div class="player-head"><a class="button secondary" href="${back}">${preview ? 'В редактор' : 'На главную'}</a></div>
    <h1>${escape(game.title)}</h1>`}
    <div class="player-scene">${scene(game, { targets })}</div>
    <div class="player-controls">
      <p data-breath-warning></p><p data-audio-status aria-live="polite"></p>
      <p role="status" data-progress ${settings.counter && !game.decor?.counter ? '' : 'class="sr-only"'}></p>
      <button class="button secondary" data-breath-undo ${settings.undo ? '' : 'hidden'}>Отменить выдох</button>
      ${game.decor?.restart ? '' : '<button class="button secondary" data-breath-restart hidden>Начать заново</button>'}
    </div>`;
  const stage = root.querySelector('.scene');
  const nodes = new Map([...stage.querySelectorAll('[data-piece]')].map(node => [node.dataset.piece, node]));
  const motion = animateMotion(stage, game.elements, nodes, game.motionDefaults);
  const customized = key => !!game.decor?.[key];
  for (const key of ['restart', 'sound', 'counter', 'reward']) {
    if (customized(key)) stage.insertAdjacentHTML('beforeend', decorationMarkup(game, key));
  }
  const rewardStyle = decoration(game, 'reward');
  const playReward = rewardPlayer(stage, game);
  const sound = gameAudio?.(game, stage, root.querySelector('[data-audio-status]'),
    customized('sound') ? { node: stage.querySelector('[data-decoration=sound]'), render: muted => soundFace(decoration(game, 'sound'), muted) } : undefined, readAudio);
  const rewardLayers = game.elements.filter(item => item.type === 'reward').map(item => nodes.get(item.id)).filter(Boolean);
  const history = [];
  const processed = new Set();
  const running = new Map();
  const replacements = new Map();
  const clips = new Map();
  let lastAction = -Infinity;
  let paused = false, loadingReplacement = false, gameRun = 0;
  watchPlayerVisibility(stage, visible => {
    motion.visibility(visible);
    sound?.visibility(visible);
  });

  if (settings.mode === 'button') stage.insertAdjacentHTML('beforeend', customized('breath') ? decorationMarkup(game, 'breath') : '<button type="button" class="button primary breath-trigger" data-breath-trigger>Подуть</button>');
  if (fieldMode) {
    stage.classList.add('breath-field');
    stage.tabIndex = 0;
    stage.setAttribute('role', 'button');
    stage.setAttribute('aria-label', 'Игровое поле: подуть');
  }
  if (!customized('reward')) stage.insertAdjacentHTML('beforeend', '<div class="breath-reward" hidden>Молодец!</div>');
  const trigger = stage.querySelector('[data-breath-trigger]');
  const reward = stage.querySelector('.breath-reward');
  const restart = root.querySelector('[data-breath-restart], [data-decoration=restart]');
  const undoButton = root.querySelector('[data-breath-undo]');
  const progress = root.querySelector('[data-progress]');
  const warning = root.querySelector('[data-breath-warning]');

  let paintedProgress;
  function update() {
    const complete = plan.groups.length > 0 && history.length === plan.groups.length && history.every(action => !action.pending);
    if (complete) sound?.complete(customized('reward') && rewardEnabled(rewardStyle) ? 1000 * Number(rewardStyle.delay) : 0, history.at(-1)?.token);
    playReward(complete);
    const currentProgress = `${history.length}/${plan.groups.length}`;
    if (currentProgress !== paintedProgress) {
      paintCounter(stage.querySelector('[data-decoration=counter]'), decoration(game, 'counter'), history.length, plan.groups.length);
      paintedProgress = currentProgress;
    }
    const remaining = plan.numbers.size - processed.size;
    progress.textContent = complete ? `Упражнение завершено. ${history.length} из ${plan.groups.length}.`
      : `${objectMode ? 'Действия' : 'Выдохи'}: ${history.length} из ${plan.groups.length} · объектов: ${remaining}`;
    warning.textContent = plan.warnings.join(' ');
    if (reward) reward.hidden = !complete || !settings.reward;
    for (const layer of rewardLayers) layer.hidden = customized('reward') || !complete || !settings.reward || settings.clean;
    if (restart && !customized('restart')) restart.hidden = !complete || !settings.restart;
    undoButton.disabled = !history.length;
    if (trigger) {
      trigger.disabled = !plan.groups.length || history.length >= plan.groups.length || (settings.block && running.size > 0);
      trigger.hidden = complete && settings.clean && !customized('breath');
    }
    if (fieldMode) stage.setAttribute('aria-disabled', String(!plan.groups.length || history.length >= plan.groups.length || (settings.block && running.size > 0)));
    const clean = settings.clean || (customized('reward') && !rewardEnabled(rewardStyle));
    for (const id of replacements.keys()) nodes.get(id).hidden = complete && clean;
  }

  function finished(action) {
    action.pending -= 1;
    if (action.pending === 0) {
      if (action.token) sound?.end(action.token);
      update();
    }
  }

  function finish(item, animation, asset, timing, action) {
    if (animation && running.get(item.id) !== animation) return;
    const node = nodes.get(item.id);
    if (asset) {
      const currentOpacity = Number(getComputedStyle(node).opacity);
      const art = node.querySelector('.piece-art');
      replacements.set(item.id, [...art.childNodes]);
      const image = new Image();
      image.className = 'piece-image';
      image.alt = item.text;
      image.src = asset;
      art.replaceChildren(image);
      node.classList.add('has-image');
      animation.cancel();
      const fadeIn = node.animate([{ opacity: currentOpacity }, { opacity: item.opacity / 100 }],
        { ...timing, duration: timing.duration * 0.45 });
      running.set(item.id, fadeIn);
      fadeIn.onfinish = () => {
        if (running.get(item.id) !== fadeIn) return;
        running.delete(item.id);
        fadeIn.cancel();
        finished(action);
      };
      return;
    }
    running.delete(item.id);
    node.hidden = true;
    animation?.cancel();
    finished(action);
  }

  function prepareExit(item) {
    const node = nodes.get(item.id);
    const preferred = exitFor(item, settings);
    const asset = preferred.kind === 'replace' && imageUrl(preferred.asset);
    const effect = preferred.kind === 'replace' && !asset ? { ...preferred, kind: 'fade' } : preferred;
    const frames = effect.kind === 'instant' ? null : exitFrames(effect, stage, node, asset);
    return { item, node, asset, effect, frames };
  }

  function process({ item, node, asset, effect, frames }, action) {
    motion.freeze(item.id, true);
    if (objectMode) {
      node.setAttribute('aria-disabled', 'true');
      node.tabIndex = -1;
    }
    if (effect.kind === 'instant') {
      finish(item, null, null, null, action);
      return;
    }
    const smooth = Math.min(1, Math.max(0, effect.smoothness / 100));
    const duration = Math.max(40, effect.duration * 1000 / Math.max(0.25, effect.speed));
    const timing = { duration, easing: `cubic-bezier(${smooth * 0.45},0,${1 - smooth * 0.45},1)`, fill: 'both' };
    const animation = node.animate(frames,
      { ...timing, duration: asset ? duration * 0.55 : duration });
    running.set(item.id, animation);
    // Remove the movement-area crop only after capturing the current transform.
    if (['up', 'down', 'right', 'left', 'diagonal', 'scatter'].includes(effect.kind)) {
      clips.set(item.id, node.style.clipPath);
      node.style.clipPath = '';
    }
    animation.onfinish = () => finish(item, animation, asset, timing, action);
  }

  function restore(item) {
    const node = nodes.get(item.id);
    const animation = running.get(item.id);
    running.delete(item.id);
    animation?.cancel();
    if (replacements.has(item.id)) {
      node.querySelector('.piece-art').replaceChildren(...replacements.get(item.id));
      node.classList.toggle('has-image', !!item.asset);
      replacements.delete(item.id);
    }
    if (clips.has(item.id)) {
      node.style.clipPath = clips.get(item.id);
      clips.delete(item.id);
    }
    node.hidden = false;
    node.removeAttribute('aria-disabled');
    node.removeAttribute('tabindex');
    processed.delete(item.id);
    motion.freeze(item.id, false);
  }

  function advance(id, byButton = false, prepared = false) {
    sound?.activate();
    const now = performance.now();
    if (now - lastAction < settings.interval || history.length >= plan.groups.length) return;
    if (!objectMode && settings.block && running.size) return;
    const group = objectMode ? plan.groups.find(([item]) => item.id === id && !processed.has(id)) : plan.groups[history.length];
    if (!group?.length || loadingReplacement) return;
    if (!prepared) {
      const missing = group.map(item => exitFor(item, settings))
        .filter(effect => effect.kind === 'replace' && effect.asset && !imageUrl(effect.asset)).map(effect => effect.asset);
      if (missing.length) {
        loadingReplacement = true;
        const plannedHistory = history.length, run = gameRun;
        prepareImageIds(missing).catch(() => {}).then(() => {
          if (run !== gameRun) return;
          loadingReplacement = false;
          if (history.length === plannedHistory) advance(id, byButton, true);
        });
        return;
      }
    }
    lastAction = now;
    const replacement = group.some(item => {
      const effect = exitFor(item, settings);
      return effect.kind === 'replace' && !!imageUrl(effect.asset);
    });
    const action = { group, pending: group.length, token: sound?.action(group, history.length + 1, objectMode, replacement) };
    history.push(action);
    if (byButton) sound?.event('button', action.token);
    for (const item of group) processed.add(item.id);
    const exits = group.map(prepareExit);
    for (const exit of exits) process(exit, action);
    update();
  }

  function undo() {
    const action = history.pop();
    if (!action) return;
    sound?.cancel(action.token);
    sound?.reopen();
    for (const item of action.group) restore(item);
    lastAction = -Infinity;
    update();
  }

  function reset() {
    gameRun++;
    loadingReplacement = false;
    sound?.activate();
    for (const action of history.splice(0)) {
      sound?.cancel(action.token);
      for (const item of action.group) restore(item);
    }
    sound?.restart();
    plan = makeBreathPlan(planGame);
    lastAction = -Infinity;
    paused = false;
    motion.pause(false);
    motion.reset();
    update();
  }

  stage.addEventListener('click', event => {
    if (event.target.closest('[data-hud-service]')) return;
    sound?.activate();
    if (objectMode) advance(event.target.closest('[data-piece]')?.dataset.piece);
    else if (fieldMode || event.target.closest('[data-breath-trigger]')) advance(undefined, !!event.target.closest('[data-breath-trigger]'));
  });
  undoButton.addEventListener('click', () => { undo(); sound?.event('button'); });
  restart?.addEventListener('click', () => { reset(); sound?.event('button'); });
  document.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
      event.target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable=false])')) return;
    if ((event.code === 'Space' || (fieldMode && event.code === 'Enter' && event.target === stage)) &&
      !objectMode && !event.target.closest?.('button, a')) {
      event.preventDefault();
      advance();
    } else if (event.code === 'KeyZ') {
      event.preventDefault();
      undo();
    } else if (event.code === 'KeyR') {
      event.preventDefault();
      reset();
    } else if (event.code === 'KeyP') {
      event.preventDefault();
      paused = !paused;
      motion.pause(paused);
    }
  });
  update();
}
