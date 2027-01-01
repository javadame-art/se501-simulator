// Сайт в памяти устройства: запускает sw.js и рассказывает, сколько уже скачано.
import { h, toast } from './dom.js';

const LATER = 30 * 60e3; // приложение на телефоне может неделями не закрываться, поэтому проверяем и при возвращении
const supported = 'serviceWorker' in navigator && location.protocol.startsWith('http');
// На своём компьютере файлы меняются постоянно, там память мешала бы. Проверить её можно по адресу с ?sw.
const allowed = supported && (!/^(localhost|127\.|\[::1\])/.test(location.hostname) || new URLSearchParams(location.search).has('sw'));

/** state: off, loading, ready, saved (новую версию проверить не вышло, но старая на месте), error. */
export const offline = { state: allowed ? 'loading' : 'off', done: 0, size: 0 };
const watchers = new Set();
export function onOffline(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}
const change = (data) => {
  Object.assign(offline, data);
  watchers.forEach((fn) => fn());
};

const SILENCE = 40e3;
let checked = 0;
let silence = 0;
export async function checkUpdate() {
  if (!allowed) return;
  checked = Date.now();
  change({ state: 'loading', done: 0 });
  try {
    const { active } = await navigator.serviceWorker.ready;
    const { port1, port2 } = new MessageChannel();
    // Телефон может остановить загрузку в фоне. Тогда показываем кнопку, а скачанное не пропадает.
    const wait = () => {
      clearTimeout(silence);
      silence = setTimeout(() => offline.state === 'loading' && change({ state: 'error' }), SILENCE);
    };
    wait();
    port1.onmessage = ({ data }) => {
      change(data);
      if (!data.end) return wait();
      clearTimeout(silence);
      port1.close();
      if (data.first) toast('Уроки сохранены на этом устройстве. Теперь сайт работает без интернета.', 'ok');
      else if (data.changed) toast('Сайт обновился', '', h('button.link', { type: 'button', onclick: () => location.reload() }, 'Показать новое'));
    };
    active.postMessage('update', [port2]);
  } catch {
    change({ state: 'error' });
  }
}

export async function startOffline() {
  if (!allowed) return;
  try {
    await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    // Просим не чистить память. Только в приложении с экрана «Домой»: в обычной вкладке браузер может показать вопрос.
    if (matchMedia('(display-mode: standalone)').matches) navigator.storage?.persist?.().catch(() => {});
    await checkUpdate();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - checked > LATER) checkUpdate();
    });
  } catch {
    change({ state: 'off' });
  }
}
