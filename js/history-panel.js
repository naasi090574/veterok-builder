import { escape } from './scene.js';

const date = new Intl.DateTimeFormat('ru', { dateStyle: 'short', timeStyle: 'short' });

export function historyPanel(history, backups) {
  const versions = [{ label: 'Начало сохранённой истории' }, ...history.entries];
  return `<section class="history-panel card" aria-label="История изменений">
    <div class="row"><h2>История изменений</h2><button class="button secondary" data-action="history">Закрыть</button></div>
    <p>Действий: ${history.entries.length}. Выберите состояние, чтобы вернуться к нему.</p>
    <ol class="history-list" reversed>${[...versions].reverse().map(({ label, at }, index) => {
      const cursor = versions.length - index - 1;
      const active = cursor === history.cursor;
      return `<li><button class="button secondary" data-history-index="${cursor}" ${active ? 'aria-current="true" disabled' : ''}>
        <span>${escape(label)}</span>${active ? '<strong>Текущее состояние</strong>' : ''}
        ${at ? `<time datetime="${new Date(at).toISOString()}">${date.format(at)}</time>` : ''}
      </button></li>`;
    }).join('')}</ol>
    <h3>Резервные копии</h3>
    ${backups.length ? `<ul class="history-list">${backups.map(copy => `<li>
      <button class="button secondary" data-history-backup="${escape(copy.id)}">
        <span>Восстановить: ${escape(copy.label)}</span><time datetime="${new Date(copy.at).toISOString()}">${date.format(copy.at)}</time>
      </button></li>`).join('')}</ul>` : '<p>Здесь появятся копии, созданные перед очисткой, сбросом и другими действиями с риском потери работы.</p>'}
  </section>`;
}
