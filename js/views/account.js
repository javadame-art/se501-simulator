// Раздел «Аккаунт» в настройках: кто вошёл, сохранён ли прогресс, пароль и выход.
import { SHORTEST, changePassword, leaveAccount, onSync, sync, syncState } from '../core/account.js';
import { service } from '../core/config.js';
import { button, dialog, fill, h, toast } from '../core/dom.js';
import { remindOff } from '../core/reminders.js';
import { isAdmin, session } from '../core/session.js';
import { WHY, reason } from './login.js';
import { group } from './setting.js';

const STATE = { saved: 'Прогресс сохранён в аккаунте.', busy: 'Сохраняю прогресс…', late: 'Прогресс сохранён на устройстве. В аккаунт уйдёт, когда появится связь.' };

/** Возвращает раздел и функцию, которая перестаёт следить за сохранением. */
export function accountSection() {
  if (!service) return [null, () => {}];
  const { account } = session;
  if (!account?.token) {
    return [group('user', 'Аккаунт', h('p', 'Ты занимаешься без аккаунта, прогресс хранится только на этом устройстве.'), button('Войти', { kind: 'primary small', onclick: () => location.reload() })), () => {}];
  }
  const state = h('small', { role: 'status' }, STATE[syncState]);
  const off = onSync((x) => fill(state, STATE[x]));
  return [group('user', 'Аккаунт',
    h('div.who', h('span', h('b', account.login), isAdmin() ? h('span.tag', 'админ') : null), state),
    h('div.row.start',
      button('Сменить пароль', { icon: 'key', kind: 'glass small', onclick: askPassword }),
      button('Выйти', { kind: 'quiet small', onclick: askLeave }))), off];
}

function askPassword() {
  const input = (label, complete) => {
    const el = h('input.field', { type: 'password', autocomplete: complete });
    return [el, h('label', label, el)];
  };
  const [old, a] = input('Пароль сейчас', 'current-password');
  const [next, b] = input('Новый пароль', 'new-password');
  const [again, c] = input('Новый пароль ещё раз', 'new-password');
  const note = h('p', { role: 'status' });
  const fail = (text) => {
    note.className = 'bad-text';
    fill(note, text);
    return false;
  };
  const close = dialog({ title: 'Сменить пароль', body: h('form.fields', { onsubmit: (e) => e.preventDefault() }, h('input', { type: 'hidden', autocomplete: 'username', value: session.account.login }), a, b, c, note), actions: [{ label: 'Отмена' }, { label: 'Сохранить', kind: 'primary', onclick: () => {
    if (next.value.length < SHORTEST) return fail(WHY.password);
    if (next.value !== again.value) return fail(WHY.repeat);
    changePassword(old.value, next.value).then(() => {
      close();
      toast('Пароль изменён. На других устройствах войди заново.', 'ok');
    }, (e) => fail(e.message === 'wrong' ? 'Пароль сейчас не подходит.' : reason(e)));
    return false;
  } }] });
}

function askLeave() {
  const note = h('p', { role: 'status' });
  const close = dialog({ title: 'Выйти из аккаунта?', body: [h('p', 'Прогресс останется в аккаунте. Чтобы продолжить, войди на любом устройстве.'), note], actions: [{ label: 'Остаться' }, { label: 'Выйти', kind: 'danger', onclick: () => {
    fill(note, 'Сохраняю прогресс…');
    leaveAccount().then(async () => {
      await remindOff().catch(() => {});
      close();
      location.hash = '';
      location.reload();
    }, () => {
      note.className = 'bad-text';
      fill(note, 'Нет связи, последний прогресс ещё не в аккаунте. Выйди, когда появится интернет.');
      sync().catch(() => {});
    });
    return false;
  } }] });
}
