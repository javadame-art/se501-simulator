// Аккаунты учеников. Хранятся логин, отпечаток пароля и прогресс. Сам пароль сюда не приходит:
// приложение превращает его в длинный ключ ещё на устройстве (js/core/account.js), а здесь лежит только отпечаток этого ключа.
import { random, sha } from './bytes.js';
import { Refuse, SECRET, count, create, guard, one, open, prepare, print, read, run, same, setSecret } from './db.js';

const BIG = 1.5e6; // больше прогресс не бывает, а строка базы вмещает 2 МБ

// ---------- Вход ----------
async function session(env, user) {
  const token = random(32);
  await run(env, "INSERT INTO sessions (token, user, kind, created, seen) VALUES (?1, ?2, 'app', ?3, ?3)", await sha(token), user.id, Date.now());
  return { token, login: user.name, role: user.role, unlock: Boolean(user.unlock) };
}
async function join(env, body, from) {
  const person = read(body);
  // Первый аккаунт создаёт хозяин курса в Админке, до этого регистрации нет.
  if (!await open(env) || !await one(env, 'SELECT 1 FROM users')) throw new Refuse(403, 'closed');
  await guard(env, `join ${from}`, 60); // вся группа может сидеть в одной сети
  await count(env, `join ${from}`, 60);
  return session(env, await create(env, person));
}
async function enter(env, body, from) {
  const { login, secret } = read(body);
  await guard(env, `login ${login}`, 10);
  await guard(env, `from ${from}`, 60);
  const user = await one(env, 'SELECT id, name, salt, secret, role, blocked, unlock FROM users WHERE login = ?', login);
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
export async function who(env, request) {
  const token = /^Bearer ([\w-]{43})$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  const key = token && await sha(token);
  const user = key && await one(env, "SELECT u.id, u.login, u.name, u.role, u.salt, u.secret, u.blocked, u.unlock FROM sessions s JOIN users u ON u.id = s.user WHERE s.token = ? AND s.kind = 'app'", key);
  if (!user || user.blocked) throw new Refuse(401, user ? 'blocked' : 'session');
  return { ...user, key };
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

/** Все адреса, которые относятся к аккаунтам. null: адрес не наш. */
export async function accounts(request, url, env) {
  const path = `${request.method} ${url.pathname}`;
  const from = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const json = () => request.json().catch(() => ({})).then((x) => x ?? {});
  const known = ['GET /hello', 'POST /join', 'POST /login', 'POST /logout', 'POST /password', 'GET /progress', 'PUT /progress'];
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
  const answer = path === 'GET /progress' ? await give(env, me, Number(url.searchParams.get('rev') ?? -1)) : await take(env, me, Number(url.searchParams.get('base')), await request.text());
  answer.headers.set('X-Unlock', String(me.unlock)); // можно ли человеку включать режим умника
  return answer;
}
