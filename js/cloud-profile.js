import { cloud, cloudEnabled } from './cloud-client.js';
import { pullCatalog, pushCatalog, restoreDraft, resumeCloudSync, syncProject } from './cloud-projects.js';
import { prepareImages } from './images.js';
import { escape, scene } from './scene.js';
import { games } from './storage.js';

const button = (action, text) => `<button class="button secondary" type="button" data-cloud-action="${action}">${text}</button>`;
const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });
const date = value => value ? dateFormat.format(new Date(value)) : '—';

export function mountCloudProfile(root) {
  let active = true;
  let recovering = false;
  let local = new Map(), remote = new Map();
  let busy = false;
  if (!cloudEnabled) {
    root.innerHTML = '<section class="card settings-card"><h2>Облачный кабинет</h2><p>Облачное подключение ожидает активации. Ваши игры и материалы доступны в этом браузере.</p></section>';
    return () => {};
  }

  function report(message) {
    if (active) root.querySelector('[data-cloud-status]').textContent = message;
  }

  async function render(message = '') {
    if (!active) return;
    if (recovering) {
      root.innerHTML = `<form class="card settings-card" data-cloud-form="password"><h2>Новый пароль</h2>
        <label>Пароль<input required type="password" name="password" minlength="8" autocomplete="new-password"></label>
        <button class="button primary">Изменить пароль</button><p role="status" data-cloud-status>${escape(message)}</p></form>`;
      return;
    }
    const session = cloud.session;
    if (!session) {
      root.innerHTML = `<form class="card settings-card" data-cloud-form="login"><h2>Войти в облачный кабинет</h2>
        <p>Используйте учётную запись БИНГО и ДОББЛЬ.</p>
        <label>Электронная почта<input type="email" name="email" required autocomplete="username"></label>
        <label>Пароль<input type="password" name="password" required autocomplete="current-password"></label>
        <div class="row"><button class="button primary">Войти</button>${button('recovery', 'Восстановить доступ')}</div>
        <p role="status" data-cloud-status>${escape(message)}</p></form>`;
      return;
    }
    root.innerHTML = `<section class="card settings-card cloud-account"><h2>Облачный кабинет</h2>
      <p>${escape(session.user.email)}</p><div class="row">${button('sign-out', 'Выйти')}${button('refresh', 'Обновить список')}</div>
      <p role="status" data-cloud-status>${escape(message || 'Загрузка списка…')}</p>
      <div data-cloud-games></div></section>`;
    let remoteDrafts = [], warning;
    try { remoteDrafts = await cloud.rows('drafts', 'select=*&order=updated_at.desc'); }
    catch (error) { warning = error.message; }
    const localGames = await games.list();
    await prepareImages(localGames).catch(() => {});
    if (!active || cloud.session?.user.id !== session.user.id) return;
    local = new Map(localGames.map(game => [game.id, game]));
    remote = new Map(remoteDrafts.map(row => [row.local_id, row]));
    root.querySelector('[data-cloud-games]').innerHTML = `
      <h3>Перенос локальных игр</h3><p>Перенесите игры по одной или все сразу. Локальные копии сохранятся.</p>
      <div class="library-cards">${localGames.map(game => `<article class="card library-game" data-cloud-id="${escape(game.id)}">
        <div class="library-cover library-auto" aria-hidden="true">${scene(game)}</div>
        <div class="game-card-body"><h3>${escape(game.title)}</h3><p>${date(game.updatedAt)}</p>
        ${button('push-one', remote.has(game.id) ? 'Синхронизировать' : 'Перенести в облако')}</div></article>`).join('') || '<p>Локальных игр пока нет.</p>'}</div>
      <div class="row">${localGames.length ? button('push-all', 'Перенести все игры') : ''}${button('push-catalog', 'Перенести материалы и папки')}${button('pull-catalog', 'Восстановить материалы и папки')}</div>
      <h3>Облачные черновики</h3>
      <div class="library-cards">${remoteDrafts.map(row => `<article class="card game-card-body" data-cloud-id="${escape(row.local_id)}">
        <h3>${escape(row.payload?.game?.title)}</h3><p>${date(row.updated_at)}</p>
        ${button('pull-one', local.has(row.local_id) ? 'Загрузить как отдельную копию' : 'Восстановить на этом устройстве')}</article>`).join('') || '<p>Черновики в облаке пока отсутствуют.</p>'}</div>`;
    report(warning || message);
  }

  const progress = (done, total) => report(`Передача файлов · ${done} из ${total}`);
  const approveConflict = row => confirm(`Облачная игра «${row.payload.game.title}» изменена ${date(row.updated_at)}. Заменить облачную версию локальной?`);

  async function run(action, success) {
    if (busy) return;
    busy = true;
    try { await action(); await render(success); }
    catch (error) {
      if (!cloud.session && !recovering) await render(error.message);
      else report(error.message || 'Ошибка синхронизации.');
    } finally { busy = false; }
  }

  function click(event) {
    const control = event.target.closest('[data-cloud-action]');
    if (!control || busy) return;
    const id = control.closest('[data-cloud-id]')?.dataset.cloudId;
    switch (control.dataset.cloudAction) {
      case 'refresh': run(async () => {}); break;
      case 'sign-out': run(() => cloud.signOut(), 'Сеанс завершён.'); break;
      case 'recovery': {
        const email = control.form.elements.email;
        if (!email.reportValidity()) return;
        const redirect = new URL('./index.html?veterok-recovery=1', location.href);
        run(() => cloud.recovery(email.value, redirect.href), 'Если адрес зарегистрирован, придёт письмо с инструкцией.');
        break;
      }
      case 'push-one': run(() => syncProject(id, { transfer: true, progress, approveConflict }), 'Игра сохранена в облаке.'); break;
      case 'push-all': run(async () => {
        let finished = 0;
        const failures = [];
        for (const [id, game] of local) {
          try {
            await syncProject(id, { transfer: true, approveConflict, progress: (done, total) =>
              report(`Игра ${finished + failures.length + 1} из ${local.size} · файлы ${done} из ${total}`) });
            finished++;
          } catch { failures.push(game.title); }
        }
        if (failures.length) throw new Error(`Перенесено игр: ${finished}. Требуют внимания: ${failures.join(', ')}.`);
      }, 'Все выбранные игры сохранены в облаке.'); break;
      case 'pull-one': run(() => restoreDraft(remote.get(id), { copy: local.has(id), progress }), 'Игра восстановлена на этом устройстве.'); break;
      case 'push-catalog': run(() => pushCatalog(progress, () => confirm('Облачный каталог содержит изменения. Заменить совпадающие записи локальными?')),
        'Материалы и папки сохранены в облаке.'); break;
      case 'pull-catalog': run(() => pullCatalog(progress), 'Облачные материалы и папки добавлены. Совпадающие локальные записи сохранены.'); break;
    }
  }

  function submit(event) {
    if (!event.target.dataset.cloudForm) return;
    event.preventDefault();
    const data = new FormData(event.target);
    if (recovering) run(async () => { await cloud.setPassword(data.get('password')); recovering = false; }, 'Пароль изменён.');
    else run(async () => {
      await cloud.signIn(data.get('email'), data.get('password'));
      resumeCloudSync().catch(() => {});
    }, 'Вход выполнен. Выберите локальные проекты для переноса.');
  }

  root.addEventListener('click', click);
  root.addEventListener('submit', submit);
  const url = new URL(location.href);
  if (url.searchParams.has('veterok-recovery') && url.searchParams.has('code')) {
    const code = url.searchParams.get('code');
    url.searchParams.delete('code');
    url.searchParams.delete('veterok-recovery');
    url.hash = 'profile';
    history.replaceState(null, '', url);
    root.innerHTML = '<p role="status" data-cloud-status>Проверка ссылки восстановления…</p>';
    run(async () => { await cloud.exchangeRecovery(code); recovering = true; });
  } else render().catch(error => report(error.message));
  return () => {
    active = false;
    root.removeEventListener('click', click);
    root.removeEventListener('submit', submit);
  };
}
