// Домашние задания: сначала то, что делать дальше, потом все задачи по урокам. Открыт только урок, где есть что сдать.
import { h, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { course, lessonById, stepById } from '../core/content.js';
import { openLessons } from '../core/progress.js';
import { go } from '../core/router.js';
import { store } from '../core/store.js';
import { lockedDialog } from './locked.js';
import { sceneHue } from './scenery.js';
import { pack, sectionHero, track } from './section.js';
import { page } from './shell.js';

export function homeworkView() {
  const open = openLessons();
  const state = (hw) => {
    if (store.isDone(hw.lesson, hw.step)) return 'done';
    if (!open.has(lessonById(hw.lesson))) return 'shut';
    return store.isSkipped(hw.lesson, hw.step) ? 'miss' : '';
  };
  const begun = (hw) => Boolean(store.code(`${hw.lesson}/${hw.step}`) || store.help[`${hw.lesson}/${hw.step}`]);
  const all = course.homework.map((hw) => ({ ...hw, state: state(hw), title: hw.title ?? stepById(lessonById(hw.lesson), hw.step)?.title }));
  // Сначала начатое, потом первое несделанное, потом пропущенное.
  const next = all.find((x) => x.state === '' && begun(x)) ?? all.find((x) => x.state === '') ?? all.find((x) => x.state === 'miss');
  const done = all.filter((x) => x.state === 'done').length;
  const visit = (x) => go('lesson', x.lesson, x.step);
  const groups = course.lessons.map((l) => [l, all.filter((x) => x.lesson === l.id)]).filter(([, list]) => list.length);

  return page('homework', [
    sectionHero('homework', 'Домашние задания', 'Решил задачу в уроке, и она сама отметится здесь.',
      h('div.share', h('b', `${done} из ${all.length}`), h('div.bars', { 'aria-hidden': 'true' }, h('i', { style: 'flex:1' }, h('u', { style: `width:${(done / all.length) * 100}%` }))))),
    next ? h('button.btn.primary.next-up.tone', { type: 'button', onclick: () => visit(next) }, h('span', begun(next) ? 'Продолжить задание' : next.state === 'miss' ? 'Доделать пропущенное' : 'Следующее задание'), h('small', next.title), icon('next', 24))
      : h('p.all-done', icon('check', 24), done === all.length ? 'Все задания сданы.' : 'Всё, что открыто, сдано. Следующие задания откроются вместе с уроками.'),
    h('div.packs', groups.map(([l, list]) => {
      const ready = list.filter((x) => x.state === 'done').length;
      const shut = !open.has(l);
      return pack({
        mark: l.number, title: l.title, small: h('small', shut && !ready ? plural(list.length, 'задание', 'задания', 'заданий') : `Сдано ${ready} из ${list.length}`),
        hue: sceneHue(l.id), open: next?.lesson === l.id, state: ready === list.length ? 'done' : shut ? 'shut' : '',
      }, track(list.map((x) => ({
        title: x.title, text: x.text, state: x === next && x.state !== 'miss' ? 'now' : x.state,
        note: x.state === 'miss' ? 'пропущено' : x.state === '' && begun(x) ? 'начато' : null,
        onclick: () => (x.state === 'shut' ? lockedDialog(l) : visit(x)),
      }))));
    })),
  ]);
}
