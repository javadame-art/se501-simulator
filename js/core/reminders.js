// Напоминания: включение на этом устройстве и тексты. Закрытое приложение три раза в день будит служба из папки server,
// а что показать, решает sw.js: он берёт готовые тексты, которые приложение заранее сохранило в keepPlan().
import { service } from './config.js';
import { course, partsOf } from './content.js';
import { plural } from './dom.js';
import { lang, t } from './i18n.js';
import { offline } from './offline.js';
import { partProgress, trail } from './progress.js';
import { href } from './router.js';
import { session } from './session.js';
import { store } from './store.js';

const HOURS = 'se501.reminders.times';
/** Часы задаются в Админке. hour это постоянный номер напоминания, at настоящий час. */
const planned = (() => {
  try {
    return JSON.parse(localStorage.getItem(HOURS) ?? '{}');
  } catch {
    return {};
  }
})();
const NOTES = { 10: 'Продолжить урок.', 16: 'Доделать тест или повторить ошибки. Здесь же скажем про обновление.', 20: 'Время позаниматься.' };
export const remindTimes = () => [10, 16, 20].map((hour) => ({ hour, at: planned[hour]?.hour ?? hour, on: planned[hour]?.on ?? true, note: NOTES[hour] })).filter((x) => x.on).sort((a, b) => a.at - b.at);
/** Узнаёт часы у службы. Возвращает true, если они изменились. */
export async function loadTimes() {
  const before = JSON.stringify(planned);
  const { times } = await ask('/times');
  Object.assign(planned, times);
  localStorage.setItem(HOURS, JSON.stringify(planned));
  return JSON.stringify(planned) !== before;
}

// ---------- Тексты ----------
const note = (title, body, url) => ({ title: t(title), body: t(body), url });
const lessonName = (l) => `Урок ${l.number}. ${l.title}`;

const skippedNote = (lesson, step) => note('Доделай пропущенное задание', `${t(lessonName(lesson))}. «${step.title}».`, href('lesson', lesson.id, step.id));

function continueNote(now) {
  if (!now) return note('Все уроки пройдены', 'Повтори слабые темы в тренажёре.', href('trainer'));
  const { lesson, kind, part, p } = now;
  if (kind === 'quiz') return note('Остались вопросы урока', `${t(lessonName(lesson))}.`, href('lesson', lesson.id, 'quiz'));
  if (kind === 'test') return note('Остался тест урока', `${t(lessonName(lesson))}.`, href('test', lesson.id));
  const step = part.steps.find((s) => !store.isDone(lesson.id, s.id) && !store.isSkipped(lesson.id, s.id));
  if (!step) return skippedNote(lesson, p.skipped[0] ?? part.steps[0]);
  return note(!store.lastDay ? 'Начни первый урок' : 'Продолжи урок', `${t(lessonName(lesson))}. ${t('Дальше')}: «${step.title}», ${t('осталось')} ${plural(p.left, 'шаг', 'шага', 'шагов')}.`, href('lesson', lesson.id, step.id));
}

/** Задание открыли, но не выполнили. */
function taskNote() {
  const { last } = store;
  const lesson = last && course.lessons.find((l) => l.id === last.lesson);
  const step = lesson?.steps.find((s) => s.id === last.step);
  if (!step?.practice || store.isDone(lesson.id, step.id) || store.isSkipped(lesson.id, step.id)) return null;
  return note('Доделай задание', `${t(lessonName(lesson))}. «${step.title}»: ${t('место сохранено.')}`, href('lesson', lesson.id, step.id));
}

/** Что осталось недоделанным: вопросы и тесты пройденных уроков, пропущенные задания, ошибки. */
function finishNote({ nodes, open }) {
  const ready = (l) => open.has(l) && partsOf(l).every((part) => partProgress(l, part).left === 0);
  const test = nodes.find((n) => n.kind !== 'part' && !n.passed && (n.result || ready(n.lesson)));
  if (test) {
    const best = test.result ? ` ${t(`Лучший результат ${test.result.best}%, нужно 70%.`)}` : '';
    return note('Доделай тест', `${t(lessonName(test.lesson))}.${best}`, test.kind === 'quiz' ? href('lesson', test.lesson.id, 'quiz') : href('test', test.lesson.id));
  }
  for (const lesson of open) {
    const step = lesson.steps.find((s) => store.isSkipped(lesson.id, s.id));
    if (step) return skippedNote(lesson, step);
  }
  const weak = Object.values(store.terms).filter((x) => x.wrong > 0 && x.box < 3).length;
  if (weak) return note('Повтори ошибки', `${t('В тренажёре ждёт')} ${plural(weak, 'термин', 'термина', 'терминов')}.`, href('trainer'));
  return note('Пять минут практики', 'Короткие подходы лучше одного длинного. Открой тренажёр.', href('trainer'));
}

/** Все тексты на ближайшие дни. Какой из них показать, решает sw.js: смотрит на час, давно ли заходили и занимались ли сегодня. */
export function makePlan() {
  const way = trail();
  const place = continueNote(way.now);
  const evening = (body) => ({ ...note('Время позаниматься', body, place.url) });
  const { count } = store.streak;
  return {
    lang: lang(),
    lessons: course.lessons.map((l) => l.id),
    day: store.lastDay,
    seen: Date.now(),
    next: place,
    task: taskNote(),
    away: { ...place, title: t('Тебя ждёт следующая работа') },
    long: { ...place, title: t('Возвращайся, место сохранено') },
    finish: finishNote(way),
    streak: evening(`${t('Дней подряд')}: ${count}. ${t('Сделай один шаг, и серия продолжится.')}`),
    evening: ['Хватит и пяти минут. Место в уроке сохранено.', 'Один короткий шаг сегодня легче, чем пять завтра.', 'Продолжим с того же места?'].map(evening),
    done: note('На сегодня план выполнен', 'Хорошая работа. Если есть время, повтори слабые темы в тренажёре.', href('trainer')),
    lesson: note('Появился новый урок', '', href('home')),
    update: note('Сайт обновился', 'Открой и посмотри, что нового.', href('home')),
    test: note('Напоминания работают', 'Вот так они будут выглядеть.', href('home')),
  };
}

let timer = 0;
/** Сохраняет тексты туда, откуда их прочитает sw.js. Прогресс с устройства никуда не уходит. */
export function keepPlan() {
  if (!saved()) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      await (await caches.open('se501-meta')).put(new URL('plan.json', document.baseURI).href, Response.json(makePlan()));
    } catch {
      /* память недоступна: придёт общий текст */
    }
  }, 400);
}

// ---------- Включение ----------
const KEY = 'se501.reminders.v1'; // отдельно от прогресса: на другом устройстве напоминания включают заново
const saved = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
};
const save = (data) => localStorage.setItem(KEY, JSON.stringify(data));

const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** none: здесь нельзя, install: сначала поставить на экран «Домой», denied: запрещены в телефоне, off, on. */
export function remindState() {
  if (!service || offline.state === 'off') return 'none';
  if (!('PushManager' in window) || !('Notification' in window)) return apple && !standalone() ? 'install' : 'none';
  if (Notification.permission === 'denied') return 'denied';
  return saved()?.hours?.length && Notification.permission === 'granted' ? 'on' : 'off';
}
export const remindHours = () => saved()?.hours ?? [];

async function ask(path, body) {
  const token = session.account?.token; // с аккаунтом из Админки можно написать именно этому человеку
  const r = await fetch(service + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) } : {});
  const data = await r.json();
  if (!r.ok || data.ok === false) throw new Error(`Служба напоминаний ответила ${data.status ?? r.status}`);
  return data;
}
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Подписка этого устройства. Она привязана к ключу службы, поэтому ключ запоминаем вместе с ней. */
async function subscribe() {
  const { pushManager } = await navigator.serviceWorker.ready;
  const old = await pushManager.getSubscription();
  const known = saved()?.key;
  if (old && known) return { subscription: old, key: known };
  await old?.unsubscribe();
  const { key } = await ask('/key');
  return { subscription: await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }), key };
}
async function register(hours) {
  const { subscription, key } = await subscribe();
  await ask('/on', { subscription, key, zone: zone(), hours });
  save({ key, hours, endpoint: subscription.endpoint, zone: zone(), who: session.account?.login, at: Date.now() });
  keepPlan();
}

/** Вызывать сразу по нажатию: иначе iPhone не покажет вопрос про уведомления. */
export async function remindOn(hours = [10, 16, 20]) {
  if (await Notification.requestPermission() !== 'granted') return false;
  await register(hours);
  return true;
}
export async function remindOff() {
  if (!saved()) return; // здесь напоминания не включали
  const { pushManager } = await navigator.serviceWorker.ready;
  const subscription = await pushManager.getSubscription();
  localStorage.removeItem(KEY);
  if (!subscription) return;
  await ask('/off', { endpoint: subscription.endpoint }).catch(() => {}); // без связи служба сама забудет устройство: адрес уже не работает
  await subscription.unsubscribe();
}
export async function remindTest() {
  const { subscription, key } = await subscribe();
  await ask('/test', { subscription, key });
}

const WEEK = 7 * 24 * 3600e3;
/** При запуске: адрес устройства или часовой пояс могли измениться, тогда сообщаем службе новые. */
export async function startReminders() {
  navigator.serviceWorker?.addEventListener('message', ({ data }) => {
    if (typeof data?.open === 'string') location.hash = data.open;
  });
  if (remindState() !== 'on') return;
  keepPlan();
  try {
    const was = saved();
    const now = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (now?.endpoint !== was.endpoint || was.zone !== zone() || was.who !== session.account?.login || Date.now() - was.at > WEEK) await register(was.hours);
  } catch {
    /* нет связи: попробуем при следующем запуске */
  }
}

const LATER = 'se501.reminders.later';
/** Предложение на главной: один раз, только в приложении с экрана «Домой» и когда занятия уже начались. */
export const shouldOffer = () => remindState() === 'off' && standalone() && Boolean(store.lastDay) && !localStorage.getItem(LATER);
export const offerLater = () => localStorage.setItem(LATER, '1');
