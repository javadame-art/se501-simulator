// Кто вошёл на этом устройстве. Запись остаётся, пока человек сам не нажмёт «Выйти».
import { service } from './config.js';

const KEY = 'se501.account.v1';
let account = null;
try {
  account = JSON.parse(localStorage.getItem(KEY) ?? 'null');
} catch {
  /* запись повреждена или памяти нет: нужно войти заново */
}

export const session = {
  /** { login, role, unlock, token, rev, dirty } или null. Без token нужно войти ещё раз, но прогресс на устройстве остаётся. */
  get account() {
    return service ? account : null;
  },
  save(next) {
    account = next;
    try {
      if (next) localStorage.setItem(KEY, JSON.stringify(next));
      else localStorage.removeItem(KEY);
    } catch {
      /* без памяти вход действует до закрытия вкладки */
    }
  },
  update(part) {
    if (account) this.save({ ...account, ...part });
  },
};
export const isAdmin = () => session.account?.role === 'admin';
/** Режим админа: пока аккаунтов нет, его включает каждый, как раньше. С аккаунтами только тот, кому разрешили в Админке. */
export const mayBeAdmin = () => !service || isAdmin() || Boolean(session.account?.unlock);
