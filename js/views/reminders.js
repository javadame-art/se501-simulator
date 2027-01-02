// Уведомления на экране: вопрос при входе, красная единица на настройках, пока они выключены, и раздел в настройках.
// Часы и пробное уведомление видит только хозяин курса: остальным нужно одно решение, включить или нет.
import { button, dialog, fill, h, toast } from '../core/dom.js';
import { afterBoot } from '../core/motion.js';
import { askedOnce, loadTimes, mayAsk, remindHours, remindMissing, remindOff, remindOn, remindState, remindTest, remindTimes } from '../core/reminders.js';
import { isAdmin } from '../core/session.js';
import { sceneArt, sceneHue } from './scenery.js';
import { group, setting } from './setting.js';

const LOST = 'Не получилось: нет связи. Попробуй ещё раз.';
const BLOCKED = 'Уведомления запрещены. Открой настройки телефона или браузера, найди Software Engineering и разреши уведомления.';

/** Единица на кнопке настроек видна, пока уведомления можно включить, но они выключены. */
const mark = () => document.querySelectorAll('.to-settings').forEach((b) => b.classList.toggle('alert', remindMissing()));
addEventListener('visibilitychange', mark); // разрешение могли поменять в настройках телефона
export const settingsButton = (onclick) => button('', { icon: 'gear', kind: `round bare to-settings ${remindMissing() ? 'alert' : ''}`, title: 'Настройки', onclick });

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
    mark();
  }
}
const turnOn = async (hours) => {
  const ok = await remindOn(hours);
  toast(ok ? 'Уведомления включены' : BLOCKED, ok ? 'ok' : 'bad');
  return ok;
};

/** Раздел настроек: [el, top]. top: показать первым, потому что уведомления выключены. null, если показывать нечего. */
export function remindersSection() {
  const first = remindState();
  if (first === 'none' || (first === 'on' && !isAdmin())) return [null, false];
  const box = h('div.reminders');
  const el = group('bell', 'Уведомления', box);
  const draw = () => {
    const state = remindState();
    el.classList.toggle('alert', remindMissing());
    if (state === 'install') return fill(box, h('p', 'На iPhone уведомления приходят только в приложение с экрана «Домой».'), h('a', { href: 'app/' }, 'Как поставить приложение'));
    if (state === 'denied') return fill(box, h('p', BLOCKED));
    if (state === 'off') {
      return fill(box, h('p', 'Сейчас выключены. Включи, и мы напомним, где ты остановился и что доделать.'),
        button('Включить уведомления', { icon: 'bell', kind: 'primary', onclick: () => run(box, () => turnOn()).then(draw) }));
    }
    if (!isAdmin()) return fill(box, h('p', 'Включены. Выключить можно в настройках телефона.'));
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
  return [el, remindMissing()];
}

/** Вопрос сразу после входа. Задаётся один раз: дальше о нём напоминает единица на настройках. */
export async function askReminders() {
  if (!mayAsk()) return;
  await Promise.race([loadTimes().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
  afterBoot(() => setTimeout(() => {
    if (!mayAsk() || document.querySelector('dialog[open]')) return;
    const times = remindTimes().map((x) => `${x.at}:00`);
    dialog({ title: 'Включить уведомления?', kind: 'sheet tone', hue: sceneHue('notify'), onclose: askedOnce,
      head: [sceneArt('notify'), h('div', h('h2', { tabindex: '-1', autofocus: true }, 'Включить уведомления?'))],
      body: [h('p', 'Напомним, где ты остановился и что доделать. Скажем, когда появится новый урок.'), times.length ? h('p.muted', `Приходят каждый день: ${times.join(', ')}.`) : null],
      actions: [{ label: 'Включить', kind: 'primary big', onclick: () => void run(h('div'), () => turnOn()) }, { label: 'Нет', kind: 'quiet big' }] });
  }, 700));
}
