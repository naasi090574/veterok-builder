import { escape } from './scene.js';

export function publicationLinks(id, base = import.meta.url) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Публикация не подтверждена.');
  const url = new URL('../game.html', base);
  url.searchParams.set('play', id);
  const link = url.href;
  url.searchParams.set('embed', '1');
  return { link, iframe: `<iframe src="${escape(url.href)}" width="960" height="540" allow="autoplay" title="Ветерок"></iframe>` };
}

export function openPublicationLinks(id, title = 'Игра опубликована') {
  const { link, iframe } = publicationLinks(id);
  const modal = document.createElement('dialog');
  modal.className = 'card library-dialog';
  modal.setAttribute('aria-label', title);
  modal.innerHTML = `<form method="dialog"><h2>${escape(title)}</h2>
    <label>Публичная ссылка<input readonly value="${escape(link)}"></label>
    <label>Код для Genially<textarea readonly>${escape(iframe)}</textarea></label>
    <div class="row"><button type="button" class="button secondary" data-copy="input">Копировать ссылку</button>
    <button type="button" class="button secondary" data-copy="textarea">Копировать код</button></div>
    <a class="button secondary" href="${escape(link)}" target="_blank" rel="noopener">Открыть опубликованную игру</a>
    <p role="status"></p><button class="button primary">Готово</button></form>`;
  modal.addEventListener('click', async event => {
    const selector = event.target.dataset.copy;
    if (!selector) return;
    const field = modal.querySelector(selector);
    try {
      await navigator.clipboard.writeText(field.value);
      modal.querySelector('[role=status]').textContent = 'Скопировано.';
    } catch {
      field.focus();
      field.select();
      modal.querySelector('[role=status]').textContent = 'Скопируйте выделенный текст.';
    }
  });
  document.body.append(modal);
  modal.addEventListener('close', () => modal.remove(), { once: true });
  modal.showModal();
  return modal;
}
