// Напоминания. Закрытое приложение не может проснуться само, поэтому его будит этот код.
// Он знает только адрес устройства для уведомлений, часовой пояс и выбранное время. Прогресс он не видит:
// текст напоминания составляет само приложение на телефоне (sw.js).
import { from64, join, text, to64 } from './bytes.js';
import { Refuse, option, prepare, setOption } from './db.js';

/** Три напоминания: утреннее, дневное и вечернее. Номер это час по умолчанию, настоящий час и выключатель задаются в Админке. */
export const SLOTS = [10, 16, 20];
const GROUPS = 10; // группа = минута часа, см. расписание в wrangler.jsonc
const AT_ONCE = 45; // на бесплатном тарифе за один запуск можно отправить не больше 50 запросов
const LIFE = 3 * 3600; // телефон был выключен: через три часа напоминание уже не нужно
/** Настоящие службы уведомлений Apple, Google, Mozilla и Microsoft. На другие адреса ничего не отправляем. */
const SERVICES = /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|jmt17\.google\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\//;

// ---------- Ключи ----------
// Ключом служба доказывает Apple и Google, что напоминание отправила именно она. Она создаёт его сама при первом обращении.
// Ключ не заменяется никогда: устройство принимает напоминания только с тем ключом, с которым их включили.
const CURVE = { name: 'ECDSA', namedCurve: 'P-256' };
async function keys(env) {
  const { keys: list } = await env.DEVICES.list({ prefix: 'key:' });
  return new Map(list.map((k) => [k.name.slice(4), k.metadata]));
}
async function publicKey(env) {
  const [first] = [...(await keys(env)).keys()].sort();
  if (first) return first;
  const pair = await crypto.subtle.generateKey(CURVE, true, ['sign', 'verify']);
  const { d, x, y } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const open = to64(await crypto.subtle.exportKey('raw', pair.publicKey));
  await env.DEVICES.put(`key:${open}`, '', { metadata: { d, x, y } });
  return open;
}

/** Подпись для службы уведомлений (VAPID). Одна на службу и ключ, хватает на весь запуск. */
function signer(env, known) {
  const ready = new Map();
  return (origin, key) => {
    const id = `${origin} ${key}`;
    if (!ready.has(id)) {
      ready.set(id, (async () => {
        const secret = known.get(key);
        if (!secret) throw new Error('ключ не найден');
        const sign = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', ...secret }, CURVE, false, ['sign']);
        const part = (x) => to64(text.encode(JSON.stringify(x)));
        const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.SITE })}`;
        return `vapid t=${body}.${to64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, sign, text.encode(body)))}, k=${key}`;
      })());
    }
    return ready.get(id);
  };
}

/** Шифрует сообщение так, что прочитать его может только это устройство (RFC 8291, aes128gcm). */
export async function encrypt(message, { p, a }) {
  const device = from64(p);
  const own = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const open = new Uint8Array(await crypto.subtle.exportKey('raw', own.publicKey));
  const theirs = await crypto.subtle.importKey('raw', device, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, own.privateKey, 256);
  const derive = async (secret, salt, info, length) => {
    const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
  };
  const seed = await derive(shared, from64(a), join(text.encode('WebPush: info\0'), device, open), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await derive(seed, salt, text.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const nonce = await derive(seed, salt, text.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(text.encode(message), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, open.length]), open, body);
}

/** Отправляет одно напоминание. Возвращает код ответа: 404 и 410 значат, что приложение удалили или напоминания выключили. */
async function send(device, message, sign, life = LIFE) {
  const r = await fetch(device.e, {
    method: 'POST',
    headers: {
      Authorization: await sign(new URL(device.e).origin, device.k),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(life),
      ...(message.title ? {} : { Topic: 'study' }),
      Urgency: 'normal',
    },
    body: await encrypt(JSON.stringify(message), device),
  });
  await r.body?.cancel();
  return r.status;
}

// ---------- Устройства ----------
/** Проверяет, что прислало приложение, и оставляет только нужное. */
function readDevice({ subscription, key, zone, hours } = {}) {
  const e = subscription?.endpoint;
  const p = subscription?.keys?.p256dh;
  const a = subscription?.keys?.auth;
  const code = /^[\w-]+$/;
  if (typeof e !== 'string' || e.length > 600 || !SERVICES.test(e)) return null;
  if (![p, a, key].every((x) => typeof x === 'string' && x.length < 120 && code.test(x))) return null;
  let z = 'Asia/Baku';
  try {
    if (typeof zone === 'string' && zone.length < 50) z = new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    /* незнакомый часовой пояс: остаётся Баку */
  }
  return { e, p, a, k: key, z, h: SLOTS.filter((x) => Array.isArray(hours) && hours.includes(x)) };
}
async function place(endpoint) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(endpoint)));
  return `d:${hash[0] % GROUPS}:${to64(hash)}`;
}
const hourIn = (zone, time) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(time));

/** { 10: { on, hour }, … } */
export async function times(env) {
  await prepare(env);
  const saved = JSON.parse(await option(env, 'times') ?? '{}');
  return Object.fromEntries(SLOTS.map((x) => [x, { on: saved[x]?.on ?? true, hour: saved[x]?.hour ?? x }]));
}
export async function setTimes(env, next) {
  const good = SLOTS.every((x) => Number.isInteger(next?.[x]?.hour) && next[x].hour >= 0 && next[x].hour < 24) && new Set(SLOTS.map((x) => next[x].hour)).size === SLOTS.length;
  if (!good) throw new Refuse(400, 'times');
  await setOption(env, 'times', JSON.stringify(Object.fromEntries(SLOTS.map((x) => [x, { on: Boolean(next[x].on), hour: next[x].hour }]))));
}

export async function remind(env, time) {
  const minute = new Date(time).getUTCMinutes();
  const plan = await times(env);
  const { keys: list } = await env.DEVICES.list({ prefix: `d:${minute}:` });
  const clock = new Map();
  const due = list.map(({ name, metadata: device }) => {
    if (!clock.has(device.z)) clock.set(device.z, hourIn(device.z, time));
    return { name, device, hour: device.h.find((x) => plan[x]?.on && plan[x].hour === clock.get(device.z)) };
  }).filter(({ hour }) => hour);
  if (!due.length) return;
  const sign = signer(env, await keys(env));
  const result = {};
  await Promise.all(due.slice(0, AT_ONCE).map(async ({ name, device, hour }) => {
    const status = await send(device, { hour }, sign).catch((e) => e.message);
    result[status] = (result[status] ?? 0) + 1;
    if (status === 404 || status === 410) await env.DEVICES.delete(name);
  }));
  console.log(JSON.stringify({ minute, due: due.length, result }));
}

/** Все устройства с напоминаниями. */
export async function devices(env) {
  const found = [];
  let cursor;
  do {
    const part = await env.DEVICES.list({ prefix: 'd:', cursor });
    found.push(...part.keys);
    cursor = part.list_complete ? null : part.cursor;
  } while (cursor);
  return found;
}
const BY = 15; // шифрование занимает время, поэтому своё сообщение уходит небольшими частями
/** Своё сообщение из Админки всем или одному человеку. from: сколько устройств уже обработано. */
export async function announce(env, { title, body, to, from = 0 }) {
  const list = (await devices(env)).filter(({ metadata: d }) => !to || d.u === to);
  const sign = signer(env, await keys(env));
  const result = await Promise.all(list.slice(from, from + BY).map(async ({ name, metadata }) => {
    const status = await send(metadata, { title, body }, sign, 24 * 3600).catch(() => 0);
    if (status === 404 || status === 410) await env.DEVICES.delete(name);
    return status >= 200 && status < 300;
  }));
  return { sent: result.filter(Boolean).length, next: from + BY < list.length ? from + BY : null, all: list.length };
}

/** Ответы приложению: ключ службы, включить, выключить, прислать пробное. */
export async function reminders(method, path, body, env, user) {
  if (method === 'GET') return path === '/key' ? { key: await publicKey(env) } : path === '/times' ? { times: await times(env) } : null;
  if (path === '/off') {
    if (typeof body?.endpoint !== 'string') return null;
    await env.DEVICES.delete(await place(body.endpoint));
    return { ok: true };
  }
  const device = ['/on', '/test'].includes(path) && readDevice(body ?? {});
  if (!device) return null;
  if (path === '/on') {
    await env.DEVICES.put(await place(device.e), '', { metadata: user ? { ...device, u: user } : device });
    return { ok: true };
  }
  const status = await send(device, { hour: 'test' }, signer(env, await keys(env)));
  return { ok: status < 300, status };
}
