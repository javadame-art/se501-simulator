// Память устройства: сайт один раз скачивается целиком, потом открывается без интернета.
// Список файлов лежит в files.json (его делает tools/make-files.mjs). Докачиваются только файлы, у которых изменился отпечаток.
const BASE = new URL('./', self.location).href;
const FILES = 'se501-files-';
const META = 'se501-meta';
const ACTIVE = `${BASE}active.json`;
const LINES = 6; // сколько файлов качаем одновременно

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

let known = null;
/** Сохранённая версия сайта: { version, files, name } или null. Читаем один раз, а не на каждый файл. */
const active = () => (known ??= caches.open(META).then((c) => c.match(ACTIVE)).then((r) => r?.json() ?? null));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !request.url.startsWith(BASE) || request.headers.has('range')) return;
  const path = request.url.slice(BASE.length).split(/[?#]/)[0] || 'index.html';
  if (path === 'files.json' || path === 'sw.js') return;
  e.respondWith((async () => {
    const now = await active();
    const saved = now?.files[path] && await (await caches.open(now.name)).match(BASE + path);
    return saved || fetch(request);
  })());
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
  const now = await active();
  const paths = Object.keys(next.files);
  const size = sizeOf(next.files);
  if (now?.version === next.version) return { state: 'ready', changed: 0, size };
  const name = FILES + next.version;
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
  known = Promise.resolve(saved);
  for (const key of await caches.keys()) if (key.startsWith(FILES) && key !== name) await caches.delete(key);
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
      const now = await active(); // проверить не вышло, но сохранённая версия работает
      return now ? { state: 'saved', size: sizeOf(now.files) } : { state: 'error' };
    })
    .then((result) => {
      listeners.forEach((p) => p.postMessage({ ...result, end: true }));
      listeners.clear();
      running = null;
    });
  e.waitUntil(running);
});
