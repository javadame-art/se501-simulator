// Закрытый урок: какой урок открыть сначала и что в нём осталось.
import { button, dialog, h, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { gate, lessonProgress } from '../core/progress.js';
import { go } from '../core/router.js';
import { mayBeAdmin } from '../core/session.js';
import { store } from '../core/store.js';
import { sceneHue } from './scenery.js';
import { page } from './shell.js';

function parts(lesson) {
  const first = gate();
  const p = lessonProgress(first);
  const left = p.steps - p.doneSteps;
  const rest = [left ? plural(left, 'шаг', 'шага', 'шагов') : null, p.quiz?.passed ? null : 'вопросы «Проверь себя»'].filter(Boolean);
  const next = first.steps.find((s) => !store.isDone(first.id, s.id));
  return {
    hue: sceneHue(first.id),
    title: `Урок ${lesson.number} пока закрыт`,
    text: [
      h('p', `Он откроется, когда все уроки выше будут пройдены на 100%. Сейчас на очереди урок ${first.number} «${first.title}».`),
      h('p', h('b', 'Осталось: '), rest.flatMap((x, i) => (i ? [' и ', x] : [x]))),
      p.skipped.length ? h('p.muted', `Пропущенные задания тоже нужно сделать: ${p.skipped.length}.`) : null,
      mayBeAdmin() ? h('p.muted', 'Открыть все уроки сразу можно в настройках: «Режим умника».') : null,
    ],
    label: `Перейти к уроку ${first.number}`,
    start: () => go('lesson', first.id, next?.id ?? 'quiz'),
  };
}

export function lockedDialog(lesson) {
  const { title, text, label, start, hue } = parts(lesson);
  const close = dialog({ title, kind: 'tone', hue, body: text, actions: [{ label, kind: 'primary big', onclick: () => {
    close();
    start();
    return false;
  } }] });
}

/** То же страницей: если закрытый урок открыли по ссылке. */
export function lockedView(lesson) {
  const { title, text, label, start, hue } = parts(lesson);
  return page('locked', [icon('lock', 44), h('h1', title), h('div.stack', text),
    h('div.row.start.tone-in', { style: `--hue:${hue}` }, button(label, { icon: 'next', kind: 'primary big', onclick: start }), button('К списку уроков', { icon: 'home', kind: 'quiet big', onclick: () => go('home') }))]);
}
