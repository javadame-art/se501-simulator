// Глоссарий: термины по буквам, поиск, выбор урока и слова, на которых были ошибки.
import { fill, h, plural } from '../core/dom.js';
import { course, lessonById } from '../core/content.js';
import { inline } from '../core/markdown.js';
import { appear } from '../core/motion.js';
import { href } from '../core/router.js';
import { store } from '../core/store.js';
import { finder } from './cheatsheet.js';
import { sectionHero } from './section.js';
import { page } from './shell.js';

/** Слово, на котором ошибались и ещё не запомнили. */
const shaky = (t) => {
  const s = store.term(t.id);
  return s?.wrong && s.box < 2 ? s.wrong : 0;
};

export function glossaryView([focus] = []) {
  const terms = [...course.terms.values()].sort((a, b) => a.term.localeCompare(b.term, 'ru', { sensitivity: 'base' }));
  const weak = terms.filter(shaky).length;
  const list = h('div.terms');
  const lessons = h('select.field', { 'aria-label': 'Урок', onchange: () => {
    draw();
    appear(list);
  } }, h('option', { value: '' }, 'Все уроки'), course.lessons.filter((l) => l.glossary?.length).map((l) => h('option', { value: l.id }, `Урок ${l.number}. ${l.title}`)));
  let find = '';
  let only = false;
  // Каждый термин собирается один раз: поиск потом только выбирает готовые.
  const made = new Map();
  const entry = (t) => made.get(t) ?? made.set(t, build(t)).get(t);
  const build = (t) => {
    const lesson = lessonById(t.lesson);
    const wrong = shaky(t);
    return h('div', { id: `term-${t.id}` },
      h('dt', t.term, t.en ? h('small', t.en) : null),
      h('dd', h('p', { html: inline(t.text) }), t.example ? h('p.muted', { html: inline(t.example) }) : null,
        h('p.term-foot', lesson ? h('a', { href: href('lesson', lesson.id, ...(t.step ? [t.step] : [])) }, `Объясняется в уроке ${lesson.number}`) : null, wrong ? h('span.pill.bad', `ошибок: ${wrong}, стоит повторить`) : null)));
  };
  const draw = (limit = Infinity) => {
    const letters = new Map();
    let n = 0;
    for (const t of terms) {
      if ((lessons.value && t.lesson !== lessons.value) || (only && !shaky(t)) || (find && !`${t.term} ${t.en ?? ''} ${t.text}`.toLowerCase().includes(find))) continue;
      if (++n > limit) break;
      const letter = t.term.match(/[\p{L}\d]/u)?.[0].toUpperCase() ?? '#';
      letters.set(letter, [...(letters.get(letter) ?? []), t]);
    }
    fill(list, letters.size ? [...letters].map(([letter, group]) => h('section', h('h2', letter), h('dl.glossary', group.map(entry)))) : h('div.empty', h('p', 'Такого слова нет. Проверь написание или выбери «Все уроки».')));
  };
  // Страница открывается сразу: остальные термины добавляются, когда она уже на месте.
  draw(focus ? Infinity : 12);
  if (!focus) setTimeout(() => list.isConnected && draw(), 480);
  if (focus) {
    const show = () => document.getElementById(`term-${focus}`)?.scrollIntoView({ block: 'center' });
    // Второй раз: буквы выше рисуются, только когда до них долистали, и после этого место может сдвинуться.
    setTimeout(() => {
      show();
      requestAnimationFrame(() => requestAnimationFrame(show));
      document.getElementById(`term-${focus}`)?.classList.add('flash');
    }, 60);
  }
  return page('glossary', [
    sectionHero('glossary', 'Глоссарий', `${plural(terms.length, 'термин', 'термина', 'терминов')} курса простыми словами.`),
    finder('Найти термин', (v) => {
      find = v;
      draw();
    }, h('div.finder-row', lessons, weak ? h('button.chip-btn', { type: 'button', 'aria-pressed': 'false', onclick: (e) => {
      only = !only;
      e.currentTarget.setAttribute('aria-pressed', String(only));
      draw();
      appear(list);
    } }, `С ошибками: ${weak}`) : null)),
    list,
  ]);
}
