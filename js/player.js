import { gameAudio } from './game-audio.js';
import { startBreathGame } from './breath-player.js';
import { animateMotion } from './motion.js';
import { prepareImages } from './images.js';
import { demoGame } from './model.js';
import { games, getPreview, readLocal } from './storage.js';
import { escape, scene } from './scene.js';
import { icon } from './icons.js';

const root = document.querySelector('#player');
const params = new URLSearchParams(location.search);
const preview = params.has('preview');
const id = params.get('id');
const game = preview ? getPreview() : id ? await games.get(id) : demoGame();
const back = preview
  ? `./index.html?resume=1#editor/${escape(encodeURIComponent(game?.id ?? 'new'))}`
  : './index.html#home';

if (!game) {
  root.innerHTML = '<div class="content"><h1>Игра недоступна</h1><a class="button secondary" href="./index.html#games">Мои игры</a></div>';
} else {
  await prepareImages([game]).catch(() => {});
  if (game.breath) startBreathGame(root, game, { back, preview, embedded: window.top !== window || params.has('embed') });
  else start();
}

function start() {
  let count = 0;
  let audio;
  const reactive = game.elements.filter(element => ['dynamic', 'reward'].includes(element.type) || element.motion !== 'none' || element.exit !== 'none');
  const target = Math.max(1, ...reactive.map(element => element.breaths));
  document.title = `${game.title} · Ветерок`;
  root.innerHTML = `<div class="player-head"><a class="button secondary" href="${back}" data-back>${icon('back', 18)} ${preview ? 'В редактор' : 'На главную'}</a><span>${preview ? 'Предпросмотр' : 'Игровой режим'}</span></div>
    <h1>${escape(game.title)}</h1><div class="player-scene">${scene(game, { interactive: true })}</div>
    <div class="player-controls">
      <p>Зафиксируйте выдох кнопкой после упражнения.</p>
      <div class="row"><button class="button primary" data-breath>${icon('wind', 19)} Отметить выдох</button><button class="button secondary" data-reset>Начать заново</button></div>
      <p data-audio-status aria-live="polite"></p><p role="status" data-progress>Выдохи: 0 из ${target}</p>
    </div>`;
  const breath = root.querySelector('[data-breath]');
  const progress = root.querySelector('[data-progress]');
  const pieces = new Map([...root.querySelectorAll('[data-piece]')].map(piece => [piece.dataset.piece, piece]));

  const stage = root.querySelector('.scene');
  const motion = animateMotion(stage, game.elements, pieces, game.motionDefaults);
  const sound = game.audio ? gameAudio(game, stage, root.querySelector('[data-audio-status]')) : null;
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
      piece.classList.toggle('faded', element.exit === 'fade' && ratio === 1);
      if (element.type === 'reward') piece.hidden = ratio < 1;
    }
    progress.textContent = count === target ? 'Упражнение завершено' : `Выдохи: ${count} из ${target}`;
    breath.disabled = count >= target;
  }

  function advance() {
    if (count >= target) return;
    count += 1;
    update();
    if (sound) {
      sound.activate();
      const cohort = reactive.filter(item => item.type === 'dynamic' && pieces.has(item.id));
      const token = sound.action(cohort, count, false, false);
      tokens.push(token);
      sound.event('button', token);
      setTimeout(() => {
        sound.end(token);
        if (count === target && tokens.at(-1) === token) sound.complete();
      }, 450);
    } else if (game.elements.some(element => element.type === 'sound') && readLocal('settings', {}).sound !== false && window.AudioContext) {
      audio ??= new AudioContext();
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

  breath.addEventListener('click', advance);
  for (const element of game.elements.filter(item => item.type === 'button')) pieces.get(element.id)?.addEventListener('click', advance);
  root.querySelector('[data-reset]').addEventListener('click', () => {
    sound?.activate();
    for (const token of tokens.splice(0)) sound?.cancel(token);
    sound?.restart();
    sound?.event('button');
    count = 0; motion.reset(); update(); breath.focus();
  });
  update();
}
