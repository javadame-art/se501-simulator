// Аккаунт: вход, выход и прогресс, одинаковый на всех устройствах. Заниматься можно и без интернета:
// всё сохраняется на устройстве сразу, а в базу курса уходит, когда есть связь.
import { service } from './config.js';
import { course } from './content.js';
import { lessonProgress, trail } from './progress.js';
import { session } from './session.js';
import { store } from './store.js';

/** Отказ службы с понятной причиной: wrong, taken, closed, wait, blocked, login, password. Нет связи: offline. */
export class Denied extends Error {}

async function call(path, { method = 'GET', body, token = session.account?.token, wait = 15000, ...rest } = {}) {
  let r;
  try {
    r = await fetch(service + path, { method, body, headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(wait), ...rest });
  } catch {
    throw new Denied('offline');
  }
  if (r.ok || r.status === 409 && path.startsWith('/progress')) {
    const unlock = r.headers.get('X-Unlock');
    if (unlock !== null && session.account && session.account.unlock !== (unlock === '1')) {
      session.update({ unlock: unlock === '1' }); // в Админке разрешили или запретили режим админа
      dispatchEvent(new Event('progress:merged'));
    }
    return r;
  }
  const { why = 'broken' } = await r.json().catch(() => ({}));
  // Пароль сменили на другом устройстве или аккаунт закрыли. Прогресс на устройстве остаётся до нового входа.
  if (r.status === 401 && token === session.account?.token) {
    session.update({ token: null, why });
    if (why === 'blocked') location.reload(); // аккаунт отключили: дальше только экран входа
  }
  throw new Denied(why);
}
const post = async (path, data, options) => (await call(path, { method: 'POST', body: JSON.stringify(data), ...options })).json();

// ---------- Пароль ----------
export const LOGIN = /^[a-z0-9][a-z0-9._-]{1,19}$/i;
export const SHORTEST = 6;
/** Пароль не уходит с устройства: вместо него отправляется длинный ключ, по которому пароль не узнать. */
export async function secretOf(login, password) {
  const bytes = (s) => new TextEncoder().encode(s.normalize('NFKC'));
  const key = await crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(`software-engineering:${login.toLowerCase()}`), iterations: 310000 }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---------- Вход и выход ----------
/** Нужен ли вход при запуске. */
export const mustEnter = () => Boolean(service) && !session.account?.token;
/** Открыта ли регистрация и есть ли уже хоть один аккаунт. */
export const hello = async () => (await call('/hello', { token: null, wait: 8000 })).json();

/** kind: login или join. После входа прогресс с этого устройства и из базы объединяется. */
export async function enter(kind, login, password) {
  const before = session.account;
  const { token, login: name, role, unlock } = await post(`/${kind}`, { login, secret: await secretOf(login, password) }, { token: null });
  // На устройстве остался прогресс другого человека: он уже лежит в его аккаунте, сюда его не берём.
  const stranger = before && before.login.toLowerCase() !== name.toLowerCase();
  if (stranger) store.clear();
  session.save({ login: name, role, unlock, token, rev: -1, dirty: false, fresh: !before || stranger });
  // Обычно прогресс приходит сразу. При плохой связи не держим человека: прогресс появится, когда дойдёт.
  await Promise.race([sync().catch(() => {}), new Promise((done) => setTimeout(done, 6000))]);
}
/** Выйти можно, только когда весь прогресс уже в базе. */
export async function leaveAccount() {
  await sync();
  if (session.account?.dirty) throw new Denied('offline');
  await post('/logout', {}).catch(() => {});
  session.save(null);
  store.clear();
}
export async function changePassword(old, next) {
  const { login } = session.account;
  const [a, b] = await Promise.all([secretOf(login, old), secretOf(login, next)]);
  await post('/password', { old: a, secret: b });
}

// ---------- Прогресс ----------
let edits = 0;
let busy = null;
let timer = 0;
const watchers = new Set();
/** saved: всё в базе, busy: отправляется, late: ждёт связи. */
export let syncState = 'saved';
const tell = (state) => {
  syncState = state;
  watchers.forEach((fn) => fn(state));
};
export function onSync(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

/** Коротко о прогрессе для страницы админа. */
function summary() {
  const lessons = course.lessons.map((l) => lessonProgress(l).percent);
  return { percent: Math.round(lessons.reduce((a, b) => a + b, 0) / (lessons.length || 1)), lessons, now: trail().now?.lesson.number ?? null, days: store.progress().days.length, streak: store.streak.count };
}
const pack = () => `${JSON.stringify(summary())}\n${JSON.stringify(store.progress())}`;

async function pull() {
  const { rev } = session.account;
  const r = await call(`/progress?rev=${rev}`);
  if (r.status === 204) return;
  take(Number(r.headers.get('X-Rev')), await r.text());
}
/** Прогресс из базы добавляется к тому, что есть здесь. */
function take(rev, text) {
  if (!text) return session.update({ rev: 0, dirty: true, fresh: false });
  const remote = JSON.parse(text);
  if (session.account.fresh) store.adopt(remote.epoch);
  const { here, there } = store.merge(remote);
  session.update({ rev, dirty: there, fresh: false });
  if (here) dispatchEvent(new Event('progress:merged'));
  return undefined;
}
async function push() {
  for (let tries = 0; session.account?.dirty && tries < 4; tries++) {
    const sent = edits;
    const r = await call(`/progress?base=${session.account.rev}`, { method: 'PUT', body: pack() });
    const rev = Number(r.headers.get('X-Rev'));
    if (r.status === 409) take(rev, await r.text()); // другое устройство успело раньше
    else session.update({ rev, dirty: sent !== edits });
  }
}
/** Забрать новое из базы и отправить своё. Одновременно идёт только один обмен. */
export function sync() {
  if (!session.account?.token) return Promise.resolve();
  busy ??= (async () => {
    clearTimeout(timer);
    tell('busy');
    try {
      await pull();
      await push();
      tell(session.account?.dirty ? 'late' : 'saved');
    } catch (e) {
      tell('late');
      throw e;
    } finally {
      busy = null;
    }
  })();
  return busy;
}

const SOON = 4000;
const AGAIN = 60e3;
/** Следит за изменениями и возвращением в приложение. */
export function startAccount() {
  if (!service) return;
  store.onChange(() => {
    edits++;
    if (!session.account) return;
    session.update({ dirty: true });
    clearTimeout(timer);
    timer = setTimeout(() => sync().catch(() => {}), SOON);
  });
  let checked = Date.now();
  const again = () => sync().catch(() => {});
  addEventListener('online', again);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (session.account?.dirty) again();
    } else if (Date.now() - checked > AGAIN) {
      checked = Date.now();
      again();
    }
  });
  again();
}
