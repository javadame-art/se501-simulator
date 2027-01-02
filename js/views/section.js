// Общее для разделов меню: шапка с рисунком и цветом, плитки и раскрывающиеся списки.
import { button, h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { sceneArt } from './scenery.js';

/** Шапка раздела. Она того же цвета, что и верхняя панель, поэтому верх страницы выглядит одним целым. */
export const sectionHero = (id, title, lead, ...extra) => h('header.hero.section-hero', sceneArt(id), h('h1', title), h('p', lead), extra);
/** Короткая шапка, пока идёт тренировка или экзамен: название и выход. */
export const workHero = (title, label, onclick) => h('header.hero.work-hero', h('h1', title), label ? button(label, { icon: 'back', kind: 'glass small', onclick }) : null);

/** Большая плитка-кнопка: нажимается вся. off: почему пока нельзя. */
export const tile = ({ name, title, text, main = false, off = '', onclick }) => h('button.tile', { type: 'button', class: main ? 'main' : '', disabled: Boolean(off), onclick },
  h('span.mark', icon(name, 24)), h('span.tile-text', h('b', title), h('small', off || text)), off ? null : icon('next', 20));

/** Раскрывающийся раздел. mark: номер или значок в цветном квадрате, small: подпись под названием. */
export const pack = ({ mark, title, small, open = false, hue, state = '' }, ...content) => h('details.pack.tone', { open, class: state, style: hue === undefined ? null : `--hue:${hue}` },
  h('summary', h('span.mark', state === 'done' ? icon('check', 22) : state === 'shut' ? icon('lock', 20) : mark), h('span.tile-text', h('b', title), small), icon('down', 20)), h('div.pack-body', content));

/** Строки с кружком состояния, как шаги урока. state: done, miss, now, shut или ничего. */
export const track = (rows) => h('ol.steps', rows.map(({ title, text, state = '', note, onclick }) => h('li', { class: state }, h('button', { type: 'button', onclick },
  h('span', state === 'done' ? icon('check', 16) : null), h('b', title, text ? h('span', text) : null), note ? h('small', note) : null))));
