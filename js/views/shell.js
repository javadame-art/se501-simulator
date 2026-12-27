// Общая рамка страниц: верхняя стеклянная панель, меню, тема, настройки.
import { button, dialog, fill, h, toast } from '../core/dom.js';
import { LANGUAGES } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { href } from '../core/router.js';
import { bestVoice, hasAudio, onVoices, recordedVoices, speaker, speechSupported } from '../core/speech.js';
import { flush, store } from '../core/store.js';

const NAV = [['home', 'Уроки'], ['homework', 'Домашние задания'], ['trainer', 'Тренажёр'], ['exams', 'Экзамены'], ['cheatsheet', 'Шпаргалка'], ['glossary', 'Глоссарий'], ['sandbox', 'Песочница']];

export function applyTheme() {
  const { theme } = store.settings;
  const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#12171b' : '#fbfbf9');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

export function themeButton() {
  const b = button('', { kind: 'glass round', title: 'Сменить тему', onclick: () => {
    store.set('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    const swap = () => {
      applyTheme();
      draw();
    };
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(swap);
    else swap();
  } });
  const draw = () => fill(b, icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'));
  draw();
  return b;
}

export function page(name, content) {
  const links = h('nav.top-links', { 'aria-label': 'Разделы' }, NAV.map(([id, label]) => h('a', { href: href(id), 'aria-current': id === name ? 'page' : null }, label)));
  const menu = button('', { icon: 'menu', kind: 'glass round only-phone', title: 'Меню', 'aria-expanded': 'false', onclick: () => {
    const open = links.classList.toggle('open');
    menu.setAttribute('aria-expanded', String(open));
  } });
  return h('div.page', h('header.top.glass-bar', h('a.logo', { href: href('home') }, 'SE501'), links, h('div.top-actions', themeButton(), button('', { icon: 'gear', kind: 'glass round', title: 'Настройки', onclick: openSettings }), menu)), h('main.content', { id: 'main', class: `page-${name}` }, content));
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

export function openSettings() {
  const { settings } = store;
  const toggle = (key, label, note) => h('label.setting', h('input.switch', { type: 'checkbox', role: 'switch', checked: settings[key], onchange: (e) => store.set(key, e.target.checked) }), h('span', h('b', label), note ? h('small', note) : null));
  const theme = h('div.seg', { role: 'group', 'aria-label': 'Тема' }, [['auto', 'Как в системе'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([id, label]) => h('button', { type: 'button', 'aria-pressed': String(settings.theme === id), onclick: (e) => {
    store.set('theme', id);
    applyTheme();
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
  dialog({ title: 'Настройки', onclose: off, body: h('div.settings',
    h('section', h('h3', 'Язык'), language),
    h('section', h('h3', 'Тема'), theme),
    h('section', h('h3', 'Озвучка'), h('div.row.start', h('label.stack', 'Голос', voiceSelect()), h('label.stack', 'Скорость', rateSelect())), info,
      toggle('autoVoice', 'Озвучивать каждый шаг сразу', 'Голос включится сам при переходе по кнопке «Далее».')),
    h('section', h('h3', 'Терминал'), toggle('explain', 'Пояснения на русском под выводом команд', 'Настоящий терминал отвечает только по-английски. Когда освоишься, попробуй выключить.'))) });
}
export { toast };
