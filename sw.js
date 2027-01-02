// Работает, даже когда приложение закрыто: хранит сайт на устройстве и показывает напоминания.
//
// Память устройства: сайт один раз скачивается целиком, потом открывается без интернета.
// Список файлов лежит в files.json (его делает tools/make-files.mjs). Докачиваются только файлы, у которых изменился отпечаток.
const BASE = new URL('./', self.location).href;
const FILES = 'se501-files-';
const META = 'se501-meta';
const ACTIVE = `${BASE}active.json`;
const LINES = 6; // сколько файлов качаем одновременно

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

/** Сохранённая версия сайта: { version, files, name } или null. */
const stored = async () => (await (await caches.open(META)).match(ACTIVE))?.json() ?? null;
let known = null;
/** Версия, из которой открыта страница. Меняется только вместе со страницей: программа и оформление всегда из одной версии. */
const active = () => (known ??= stored());
/** Прежние версии больше не нужны: страница уже открывается из новой. */
async function tidy() {
  const now = await active();
  if (now) for (const key of await caches.keys()) if (key.startsWith(FILES) && key !== now.name && key !== building) await caches.delete(key);
}
let building = ''; // версия, которая сейчас скачивается

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(BASE) || request.headers.has('range')) return;
  const path = request.url.slice(BASE.length).split(/[?#]/)[0] || 'index.html';
  if (path === 'files.json' || path === 'sw.js') return;
  const opens = request.mode === 'navigate' && path === 'index.html';
  if (opens) known = null;
  e.respondWith((async () => {
    const now = await active();
    const saved = now?.files[path] && await (await caches.open(now.name)).match(BASE + path);
    if (saved) return saved;
    // Пока сайт не скачан целиком, спрашиваем сервер про каждый файл. Иначе браузер до десяти минут отдаёт старые копии и смешивает их с новыми.
    if (request.mode === 'navigate' && !opens) return fetch(request);
    const r = await fetch(request.url, { cache: 'no-cache' });
    const headers = new Headers(r.headers);
    headers.set('Cache-Control', 'no-cache'); // и сам браузер не должен брать эту копию в следующий раз без спроса
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
  })());
  if (opens) e.waitUntil(tidy());
});

async function print(buffer) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  return [...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Скачивает файл и сверяет отпечаток: сразу после обновления GitHub может ещё отдавать старую копию. */
async function download(path, want) {
  for (const cache of ['default', 'reload']) {
    const r = await fetch(BASE + path, { cache });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    const body = await r.arrayBuffer();
    if (await print(body) === want) return new Response(body, { headers: { 'Content-Type': r.headers.get('Content-Type') ?? 'application/octet-stream' } });
  }
  throw new Error(`${path}: новая версия ещё не готова`);
}

const sizeOf = (files) => Object.values(files).reduce((sum, [, bytes]) => sum + bytes, 0);

/** Новая версия собирается рядом со старой и включается, только когда скачана вся. Прерванная загрузка продолжится с того же места. */
async function update(tell) {
  const next = await (await fetch(`${BASE}files.json`, { cache: 'no-store' })).json();
  const now = await stored();
  const paths = Object.keys(next.files);
  const size = sizeOf(next.files);
  if (now?.version === next.version) return { state: 'ready', changed: 0, size };
  const name = FILES + next.version;
  building = name;
  const [fresh, old] = [await caches.open(name), now && await caches.open(now.name)];
  let done = 0;
  let changed = 0;
  const queue = [...paths];
  await Promise.all(Array.from({ length: LINES }, async () => {
    for (let path = queue.shift(); path; path = queue.shift()) {
      const [want, bytes] = next.files[path];
      const url = BASE + path;
      if (!await fresh.match(url)) {
        const same = now?.files[path]?.[0] === want && await old.match(url);
        if (!same) changed++;
        await fresh.put(url, same || await download(path, want));
      }
      done += bytes;
      tell({ state: 'loading', done, size });
    }
  }));
  const saved = { version: next.version, files: next.files, name };
  await (await caches.open(META)).put(ACTIVE, new Response(JSON.stringify(saved)));
  return { state: 'ready', changed, size, first: !now };
}

let running = null;
const listeners = new Set();
self.addEventListener('message', (e) => {
  if (e.data !== 'update') return;
  const port = e.ports[0];
  listeners.add(port);
  running ??= update((data) => listeners.forEach((p) => p.postMessage(data)))
    .catch(async () => {
      const now = await stored(); // проверить не вышло, но сохранённая версия работает
      return now ? { state: 'saved', size: sizeOf(now.files) } : { state: 'error' };
    })
    .then((result) => {
      listeners.forEach((p) => p.postMessage({ ...result, end: true }));
      listeners.clear();
      running = null;
    });
  e.waitUntil(running);
});

// ---------- Напоминания ----------
// Будит служба из папки server: она присылает только номер напоминания (10, 16 или 20). Тексты заранее сохранило приложение (js/core/reminders.js).
const PLAN = `${BASE}plan.json`;
const TOLD = `${BASE}told.json`; // о какой версии сайта уже сказали
const WAIT = 5000;
const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Новый урок или обновление. Об одной версии говорим один раз, а про обычное обновление только днём. */
async function news(plan, hour) {
  const load = async (path) => (await fetch(BASE + path, { cache: 'no-store', signal: AbortSignal.timeout(WAIT) })).json();
  const now = await stored();
  const meta = await caches.open(META);
  const next = await load('files.json');
  const told = await (await meta.match(TOLD))?.json();
  if (!now || next.version === now.version || told === next.version) return null;
  const { lessons } = await load(`content/${plan.lang === 'ru' ? '' : `${plan.lang}/`}outline.json`);
  const fresh = lessons.filter((l) => !plan.lessons.includes(l.id));
  if (!fresh.length && hour !== 16) return null;
  await meta.put(TOLD, new Response(JSON.stringify(next.version)));
  return fresh.length ? { ...plan.lesson, body: fresh.map((l) => l.title).join(', ') } : plan.update;
}

/** Утром зовём продолжить, днём доделать, вечером позаниматься. Кто давно не заходил, получает приглашение вернуться. */
function choose(plan, hour) {
  const now = new Date();
  const day = (back) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - back));
  const silent = (now - plan.seen) / 3600e3; // сколько часов приложение не открывали
  if (plan.day === day(0) && hour === 20) return plan.done;
  if (silent >= 72) return hour === 20 ? plan.evening[now.getDate() % plan.evening.length] : plan.long;
  if (hour === 10) return silent >= 24 ? plan.away : plan.task ?? plan.next;
  if (hour === 16) return plan.finish;
  if (plan.day === day(1)) return plan.streak;
  return silent >= 24 ? plan.away : plan.task ?? plan.evening[now.getDate() % plan.evening.length];
}

async function remind(hour) {
  let note = { title: 'Время позаниматься', body: 'Открой приложение и продолжи с того же места.', url: '' };
  let plan = null;
  try {
    plan = await (await (await caches.open(META)).match(PLAN))?.json();
    if (plan) note = hour === 'test' ? plan.test : await news(plan, hour).catch(() => null) ?? choose(plan, hour);
  } catch {
    /* показать что-то нужно в любом случае: за молчание iPhone отключает уведомления */
  }
  // Один общий tag: новое напоминание заменяет старое, они не копятся.
  await self.registration.showNotification(note.title, { body: note.body, lang: plan?.lang ?? 'ru', tag: 'study', renotify: true, icon: `${BASE}assets/icons/app-192.png`, data: { url: note.url } });
}
self.addEventListener('push', (e) => {
  let data = { hour: 20 };
  try {
    data = e.data.json();
  } catch {
    /* без данных: обычное вечернее напоминание */
  }
  // Сообщение из Админки показываем как есть. Оно не заменяет напоминание и не заменяется им.
  e.waitUntil(data.title
    ? self.registration.showNotification(data.title, { body: data.body, tag: `message-${Date.now()}`, icon: `${BASE}assets/icons/app-192.png`, data: { url: '#home' } })
    : remind(data.hour));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url ?? '';
  e.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((w) => w.url.startsWith(BASE) && !w.url.startsWith(`${BASE}app/`));
    if (!open) return self.clients.openWindow(BASE + url);
    await open.focus().catch(() => {});
    open.postMessage({ open: url });
  })());
});
