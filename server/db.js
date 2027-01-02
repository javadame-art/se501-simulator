// База курса: таблицы, запросы и защита от подбора пароля.
import { random, sha } from './bytes.js';

const TABLES = [
  'CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, login TEXT UNIQUE NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, secret TEXT NOT NULL, role TEXT NOT NULL, blocked INTEGER NOT NULL DEFAULT 0, unlock INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, seen INTEGER NOT NULL, summary TEXT)',
  'CREATE TABLE IF NOT EXISTS progress (user INTEGER PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user INTEGER NOT NULL, kind TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL, agent TEXT, challenge TEXT)',
  'CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user)',
  'CREATE TABLE IF NOT EXISTS tries (name TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, user INTEGER NOT NULL, open TEXT NOT NULL, agent TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS log (at INTEGER NOT NULL, what TEXT NOT NULL, agent TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS options (name TEXT PRIMARY KEY, value TEXT NOT NULL)',
];
let tables = null;
/** Таблицы создаются сами при первом обращении. */
export const prepare = (env) => (tables ??= env.DB.batch(TABLES.map((sql) => env.DB.prepare(sql))).catch((e) => {
  tables = null;
  throw e;
}));

const LOGIN = /^[a-z0-9][a-z0-9._-]{1,19}$/;
export const SECRET = /^[\w-]{43}$/; // 256 бит, которые получились из пароля на устройстве
export const MINUTE = 60e3;

/** Ответ с ошибкой. why читает приложение и показывает понятный текст на языке человека. */
export class Refuse extends Error {
  constructor(status, why) {
    super(why);
    this.status = status;
  }
}
export const all = async (env, sql, ...values) => (await env.DB.prepare(sql).bind(...values).all()).results;
export const one = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).first();
export const run = (env, sql, ...values) => env.DB.prepare(sql).bind(...values).run();

// ---------- Защита от подбора ----------
/** Сколько попыток уже было. Когда их слишком много, нужно подождать. */
export async function guard(env, name, limit) {
  const row = await one(env, 'SELECT count, until FROM tries WHERE name = ?', name);
  if (row && row.until > Date.now() && row.count >= limit) throw new Refuse(429, 'wait');
}
export const count = (env, name, minutes) => run(env, 'INSERT INTO tries (name, count, until) VALUES (?1, 1, ?2) ON CONFLICT (name) DO UPDATE SET count = CASE WHEN until < ?3 THEN 1 ELSE count + 1 END, until = CASE WHEN until < ?3 THEN ?2 ELSE until END', name, Date.now() + minutes * MINUTE, Date.now());

// ---------- Логин и пароль ----------
export function read({ login, secret } = {}) {
  const name = typeof login === 'string' ? login.trim() : '';
  if (!LOGIN.test(name.toLowerCase())) throw new Refuse(400, 'login');
  if (typeof secret !== 'string' || !SECRET.test(secret)) throw new Refuse(400, 'password');
  return { name, login: name.toLowerCase(), secret };
}
export const print = (salt, secret) => sha(`${salt}:${secret}`);
/** Сравнение, по времени которого нельзя угадать, сколько знаков совпало. */
export const same = (a, b) => a.length === b.length && [...a].reduce((diff, ch, i) => diff | (ch.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
export const option = async (env, name) => (await one(env, 'SELECT value FROM options WHERE name = ?', name))?.value;
export const setOption = (env, name, value) => run(env, 'INSERT INTO options (name, value) VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET value = ?2', name, value);
export const open = async (env) => await option(env, 'closed') !== '1';

/** Самый первый аккаунт принадлежит хозяину курса: только он может войти в Админку. seen = 0: человек ещё не заходил. */
export async function create(env, { name, login, secret }) {
  const salt = random(16);
  const now = Date.now();
  const made = await one(env, `INSERT INTO users (login, name, salt, secret, role, created, seen)
    SELECT ?1, ?2, ?3, ?4, CASE WHEN EXISTS (SELECT 1 FROM users) THEN 'student' ELSE 'admin' END, ?5, 0
    WHERE NOT EXISTS (SELECT 1 FROM users WHERE login = ?1) RETURNING id, name, role`, login, name, salt, await print(salt, secret), now);
  if (!made) throw new Refuse(409, 'taken');
  return made;
}
export async function setSecret(env, id, secret, keep = '') {
  const salt = random(16);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET salt = ?, secret = ? WHERE id = ?').bind(salt, await print(salt, secret), id),
    env.DB.prepare('DELETE FROM sessions WHERE user = ? AND token <> ?').bind(id, keep),
  ]);
}
