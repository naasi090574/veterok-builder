import { decoration, decorationMarkup, paintCounter, rewardEnabled, rewardPlayer, soundFace } from './decor.js';
import { waitForPlayerVisibility, watchPlayerVisibility } from './player-visibility.js';
import { loadPlayerStart, loadPlayerLater } from './player-assets.js';
import { animateMotion } from './motion.js';
import { demoGame } from './model.js';
import { games, getPreview, readLocal } from './storage.js';
import { escape, scene } from './scene.js';
import { icon } from './icons.js';

const root = document.querySelector('#player');
const params = new URLSearchParams(location.search);
const preview = params.has('preview');
const id = params.get('id');
const publicId = params.get('play');
const previewGame = preview && !publicId ? getPreview() : null;
const embedded = window.top !== window || params.has('embed');
if (embedded) document.body.classList.add('player-embedded');
let game;

function publicError(message) {
  root.innerHTML = `<div class="content" role="status"><h1>Игра недоступна</h1><p>${message}</p>
    <button class="button secondary" type="button" data-retry-game>Повторить загрузку</button></div>`;
  root.querySelector('[data-retry-game]').addEventListener('click', () => location.reload());
}

async function startPlayer() {
  let remote;
  if (publicId) {
    root.innerHTML = '<div class="content" role="status">Загрузка игры…</div>';
    if (embedded) await waitForPlayerVisibility(root);
    try {
      const { loadPublicGame } = await import('./cloud-player.js');
      remote = await loadPublicGame(publicId);
    } catch (error) {
      publicError(error.unavailable ? 'Проверьте ссылку. Возможно, публикация снята.' :
        'Не удалось получить игру. Проверьте подключение к интернету и попробуйте снова.');
      return;
    }
  }
  game = publicId ? remote.game : preview ? previewGame : id ? await games.get(id) : demoGame();
  if (!game) {
    root.innerHTML = '<div class="content"><h1>Игра недоступна</h1><a class="button secondary" href="./index.html#games">Мои игры</a></div>';
    return;
  }
  try {
    const [implementation, audio] = await Promise.all([
      game.breath ? import('./breath-player.js') : null,
      game.audio || game.decor?.sound ? import('./game-audio.js') : null,
      publicId ? loadPlayerStart(game) : loadPlayerStart(game).catch(() => {})
    ]);
    if (implementation) implementation.startBreathGame(root, game, { back, preview, embedded, gameAudio: audio?.gameAudio, readAudio: remote?.read });
    else start(audio?.gameAudio, remote?.read);
    loadPlayerLater(game, root);
  } catch (error) {
    if (!publicId) throw error;
    publicError('Не удалось загрузить ресурсы игры. Проверьте подключение к интернету и попробуйте снова.');
  }
}

const back = preview
  ? `./index.html?resume=1#editor/${escape(encodeURIComponent(previewGame?.id ?? 'new'))}`
  : './index.html#home';

await startPlayer();

function start(gameAudio, readAudio) {
  const customized = key => !!game.decor?.[key];
  const breathStyle = decoration(game, 'breath');
  let count = 0;
  let audio;
  const reactive = game.elements.filter(element => ['dynamic', 'reward'].includes(element.type) || element.motion !== 'none' || element.exit !== 'none');
  const target = Math.max(1, ...reactive.map(element => element.breaths));
  document.title = `${game.title} · Ветерок`;
  root.innerHTML = `${embedded ? '' : `<div class="player-head"><a class="button secondary" href="${back}" data-back>${icon('back', 18)} ${preview ? 'В редактор' : 'На главную'}</a><span>${preview ? 'Предпросмотр' : 'Игровой режим'}</span></div>
    <h1>${escape(game.title)}</h1>`}<div class="player-scene">${scene(game, { interactive: true })}</div>
    <div class="player-controls">
      <p>Зафиксируйте выдох кнопкой после упражнения.</p>
      <div class="row">${customized('breath') ? '' : `<button class="button primary" data-breath>${icon('wind', 19)} Отметить выдох</button>`}${customized('restart') ? '' : '<button class="button secondary" data-reset>Начать заново</button>'}</div>
      <p data-audio-status aria-live="polite"></p><p role="status" data-progress ${customized('counter') ? 'class="sr-only"' : ''}>Выдохи: 0 из ${target}</p>
    </div>`;
  const progress = root.querySelector('[data-progress]');
  const pieces = new Map([...root.querySelectorAll('[data-piece]')].map(piece => [piece.dataset.piece, piece]));

  const stage = root.querySelector('.scene');
  const motion = animateMotion(stage, game.elements, pieces, game.motionDefaults);
  for (const key of ['breath', 'restart', 'sound', 'counter', 'reward']) {
    if (customized(key)) stage.insertAdjacentHTML('beforeend', decorationMarkup(game, key));
  }
  const breath = root.querySelector('[data-breath], [data-breath-trigger]');
  const rewardStyle = decoration(game, 'reward');
  const reward = rewardPlayer(stage, game);
  let completion;
  const sound = gameAudio?.(game, stage, root.querySelector('[data-audio-status]'),
    customized('sound') ? { node: stage.querySelector('[data-decoration=sound]'), render: muted => soundFace(decoration(game, 'sound'), muted) } : undefined, readAudio);
  watchPlayerVisibility(stage, visible => {
    motion.visibility(visible);
    sound?.visibility(visible);
    if (!visible) audio?.suspend().catch(() => {});
  });
  const tokens = [];
  if (sound) stage.addEventListener('click', () => sound.activate());

  function update() {
    for (const element of reactive) {
      const piece = pieces.get(element.id);
      if (!piece) continue;
      const ratio = Math.min(count / element.breaths, 1);
      const offsets = { none: ['0%', '0%'], rise: ['0%', `-${ratio * 120}%`], right: [`${ratio * 120}%`, '0%'] };
      const [x, y] = offsets[element.motion] ?? offsets.none;
      if (element.type === 'dynamic' && !element.kinetics) {
        piece.style.setProperty('--dx', x);
        piece.style.setProperty('--dy', y);
      }
      piece.classList.toggle('faded', (element.exit === 'fade' && ratio === 1) || (element.type === 'dynamic' && count === target && customized('reward') && !rewardEnabled(rewardStyle)));
      if (element.type === 'dynamic') motion.freeze(element.id, piece.classList.contains('faded'));
      if (element.type === 'reward') piece.hidden = customized('reward') || ratio < 1;
    }
    progress.textContent = count === target ? 'Упражнение завершено' : `Выдохи: ${count} из ${target}`;
    if (breath) breath.disabled = count >= target;
    paintCounter(stage.querySelector('[data-decoration=counter]'), decoration(game, 'counter'), count, target);
  }

  function advance() {
    if (count >= target) return;
    count += 1;
    update();
    if (count === target) completion = setTimeout(() => {
      reward(true);
      sound?.complete(customized('reward') && rewardEnabled(rewardStyle) ? 1000 * Number(rewardStyle.delay) : 0, tokens.at(-1));
    }, 450);
    if (sound) {
      sound.activate();
      const cohort = reactive.filter(item => item.type === 'dynamic' && pieces.has(item.id));
      const token = sound.action(cohort, count, false, false);
      tokens.push(token);
      sound.event('button', token);
      setTimeout(() => {
        sound.end(token);
      }, 450);
    } else if (game.elements.some(element => element.type === 'sound') && readLocal('settings', {}).sound !== false && window.AudioContext) {
      audio ??= new AudioContext();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      const now = audio.currentTime;
      volume.gain.setValueAtTime(0.06, now);
      volume.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      tone.frequency.value = 520;
      tone.connect(volume).connect(audio.destination);
      tone.start(now);
      tone.stop(now + 0.22);
    }
  }

  breath?.addEventListener('click', advance);
  for (const element of game.elements.filter(item => item.type === 'button')) pieces.get(element.id)?.addEventListener('click', event => { event.stopPropagation(); advance(); });
  if (customized('breath') && !breathStyle.visible) {
    stage.addEventListener('click', event => {
      if (event.target.closest('[data-hud-service]')) return;
      if (breathStyle.fallback === 'field' || reactive.some(item => item.type === 'dynamic' && item.id === event.target.closest('[data-piece]')?.dataset.piece)) advance();
    });
    if (breathStyle.fallback === 'field') {
      stage.tabIndex = 0;
      stage.setAttribute('role', 'button');
      stage.setAttribute('aria-label', 'Игровое поле: подуть');
      stage.addEventListener('keydown', event => {
        if (event.target !== stage || ![' ', 'Enter'].includes(event.key)) return;
        event.preventDefault();
        advance();
      });
    }
  }
  root.querySelector('[data-reset], [data-decoration=restart]')?.addEventListener('click', () => {
    sound?.activate();
    for (const token of tokens.splice(0)) sound?.cancel(token);
    sound?.restart();
    sound?.event('button');
    clearTimeout(completion); count = 0; reward(false); motion.reset(); update(); breath?.focus();
  });
  update();
}
