import { prepareImages } from './images.js';
import { icon } from './icons.js';
import { demoGame, formats } from './model.js';
import { games, readLocal, writeLocal } from './storage.js';
import { escape, scene } from './scene.js';
import { mountEditor } from './editor.js';

const root = document.querySelector('#app');
const sections = [
  ['home', 'Главная', 'home'], ['editor', 'Редактор игр', 'edit'],
  ['games', 'Мои игры', 'games'], ['materials', 'Мои материалы', 'folder'],
  ['settings', 'Общие настройки', 'settings'], ['profile', 'Личный кабинет', 'user']
];
let dispose;
let renderId = 0;
let createOnOpen = false;

function nav(key) {
  const [, label, symbol] = sections.find(item => item[0] === key);
  return `<a href="#${key}" ${key === route() ? 'aria-current="page"' : ''}>${icon(symbol)}${label}</a>`;
}

function route() {
  const key = location.hash.slice(1).split('/')[0];
  return sections.some(item => item[0] === key) ? key : 'home';
}

function shell(content) {
  const label = sections.find(([key]) => key === route())[1];
  return `<div class="layout">
    <aside class="sidebar" id="site-nav">
      <a class="brand" href="#home"><span class="brand-icon">${icon('wind', 24)}</span><strong>Ветерок<small>Рабочее пространство</small></strong></a>
      <nav aria-label="Разделы сайта">
        <p>ПРОСТРАНСТВО</p>${['home', 'editor', 'games', 'materials'].map(nav).join('')}
        <p>УПРАВЛЕНИЕ</p>${['settings', 'profile'].map(nav).join('')}
      </nav>
      <a class="side-demo" href="./game.html"><span class="side-demo-icon">${icon('play', 16)}</span><span>Игровой режим</span>${icon('arrow', 16)}</a>
    </aside>
    <div class="workspace"><header class="topbar"><button class="icon-button mobile-menu" type="button" aria-label="Меню" aria-controls="site-nav" aria-expanded="false">${icon('menu')}</button><span>${label}</span><a class="avatar" href="#profile" aria-label="Личный кабинет">${icon('user', 19)}</a></header>
    <main id="main" class="${route() === 'editor' ? 'editor-main' : 'content'}">${content}</main></div>
  </div>`;
}

const shortcuts = [
  ['editor', 'Создать игру', 'Соберите дыхательное упражнение на игровом поле.', 'plus', 'mint'],
  ['games', 'Мои игры', 'Откройте сохранённые игры и черновики.', 'games', 'blue'],
  ['materials', 'Мои материалы', 'Просмотрите изображения и другие элементы для игр.', 'folder', 'sand']
];

function home() {
  return `<section class="hero">
    <div class="hero-copy"><h1>Ветерок</h1><p>Конструктор дыхательной гимнастики</p>
    <div class="hero-actions"><a class="button primary-light" href="#editor" data-create-game>${icon('plus', 18)} Создать игру</a><a class="button hero-secondary" href="./game.html">${icon('play', 16)} Играть в демо</a></div></div>
  </section>
  <section class="quick"><h2>Быстрый доступ</h2><div class="cards">${shortcuts.map(([href, title, copy, symbol, color]) => `
    <a class="card shortcut" href="#${href}" ${href === 'editor' ? 'data-create-game' : ''}><div class="shortcut-top"><span class="tile-icon ${color}">${icon(symbol, 24)}</span><span class="card-arrow">${icon('arrow', 18)}</span></div>
    <h3>${title}</h3><p>${copy}</p></a>`).join('')}</div></section>
  <section class="demo-strip card"><span class="tile-icon mint">${icon('wind', 23)}</span><div><h3>Воздушный змей</h3><p>Демонстрационное упражнение</p></div><a class="button secondary" href="#editor/demo" data-open-draft="demo">Открыть в редакторе ${icon('arrow', 16)}</a></section>`;
}

function gameList(list) {
  const items = [...list, ...(!list.some(game => game.id === 'demo') ? [demoGame()] : [])];
  return `<div class="page-heading"><div><h1>Мои игры</h1><p>Черновики и демонстрационное упражнение</p></div><a class="button primary" href="#editor" data-create-game>${icon('plus', 18)} Создать игру</a></div>
    <div class="cards">${items.map(game => `<article class="card game-card">
      ${scene(game)}<div class="game-card-body"><h2>${escape(game.title)}</h2>
      <p>${game.updatedAt ? 'Сохранено в этом браузере' : 'Демонстрационная игра'}</p>
      <div class="row"><a class="button secondary" href="#editor/${encodeURIComponent(game.id)}" data-open-draft="${escape(game.id)}">Редактировать</a><a class="button secondary" href="./game.html${game.updatedAt ? `?id=${encodeURIComponent(game.id)}` : ''}">Играть</a></div></div></article>`).join('')}</div>`;
}

function materials() {
  return `<div class="page-heading"><div><h1>Мои материалы</h1><p>Встроенные материалы доступны в редакторе игр.</p></div></div>
  <div class="cards">${[['Фоны', 'Мятный луг, ясное небо и светлый фон', 'image', 'mint'], ['Объекты', 'Воздушный змей и облако', 'layers', 'blue'], ['Звуки', 'Короткий звуковой сигнал', 'sound', 'sand']].map(([label, copy, symbol, color]) => `
    <article class="card shortcut"><span class="tile-icon ${color}">${icon(symbol, 24)}</span><h2>${label}</h2><p>${copy}</p></article>`).join('')}</div>`;
}

function settings() {
  const { format = '16:9', sound = true } = readLocal('settings', {});
  return `<div class="page-heading"><div><h1>Общие настройки</h1><p>Параметры новых игр и игрового режима</p></div></div>
  <form class="card settings-card" data-local="settings">
    <label>Формат новых игр<select name="format">${Object.keys(formats).map(value => `<option ${format === value ? 'selected' : ''}>${value}</option>`).join('')}</select></label>
    <label class="checkbox"><input type="checkbox" name="sound" ${sound ? 'checked' : ''}> Воспроизводить звуковые сигналы</label>
    <button class="button primary">Сохранить</button><p class="form-status" role="status"></p>
  </form>`;
}

function profile() {
  const { name = '' } = readLocal('profile', {});
  return `<div class="page-heading"><div><h1>Личный кабинет</h1><p>Профиль хранится в этом браузере.</p></div></div>
  <form class="card settings-card" data-local="profile">
    <label>Ваше имя<input name="name" maxlength="80" autocomplete="name" value="${escape(name)}" placeholder="Имя специалиста"></label>
    <button class="button primary">Сохранить</button><p class="form-status" role="status"></p>
  </form>`;
}

async function render() {
  const id = ++renderId;
  dispose?.();
  dispose = undefined;
  const page = route();
  const list = page === 'games' ? await games.list() : [];
  await prepareImages(list).catch(() => {});
  if (id !== renderId) return;
  const views = { home, games: () => gameList(list), materials, settings, profile, editor: () => '' };
  root.innerHTML = shell(views[page]());
  const main = root.querySelector('main');
  if (page === 'editor') dispose = mountEditor(main, location.hash.slice(1).split('/')[1], { createNew: createOnOpen });
  createOnOpen = false;
  for (const link of root.querySelectorAll('[data-create-game], [data-open-draft]')) {
    link.addEventListener('click', async event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (link.dataset.opening) return;
      link.dataset.opening = 'true';
      try {
        const last = await games.last();
        if (!link.isConnected) return;
        const create = link.hasAttribute('data-create-game');
        if (last && last !== link.dataset.openDraft) {
          const message = create ? 'Создать новую игру? Текущий черновик останется в разделе «Мои игры».'
            : 'Открыть другой проект? Будет сохранена резервная копия последнего черновика.';
          if (!confirm(message)) return;
          const previous = await games.get(last);
          if (previous) await games.backup(previous, create ? 'Перед созданием новой игры' : 'Перед открытием другого проекта');
        }
        if (!link.isConnected) return;
        createOnOpen = create;
        location.hash = link.hash;
      } catch {
        if (link.isConnected) alert('Не удалось создать резервную копию. Проект не переключён.');
      } finally {
        delete link.dataset.opening;
      }
    });
  }

  root.querySelector('.mobile-menu').addEventListener('click', event => {
    const open = root.querySelector('.layout').classList.toggle('nav-open');
    event.currentTarget.setAttribute('aria-expanded', open);
  });
  const form = root.querySelector('[data-local]');
  form?.addEventListener('submit', event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (form.dataset.local === 'settings') data.sound = form.elements.sound.checked;
    const status = form.querySelector('[role=status]');
    try {
      writeLocal(form.dataset.local, data);
      status.textContent = 'Сохранено';
    } catch {
      status.textContent = 'Не удалось сохранить данные в браузере.';
    }
  });
  document.title = `${sections.find(([key]) => key === page)[1]} · Ветерок`;
}

window.addEventListener('hashchange', render);
render();
