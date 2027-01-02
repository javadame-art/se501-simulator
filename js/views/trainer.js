// Тренажёр: случайные вопросы, повторение слабых мест и мини-задачи.
import { button, fill, h, plural, shuffle } from '../core/dom.js';
import { course } from '../core/content.js';
import { instantiate } from '../core/questions.js';
import { lessonProgress } from '../core/progress.js';
import { store } from '../core/store.js';
import { icon } from '../core/icons.js';
import { inline } from '../core/markdown.js';
import { lead, option, pack, sectionHero, workHero } from './section.js';
import { page } from './shell.js';
import { pick, quizSession } from './quiz.js';

export function trainerView() {
  const passed = course.lessons.filter((l) => lessonProgress(l).status !== 'none');
  const chosen = new Set((passed.length ? passed : course.lessons.slice(0, 1)).map((l) => l.id));
  const root = h('div.section');
  const count = h('small');
  const chips = h('div.chips', { role: 'group', 'aria-label': 'Темы' });
  const drawChips = () => fill(chips, course.lessons.map((l) => h('button.chip-btn', { type: 'button', 'aria-pressed': String(chosen.has(l.id)), onclick: () => {
    if (chosen.has(l.id) && chosen.size > 1) chosen.delete(l.id);
    else chosen.add(l.id);
    drawChips();
    drawModes();
  } }, `${l.number}. ${l.title}`)));
  const first = h('div');
  const others = h('div.options-list');

  const bank = () => course.questions.filter((q) => chosen.has(q.lesson));
  const templates = () => course.trainer.templates.filter((t) => chosen.has(t.lesson));
  const weak = () => course.questions.filter((q) => q.terms?.some((id) => {
    const t = store.term(id);
    return t && t.wrong > 0 && t.box < 3;
  }));
  const due = () => Object.entries(store.terms).filter(([, t]) => t.wrong > 0 && t.box < 3).length;

  const run = (title, options) => {
    fill(root, workHero(title, 'К выбору режима', menu), quizSession({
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
    fill(root, workHero('Ответь своими словами', 'К выбору режима', menu), box);
    next();
  };

  function drawModes() {
    const weakTerms = due();
    const again = `${plural(weakTerms, 'термин', 'термина', 'терминов')}, где были ошибки. Возвращаются, пока не запомнишь.`;
    const repeat = () => run('Повторение', { questions: review(), again: review, repeat: true });
    const random = () => run('Случайные вопросы', { questions: mix(), again: mix, repeat: true });
    const ten = 'Десять вопросов. Числа в задачах каждый раз новые.';
    // Если есть ошибки, начинаем с них.
    fill(first, weakTerms ? lead('Повторение', again, repeat) : lead('Случайные вопросы', ten, random));
    fill(others, [
      weakTerms ? option({ name: 'play', title: 'Случайные вопросы', text: ten, onclick: random }) : option({ name: 'reset', title: 'Повторение', off: 'Ошибок пока нет. Появятся, и мы вернём их сюда.' }),
      option({ name: 'user', title: 'Ответь своими словами', text: 'Вопросы, как на уроке: отвечаешь вслух, потом сверяешь.', onclick: talk, off: course.trainer.oral.some((q) => chosen.has(q.lesson)) ? '' : 'Для выбранных тем таких вопросов ещё нет.' }),
      option({ name: 'code', title: 'Мини-задачи', text: 'Три короткие программы с автопроверкой.', onclick: () => run('Мини-задачи', { questions: tasks(), again: tasks }), off: course.trainer.tasks.some((t) => chosen.has(t.lesson)) ? '' : 'Задачи с кодом есть в темах начиная с урока 3.' }),
    ]);
    fill(count, `${chosen.size} из ${course.lessons.length}`);
  }
  function menu() {
    drawChips();
    drawModes();
    fill(root, sectionHero('trainer', 'Тренажёр', 'Случайные вопросы и повторение ошибок.'), first,
      h('div.tone', others, h('div.packs', pack({ mark: icon('list', 24), title: 'Темы вопросов', count }, h('p.muted', 'Сначала выбраны уроки, которые ты уже начал.'), chips))));
  }
  menu();
  return page('trainer', root);
}
