// Тренажёр: случайные вопросы, повторение слабых мест и мини-задачи.
import { button, fill, h, plural, shuffle } from '../core/dom.js';
import { course } from '../core/content.js';
import { instantiate } from '../core/questions.js';
import { lessonProgress } from '../core/progress.js';
import { store } from '../core/store.js';
import { inline } from '../core/markdown.js';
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

  /** Ответ вслух: сначала вопрос, потом ответ. «Не знал» возвращает вопрос в конец очереди. */
  const talk = () => {
    const queue = shuffle(course.trainer.oral.filter((q) => chosen.has(q.lesson))).slice(0, 8);
    const total = queue.length;
    let knew = 0;
    const box = h('div.talk');
    const next = () => {
      const q = queue.shift();
      if (!q) {
        fill(box, h('h2', 'Готово'), h('p', `Сразу ответил на ${knew} из ${total}. Остальные ты повторил ещё раз.`), h('div.row.start', button('Ещё раз', { icon: 'reset', kind: 'primary', onclick: talk }), button('К выбору режима', { onclick: menu })));
        return;
      }
      const answer = h('div.note.life', { hidden: true }, h('b', 'Ответ'), h('p', { html: inline(q.a) }));
      const foot = h('div.row.start', button('Показать ответ', { icon: 'key', kind: 'primary', onclick: () => {
        answer.hidden = false;
        fill(foot, button('Знал', { icon: 'check', kind: 'primary', onclick: () => {
          if (!q.again) knew++;
          next();
        } }), button('Не знал, повторю', { icon: 'reset', onclick: () => {
          queue.push({ ...q, again: true });
          next();
        } }));
      } }));
      fill(box, h('p.muted', `Осталось вопросов: ${queue.length + 1}`), h('h2', { html: inline(q.q) }), h('p.muted', 'Скажи ответ вслух, как преподавателю. Потом открой и сравни.'), answer, foot);
    };
    fill(root, h('div.row', h('h1', 'Ответь своими словами'), button('К выбору режима', { icon: 'back', kind: 'quiet', onclick: menu })), box);
    next();
  };

  function drawModes() {
    const weakTerms = due();
    const mode = (title, text, action, fn, disabled) => h('article.mode', h('h2', title), h('p', text), button(action, { kind: 'primary', disabled, onclick: fn }));
    const codeTasks = course.trainer.tasks.filter((t) => chosen.has(t.lesson)).length;
    fill(modes,
      mode('Случайные вопросы', 'Десять вопросов по выбранным темам. Числа в задачах каждый раз новые.', 'Начать', () => run('Случайные вопросы', { questions: mix(), again: mix, repeat: true })),
      mode('Повторение', weakTerms ? `${plural(weakTerms, 'термин', 'термина', 'терминов')}, где были ошибки. Они возвращаются чаще, пока не запомнишь.` : 'Здесь собираются термины, на которых были ошибки. Пока их нет.', 'Повторить', () => run('Повторение', { questions: review(), again: () => (weak().length ? review() : mix()), repeat: true }), !weakTerms),
      mode('Ответь своими словами', 'Вопросы, которые преподаватель задаёт на уроке. Отвечаешь вслух, потом сверяешь с ответом.', 'Отвечать', talk, !course.trainer.oral.some((q) => chosen.has(q.lesson))),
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
