// Отдельный тест урока: без подсказок и без оценки ответов до самого конца.
import { locale } from '../core/i18n.js';
import { button, dialog, fill, h, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { isOpen, nextLesson } from '../core/progress.js';
import { go } from '../core/router.js';
import { store } from '../core/store.js';
import { sceneArt, sceneHue } from './scenery.js';
import { page } from './shell.js';
import { gradeOf, pick, quizSession } from './quiz.js';

export function testView(lesson) {
  const { test } = lesson;
  const size = test.size ?? 8;
  const pass = test.pass ?? 70;
  const root = h('div.section');

  const intro = () => {
    const saved = store.test(lesson.id);
    fill(root,
      h('header.hero.section-hero', sceneArt(lesson.id), h('p.section-name', lesson.title), h('h1', `Тест урока ${lesson.number}`)),
      h('div.prose',
        h('p', `${plural(size, 'вопрос', 'вопроса', 'вопросов')} из банка, в котором их ${test.questions.length}. Каждый раз набор, числа и имена файлов другие.`),
        h('p', `Подсказок нет, правильные ответы откроются в конце. Чтобы сдать, нужно ${pass}%. Пересдавать можно сколько угодно, сохранится лучший результат.`)),
      saved ? h('section.attempts', h('p.verdict', { class: saved.passed ? 'ok' : 'bad' }, icon(saved.passed ? 'check' : 'reset', 22), saved.passed ? `Пройден на ${saved.best}%` : `Пока не пройден, лучший результат ${saved.best}%`),
        h('h2.small-title', 'Все попытки'), h('ul.rows', [...saved.attempts].reverse().map((a) => h('li', h('div.row-link', h('span', new Date(a.at).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })), h('b', `${a.percent}%, ${gradeOf(a.percent).toLowerCase()}`)))))) : null,
      h('div.row.start', button(saved ? 'Пересдать тест' : 'Начать тест', { kind: 'primary big', onclick: run }), button('К списку уроков', { icon: 'home', kind: 'quiet', onclick: () => go('home') })));
  };

  function run() {
    const next = nextLesson(lesson);
    const session = quizSession({
      questions: pick(test.questions, size, false), exam: true, pass,
      onFinish: ({ percent, right, total }) => {
        leave.hidden = true;
        store.saveScore('tests', lesson.id, percent, pass, right, total);
      },
      actions: ({ passed }) => [
        passed && next && isOpen(next) ? button(`Урок ${next.number}: ${next.title}`, { icon: 'next', kind: 'primary', onclick: () => go('lesson', next.id, store.position(next.id) ?? next.steps[0].id) }) : null,
        button('Пересдать', { icon: 'reset', kind: passed ? '' : 'primary', onclick: run }),
        button('К списку уроков', { icon: 'home', kind: 'quiet', onclick: () => go('home') }),
      ].filter(Boolean),
    });
    const leave = button('Прервать тест', { kind: 'glass small', onclick: () => dialog({ title: 'Прервать тест?', kind: 'tone', hue: sceneHue(lesson.id), body: h('p', 'Ответы этой попытки не сохранятся.'), actions: [{ label: 'Продолжить тест', kind: 'primary' }, { label: 'Прервать', onclick: intro }] }) });
    fill(root, h('header.hero.work-hero', h('h1', `Тест урока ${lesson.number}`), leave), session);
    scrollTo(0, 0);
  }

  intro();
  return page('test', root, sceneHue(lesson.id));
}
