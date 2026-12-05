import { audioBlob } from './audio-store.js';
import { audioSettings } from './audio.js';
import { playerImagePlan, playerImageSizes } from './player-assets.js';
import { projectMaterials } from './material-store.js';
import { escape } from './scene.js';

const builtinSizes = { applause: 18296, balloon: 2816, bell: 4544, 'breath-long': 12932, 'breath-short': 4616,
  bubble: 2456, fanfare: 6740, magic: 7064, victory: 8540, 'wind-light': 7532, 'wind-strong': 11204 };
const titles = { background: 'Фон', dynamic: 'Динамические объекты', static: 'Статические объекты',
  buttons: 'Кнопки и счётчик', reward: 'Поощрение', sound: 'Звуки', fonts: 'Шрифты', other: 'Изображения для эффектов' };
const sizes = new Map();

function audioUses(game) {
  if (!game.audio) return [];
  const config = audioSettings(game);
  const cues = [...Object.entries(config.events).filter(([key]) => key !== 'music' || config.music.enabled).map(([, cue]) => cue),
    ...Object.values(config.breaths), ...game.elements.filter(item => !item.hidden && item.breathEnabled !== false).map(item => item.audioCue)];
  const entries = new Map();
  for (const cue of cues) {
    if (!cue?.ref) continue;
    const [kind, id] = cue.ref.split(':');
    if (kind === 'builtin' && Object.hasOwn(builtinSizes, id)) {
      entries.set(cue.ref, { key: cue.ref, name: id + '.mp3', category: 'sound', bytes: builtinSizes[id] });
    } else if (kind === 'custom') {
      const sound = config.library.find(item => item.id === id);
      if (sound) entries.set(sound.asset, { key: sound.asset, name: sound.name, category: 'sound', audio: true });
    }
  }
  return [...entries.values()];
}

export async function estimateWeight(game) {
  const { start, later } = playerImagePlan(game);
  const materials = new Map(projectMaterials(game).map(item => [item.asset, item]));
  const files = [...start, ...later].map(key => {
    const item = materials.get(key);
    return { key, name: item?.name || 'Изображение', category: item?.category ?? 'other', start: start.includes(key) };
  }).concat(audioUses(game));
  await Promise.all(files.map(async file => {
    if (file.bytes !== undefined) return;
    if (!sizes.has(file.key)) {
      const lookup = file.audio ? audioBlob(file.key).then(blob => blob?.size ?? 0) : playerImageSizes([file.key]).then(result => result[0][1]);
      sizes.set(file.key, lookup.catch(() => { sizes.delete(file.key); return 0; }));
    }
    file.bytes = await sizes.get(file.key);
  }));
  return files.sort((a, b) => b.bytes - a.bytes);
}

export const fileSize = value => value >= 1024 * 1024 ?
  `${(value / 1024 / 1024).toLocaleString('ru', { maximumFractionDigits: 2 })} МБ` :
  `${Math.ceil(value / 1024)} КБ`;

export function paintWeight(panel, files) {
  const total = files.reduce((sum, item) => sum + item.bytes, 0);
  const start = files.filter(item => item.start).reduce((sum, item) => sum + item.bytes, 0);
  panel.querySelector('[data-weight-total]').textContent = ` · ${fileSize(total)}`;
  const category = key => files.filter(item => item.category === key).reduce((sum, item) => sum + item.bytes, 0);
  panel.querySelector('[data-weight-details]').innerHTML = `
    <p>Изображения и шрифты при запуске — <strong>${fileSize(start)}</strong>. Все игровые ресурсы — <strong>${fileSize(total)}</strong>.</p>
    <dl class="library-facts">${Object.entries(titles).map(([key, title]) =>
      `<div><dt>${title}</dt><dd>${fileSize(category(key))}</dd></div>`).join('')}</dl>
    ${total >= 8 * 1024 * 1024 ? '<p>Игра может загружаться дольше на медленном соединении. Попробуйте уменьшить крупные изображения или сократить длинные звуки.</p>' : ''}
    ${files.length ? `<details><summary>Самые крупные файлы</summary><ol>${files.slice(0, 15).map(item =>
      `<li>${escape(item.name)} · ${fileSize(item.bytes)}</li>`).join('')}</ol></details>` : ''}`;
}
