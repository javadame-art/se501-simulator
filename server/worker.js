// Служба курса на Cloudflare: напоминания (reminders.js), аккаунты с прогрессом (accounts.js) и Админка (admin.js и папка public).
import { accounts, who } from './accounts.js';
import { admin } from './admin.js';
import { Refuse } from './db.js';
import { remind, reminders } from './reminders.js';

async function answer(request, env) {
  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/') return { name: 'Служба курса Software Engineering', ok: true };
  // Менять что-либо можно только с сайта курса.
  if (request.method !== 'GET' && request.headers.get('Origin') !== env.SITE) throw new Refuse(403, 'origin');
  const done = await accounts(request, url, env);
  if (done) return done;
  // Если человек вошёл в аккаунт, его устройство связывается с ним: тогда из Админки можно написать именно ему.
  const user = url.pathname === '/on' && request.headers.has('Authorization') ? (await who(env, request).catch(() => null))?.id : undefined;
  const result = await reminders(request.method, url.pathname, request.method === 'POST' ? await request.json().catch(() => null) : null, env, user);
  if (!result) throw new Refuse(400, 'request');
  return result;
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/admin/')) return admin(request, env);
    const headers = {
      'Access-Control-Allow-Origin': env.SITE,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT',
      'Access-Control-Expose-Headers': 'X-Rev, X-Unlock',
      'Access-Control-Max-Age': '86400',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    try {
      const data = await answer(request, env);
      if (!(data instanceof Response)) return Response.json(data, { headers });
      for (const [name, value] of Object.entries(headers)) data.headers.set(name, value);
      return data;
    } catch (e) {
      if (e instanceof Refuse) return Response.json({ ok: false, why: e.message }, { status: e.status, headers });
      console.error(e.stack ?? e.message);
      return Response.json({ ok: false, why: 'broken' }, { status: 500, headers });
    }
  },
  scheduled: (event, env, ctx) => ctx.waitUntil(remind(env, event.scheduledTime)),
};
