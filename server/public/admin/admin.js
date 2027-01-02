// Админка курса. Сама страница ничего не хранит: данные приходят с сервера после входа паролем и Face ID.
// Прогресс пишут ученики, поэтому всё из него вставляется только как текст, никогда как разметка.
const COURSE = 'https://javadame-art.github.io/se501-simulator/';
const root = document.getElementById('app');
const DAY = 24 * 3600e3;

// ---------- Мелочи ----------
function h(tag, props, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name);
  if (classes.length) el.className = classes.join(' ');
  if (props instanceof Node || typeof props !== 'object' || Array.isArray(props) || props === null) children.unshift(props);
  else {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'p') el.style.setProperty('--p', v);
      else if (k in el && !k.includes('-')) el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  el.append(...children.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const ICONS = {
  people: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.3a3.5 3.5 0 010 6.4M18 14a6.5 6.5 0 013.5 6', bell: 'M6.5 16.5V11a5.5 5.5 0 0111 0v5.5l1.5 2H5zM10.5 21h3', lock: 'M7.5 11V8a4.5 4.5 0 019 0v3M5.5 11h13v9.5h-13z',
  plus: 'M12 5v14M5 12h14', back: 'M15 5l-7 7 7 7', key: 'M14.5 9.5a4.5 4.5 0 10-3.2 4.3L13 15.5h2v2h2v2h3v-3l-5.6-5.6a4.5 4.5 0 00.1-1.4zM8.5 8.5h.01',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 22, height: 22, 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
const btn = (label, onclick, kind = '', name) => h(`button.btn${kind && `.${kind.split(' ').join('.')}`}`, { type: 'button', onclick }, name && icon(name), label);
const plural = (n, one, few, many) => {
  const [a, b] = [n % 10, n % 100];
  return `${n} ${a === 1 && b !== 11 ? one : a > 1 && a < 5 && (b < 12 || b > 14) ? few : many}`;
};
const midnight = () => new Date().setHours(0, 0, 0, 0);
const clock = (at) => new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const ago = (at) => Math.ceil((midnight() - at) / DAY); // 0: сегодня, 1: вчера
const when = (at) => (!at ? 'ещё не заходил' : ago(at) <= 0 ? `сегодня в ${clock(at)}` : ago(at) === 1 ? `вчера в ${clock(at)}` : ago(at) < 31 ? `${plural(ago(at), 'день', 'дня', 'дней')} назад` : new Date(at).toLocaleDateString('ru-RU'));
const percent = (x) => Math.max(0, Math.min(100, Math.round(Number(x) || 0)));
function toast(text, bad = false) {
  document.querySelector('.toast')?.remove();
  const el = h(`div.toast${bad ? '.bad' : ''}`, { role: 'status' }, text);
  (document.querySelector('dialog[open]') ?? document.body).append(el);
  setTimeout(() => leave(el, 'gone', () => el.remove()), 3000);
}
/** Уход с анимацией. Если движение отключено в системе, всё происходит сразу. */
function leave(el, name, done) {
  el.classList.add(name);
  Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(done);
}
function dialog(...content) {
  const el = h('dialog', { onclose: () => el.remove(), oncancel: (e) => {
    e.preventDefault();
    el.close();
  }, onmousedown: (e) => e.target === el && el.close() }, content);
  const close = el.close.bind(el);
  el.close = () => leave(el, 'gone', close);
  document.body.append(el);
  el.showModal();
  return el;
}

// ---------- Связь с сервером ----------
const WHY = {
  wrong: 'Логин или пароль не подходит.', wait: 'Слишком много попыток. Подожди 15 минут.', face: 'Face ID не подтвердился. Попробуй ещё раз.', login: 'Логин: от 2 до 20 знаков, латинские буквы и цифры, без пробелов.', password: 'Пароль слишком короткий.',
  taken: 'Такой логин уже есть.', times: 'У напоминаний должны быть разные часы.', message: 'Напиши заголовок и текст, каждый до 300 знаков.', last: 'Это единственный ключ. Сначала добавь другой.', self: 'Свой аккаунт отключить или удалить нельзя.', offline: 'Нет связи. Проверь интернет.',
};
const say = (e) => WHY[e.message] ?? 'Не получилось. Попробуй ещё раз.';
async function api(path, body) {
  let r;
  try {
    r = await fetch(`api/${path}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('offline');
  }
  const data = await r.json().catch(() => ({}));
  if (r.ok) return data;
  if (r.status === 401) gate(data.why === 'asleep' ? 'asleep' : 'out');
  throw new Error(data.why ?? 'broken');
}
/** Как в приложении: пароль не уходит с устройства, отправляется длинный ключ из него. */
async function secretOf(login, password) {
  const bytes = (s) => new TextEncoder().encode(s.normalize('NFKC'));
  const key = await crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, ['deriveBits']);
  return to64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(`software-engineering:${login.toLowerCase()}`), iterations: 310000 }, key, 256));
}
const to64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const from64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
/** Пароль, который легко продиктовать: без похожих букв и цифр. */
const makePassword = () => [...crypto.getRandomValues(new Uint8Array(8))].map((n) => 'abcdefghkmnpqrstuvwxyz23456789'[n % 30]).join('');

// ---------- Вход ----------
/** Face ID или Touch ID: первый раз телефон создаёт ключ, потом подтверждает им. */
async function face({ step, challenge, keys, user }, add = false) {
  const number = from64(challenge);
  const known = keys.map((id) => ({ type: 'public-key', id: from64(id) }));
  let answer;
  try {
    if (step === 'new-face' || add) {
      const made = await navigator.credentials.create({ publicKey: {
        challenge: number, rp: { name: 'Admin Panel' }, user: { id: new TextEncoder().encode(`owner-${user.id}`), name: user.login, displayName: user.login },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }], authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' }, excludeCredentials: known, attestation: 'none',
      } });
      answer = { id: made.id, client: to64(made.response.clientDataJSON), attestation: to64(made.response.attestationObject) };
    } else {
      const got = await navigator.credentials.get({ publicKey: { challenge: number, allowCredentials: known, userVerification: 'required' } });
      answer = { id: got.id, client: to64(got.response.clientDataJSON), data: to64(got.response.authenticatorData), signature: to64(got.response.signature) };
    }
  } catch {
    throw new Error('face');
  }
  await api('face', answer);
}

let login = '';
/** state: new (хозяина ещё нет), out (нужен пароль), face (пароль верный, осталось лицо), asleep (вход есть, нужно лицо). */
function gate(state, step = null) {
  document.querySelectorAll('dialog').forEach((d) => d.close());
  const note = h('p', { role: 'status' });
  const fail = (e) => {
    note.className = 'no';
    note.textContent = say(e);
  };
  const logo = h('img', { src: 'icon-192.png', alt: '', width: 92, height: 92 });
  if (state === 'face' || state === 'asleep') {
    const go = btn(step?.step === 'new-face' ? 'Включить Face ID' : 'Войти с Face ID', async () => {
      go.disabled = true;
      try {
        await face(step ?? await api('ask', {}));
        await open();
      } catch (e) {
        step = null;
        go.disabled = false;
        fail(e);
      }
    }, 'go wide');
    root.replaceChildren(h('main.gate', logo, h('h1', state === 'asleep' ? 'Панель закрыта' : 'Это точно ты?'), h('div.stack', h('p.soft', step?.step === 'new-face' ? 'Телефон запомнит ключ. Без твоего лица или отпечатка войти не сможет никто, даже с паролем.' : 'Подтверди Face ID или Touch ID.'), go, note,
      btn('Войти с паролем заново', () => api('leave', {}).catch(() => {}).then(() => gate('out')), 'bare'))));
    return;
  }
  const first = state === 'new';
  const name = h('input.field', { autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', spellcheck: false, maxLength: 20, value: login });
  const pass = h('input.field', { type: 'password', autocomplete: first ? 'new-password' : 'current-password' });
  const again = h('input.field', { type: 'password', autocomplete: 'new-password' });
  const go = h('button.btn.go.wide', { type: 'submit' }, 'Дальше');
  root.replaceChildren(h('main.gate', logo, h('h1', 'Admin Panel'), h('form.stack', { onsubmit: async (e) => {
    e.preventDefault();
    if (first && pass.value.length < 8) return fail({ message: 'password' });
    if (first && pass.value !== again.value) return void (note.className = 'no', note.textContent = 'Пароли не совпали.');
    go.disabled = true;
    note.className = 'soft';
    note.textContent = 'Проверяю…';
    try {
      login = name.value.trim();
      gate('face', await api(first ? 'setup' : 'password', { login, secret: await secretOf(login, pass.value) }));
    } catch (error) {
      go.disabled = false;
      fail(error);
    }
    return undefined;
  } },
  first ? h('p.soft', 'Здесь ещё никого нет. Придумай логин и пароль хозяина: с ними ты будешь входить и сюда, и в сам курс.') : null,
  h('label.label', 'Логин', name), h('label.label', first ? 'Пароль, не короче 8 знаков' : 'Пароль', pass), first ? h('label.label', 'Пароль ещё раз', again) : null, go, note)));
}

// ---------- Разделы ----------
let data = null;
let lessons = [];
let tab = 'people';
const TABS = [['people', 'Люди', 'people'], ['messages', 'Уведомления', 'bell'], ['safety', 'Защита', 'lock']];
const set = (next) => {
  data = next;
};
/** Действие с ответом сервера: обновляет данные и страницу. */
async function act(work, done) {
  try {
    const next = await work();
    if (next?.people) set(next);
    draw();
    if (done) toast(done);
    return true;
  } catch (e) {
    toast(say(e), true);
    draw();
    return false;
  }
}
let drawn = ''; // какая страница на экране: появление нужно только новой, а не после каждого переключателя
const frame = (...content) => root.replaceChildren(
  h('main.app.page', { className: `app page ${drawn === (drawn = location.hash || '#people') ? '' : 'enter'}` }, content),
  h('nav.tabs', { 'aria-label': 'Разделы' }, TABS.map(([id, label, name]) => h('button', { type: 'button', 'aria-current': id === tab ? 'page' : null, onclick: () => go(id) }, icon(name), label))));
const go = (where) => {
  if (location.hash === `#${where}`) draw();
  else location.hash = where;
};
function draw() {
  if (!data) return;
  const [name, id] = location.hash.slice(1).split('-');
  tab = TABS.some(([x]) => x === name) ? name : 'people';
  const person = name === 'person' && data.people.find((p) => p.id === Number(id));
  if (person) personPage(person);
  else ({ people: peoplePage, messages: messagesPage, safety: safetyPage })[tab]();
}
addEventListener('hashchange', () => {
  draw();
  scrollTo(0, 0);
});

// ---------- Люди ----------
const FILTERS = { all: ['Все', () => true], today: ['Были сегодня', (p) => p.seen && ago(p.seen) <= 0], quiet: ['Не заходили 3 дня', (p) => !p.blocked && ago(p.seen || p.created) >= 3], off: ['Отключённые', (p) => p.blocked] };
let filter = 'all';
let query = '';
const bars = (list) => h('span.bars', { 'aria-hidden': 'true' }, lessons.map((_, i) => h('i', { p: percent(list?.[i]) / 100 })));
const tags = (p) => [p.role === 'admin' ? h('span.tag', 'это ты') : null, p.unlock ? h('span.tag', 'режим умника') : null, p.blocked ? h('span.tag.no', 'отключён') : null];

function peoplePage() {
  const { people } = data;
  const students = people.filter((p) => p.role !== 'admin');
  const list = h('ul.list');
  const show = () => {
    const found = people.filter((p) => FILTERS[filter][1](p) && p.login.toLowerCase().includes(query.trim().toLowerCase()));
    list.replaceChildren(...(found.length ? found.map((p) => h('li', h('button.person', { type: 'button', className: `person ${p.blocked ? 'off' : ''}`, onclick: () => go(`person-${p.id}`) },
      h('span', h('b', p.login), tags(p)), h('strong', `${percent(p.summary?.percent)}%`), h('small', when(p.seen)), h('small.num', p.summary?.now === null || p.summary?.now === undefined ? '' : `урок ${Number(p.summary.now)}`), bars(p.summary?.lessons))))
      : [h('li.empty', query ? `Никого с логином «${query}».` : filter === 'quiet' ? 'Все заходили недавно.' : 'Здесь пока никого.')]));
  };
  show();
  const average = students.length ? Math.round(students.reduce((sum, p) => sum + percent(p.summary?.percent), 0) / students.length) : 0;
  frame(
    h('div.row.apart', h('h1', 'Люди'), btn('Создать аккаунт', createPerson, 'go', 'plus')),
    h('dl.facts', [['Учеников', students.length], ['Были сегодня', students.filter(FILTERS.today[1]).length], ['Были за неделю', students.filter((p) => p.seen && ago(p.seen) < 7).length], ['Пройдено в среднем', `${average}%`]].map(([name, value]) => h('div', h('dt', name), h('dd', String(value))))),
    h('div.stack',
      people.length > 6 ? h('input.field', { type: 'search', placeholder: 'Найти по логину', 'aria-label': 'Найти по логину', value: query, oninput: (e) => {
        query = e.target.value;
        show();
      } }) : null,
      h('div.chips', { role: 'group', 'aria-label': 'Кого показать' }, Object.entries(FILTERS).map(([id, [label, test]]) => h('button', { type: 'button', 'aria-pressed': String(id === filter), onclick: () => {
        filter = id;
        draw();
        root.querySelector('.list').classList.add('enter');
      } }, `${label} ${people.filter(test).length}`))),
      list),
    h('label.toggle', h('span', h('b', 'Регистрация открыта'), h('small', 'Если выключить, новые аккаунты создаёшь только ты.')), h('input.switch', { type: 'checkbox', role: 'switch', checked: data.open, onchange: (e) => act(() => api('open', { on: e.target.checked }), e.target.checked ? 'Регистрация открыта' : 'Регистрация закрыта') })));
}

/** Логин и пароль для передачи человеку. Показываются один раз: потом пароль узнать нельзя. */
function handOut(name, password) {
  const text = `Software Engineering\n${COURSE}\nlogin: ${name}\npassword: ${password}`;
  const el = dialog(h('div', h('h2', 'Передай человеку'), h('pre', text), h('p.soft', 'Потом пароль посмотреть нельзя, можно только дать новый.'), h('div.row', btn('Скопировать', async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Скопировано');
    } catch {
      toast('Нажми на текст и скопируй сам', true);
    }
  }, 'go'), btn('Готово', () => el.close()))));
}
/** Окно с полями: ошибка видна в нём, введённое не пропадает. */
function form(title, fields, label, work) {
  const note = h('p', { role: 'status' });
  const ok = h('button.btn.go', { type: 'submit' }, label);
  const el = dialog(h('form', { onsubmit: async (e) => {
    e.preventDefault();
    ok.disabled = true;
    try {
      const then = await work();
      el.close();
      draw();
      then?.();
    } catch (error) {
      ok.disabled = false;
      note.className = 'no';
      note.textContent = say(error);
    }
  } }, h('h2', title), fields, note, h('div.row', ok, btn('Отмена', () => el.close(), 'bare'))));
}
const input = (value = '', rest = {}) => h('input.field', { value, autocapitalize: 'none', autocorrect: 'off', spellcheck: false, autocomplete: 'off', ...rest });
function createPerson() {
  const name = input('', { maxLength: 20 });
  const pass = input(makePassword(), { minLength: 6, required: true });
  form('Новый аккаунт', [h('label.label', 'Логин', name), h('label.label', 'Пароль', pass)], 'Создать', async () => {
    const who = name.value.trim();
    set(await api('person', { login: who, secret: await secretOf(who, pass.value) }));
    return () => handOut(who, pass.value);
  });
}
function newPassword(p) {
  const pass = input(makePassword(), { minLength: p.role === 'admin' ? 8 : 6, required: true });
  form(p.role === 'admin' ? 'Твой новый пароль' : `Новый пароль для ${p.login}`, [h('label.label', 'Пароль', pass), h('p.soft', 'На других устройствах нужно будет войти заново. Прогресс останется.')], 'Сохранить', async () => {
    set(await api('change', { id: p.id, action: 'password', secret: await secretOf(p.login, pass.value) }));
    return () => (p.role === 'admin' ? toast('Пароль изменён') : handOut(p.login, pass.value));
  });
}

// ---------- Один человек ----------
const entries = (x) => Object.entries(x && typeof x === 'object' ? x : {});
const text = (x) => (typeof x === 'string' ? x : x === undefined || x === null ? '' : JSON.stringify(x));
function personPage(p) {
  const me = p.role === 'admin';
  const change = (action, on, done) => act(() => api('change', { id: p.id, action, on }), done);
  const toggle = (label, note, checked, action, yes, no) => h('label.toggle', h('span', h('b', label), h('small', note)), h('input.switch', { type: 'checkbox', role: 'switch', checked, onchange: (e) => change(action, action === 'block' ? !e.target.checked : e.target.checked, e.target.checked ? yes : no) }));
  const body = h('div.page', h('p.soft', { role: 'status' }, 'Загружаю прогресс…'));
  frame(
    h('div.stack', h('div.row', btn('Все люди', () => go('people'), '', 'back')), h('div', h('h1', p.login, tags(p)), h('small', `Заходил: ${when(p.seen)}. Аккаунт с ${new Date(p.created).toLocaleDateString('ru-RU')}.`))),
    h('dl.facts', [['Пройдено', `${percent(p.summary?.percent)}%`], ['Дней занятий', Number(p.summary?.days) || 0], ['Дней подряд', Number(p.summary?.streak) || 0], ['Устройств с напоминаниями', p.devices]].map(([name, value]) => h('div', h('dt', name), h('dd', String(value))))),
    me ? null : h('section.stack', h('h2', 'Доступ'),
      toggle('Аккаунт включён', 'Если выключить, человек не сможет заниматься. Прогресс сохранится.', !p.blocked, 'block', 'Аккаунт включён', 'Аккаунт отключён'),
      toggle('Может включать режим умника', 'В его настройках появится переключатель, который открывает все уроки сразу.', p.unlock, 'unlock', 'Разрешено', 'Запрещено')),
    h('div.row', btn('Новый пароль', () => newPassword(p), '', 'key'), p.devices ? btn('Написать', () => {
      to = p.id;
      go('messages');
    }, '', 'bell') : null),
    body,
    me ? null : h('div.row', btn('Удалить аккаунт', () => {
      const el = dialog(h('div', h('h2', `Удалить ${p.login}?`), h('p', 'Аккаунт и весь его прогресс удалятся навсегда.'), h('div.row', btn('Удалить навсегда', async () => {
        el.close();
        if (await act(() => api('change', { id: p.id, action: 'delete' }), 'Аккаунт удалён')) go('people');
      }, 'bad'), btn('Отмена', () => el.close(), 'bare'))));
    }, 'bad')));
  api(`person?id=${p.id}`).then((x) => body.isConnected && (body.classList.add('enter'), body.replaceChildren(...story(x, p))), (e) => body.isConnected && body.replaceChildren(h('p.no', say(e))));
}

/** Что человек прошёл, где ошибается и что пропустил. */
function story(x, p) {
  if (!entries(x.steps).length && !entries(x.places).length) return [h('p.empty', 'Ещё ничего не начал.')];
  const has = (name, lesson) => entries(x[name]).filter(([k]) => k.startsWith(`${lesson.id}/`)).length;
  const result = (s) => (s ? `${percent(s.best)}%` : 'нет');
  const studied = new Set(Array.isArray(x.days) ? x.days : []);
  const days = Array.from({ length: 28 }, (_, i) => {
    const d = new Date(midnight() - (27 - i) * DAY + DAY / 2);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const mistakes = entries(x.mistakes).map(([, m]) => m).filter((m) => m && !m.fixed).sort((a, b) => (b.times || 0) - (a.times || 0)).slice(0, 12);
  const names = new Map(lessons.flatMap((l) => l.sections.flatMap((s) => s.steps.map((t) => [`${l.id}/${t.id}`, `Урок ${l.number}: ${t.title}`]))));
  const skipped = entries(x.skipped).map(([k]) => names.get(k)).filter(Boolean);
  const opened = entries(x.help).filter(([, v]) => v?.solution).map(([k]) => names.get(k)).filter(Boolean);
  const section = (title, list) => (list.length ? h('section.stack', h('h2', title), list) : null);
  return [
    section('Занимался за четыре недели', [h('div.days', { role: 'img', 'aria-label': `Дней с занятиями: ${days.filter((d) => studied.has(d)).length} из 28` }, days.map((d) => h('i', { className: studied.has(d) ? 'on' : '', title: d })))]),
    section('Уроки', [h('ul.list', lessons.map((l, i) => {
      const total = l.sections.reduce((n, s) => n + s.steps.length, 0);
      const done = has('steps', l);
      if (!done && !x.quiz?.[l.id] && !x.tests?.[l.id]) return null;
      return h('li.lesson', h('span', `${l.number}. ${l.title}`), h('span', `${percent(p.summary?.lessons?.[i])}%`), h('small', `Шагов ${done} из ${total}. Вопросы: ${result(x.quiz?.[l.id])}. Тест: ${result(x.tests?.[l.id])}.`), h('span.bars', { 'aria-hidden': 'true' }, h('i', { p: percent(p.summary?.lessons?.[i]) / 100 })));
    }))]),
    section('Где ошибается', mistakes.length ? [h('ul.list', mistakes.map((m) => h('li.wrong', h('p', text(m.q)), h('small', `Ответил: ${text(m.given) || 'ничего'}`), h('small.done', `Верно: ${text(m.right)}`), m.times > 1 ? h('small', `Ошибся ${plural(Number(m.times), 'раз', 'раза', 'раз')}`) : null)))] : []),
    section('Пропустил', skipped.length ? [h('ul.stack', skipped.map((s) => h('li', s)))] : []),
    section('Открывал готовое решение', opened.length ? [h('ul.stack', opened.map((s) => h('li', s)))] : []),
  ].filter(Boolean);
}

// ---------- Уведомления ----------
const SLOTS = { 10: ['Утреннее', 'Продолжить урок или доделать задание.'], 16: ['Дневное', 'Доделать тест, повторить ошибки, обновление сайта.'], 20: ['Вечернее', 'Время позаниматься.'] };
let to = 0;
let draft = { title: '', body: '' };
function messagesPage() {
  const withPhones = data.people.filter((p) => p.devices);
  if (to && !withPhones.some((p) => p.id === to)) to = 0;
  const count = to ? withPhones.find((p) => p.id === to).devices : data.devices;
  const save = (slot, part) => act(() => api('times', { times: { ...data.times, [slot]: { ...data.times[slot], ...part } } }), 'Сохранено');
  const hour = (slot, now) => h('select.field', { 'aria-label': `Час: ${SLOTS[slot][0]}`, disabled: !data.times[slot].on, onchange: (e) => save(slot, { hour: Number(e.target.value) }) }, Array.from({ length: 24 }, (_, i) => h('option', { value: i, selected: i === now }, `${String(i).padStart(2, '0')}:00`)));
  const title = h('input.field', { maxLength: 60, value: draft.title, oninput: () => preview() });
  const body = h('textarea.field', { maxLength: 300, value: draft.body, oninput: () => preview() });
  const card = h('div');
  const send = btn('Отправить', confirm, 'go');
  function preview() {
    draft = { title: title.value, body: body.value };
    card.replaceChildren(h('b', draft.title || 'Заголовок'), h('p', draft.body || 'Текст сообщения'));
    send.disabled = !draft.title.trim() || !draft.body.trim() || !count;
  }
  preview();
  function confirm() {
    const who = to ? withPhones.find((p) => p.id === to).login : 'всем';
    const el = dialog(h('div', h('h2', to ? `Отправить ${who}?` : 'Отправить всем?'), h('div.say', h('img', { src: `${COURSE}assets/icons/app-192.png`, alt: '' }), card.cloneNode(true)), h('p.soft', `Придёт на ${plural(count, 'телефон', 'телефона', 'телефонов')} сразу. Отменить отправку нельзя.`), h('div.row', btn('Отправить', async (e) => {
      e.currentTarget.disabled = true;
      try {
        let from = 0;
        let sent = 0;
        while (from !== null) {
          const part = await api('send', { ...draft, to: to || null, from });
          sent += part.sent;
          from = part.next;
        }
        el.close();
        draft = { title: '', body: '' };
        draw();
        toast(`Отправлено: ${sent} из ${count}`);
      } catch (error) {
        el.close();
        toast(say(error), true);
      }
    }, 'go'), btn('Отмена', () => el.close(), 'bare'))));
  }
  frame(
    h('div', h('h1', 'Уведомления'), h('p.soft', data.devices ? `Напоминания включили на ${plural(data.devices, 'устройстве', 'устройствах', 'устройствах')}.` : 'Пока никто не включил напоминания.')),
    h('section.stack', h('h2', 'Каждый день'), h('ul.list', Object.entries(SLOTS).map(([slot, [name, note]]) => h('li.slot', h('span', h('b', name), h('br'), h('small', note)), hour(slot, data.times[slot].hour), h('input.switch', { type: 'checkbox', role: 'switch', 'aria-label': name, checked: data.times[slot].on, onchange: (e) => save(slot, { on: e.target.checked }) })))), h('small', 'Час по времени телефона. Текст приложение подбирает само по прогрессу. Человек включает уведомления один раз, выключить их может в настройках телефона.')),
    h('section.stack', h('h2', 'Своё сообщение'),
      h('label.label', 'Кому', h('select.field', { onchange: (e) => {
        to = Number(e.target.value);
        draw();
      } }, h('option', { value: 0 }, `Всем, у кого включены напоминания (${data.devices})`), withPhones.map((p) => h('option', { value: p.id, selected: p.id === to }, p.login)))),
      h('label.label', 'Заголовок', title), h('label.label', 'Текст', body), h('div.say', h('img', { src: `${COURSE}assets/icons/app-192.png`, alt: '' }), card), h('div.row', send)));
}

// ---------- Защита ----------
const LOG = { in: ['Вход', ''], wrong: ['Неверный пароль', 'no'], face: ['Face ID не подошёл', 'no'], key: ['Добавлен новый ключ', ''] };
async function safetyPage() {
  const body = h('div.page', h('p.soft', { role: 'status' }, 'Загружаю…'));
  frame(h('div', h('h1', 'Защита'), h('p.soft', 'Если 15 минут ничего не делать, панель закроется и снова попросит Face ID.')), body);
  try {
    const { keys, sessions, log } = await api('safety');
    if (!body.isConnected) return;
    const again = () => safetyPage();
    const run = (work, done) => work().then(() => (toast(done), again()), (e) => toast(say(e), true));
    body.replaceChildren(
      h('section.stack', h('h2', 'Где открыта панель'), h('ul.list', sessions.map((s) => h('li.lesson', h('span', s.agent || 'Устройство'), h('span.soft', s.here ? 'это устройство' : ''), h('small', `Последний раз: ${when(s.seen)}`)))),
        sessions.length > 1 ? h('div.row', btn('Выйти на всех остальных', () => run(() => api('others', {}), 'На других устройствах вход закрыт'))) : null),
      h('section.stack', h('h2', 'Ключи Face ID и Touch ID'), h('ul.list', keys.map((k) => h('li.lesson', h('span', k.agent), keys.length > 1 ? btn('Убрать', () => run(() => api('forget', { id: k.id }), 'Ключ убран'), 'bare') : h('span'), h('small', `Добавлен ${new Date(k.created).toLocaleDateString('ru-RU')}, использован ${when(k.used)}`)))),
        h('small', 'iPhone и Mac с одним Apple ID пользуются одним ключом. Для другого устройства добавь свой.'), h('div.row', btn('Добавить ключ', () => run(async () => face(await api('ask', {}), true), 'Ключ добавлен'), '', 'plus'))),
      h('section.stack', h('h2', 'Что происходило'), h('ul.list', log.map((l) => h('li.lesson', h('span', { className: LOG[l.what]?.[1] }, LOG[l.what]?.[0] ?? l.what), h('small', when(l.at)), h('small', l.agent))))),
      h('div.row', btn('Сменить пароль', () => newPassword(data.people.find((p) => p.role === 'admin')), '', 'key'), btn('Выйти', () => api('leave', {}).catch(() => {}).then(() => gate('out')), 'bare')));
  } catch (e) {
    body.replaceChildren(h('p.no', say(e)), h('div.row', btn('Попробовать снова', safetyPage)));
  }
}

// ---------- Запуск ----------
async function open() {
  const [next, outline] = await Promise.all([api('people'), lessons.length ? null : fetch(`${COURSE}content/outline.json`).then((r) => r.json()).catch(() => null)]);
  if (outline) lessons = outline.lessons;
  set(next);
  draw();
}
let left = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') left = Date.now();
  else if (data && Date.now() - left > 60e3 && !document.querySelector('dialog[open]')) open().catch(() => {});
});
async function start() {
  try {
    const { empty, state, login: name } = await api('hello');
    login = name ?? '';
    if (state === 'in') await open();
    else gate(empty ? 'new' : state);
  } catch (e) {
    if (e.message === 'out' || e.message === 'asleep') return;
    root.replaceChildren(h('main.gate', h('h1', 'Admin Panel'), h('p.no', say(e)), btn('Попробовать снова', start, 'go')));
  }
}
start();
