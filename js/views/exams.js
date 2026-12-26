import { button, fill, h, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { course, lessonById } from '../core/content.js';
import { href } from '../core/router.js';
import { store } from '../core/store.js';
import { page } from './shell.js';
import { gradeOf, pick, quizSession } from './quiz.js';

export function examsView() {
  const root = h('div');
  const menu = () => fill(root, h('h1', 'Итоговые экзамены'), h('p.lead', 'Здесь нет подсказок и объяснений по ходу. Разбор ошибок откроется в конце.'),
    h('div.modes', course.exams.map((e) => {
      const r = store.exam(e.id);
      return h('article.mode', h('h2', e.title), h('p', e.text), h('p.muted', `${plural(e.size, 'вопрос', 'вопроса', 'вопросов')}, для сдачи нужно ${e.pass}%`),
        r ? h('p.verdict', { class: r.passed ? 'ok' : 'bad' }, icon(r.passed ? 'check' : 'reset', 20), `${gradeOf(r.best)}, лучший результат ${r.best}%`) : null,
        button(r ? 'Сдать ещё раз' : 'Начать экзамен', { kind: 'primary', onclick: () => run(e) }));
    })),
    h('section.group', h('h2', 'Экзамен на практике'), h('p', 'Восемь задач по Git, как от преподавателя. Всё делаешь сам: мышкой, в терминале и на учебном GitHub.'), h('ul.rows', course.exams.flatMap((e) => e.practice ?? []).map(({ lesson, step }) => {
      const l = lessonById(lesson);
      const s = l.steps.find((x) => x.id === step);
      const done = store.isDone(lesson, step);
      return h('li', h('a.row-link', { href: href('lesson', lesson, step) }, h('span', h('strong', s.title)), h('span.lesson-state', { class: done ? 'done' : 'none' }, done ? icon('check', 18) : null, done ? 'сдано' : 'не сдано')));
    }))));
  const run = (exam) => {
    // Вопросы берём из каждого урока поровну, чтобы экзамен охватил всё.
    const banks = exam.lessons.map((id) => pick([...course.questions.filter((q) => q.lesson === id), ...(lessonById(id).test?.questions ?? [])].filter((q) => !['code', 'shell'].includes(q.type)), exam.size, false));
    const list = [];
    for (let i = 0; list.length < exam.size && banks.some((b) => b[i]); i++) for (const b of banks) if (b[i] && list.length < exam.size) list.push(b[i]);
    fill(root, h('h1', exam.title), quizSession({
      questions: pick(list, list.length, false), exam: true, pass: exam.pass,
      onFinish: ({ percent, right, total }) => store.saveScore('exams', exam.id, percent, exam.pass, right, total),
      actions: ({ passed }) => [button('К списку экзаменов', { kind: passed ? 'primary' : '', onclick: menu }), button('Сдать ещё раз', { icon: 'reset', kind: passed ? 'quiet' : 'primary', onclick: () => run(exam) })],
    }));
    scrollTo(0, 0);
  };
  menu();
  return page('exams', root);
}
