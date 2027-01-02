// Общая рамка страниц: верхняя панель, меню, тема, настройки.
import { course } from '../core/content.js';
import { button, dialog, fill, h, toast } from '../core/dom.js';
import { LANGUAGES } from '../core/i18n.js';
import { checkUpdate, offline, onOffline } from '../core/offline.js';
import { accountSection } from './account.js';
import { remindersSection, settingsButton } from './reminders.js';
import { icon } from '../core/icons.js';
import { sceneArt, sceneHue } from './scenery.js';
import { group, setting } from './setting.js';
import { glide } from '../core/motion.js';
import { go, href } from '../core/router.js';
import { bestVoice, hasAudio, onVoices, recordedVoices, speaker, speechSupported } from '../core/speech.js';
import { mayBeAdmin } from '../core/session.js';
import { flush, store } from '../core/store.js';
import { applyTheme } from '../core/theme.js';
import { progressTools } from './progress-tools.js';

const NAV = [['home', 'Уроки', 'home'], ['homework', 'Домашние задания', 'edit'], ['trainer', 'Тренажёр', 'weights'], ['exams', 'Экзамены', 'cup'], ['cheatsheet', 'Шпаргалка', 'terminal'], ['glossary', 'Глоссарий', 'book'], ['sandbox', 'Песочница', 'castle']];
const HUED = new Set(['homework', 'trainer', 'exams', 'cheatsheet', 'glossary', 'sandbox']);

// Три полоски складываются в крестик, пока меню открыто.
const BURGER = '<svg class="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/></svg>';

/** hue: цвет страницы, если это не раздел меню. */
export function page(name, content, hue = HUED.has(name) ? sceneHue(name) : null) {
  const pill = document.querySelector('.top-links [aria-current]')?.getBoundingClientRect();
  const links = h('nav.top-links', { 'aria-label': 'Разделы' }, NAV.map(([id, label, sign]) => h('a', { href: href(id), 'aria-current': id === name ? 'page' : null }, h('span.mark.tone', { style: `--hue:${sceneHue(id)}` }, icon(sign, 24)), label)));
  requestAnimationFrame(() => glide(links.querySelector('[aria-current]'), pill));
  const menu = button('', { kind: 'round bare only-phone burger', title: 'Меню', 'aria-expanded': 'false', html: BURGER, onclick: () => {
    const open = links.classList.toggle('open');
    menu.setAttribute('aria-expanded', String(open));
    // Нажатие мимо меню его закрывает.
    if (open) addEventListener('pointerdown', function away(e) {
      if (links.contains(e.target)) return;
      removeEventListener('pointerdown', away);
      if (!menu.contains(e.target) && links.classList.contains('open')) menu.click();
    });
  } });
  return h('div.page', hue === null ? {} : { class: 'hued tone-in', style: `--hue:${hue}` }, h('header.top', logo(name), links, h('div.top-actions', menu, settingsButton(openSettings))), h('main.content', { id: 'main', class: `page-${name}` }, content));
}

export function voiceSelect(onchange) {
  const options = [...Object.entries(recordedVoices()), ...(speechSupported() ? [['browser', 'Голос браузера']] : [])];
  return h('select.field.small', { 'aria-label': 'Голос', onchange: (e) => {
    store.set('voice', e.target.value);
    onchange?.();
  } }, options.map(([id, label]) => h('option', { value: id, selected: store.settings.voice === id }, label)));
}
export function rateSelect(onchange) {
  return h('select.field.small', { 'aria-label': 'Скорость озвучки', onchange: (e) => {
    store.set('rate', Number(e.target.value));
    speaker.setRate(store.settings.rate);
    onchange?.();
  } }, [0.75, 1, 1.25, 1.5, 1.75].map((r) => h('option', { value: r, selected: store.settings.rate === r }, `${String(r).replace('.', ',')}×`)));
}

const mb = (n) => (n / 1e6).toFixed(1).replace('.', ',');
/** Что сохранено на устройстве. Вторым возвращает функцию, которая перестаёт следить за загрузкой. */
function storageBox() {
  const box = h('div.storage');
  const draw = () => {
    const { state, done, size } = offline;
    fill(box,
      state === 'loading' ? [h('p', size ? `Скачиваем уроки: ${mb(done)} из ${mb(size)} МБ` : 'Проверяем, есть ли новое…'), h('div.track', h('i', { style: `width:${size ? (done / size) * 100 : 0}%` }))]
        : h('p', state === 'error' ? 'Пока не скачалось: нет связи. Попробуй ещё раз, загрузка продолжится с того же места.' : `Сохранено уроков: ${course.lessons.length}, ${mb(size)} МБ. Сайт открывается без интернета.`),
      state === 'loading' ? null : button('Проверить обновление', { icon: 'reset', kind: 'glass small', onclick: checkUpdate }));
  };
  draw();
  return [box, onOffline(draw)];
}

/** Название курса: на главной обновляет приложение, с других страниц возвращает на главную. Это кнопка, а не ссылка: при долгом нажатии телефон не открывает сайт поверх приложения. */
function logo(name) {
  const home = name === 'home';
  return h('button.logo', { type: 'button', title: home ? 'Обновить' : 'На главную', onclick: () => (home ? location.reload() : go('home')) }, course.title, h('small', `by ${course.author}`));
}

export function openSettings() {
  const { settings } = store;
  const { admin } = settings;
  const toggle = (key, label, note) => setting(label, note, settings[key], (on) => store.set(key, on));
  const theme = h('div.seg', { role: 'group', 'aria-label': 'Тема' }, [['auto', 'Как в системе'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(settings.theme === id), onclick: (e) => {
    store.set('theme', id);
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(applyTheme);
    else applyTheme();
    for (const b of theme.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
  } }, label)));
  const language = h('div.seg', { role: 'group', 'aria-label': 'Язык' }, Object.entries(LANGUAGES).map(([id, label]) => h('button', { type: 'button', lang: id, 'aria-pressed': String(settings.lang === id), onclick: () => {
    if (settings.lang === id) return;
    store.set('lang', id);
    flush();
    location.reload(); // уроки и подписи загружаются заново на другом языке
  } }, label)));
  const info = h('small');
  const describeVoice = () => {
    if (hasAudio()) fill(info, 'Есть записанная озвучка. Если для шага нет файла, прочитает голос браузера.');
    else fill(info, bestVoice() ? `Записанной озвучки пока нет, читает голос браузера: ${bestVoice().name}.` : 'Записанной озвучки пока нет, и русский голос в браузере не найден. Попробуй Chrome или Edge.');
  };
  describeVoice();
  const off = onVoices(describeVoice);
  const [storage, offStorage] = storageBox();
  const [account, offAccount] = accountSection();
  const [reminders, first] = remindersSection();
  dialog({ title: 'Настройки', kind: 'sheet tone settings-sheet', hue: sceneHue('settings'), head: [sceneArt('settings'), h('div', h('h2', { tabindex: '-1', autofocus: true }, 'Настройки'), h('small', course.title))], onclose: () => {
    off();
    offStorage();
    offAccount();
    // Список уроков меняется сразу, как закрыли настройки.
    if (settings.admin !== admin && document.querySelector('.page-home,.page-homework,.page-locked')) dispatchEvent(new Event('app:refresh'));
  }, body: h('div.settings',
    first ? reminders : null,
    account,
    group('globe', 'Язык', language),
    group('moon', 'Тема', theme),
    mayBeAdmin() ? group('book', 'Уроки', toggle('admin', 'Режим умника', 'Все уроки открыты сразу. Если выключить, следующий урок откроется, когда пройдёшь все уроки выше на 100%.')) : null,
    first ? null : reminders,
    group('sound', 'Озвучка', h('div.pair', h('label', 'Голос', voiceSelect()), h('label', 'Скорость', rateSelect())), info,
      toggle('autoVoice', 'Озвучивать каждый шаг сразу', 'Голос включится сам при переходе по кнопке «Далее».')),
    group('terminal', 'Терминал', toggle('explain', 'Пояснения на русском под выводом команд', 'Настоящий терминал отвечает только по-английски. Когда освоишься, попробуй выключить.')),
    offline.state === 'off' ? null : group('phone', 'Память устройства', storage),
    group('chart', 'Прогресс', progressTools())) });
}
export { toast };
