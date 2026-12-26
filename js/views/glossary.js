import { fill, h, plural } from '../core/dom.js';
import { course, lessonById } from '../core/content.js';
import { inline } from '../core/markdown.js';
import { href } from '../core/router.js';
import { store } from '../core/store.js';
import { searchBox } from './cheatsheet.js';
import { page } from './shell.js';

export function glossaryView([focus] = []) {
  const terms = [...course.terms.values()].sort((a, b) => a.term.localeCompare(b.term, 'ru', { sensitivity: 'base' }));
  const list = h('dl.glossary');
  const filter = h('select.field', { 'aria-label': 'Урок', onchange: () => draw() }, h('option', { value: '' }, 'Все уроки'), course.lessons.filter((l) => l.glossary?.length).map((l) => h('option', { value: l.id }, `Урок ${l.number}. ${l.title}`)));
  let find = '';
  const draw = () => {
    const shown = terms.filter((t) => (!filter.value || t.lesson === filter.value) && (!find || `${t.term} ${t.en ?? ''} ${t.text}`.toLowerCase().includes(find)));
    fill(list, shown.length ? shown.map((t) => {
      const lesson = lessonById(t.lesson);
      const s = store.term(t.id);
      return h('div', { id: `term-${t.id}` },
        h('dt', t.term, t.en ? h('small', t.en) : null),
        h('dd', h('p', { html: inline(t.text) }), t.example ? h('p.muted', { html: inline(t.example) }) : null,
          h('p.term-foot', lesson ? h('a', { href: href('lesson', lesson.id, ...(t.step ? [t.step] : [])) }, `Объясняется в уроке ${lesson.number}`) : null, s?.wrong && s.box < 2 ? h('span.pill.bad', `ошибок: ${s.wrong}, стоит повторить`) : null)));
    }) : h('div.empty', h('p', 'Такого слова нет. Проверь написание или выбери «Все уроки».')));
  };
  draw();
  if (focus) {
    setTimeout(() => {
      const el = document.getElementById(`term-${focus}`);
      el?.scrollIntoView({ block: 'center' });
      el?.classList.add('flash');
    }, 60);
  }
  return page('glossary', [h('h1', 'Глоссарий'), h('p.lead', `${plural(terms.length, 'термин', 'термина', 'терминов')} курса простыми словами.`), h('div.row.start', searchBox('Найти термин', (v) => {
    find = v;
    draw();
  }), filter), list]);
}
