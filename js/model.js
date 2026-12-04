import { defaultAudio, defaultCue } from './audio.js';
import { defaultBreath } from './breath.js';

export const formats = {
  '16:9': [16, 9],
  '4:3': [4, 3],
  '1:1': [1, 1]
};

export const categories = {
  background: { label: 'Фон', icon: 'image' },
  dynamic: { label: 'Динамические объекты', icon: 'move', sample: 'Воздушный змей' },
  static: { label: 'Статические объекты', icon: 'layers', sample: 'Облако' },
  text: { label: 'Надписи', icon: 'text', sample: 'Глубокий вдох' },
  button: { label: 'Кнопки', icon: 'button', sample: 'Дальше' },
  sound: { label: 'Звуки', icon: 'sound', sample: 'Сигнал' },
  reward: { label: 'Поощрение', icon: 'star', sample: 'Отличная работа!' }
};

export const backgrounds = { meadow: 'Мятный луг', sky: 'Ясное небо', plain: 'Светлый фон' };

export function createElement(type) {
  return {
    id: crypto.randomUUID(), type, text: categories[type].sample,
    x: 50, y: 42, ...(type === 'text' ? { textStyle: {} } : {}), size: 22, rotation: 0, opacity: 100,
    motion: type === 'dynamic' ? 'rise' : 'none', breaths: 3, exit: 'none'
  };
}

export function createGame() {
  return {
    schemaVersion: 1, id: crypto.randomUUID(), createdAt: new Date().toISOString(), title: 'Новая игра', format: '16:9',
    background: 'meadow', elements: [], breath: structuredClone(defaultBreath), audio: structuredClone({ ...defaultAudio, events: { breath: { ...defaultCue, ref: 'builtin:breath-short' } } }), updatedAt: null
  };
}

export function demoGame() {
  const element = { ...createElement('dynamic'), id: 'demo-kite', x: 62, y: 38, exit: 'fade' };
  const { breath, audio, ...base } = createGame();
  return {
    ...base, id: 'demo', title: 'Воздушный змей', elements: [element]
  };
}
