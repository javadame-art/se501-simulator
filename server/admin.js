// Админка: только для хозяина курса. Сначала логин и пароль, потом Face ID или Touch ID.
// Вход хранится в cookie, которую страница прочитать не может, и действует только на этом адресе.
import { random, sha } from './bytes.js';
import { Refuse, SECRET, all, count, create, guard, MINUTE, one, open, prepare, print, read, run, same, setOption, setSecret } from './db.js';
import { checkPasskey, readPasskey } from './passkey.js';
import { announce, devices, setTimes, times } from './reminders.js';

const COOKIE = '__Host-admin';
const DAY = 24 * 60 * MINUTE;
const LIFE = 30 * DAY; // столько действует вход
const SLEEP = 15 * MINUTE; // без дела дольше: снова Face ID
const WAIT = 5 * MINUTE; // столько ждём Face ID после пароля

const cookie = (value, age) => `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
const reply = (data, headers = {}) => Response.json(data, { headers: { 'Cache-Control': 'no-store', ...headers } });
/** «Safari, iPhone»: чтобы узнать своё устройство в списке. */
function agentOf(request) {
  const ua = request.headers.get('User-Agent') ?? '';
  const device = /iPhone|iPad|Android|Macintosh|Windows|Linux/.exec(ua)?.[0].replace('Macintosh', 'Mac') ?? 'неизвестное устройство';
  const browser = /Edg|Firefox|Chrome|CriOS|Safari/.exec(ua)?.[0].replace('Edg', 'Edge').replace('CriOS', 'Chrome');
  return [device, browser].filter(Boolean).join(', ');
}
const note = (env, what, agent) => env.DB.batch([
  env.DB.prepare('INSERT INTO log (at, what, agent) VALUES (?, ?, ?)').bind(Date.now(), what, agent),
  env.DB.prepare('DELETE FROM log WHERE at < ?').bind(Date.now() - 90 * DAY),
]);

// ---------- Вход ----------
const keysOf = (env, user) => all(env, 'SELECT id, agent, created, used FROM passkeys WHERE user = ? ORDER BY created', user);
/** Что делать дальше: сохранить новый ключ Face ID или подтвердить существующим. */
async function ask(env, token, user) {
  const challenge = random(32);
  await run(env, 'UPDATE sessions SET challenge = ? WHERE token = ?', challenge, token);
  const list = await keysOf(env, user.id);
  return { step: list.length ? 'face' : 'new-face', challenge, keys: list.map((k) => k.id), user: { id: user.id, login: user.name } };
}
async function start(env, user, agent) {
  const token = random(32);
  const key = await sha(token);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE (kind = 'half' AND created < ?) OR (kind = 'admin' AND seen < ?)").bind(now - WAIT, now - LIFE),
    env.DB.prepare("INSERT INTO sessions (token, user, kind, created, seen, agent) VALUES (?1, ?2, 'half', ?3, ?3, ?4)").bind(key, user.id, now, agent),
  ]);
  return reply(await ask(env, key, user), { 'Set-Cookie': cookie(token, WAIT / 1000) });
}
async function password(env, body, agent, from) {
  const { login, secret } = read(body);
  await guard(env, `admin ${from}`, 5);
  await guard(env, 'admin', 20);
  const user = await one(env, "SELECT id, name, salt, secret FROM users WHERE login = ? AND role = 'admin'", login);
  if (!user || !same(user.secret, await print(user.salt, secret))) {
    await count(env, `admin ${from}`, 15);
    await count(env, 'admin', 15);
    await note(env, 'wrong', agent);
    throw new Refuse(403, 'wrong');
  }
  return start(env, user, agent);
}
/** Вход по cookie. half: введён только пароль, admin: вход полный. */
async function visitor(env, request) {
  const token = new RegExp(`(?:^|; )${COOKIE}=([\\w-]{43})(?:;|$)`).exec(request.headers.get('Cookie') ?? '')?.[1];
  const key = token && await sha(token);
  const row = key && await one(env, "SELECT s.token, s.kind, s.created, s.seen, s.challenge, u.id, u.name FROM sessions s JOIN users u ON u.id = s.user WHERE s.token = ? AND s.kind IN ('half', 'admin') AND u.role = 'admin'", key);
  const now = Date.now();
  if (!row || (row.kind === 'half' ? now - row.created > WAIT : now - row.seen > LIFE)) throw new Refuse(401, 'out');
  return { ...row, asleep: row.kind === 'half' || now - row.seen > SLEEP, raw: token };
}
/** Face ID сошёлся: вход становится полным. */
async function wake(env, me, body, origin, agent) {
  const { challenge } = me;
  await run(env, 'UPDATE sessions SET challenge = NULL WHERE token = ?', me.token); // число годится один раз
  const now = Date.now();
  const has = await keysOf(env, me.id);
  if (!has.length || (body.attestation && !me.asleep)) {
    const made = await readPasskey(body, challenge, origin);
    await run(env, 'INSERT INTO passkeys (id, user, open, agent, created, used) VALUES (?1, ?2, ?3, ?4, ?5, ?5) ON CONFLICT (id) DO NOTHING', made.id, me.id, made.open, agent, now);
    await note(env, 'key', agent);
  } else {
    const key = await one(env, 'SELECT id, open FROM passkeys WHERE id = ? AND user = ?', String(body.id ?? ''), me.id);
    if (!key) throw new Refuse(403, 'face');
    try {
      await checkPasskey(body, key.open, challenge, origin);
    } catch (e) {
      await note(env, 'face', agent);
      throw e;
    }
    await run(env, 'UPDATE passkeys SET used = ? WHERE id = ?', now, key.id);
  }
  if (me.kind === 'half') await note(env, 'in', agent);
  await run(env, "UPDATE sessions SET kind = 'admin', seen = ?, agent = ? WHERE token = ?", now, agent, me.token);
  return reply({ ok: true }, { 'Set-Cookie': cookie(me.raw, LIFE / 1000) });
}

// ---------- Данные ----------
const parse = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
};
async function overview(env) {
  const [list, phones] = await Promise.all([all(env, 'SELECT id, name AS login, role, blocked, unlock, created, seen, summary FROM users ORDER BY seen DESC, id DESC'), devices(env)]);
  const on = Map.groupBy(phones, (p) => p.metadata.u ?? 0);
  return {
    open: await open(env),
    times: await times(env),
    devices: phones.length,
    people: list.map((p) => ({ ...p, blocked: Boolean(p.blocked), unlock: Boolean(p.unlock), summary: parse(p.summary), devices: on.get(p.id)?.length ?? 0 })),
  };
}
async function change(env, me, { id, action, secret, on }) {
  const user = Number.isInteger(id) && await one(env, 'SELECT id, role FROM users WHERE id = ?', id);
  if (!user) throw new Refuse(404, 'nobody');
  // Себя закрыть или удалить нельзя: иначе управлять станет некому.
  if (user.id === me.id && ['block', 'delete'].includes(action)) throw new Refuse(400, 'self');
  if (action === 'password') {
    if (typeof secret !== 'string' || !SECRET.test(secret)) throw new Refuse(400, 'password');
    await setSecret(env, id, secret, me.id === id ? me.token : '');
  } else if (action === 'block') await run(env, 'UPDATE users SET blocked = ? WHERE id = ?', on ? 1 : 0, id);
  else if (action === 'unlock') await run(env, 'UPDATE users SET unlock = ? WHERE id = ?', on ? 1 : 0, id);
  else if (action === 'delete') {
    await env.DB.batch(['DELETE FROM progress WHERE user = ?', 'DELETE FROM sessions WHERE user = ?', 'DELETE FROM users WHERE id = ?'].map((sql) => env.DB.prepare(sql).bind(id)));
    for (const d of await devices(env)) if (d.metadata.u === id) await env.DEVICES.delete(d.name);
  } else throw new Refuse(400, 'action');
  return overview(env);
}

async function work(path, request, url, env, me) {
  const json = async () => await request.json().catch(() => null) ?? {};
  switch (path) {
    case 'GET people': return overview(env);
    case 'GET person': {
      const row = await one(env, 'SELECT data, at FROM progress WHERE user = ?', Number(url.searchParams.get('id')));
      return new Response(row?.data ?? '{}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
    case 'POST person': await create(env, read(await json())); return overview(env);
    case 'POST change': return change(env, me, await json());
    case 'POST open': await setOption(env, 'closed', (await json()).on ? '0' : '1'); return overview(env);
    case 'POST times': await setTimes(env, (await json()).times); return overview(env);
    case 'POST send': {
      const { title, body, to, from } = await json();
      if (![title, body].every((x) => typeof x === 'string' && x.trim() && x.length <= 300)) throw new Refuse(400, 'message');
      return announce(env, { title: title.trim(), body: body.trim(), to: Number.isInteger(to) ? to : null, from: Number.isInteger(from) ? from : 0 });
    }
    case 'GET safety': return {
      keys: await keysOf(env, me.id),
      sessions: (await all(env, "SELECT token, agent, created, seen FROM sessions WHERE kind = 'admin' ORDER BY seen DESC")).map(({ token, ...s }) => ({ ...s, here: token === me.token })),
      log: await all(env, 'SELECT at, what, agent FROM log ORDER BY at DESC LIMIT 30'),
    };
    case 'POST forget': {
      const { id } = await json();
      if ((await keysOf(env, me.id)).length < 2) throw new Refuse(400, 'last');
      await run(env, 'DELETE FROM passkeys WHERE id = ? AND user = ?', String(id), me.id);
      return { ok: true };
    }
    case 'POST others': await run(env, "DELETE FROM sessions WHERE kind IN ('admin', 'half') AND token <> ?", me.token); return { ok: true };
    default: throw new Refuse(404, 'request');
  }
}

export async function admin(request, env) {
  const url = new URL(request.url);
  try {
    if (!url.pathname.startsWith('/admin/api/')) throw new Refuse(404, 'request');
    if (request.method !== 'GET' && request.headers.get('Origin') !== url.origin) throw new Refuse(403, 'origin');
    await prepare(env);
    const path = `${request.method} ${url.pathname.slice('/admin/api/'.length)}`;
    const agent = agentOf(request);
    if (path === 'GET hello') {
      const empty = !await one(env, 'SELECT 1 FROM users');
      const me = await visitor(env, request).catch(() => null);
      return reply({ empty, state: !me || me.kind === 'half' ? 'out' : me.asleep ? 'asleep' : 'in', login: me && me.kind !== 'half' ? me.name : null });
    }
    if (path === 'POST setup') {
      // Самый первый вход: хозяин придумывает логин и пароль. Второй раз это невозможно.
      if (await one(env, 'SELECT 1 FROM users')) throw new Refuse(403, 'wrong');
      const made = await create(env, read(await request.json().catch(() => ({}))));
      if (made.role !== 'admin') throw new Refuse(403, 'wrong');
      return await start(env, made, agent);
    }
    if (path === 'POST password') return await password(env, await request.json().catch(() => ({})), agent, request.headers.get('CF-Connecting-IP') ?? 'unknown');

    const me = await visitor(env, request);
    if (path === 'POST ask') return reply(await ask(env, me.token, me));
    if (path === 'POST face') return await wake(env, me, await request.json().catch(() => ({})), url.origin, agent);
    if (path === 'POST leave') {
      await run(env, 'DELETE FROM sessions WHERE token = ?', me.token);
      return reply({ ok: true }, { 'Set-Cookie': cookie('', 0) });
    }
    if (me.asleep) throw new Refuse(401, 'asleep');
    await run(env, 'UPDATE sessions SET seen = ? WHERE token = ?', Date.now(), me.token);
    const data = await work(path, request, url, env, me);
    return data instanceof Response ? data : reply(data);
  } catch (e) {
    if (!(e instanceof Refuse)) console.error(e.stack ?? e.message);
    return Response.json({ ok: false, why: e instanceof Refuse ? e.message : 'broken' }, { status: e instanceof Refuse ? e.status : 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
