// Тренажёр: случайные вопросы, повторение слабых мест и мини-задачи.
import { button, fill, h, plural, shuffle } from '../core/dom.js';
import { course } from '../core/content.js';
import { instantiate } from '../core/questions.js';
import { lessonProgress } from '../core/progress.js';
import { store } from '../core/store.js';
import { page } from './shell.js';
import { pick, quizSession } from './quiz.js';

export function trainerView() {
  const passed = course.lessons.filter((l) => lessonProgress(l).status !== 'none');
  const chosen = new Set((passed.length ? passed : course.lessons.slice(0, 1)).map((l) => l.id));
  const root = h('div');
  const chips = h('div.chips', { role: 'group', 'aria-label': 'Темы' });
  const drawChips = () => fill(chips, course.lessons.map((l) => h('button.chip-btn', { type: 'button', 'aria-pressed': String(chosen.has(l.id)), onclick: () => {
    if (chosen.has(l.id) && chosen.size > 1) chosen.delete(l.id);
    else chosen.add(l.id);
    drawChips();
    drawModes();
  } }, `${l.number}. ${l.title}`)));
  const modes = h('div.modes');

  const bank = () => course.questions.filter((q) => chosen.has(q.lesson));
  const templates = () => course.trainer.templates.filter((t) => chosen.has(t.lesson));
  const weak = () => course.questions.filter((q) => q.terms?.some((id) => {
    const t = store.term(id);
    return t && t.wrong > 0 && t.box < 3;
  }));
  const due = () => Object.entries(store.terms).filter(([, t]) => t.wrong > 0 && t.box < 3).length;

  const run = (title, options) => {
    fill(root, h('div.row', h('h1', title), button('К выбору режима', { icon: 'back', kind: 'quiet', onclick: menu })), quizSession({
      ...options, actions: () => [button('Ещё раз', { icon: 'reset', kind: 'primary', onclick: () => run(title, { ...options, questions: options.again() }) }), button('К выбору режима', { onclick: menu })],
    }));
  };
  const mix = () => {
    const made = shuffle(templates()).slice(0, 4).map((t) => instantiate(t));
    return shuffle([...pick(bank(), 10 - made.length), ...made]);
  };
  const review = () => pick(weak(), 12);
  const tasks = () => shuffle(course.trainer.tasks.filter((t) => chosen.has(t.lesson))).slice(0, 3).map((t) => ({ ...t, type: 'code' }));

  function drawModes() {
    const weakTerms = due();
    const mode = (title, text, action, fn, disabled) => h('article.mode', h('h2', title), h('p', text), button(action, { kind: 'primary', disabled, onclick: fn }));
    const codeTasks = course.trainer.tasks.filter((t) => chosen.has(t.lesson)).length;
    fill(modes,
      mode('Случайные вопросы', 'Десять вопросов по выбранным темам. Числа в задачах каждый раз новые.', 'Начать', () => run('Случайные вопросы', { questions: mix(), again: mix, repeat: true })),
      mode('Повторение', weakTerms ? `${plural(weakTerms, 'термин', 'термина', 'терминов')}, где были ошибки. Они возвращаются чаще, пока не запомнишь.` : 'Здесь собираются термины, на которых были ошибки. Пока их нет.', 'Повторить', () => run('Повторение', { questions: review(), again: () => (weak().length ? review() : mix()), repeat: true }), !weakTerms),
      mode('Мини-задачи', codeTasks ? 'Три короткие программы с автопроверкой.' : 'Задачи с кодом есть в темах начиная с урока 3. Выбери их выше.', 'Решать', () => run('Мини-задачи', { questions: tasks(), again: tasks }), !codeTasks));
  }
  function menu() {
    drawChips();
    drawModes();
    fill(root, h('h1', 'Тренажёр'), h('p.lead', 'Короткие подходы лучше одного длинного: десять минут в день, и темы не забываются.'), h('h2.small-title', 'По каким темам спрашивать'), chips, modes);
  }
  menu();
  return page('trainer', root);
}
