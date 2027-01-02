import { button, fill, h, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { course, lessonById } from '../core/content.js';
import { go } from '../core/router.js';
import { store } from '../core/store.js';
import { tint } from './ring.js';
import { pack, sectionHero, track, workHero } from './section.js';
import { page } from './shell.js';
import { gradeOf, pick, quizSession } from './quiz.js';

export function examsView() {
  const root = h('div.section');
  const card = (e) => {
    const r = store.exam(e.id);
    const practice = (e.practice ?? []).map(({ lesson, step }) => {
      const l = lessonById(lesson);
      return { title: l.homework?.find((x) => x.step === step)?.title ?? l.steps.find((x) => x.id === step).title, state: store.isDone(lesson, step) ? 'done' : '', onclick: () => go('lesson', lesson, step) };
    });
    const ready = practice.filter((x) => x.state).length;
    return h('article.exam.tone', h('div.exam-top', h('h2', e.title), r ? h('b.pct.on', { style: tint(r.best), title: 'Лучший результат' }, `${r.best}%`) : null),
      h('p', e.text), h('p.muted', `${plural(e.size, 'вопрос', 'вопроса', 'вопросов')}. Чтобы сдать, нужно ${e.pass}%.`),
      button(r ? 'Сдать ещё раз' : 'Начать экзамен', { kind: e === next ? 'primary' : 'glass', onclick: () => run(e) }),
      practice.length ? pack({ mark: icon('code', 24), title: e.practiceTitle, count: h('small', `${ready} из ${practice.length}`), state: ready === practice.length ? 'done' : '' }, h('p.muted', e.practiceText), track(practice)) : null);
  };
  // Главная кнопка одна: у первого экзамена, который ещё не сдан.
  let next = null;
  const menu = () => {
    next = course.exams.find((e) => !store.exam(e.id)?.passed);
    fill(root, sectionHero('exams', 'Итоговые экзамены', 'Без подсказок. Ошибки разберём в конце.'), h('div.exams', course.exams.map(card)));
  };
  const run = (exam) => {
    // Вопросы берём из каждого урока поровну, чтобы экзамен охватил всё.
    const banks = exam.lessons.map((id) => pick([...course.questions.filter((q) => q.lesson === id), ...(lessonById(id).test?.questions ?? [])].filter((q) => !['code', 'shell'].includes(q.type)), exam.size, false));
    const list = [];
    for (let i = 0; list.length < exam.size && banks.some((b) => b[i]); i++) for (const b of banks) if (b[i] && list.length < exam.size) list.push(b[i]);
    fill(root, workHero(exam.title), quizSession({
      questions: pick(list, list.length, false), exam: true, pass: exam.pass,
      onFinish: ({ percent, right, total }) => store.saveScore('exams', exam.id, percent, exam.pass, right, total),
      actions: ({ passed }) => [button('К списку экзаменов', { kind: passed ? 'primary' : '', onclick: menu }), button('Сдать ещё раз', { icon: 'reset', kind: passed ? 'quiet' : 'primary', onclick: () => run(exam) })],
    }));
    scrollTo(0, 0);
  };
  menu();
  return page('exams', root);
}
