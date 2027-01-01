import { h, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { course, lessonById, stepById } from '../core/content.js';
import { openLessons } from '../core/progress.js';
import { href } from '../core/router.js';
import { store } from '../core/store.js';
import { page } from './shell.js';

export function homeworkView() {
  const open = openLessons();
  const status = (hw) => {
    if (store.isDone(hw.lesson, hw.step)) return ['done', 'сдано'];
    if (store.isSkipped(hw.lesson, hw.step)) return ['none', 'пропущено'];
    const key = `${hw.lesson}/${hw.step}`;
    if (!open.has(lessonById(hw.lesson))) return ['none', 'урок закрыт', 'lock'];
    return store.code(key) || store.help[key] ? ['started', 'начато'] : ['none', 'не начато'];
  };
  const done = course.homework.filter((x) => status(x)[0] === 'done').length;
  const groups = course.lessons.map((l) => [l, course.homework.filter((x) => x.lesson === l.id)]).filter(([, list]) => list.length);
  return page('homework', [
    h('h1', 'Домашние задания'),
    h('p.lead', `Сдано ${done} из ${plural(course.homework.length, 'задания', 'заданий', 'заданий')}. Проверка автоматическая: решил задачу в уроке, и она отметится здесь.`),
    groups.map(([l, list]) => h('section.group', h('h2', `Урок ${l.number}. ${l.title}`), h('ul.rows', list.map((x) => {
      const [cls, label, mark = cls === 'done' ? 'check' : null] = status(x);
      return h('li', h('a.row-link', { href: href('lesson', x.lesson, x.step) },
        h('span', h('strong', x.title ?? stepById(lessonById(x.lesson), x.step)?.title), h('span', x.text)),
        h('span.lesson-state', { class: cls }, mark ? icon(mark, 18) : null, label)));
    })))),
  ]);
}
