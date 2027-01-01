// Светлая и тёмная тема. И цвет самого верха: полоска окна на компьютере и строка с часами на телефоне.
import { store } from './store.js';

const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
/** Любая запись цвета как #rrggbb: в настройке окна браузер понимает не все. */
function hex(color) {
  pen.fillStyle = color;
  pen.fillRect(0, 0, 1, 1);
  return `#${[...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Полоска окна берёт цвет верхней панели, поэтому весь верх выглядит одной поверхностью. Вызывается после каждой новой страницы. */
export function paintTop() {
  const bar = document.querySelector('.top');
  // Один браузер смотрит на theme-color, другой на цвет страницы, третий на панель: ставим одинаковый везде.
  document.body.style.backgroundColor = bar ? getComputedStyle(bar).backgroundColor : '';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', hex(getComputedStyle(document.body).backgroundColor));
}

export function applyTheme() {
  const { theme } = store.settings;
  const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  paintTop();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
