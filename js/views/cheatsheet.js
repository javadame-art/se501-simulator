import { fill, h } from '../core/dom.js';
import { course } from '../core/content.js';
import { highlight } from '../core/highlight.js';
import { inline } from '../core/markdown.js';
import { page } from './shell.js';

export function searchBox(label, onSearch) {
  return h('label.search', h('input.field', { type: 'search', placeholder: label, 'aria-label': label, autocomplete: 'off', spellcheck: 'false', oninput: (e) => onSearch(e.target.value.trim().toLowerCase()) }));
}

export function cheatsheetView() {
  const list = h('div');
  const draw = (find) => {
    const groups = course.cheatsheet.map((g) => ({ ...g, items: g.items.filter((i) => !find || `${g.title} ${i.code} ${i.text}`.toLowerCase().includes(find)) })).filter((g) => g.items.length);
    fill(list, groups.length ? groups.map((g) => h('section.group', h('h2', g.title), h('dl.cheat', g.items.map((i) => h('div', h('dt', h('pre.mono', { html: g.lang === 'csharp' ? highlight([].concat(i.code).join('\n')) : inline([].concat(i.code).join('\n')).replace(/<\/?em>/g, '*') })), h('dd', { html: inline(i.text) })))))) : h('div.empty', h('p', 'Ничего не нашлось. Попробуй другое слово, например «ветка» или for.')));
  };
  draw('');
  return page('cheatsheet', [h('h1', 'Шпаргалка'), h('p.lead', 'Команды терминала и Git и вся база C# на одной странице.'), searchBox('Найти команду или слово', draw), list]);
}
