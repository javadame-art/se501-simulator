// Напоминания на экране: раздел в настройках и предложение на главной.
import { button, fill, h, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { loadTimes, offerLater, remindHours, remindOff, remindOn, remindState, remindTest, remindTimes, shouldOffer } from '../core/reminders.js';
import { group, setting } from './setting.js';

const LOST = 'Не получилось: нет связи. Попробуй ещё раз.';
const BLOCKED = 'Уведомления запрещены. Открой настройки телефона или браузера, найди Software Engineering и разреши уведомления.';

/** Нажатие с ожиданием: кнопки не срабатывают второй раз, а ошибка видна словами. */
async function run(box, work) {
  box.inert = true;
  box.setAttribute('aria-busy', 'true');
  try {
    return await work();
  } catch {
    toast(LOST, 'bad');
    return null;
  } finally {
    box.inert = false;
    box.removeAttribute('aria-busy');
  }
}
const turnOn = async (hours) => {
  const ok = await remindOn(hours);
  if (ok) toast('Напоминания включены', 'ok');
  return ok;
};

/** Раздел настроек или null, если на этом устройстве напоминаний быть не может. */
export function remindersSection() {
  if (remindState() === 'none') return null;
  const box = h('div.reminders');
  const draw = () => {
    const state = remindState();
    if (state === 'install') return fill(box, h('p', 'На iPhone напоминания приходят только в приложение с экрана «Домой».'), h('a', { href: 'app/' }, 'Как поставить приложение'));
    if (state === 'denied') return fill(box, h('p', BLOCKED));
    if (state === 'off') {
      return fill(box, h('p', 'Каждый день: продолжить урок, доделать тест, позаниматься. Ещё скажем, когда появится новый урок или обновление.'),
        button('Включить напоминания', { icon: 'bell', kind: 'primary', onclick: () => run(box, () => turnOn()).then(draw) }));
    }
    const hours = remindHours();
    const change = (hour, on) => {
      const next = [10, 16, 20].filter((x) => (x === hour ? on : hours.includes(x)));
      run(box, () => (next.length ? remindOn(next) : remindOff())).then(draw);
    };
    return fill(box,
      remindTimes().map(({ hour, at, note }) => setting(at < 12 ? `Утром, в ${at}:00` : at < 18 ? `Днём, в ${at}:00` : `Вечером, в ${at}:00`, note, hours.includes(hour), (on) => change(hour, on))),
      h('div.row.start',
        button('Прислать пробное', { icon: 'bell', kind: 'glass small', onclick: () => run(box, async () => {
          await remindTest();
          toast('Отправлено. Придёт через несколько секунд.', 'ok');
        }) }),
        button('Выключить', { kind: 'quiet small', onclick: () => run(box, remindOff).then(draw) })));
  };
  draw();
  loadTimes().then((fresh) => fresh && box.isConnected && draw(), () => {});
  return group('bell', 'Напоминания', box);
}

/** Предложение на главной. Показывается один раз. */
export function reminderOffer() {
  if (!shouldOffer()) return null;
  const close = () => {
    offerLater();
    box.remove();
  };
  const box = h('aside.offer', icon('bell', 24), h('div', h('b', 'Напоминать о занятиях?'), h('p', 'Каждый день: продолжить урок, доделать тест, позаниматься. Лишние можно выключить в настройках.')),
    h('div.row.start',
      button('Включить', { kind: 'primary small', onclick: () => run(box, () => turnOn()).then((ok) => {
        if (ok === null) return;
        if (!ok) toast(BLOCKED, 'bad');
        close();
      }) }),
      button('Не сейчас', { kind: 'quiet small', onclick: close })));
  return box;
}
