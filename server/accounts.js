// Аккаунты. Хранятся логин, отпечаток пароля и прогресс. Сам пароль сюда не приходит:
// приложение превращает его в длинный ключ ещё на устройстве (js/core/account.js), а здесь лежит только отпечаток этого ключа.
import { random, sha } from './bytes.js';

const TABLES = [
  'CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, login TEXT UNIQUE NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, secret TEXT NOT NULL, role TEXT NOT NULL, blocked INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, seen INTEGER NOT NULL, summary TEXT)',
  'CREATE TABLE IF NOT EXISTS progress (user INTEGER PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user INTEGER NOT NULL, created INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user)',
  'CREATE TABLE IF NOT EXISTS tries (name TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS options (name TEXT PRIMARY KEY, value TEXT NOT NULL)',
];
let tables = null;
/** Таблицы создаются сами при первом обращении. */
const prepare = (env) => (tables ??= env.DB.batch(TABLES.map((sql) => env.DB.prepare(sql))).catch((e) => {
  tables = null;
  throw e;
}));

const LOGIN = /^[a-z0-9][a-z0-9._-]{1,19}$/;
const SECRET = /^[\w-]{43}$/; // 256 бит, которые получились из пароля на устройстве
const BIG = 1.5e6; // больше прогресс не бывает, а строка базы вмещает 2 МБ
const MINUTE = 60e3;

/** Ответ с ошибкой. why читает приложение и показывает понятный текст на языке человека. */
export class Refuse extends Error {
  constructor(status, why) {
    super(why);
    this.status = status;
  }
}
const all = async (env, sql, ...values) => (await env.DB.prepare(sql).bind(...values).all()).results;
const one = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).first();
const run = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).run();

// ---------- Защита от подбора ----------
/** Сколько попыток уже было. Когда их слишком много, нужно подождать. */
async function guard(env, name, limit) {
  const row = await one(env, 'SELECT count, until FROM tries WHERE name = ?', name);
  if (row && row.until > Date.now() && row.count >= limit) throw new Refuse(429, 'wait');
}
const count = (env, name, minutes) => run(env, 'INSERT INTO tries (name, count, until) VALUES (?1, 1, ?2) ON CONFLICT (name) DO UPDATE SET count = CASE WHEN until < ?3 THEN 1 ELSE count + 1 END, until = CASE WHEN until < ?3 THEN ?2 ELSE until END', name, Date.now() + minutes * MINUTE, Date.now());

// ---------- Вход ----------
function read({ login, secret } = {}) {
  const name = typeof login === 'string' ? login.trim() : '';
  if (!LOGIN.test(name.toLowerCase())) throw new Refuse(400, 'login');
  if (typeof secret !== 'string' || !SECRET.test(secret)) throw new Refuse(400, 'password');
  return { name, login: name.toLowerCase(), secret };
}
const print = (salt, secret) => sha(`${salt}:${secret}`);
/** Сравнение, по времени которого нельзя угадать, сколько знаков совпало. */
const same = (a, b) => a.length === b.length && [...a].reduce((diff, ch, i) => diff | (ch.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
const open = async (env) => (await one(env, "SELECT value FROM options WHERE name = 'closed'"))?.value !== '1';

async function session(env, user) {
  const token = random(32);
  await run(env, 'INSERT INTO sessions (token, user, created) VALUES (?, ?, ?)', await sha(token), user.id, Date.now());
  return { token, login: user.name, role: user.role };
}
async function create(env, { name, login, secret }) {
  const salt = random(16);
  const now = Date.now();
  const made = await one(env, `INSERT INTO users (login, name, salt, secret, role, created, seen)
    SELECT ?1, ?2, ?3, ?4, CASE WHEN EXISTS (SELECT 1 FROM users) THEN 'student' ELSE 'admin' END, ?5, ?5
    WHERE NOT EXISTS (SELECT 1 FROM users WHERE login = ?1) RETURNING id, name, role`, login, name, salt, await print(salt, secret), now);
  if (!made) throw new Refuse(409, 'taken');
  return made;
}
async function join(env, body, from) {
  const person = read(body);
  if (!await open(env) && await one(env, 'SELECT 1 FROM users')) throw new Refuse(403, 'closed');
  await guard(env, `join ${from}`, 60); // вся группа может сидеть в одной сети
  await count(env, `join ${from}`, 60);
  return session(env, await create(env, person));
}
async function enter(env, body, from) {
  const { login, secret } = read(body);
  await guard(env, `login ${login}`, 10);
  await guard(env, `from ${from}`, 60);
  const user = await one(env, 'SELECT id, name, salt, secret, role, blocked FROM users WHERE login = ?', login);
  if (!user || !same(user.secret, await print(user.salt, secret))) {
    await count(env, `login ${login}`, 10);
    await count(env, `from ${from}`, 10);
    throw new Refuse(403, 'wrong');
  }
  if (user.blocked) throw new Refuse(403, 'blocked');
  await run(env, 'DELETE FROM tries WHERE name = ?', `login ${login}`);
  return session(env, user);
}
/** Кто спрашивает. 401 значит, что на этом устройстве нужно войти заново. */
async function who(env, request) {
  const token = /^Bearer ([\w-]{43})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  const key = token && await sha(token);
  const user = key && await one(env, 'SELECT u.id, u.login, u.name, u.role, u.salt, u.secret, u.blocked FROM sessions s JOIN users u ON u.id = s.user WHERE s.token = ?', key);
  if (!user || user.blocked) throw new Refuse(401, user ? 'blocked' : 'session');
  return { ...user, key };
}
async function setSecret(env, id, secret, keep = '') {
  const salt = random(16);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET salt = ?, secret = ? WHERE id = ?').bind(salt, await print(salt, secret), id),
    env.DB.prepare('DELETE FROM sessions WHERE user = ? AND token <> ?').bind(id, keep),
  ]);
}

// ---------- Прогресс ----------
// Каждая запись увеличивает номер. Если другое устройство успело записать раньше, приложение сначала объединит оба прогресса.
const withRev = (body, rev, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Rev': String(rev) } });
const load = (env, user) => one(env, 'SELECT rev, data FROM progress WHERE user = ?', user.id);

async function give(env, user, known) {
  await run(env, 'UPDATE users SET seen = ? WHERE id = ?', Date.now(), user.id);
  const row = await load(env, user);
  if (!row) return withRev('', 0);
  return row.rev === known ? withRev(null, row.rev, 204) : withRev(row.data, row.rev);
}
/** Тело: первая строка это сводка для админа, дальше сам прогресс. Его здесь никто не разбирает. */
async function take(env, user, base, body) {
  const cut = body.indexOf('\n');
  if (cut < 2 || cut > 2000 || body.length > BIG || body[cut + 1] !== '{') throw new Refuse(400, 'data');
  const summary = body.slice(0, cut);
  const data = body.slice(cut + 1);
  const now = Date.now();
  const saved = base === 0
    ? await one(env, 'INSERT INTO progress (user, rev, data, at) VALUES (?, 1, ?, ?) ON CONFLICT (user) DO NOTHING RETURNING rev', user.id, data, now)
    : await one(env, 'UPDATE progress SET rev = rev + 1, data = ?, at = ? WHERE user = ? AND rev = ? RETURNING rev', data, now, user.id, base);
  if (!saved) {
    const row = await load(env, user);
    return withRev(row?.data ?? '', row?.rev ?? 0, 409);
  }
  await run(env, 'UPDATE users SET seen = ?, summary = ? WHERE id = ?', now, summary, user.id);
  return withRev('', saved.rev);
}

// ---------- Управление людьми ----------
async function people(env) {
  const list = await all(env, 'SELECT id, name AS login, role, blocked, created, seen, summary FROM users ORDER BY seen DESC');
  const safe = (s) => {
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };
  return { open: await open(env), people: list.map((p) => ({ ...p, blocked: Boolean(p.blocked), summary: safe(p.summary) })) };
}
async function change(env, me, { id, action, secret } = {}) {
  const user = Number.isInteger(id) && await one(env, 'SELECT id, role FROM users WHERE id = ?', id);
  if (!user) throw new Refuse(404, 'nobody');
  // Себя нельзя заблокировать, удалить или лишить прав: иначе управлять станет некому.
  if (user.id === me.id && action !== 'password') throw new Refuse(400, 'self');
  if (action === 'password') {
    if (typeof secret !== 'string' || !SECRET.test(secret)) throw new Refuse(400, 'password');
    await setSecret(env, id, secret, me.id === id ? me.key : '');
  } else if (action === 'block' || action === 'unblock') await run(env, 'UPDATE users SET blocked = ? WHERE id = ?', action === 'block' ? 1 : 0, id);
  else if (action === 'admin' || action === 'student') await run(env, 'UPDATE users SET role = ? WHERE id = ?', action, id);
  else if (action === 'delete') await env.DB.batch(['DELETE FROM progress WHERE user = ?', 'DELETE FROM sessions WHERE user = ?', 'DELETE FROM users WHERE id = ?'].map((sql) => env.DB.prepare(sql).bind(id)));
  else throw new Refuse(400, 'action');
  return people(env);
}

/** Все адреса, которые относятся к аккаунтам. null: адрес не наш. */
export async function accounts(request, url, env) {
  const path = `${request.method} ${url.pathname}`;
  const from = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const json = () => request.json().catch(() => ({})).then((x) => x ?? {});
  const known = ['GET /hello', 'POST /join', 'POST /login', 'POST /logout', 'POST /password', 'GET /progress', 'PUT /progress', 'GET /people', 'POST /people', 'POST /people/change', 'POST /people/open'];
  if (!known.includes(path)) return null;
  await prepare(env);
  if (path === 'GET /hello') return { open: await open(env), empty: !await one(env, 'SELECT 1 FROM users') };
  if (path === 'POST /join') return join(env, await json(), from);
  if (path === 'POST /login') return enter(env, await json(), from);

  const me = await who(env, request);
  if (path === 'POST /logout') {
    await run(env, 'DELETE FROM sessions WHERE token = ?', me.key);
    return { ok: true };
  }
  if (path === 'POST /password') {
    const { old, secret } = await json();
    await guard(env, `login ${me.login}`, 10);
    if (typeof old !== 'string' || !same(me.secret, await print(me.salt, old))) {
      await count(env, `login ${me.login}`, 10);
      throw new Refuse(403, 'wrong');
    }
    if (typeof secret !== 'string' || !SECRET.test(secret)) throw new Refuse(400, 'password');
    await setSecret(env, me.id, secret, me.key);
    return { ok: true };
  }
  if (path === 'GET /progress') return give(env, me, Number(url.searchParams.get('rev') ?? -1));
  if (path === 'PUT /progress') return take(env, me, Number(url.searchParams.get('base')), await request.text());

  if (me.role !== 'admin') throw new Refuse(403, 'admin');
  if (path === 'GET /people') return people(env);
  if (path === 'POST /people/change') return change(env, me, await json());
  if (path === 'POST /people/open') {
    await run(env, "INSERT INTO options (name, value) VALUES ('closed', ?1) ON CONFLICT (name) DO UPDATE SET value = ?1", (await json()).open ? '0' : '1');
    return people(env);
  }
  await create(env, read(await json()));
  return people(env);
}
