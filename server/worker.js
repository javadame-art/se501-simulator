// Служба напоминаний. Закрытое приложение не может проснуться само, поэтому его будит этот код на Cloudflare.
// Он знает только адрес устройства для уведомлений, часовой пояс и выбранное время. Прогресс он не видит:
// текст напоминания составляет само приложение на телефоне (sw.js).

export const HOURS = [10, 16, 20];
const GROUPS = 10; // группа = минута часа, см. расписание в wrangler.jsonc
const AT_ONCE = 45; // на бесплатном тарифе за один запуск можно отправить не больше 50 запросов
const LIFE = 3 * 3600; // телефон был выключен: через три часа напоминание уже не нужно
/** Настоящие службы уведомлений Apple, Google, Mozilla и Microsoft. На другие адреса ничего не отправляем. */
const SERVICES = /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|jmt17\.google\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\//;

const text = new TextEncoder();
const join = (...parts) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
};
const to64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const from64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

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
async function send(device, hour, sign) {
  const r = await fetch(device.e, {
    method: 'POST',
    headers: {
      Authorization: await sign(new URL(device.e).origin, device.k),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(LIFE),
      Topic: 'study',
      Urgency: 'normal',
    },
    body: await encrypt(JSON.stringify({ hour }), device),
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
  return { e, p, a, k: key, z, h: HOURS.filter((x) => Array.isArray(hours) && hours.includes(x)) };
}
async function place(endpoint) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(endpoint)));
  return `d:${hash[0] % GROUPS}:${to64(hash)}`;
}
const hourIn = (zone, time) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(time));

async function remind(env, time) {
  const minute = new Date(time).getUTCMinutes();
  const { keys: list } = await env.DEVICES.list({ prefix: `d:${minute}:` });
  const clock = new Map();
  const due = list.map(({ name, metadata: device }) => {
    if (!clock.has(device.z)) clock.set(device.z, hourIn(device.z, time));
    return { name, device, hour: clock.get(device.z) };
  }).filter(({ device, hour }) => device.h.includes(hour));
  if (!due.length) return;
  const sign = signer(env, await keys(env));
  const result = {};
  await Promise.all(due.slice(0, AT_ONCE).map(async ({ name, device, hour }) => {
    const status = await send(device, hour, sign).catch((e) => e.message);
    result[status] = (result[status] ?? 0) + 1;
    if (status === 404 || status === 410) await env.DEVICES.delete(name);
  }));
  console.log(JSON.stringify({ minute, due: due.length, result }));
}

// ---------- Ответы приложению ----------
async function answer(request, env) {
  const { pathname } = new URL(request.url);
  if (request.method === 'GET' && pathname === '/key') return { key: await publicKey(env) };
  if (request.method === 'GET') return { name: 'Напоминания Software Engineering', ok: true };
  if (request.method !== 'POST' || request.headers.get('Origin') !== env.SITE) return null;
  const body = await request.json().catch(() => null);
  if (pathname === '/off') {
    if (typeof body?.endpoint !== 'string') return null;
    await env.DEVICES.delete(await place(body.endpoint));
    return { ok: true };
  }
  const device = readDevice(body ?? {});
  if (!device) return null;
  if (pathname === '/on') {
    await env.DEVICES.put(await place(device.e), '', { metadata: device });
    return { ok: true };
  }
  if (pathname === '/test') {
    const status = await send(device, 'test', signer(env, await keys(env)));
    return { ok: status < 300, status };
  }
  return null;
}

export default {
  async fetch(request, env) {
    const headers = { 'Access-Control-Allow-Origin': env.SITE, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    try {
      const data = await answer(request, env);
      return Response.json(data ?? { ok: false }, { status: data ? 200 : 400, headers });
    } catch (e) {
      console.error(e.message);
      return Response.json({ ok: false }, { status: 500, headers });
    }
  },
  scheduled: (event, env, ctx) => ctx.waitUntil(remind(env, event.scheduledTime)),
};
