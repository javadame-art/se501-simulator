// Шпаргалка: поиск, разделы и копирование команды одним нажатием.
import { copyText, fill, h } from '../core/dom.js';
import { course } from '../core/content.js';
import { highlight } from '../core/highlight.js';
import { icon } from '../core/icons.js';
import { inline } from '../core/markdown.js';
import { appear } from '../core/motion.js';
import { sectionHero } from './section.js';
import { page } from './shell.js';

/** Поиск, который остаётся под верхней панелью, пока листаешь список. */
export function finder(label, onSearch, ...rest) {
  return h('div.finder.tone', h('label.search', icon('search', 20), h('input.field', { type: 'search', placeholder: label, 'aria-label': label, autocomplete: 'off', spellcheck: 'false', oninput: (e) => onSearch(e.target.value.trim().toLowerCase()) })), rest);
}
/** Ряд кнопок-фильтров. items: [[id, подпись]]. */
export function filters(label, items, onpick) {
  const box = h('div.chips.slim', { role: 'group', 'aria-label': label }, items.map(([id, text], i) => h('button.chip-btn', { type: 'button', 'aria-pressed': String(i === 0), onclick: (e) => {
    for (const b of box.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    onpick(id);
  } }, text)));
  return box;
}

const AREAS = [['', 'Всё'], ['terminal', 'Терминал'], ['git', 'Git'], ['csharp', 'C#'], ['flow', 'Блок-схемы'], ['errors', 'Ошибки']];

export function cheatsheetView() {
  const list = h('div.cheats');
  let find = '';
  let area = '';
  const row = (g, item) => {
    const code = [].concat(item.code).join('\n');
    return h('button.cheat-row', { type: 'button', title: 'Скопировать', onclick: () => copyText(code.replaceAll('`', '')) },
      h('span.mono', { html: g.lang === 'csharp' ? highlight(code) : inline(code).replace(/<\/?em>/g, '*') }), h('span', { html: inline(item.text) }), icon('copy', 18));
  };
  const draw = () => {
    const groups = course.cheatsheet.filter((g) => !area || g.area === area).map((g) => ({ ...g, items: g.items.filter((i) => !find || `${g.title} ${i.code} ${i.text}`.toLowerCase().includes(find)) })).filter((g) => g.items.length);
    fill(list, groups.length ? groups.map((g) => h('section', h('h2', g.title), h('div.cheat', g.items.map((i) => row(g, i))))) : h('div.empty', h('p', 'Ничего не нашлось. Попробуй другое слово, например «ветка» или for.')));
  };
  draw();
  return page('cheatsheet', [
    sectionHero('cheatsheet', 'Шпаргалка', 'Нажми на команду, и она скопируется.'),
    finder('Найти команду или слово', (v) => {
      find = v;
      draw();
    }, filters('Раздел', AREAS, (id) => {
      area = id;
      draw();
      appear(list);
    })),
    list,
  ]);
}
