export function createAutosave(write, notify) {
  let revision = 0;
  let latest = Promise.resolve(true);
  let volatile = false;
  let state = 'Все изменения сохранены';

  function update(message) {
    state = message;
    notify(message);
  }

  return {
    get state() { return state; },
    get volatile() { return volatile; },
    save(snapshot) {
      const sequence = ++revision;
      const { journaled, saved } = write(snapshot);
      volatile = !journaled;
      update('Сохранение...');
      latest = saved.then(() => {
        if (sequence === revision) {
          volatile = false;
          update('Все изменения сохранены');
        }
        return true;
      }, () => {
        if (sequence === revision) update('Не удалось сохранить изменения. Повторите сохранение.');
        return false;
      });
      return latest;
    },
    flush() { return latest; }
  };
}
