import { mountCloudProfile } from './cloud-profile.js';
import { cloudEnabled } from './cloud-client.js';
import { resumeCloudSync } from './cloud-projects.js';
import { mountMaterials } from './material-library.js';
import { icon } from './icons.js';
import { formats } from './model.js';
import { games, readLocal, writeLocal } from './storage.js';
import { escape } from './scene.js';
import { mountEditor } from './editor.js';
import { mountLibrary } from './game-library.js';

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
  if (cloudEnabled && new URLSearchParams(location.search).has('veterok-recovery')) return 'profile';
  const key = location.hash.slice(1).split('/')[0];
  return sections.some(item => item[0] === key) ? key : 'home';
}

function shell(content) {
  const label = sections.find(([key]) => key === route())[1];
  return `<div class="layout">
    <aside class="sidebar" id="site-nav">
      <a class="brand" href="#home"><span class="brand-icon">${icon('wind', 24)}</span><strong>Ветерок<small>Рабочее пространство</small></strong></a>
      <a class="button secondary studio-return" data-studio-return href="https://naasi090574.github.io/logoped-studio/">← Все конструкторы</a>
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
  </form><div data-cloud-profile></div>`;
}

async function render() {
  const id = ++renderId;
  const previous = dispose;
  if (previous?.flush) {
    const saved = await previous.flush();
    if (id !== renderId) return;
    if (!saved) {
      history.replaceState(null, '', previous.projectHash());
      createOnOpen = false;
      return;
    }
  }
  previous?.();
  dispose = undefined;
  const page = route();
  const views = { home, games: () => '', materials: () => '', settings, profile, editor: () => '' };
  root.innerHTML = shell(views[page]());
  const main = root.querySelector('main');
  if (page === 'editor') dispose = mountEditor(main, location.hash.slice(1).split('/')[1], { createNew: createOnOpen });
  if (page === 'games') dispose = mountLibrary(main);
  if (page === 'materials') dispose = mountMaterials(main);
  if (page === 'profile') dispose = mountCloudProfile(main.querySelector('[data-cloud-profile]'));
  createOnOpen = false;
  const studioLink = root.querySelector('[data-studio-return]');
  studioLink.addEventListener('click', async event => {
    const editor = dispose;
    if (!editor?.flush || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (studioLink.dataset.opening) return;
    studioLink.dataset.opening = 'true';
    const wasInert = main.inert;
    main.inert = true;
    try {
      if (await editor.flush()) {
        if (studioLink.isConnected && dispose === editor) location.assign(studioLink.href);
        return;
      }
    } catch { /* Warn and keep the editor open if saving rejects. */ }
    finally {
      main.inert = wasInert;
      delete studioLink.dataset.opening;
    }
    if (studioLink.isConnected) alert('Не удалось завершить сохранение черновика. Вы остались в редакторе. Дождитесь сохранения или нажмите «Сохранить» и повторите переход.');
  });
  for (const link of root.querySelectorAll('[data-create-game], [data-open-draft]')) {
    link.addEventListener('click', async event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (link.dataset.opening) return;
      link.dataset.opening = 'true';
      try {
        if (dispose?.flush && !await dispose.flush()) return;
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

if (cloudEnabled) {
  const resume = () => resumeCloudSync().catch(() => {});
  window.addEventListener('online', resume);
  resume();
}
