// Вход в терминале на экране ноутбука из заставки. Показывается один раз: вошедший человек видит только саму заставку.
import { Denied, LOGIN, SHORTEST, enter, hello } from '../core/account.js';
import { fill, h } from '../core/dom.js';
import { lang } from '../core/i18n.js';
import { session } from '../core/session.js';
import { flush, store } from '../core/store.js';

export const WHY = {
  wrong: 'Логин или пароль не подходит. Проверь раскладку и большие буквы.',
  taken: 'Этот логин уже занят. Придумай другой.',
  closed: 'Регистрация закрыта. Попроси аккаунт у администратора курса.',
  wait: 'Слишком много попыток. Подожди десять минут.',
  blocked: 'Этот аккаунт закрыт. Обратись к администратору курса.',
  login: 'Логин: от 2 до 20 знаков, латинские буквы и цифры, без пробелов.',
  password: `Пароль: не меньше ${SHORTEST} знаков.`,
  repeat: 'Пароли не совпали. Введи их ещё раз.',
  offline: 'Нет связи. Проверь интернет и попробуй ещё раз.',
  broken: 'Служба не отвечает. Попробуй через минуту.',
};
export const reason = (e) => WHY[e instanceof Denied ? e.message : 'broken'] ?? WHY.broken;

const SAY = {
  login: 'Войди, и твой прогресс откроется на этом устройстве.',
  join: 'Придумай логин и пароль и запомни их. Логин и прогресс видит администратор курса.',
  empty: 'Вход ещё настраивается. Пока можно заниматься без него.',
};

/** Надпись плавно поднимается и уменьшается, экран подрастает под строки входа. */
function rise(root) {
  const screen = root.querySelector('.screen');
  const canvas = root.querySelector('canvas');
  const [a, tall] = [canvas.getBoundingClientRect(), screen.offsetHeight];
  const top = screen.getBoundingClientRect().top;
  root.style.setProperty('--was', `${tall}px`);
  root.classList.add('ask');
  return () => {
    dispatchEvent(new Event('resize')); // заставка перерисует буквы под новый размер
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const b = canvas.getBoundingClientRect();
    const now = screen.getBoundingClientRect();
    const options = { duration: 620, easing: 'cubic-bezier(.2,.8,.2,1)' };
    canvas.style.transformOrigin = '0 0';
    canvas.animate([{ transform: `translate(${a.left - b.left}px,${a.top - top - (b.top - now.top)}px) scale(${a.width / b.width})` }, { transform: 'none' }], options);
    screen.animate([{ height: `${tall}px` }, { height: `${now.height}px` }], options);
  };
}

/** Экранная клавиатура закрывает низ страницы: ноутбук остаётся в видимой части. */
function followKeyboard(root) {
  const view = window.visualViewport;
  if (!view) return () => {};
  const fit = () => {
    root.style.setProperty('--see', `${Math.round(view.height)}px`);
    root.style.transform = view.offsetTop ? `translateY(${view.offsetTop}px)` : '';
  };
  fit();
  view.addEventListener('resize', fit);
  view.addEventListener('scroll', fit);
  return () => {
    view.removeEventListener('resize', fit);
    view.removeEventListener('scroll', fit);
  };
}

/** Ждёт, пока человек войдёт, создаст аккаунт или, если связи нет, продолжит без входа. */
export async function askLogin() {
  const [root, info] = await Promise.all([window.bootHold(), hello().catch(() => null)]);
  const old = session.account; // пароль сменили на другом устройстве: логин уже известен
  let mode = 'login';
  let asked = 1; // сколько строк уже видно

  return new Promise((done) => {
    const field = (name, type, complete, key) => h('input', { name, type, placeholder: ' ', autocomplete: complete, autocapitalize: 'none', autocorrect: 'off', spellcheck: false, enterkeyhint: key, maxLength: type === 'text' ? 20 : 100 });
    const login = field('username', 'text', 'username', 'next');
    const password = field('password', 'password', 'current-password', 'go');
    const repeat = field('repeat', 'password', 'new-password', 'go');
    const row = (label, input, i) => h('label.line', { style: `--i:${i}` }, h('span', label), input);
    const rows = [row('login:', login, 1), row('password:', password, 2), row('password:', repeat, 3)];
    rows[2].firstChild.append(h('small', ' ×2'));
    const say = h('p', { role: 'status' });
    const go = h('button.go', { type: 'submit' });
    const swap = h('button', { type: 'button', onclick: () => {
      mode = mode === 'login' ? 'join' : 'login';
      asked = login.value ? 2 : 1;
      draw();
      tell(SAY[mode]);
      focus();
    } });
    const skip = h('button', { type: 'button', hidden: true, onclick: () => finish() }, 'Продолжить без входа');
    const form = h('form.tty', { novalidate: true }, say, rows, h('div.tty-keys', { style: '--i:4' }, go, swap, skip));
    const tell = (text, bad = false) => {
      say.className = bad ? 'no' : '';
      fill(say, text);
    };
    const inputs = () => (mode === 'join' ? [login, password, repeat] : [login, password]);
    const last = () => asked >= inputs().length;
    const draw = () => {
      rows.forEach((r, i) => { r.hidden = i >= Math.min(asked, inputs().length); });
      fill(go, last() ? (mode === 'join' ? 'Создать аккаунт' : 'Войти') : 'Дальше');
      fill(swap, mode === 'join' ? 'У меня есть аккаунт' : 'Создать аккаунт');
      swap.hidden = mode === 'login' && (info?.open === false || info?.empty === true);
      password.autocomplete = mode === 'join' ? 'new-password' : 'current-password';
      login.enterKeyHint = last() && mode === 'login' ? 'go' : 'next';
    };
    const focus = () => inputs()[asked - 1].focus();
    /** Что не так с введённым. */
    const problem = () => {
      if (!LOGIN.test(login.value.trim())) return ['login', 1];
      if (asked > 1 && password.value.length < (mode === 'join' ? SHORTEST : 1)) return ['password', 2];
      if (mode === 'join' && asked > 2 && repeat.value !== password.value) return ['repeat', 3];
      return null;
    };
    const fail = (text, at) => {
      tell(text, true);
      inputs()[at - 1]?.select();
      inputs()[at - 1]?.focus();
    };
    const leaveKeyboard = followKeyboard(root);
    const finish = () => {
      leaveKeyboard();
      document.activeElement?.blur();
      done();
    };

    form.addEventListener('input', () => {
      // Телефон сам подставил сохранённый пароль: показываем и его строку.
      if (password.value && asked < 2) {
        asked = 2;
        draw();
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const bad = problem();
      if (bad) return fail(WHY[bad[0]], bad[1]);
      if (!last()) {
        asked++;
        draw();
        return focus();
      }
      form.inert = true;
      go.disabled = true;
      tell(mode === 'join' ? 'Создаю аккаунт…' : 'Проверяю…');
      try {
        await enter(mode, login.value.trim(), password.value);
        tell(`Добро пожаловать, ${session.account.login}!`);
        return setTimeout(finish, 700);
      } catch (error) {
        form.inert = false;
        go.disabled = false;
        skip.hidden = !['offline', 'broken'].includes(error.message);
        return fail(reason(error), { taken: 1, login: 1 }[error.message] ?? 2);
      }
    });

    const tongue = h('div.tongue', { role: 'group', 'aria-label': 'Язык' }, [['ru', 'RU'], ['az', 'AZ']].map(([id, label]) => h('button', { type: 'button', lang: id, 'aria-pressed': String(lang() === id), onclick: () => {
      if (lang() === id) return;
      store.set('lang', id);
      flush();
      location.reload();
    } }, label)));
    if (old) login.value = old.login;
    if (old) asked = 2;
    draw();
    tell(!info ? WHY.offline : old?.why === 'blocked' ? WHY.blocked : old ? 'Войди ещё раз: пароль изменился.' : SAY[info.empty ? 'empty' : mode], !info);
    skip.hidden = Boolean(info) && !info.empty;
    const play = rise(root);
    root.querySelector('.dots').append(tongue);
    root.querySelector('.screen').append(form);
    root.removeAttribute('role');
    play();
    if (matchMedia('(hover: hover)').matches) focus();
  });
}
