// Прохождение набора вопросов: тест урока, тренажёр, повторение, экзамен.
import { button, dialog, fill, h, plural, shuffle } from '../core/dom.js';
import { sideways } from '../core/sideways.js';
import { icon } from '../core/icons.js';
import { inline } from '../core/markdown.js';
import { instantiate, responseText } from '../core/questions.js';
import { logAnswer } from '../core/report.js';
import { store } from '../core/store.js';
import { course, lessonById, stepById } from '../core/content.js';
import { href } from '../core/router.js';
import { questionCard, showVerdict } from '../panels/question.js';

/** Чем чаще ошибались в терминах вопроса и чем дольше не повторяли, тем больше вес. */
export function weightOf(q) {
  const now = Date.now();
  return (q.terms ?? []).reduce((w, id) => {
    const t = store.term(id);
    if (!t) return w + 1;
    const due = t.due <= now;
    return w + (t.box === 0 && t.wrong ? 6 : due ? 3 : 0.25) + Math.min(3, t.wrong);
  }, 0.5);
}

/** Случайный набор: слабые места попадают чаще, типы вопросов не повторяются подряд. */
export function pick(bank, size, weighted = true) {
  const pool = shuffle(bank).map((q) => ({ q, k: weighted ? Math.random() ** (1 / weightOf(q)) : Math.random() })).sort((a, b) => b.k - a.k).slice(0, size).map((x) => instantiate(x.q));
  const out = [];
  while (pool.length) {
    const i = pool.findIndex((q) => q.type !== out.at(-1)?.type);
    out.push(...pool.splice(Math.max(0, i), 1));
  }
  return out;
}

const GRADES = [[91, 'Отлично'], [76, 'Хорошо'], [61, 'Удовлетворительно']];
export const gradeOf = (p) => GRADES.find(([min]) => p >= min)?.[1] ?? 'Пока не сдано';

/**
 * options: { questions, exam, pass, repeat (вернуть ошибки в конец), onFinish({ percent, right, wrong }), actions(result) }
 */
export function quizSession({ questions, exam = false, pass = 70, repeat = false, onFinish, actions = () => [], endless = null }) {
  const queue = [...questions];
  const total = queue.length;
  const answers = [];
  const bar = h('i');
  const count = h('span');
  const stage = h('div.quiz-stage');
  const el = h('div.quiz', h('div.quiz-top', count, h('div.track', { role: 'progressbar', 'aria-label': 'Вопросы', 'aria-valuemin': 0, 'aria-valuemax': total }, bar)), stage);
  let at = 0;

  const next = () => {
    if (at >= queue.length && endless) queue.push(endless());
    if (at >= queue.length) return finish();
    const q = queue[at];
    fill(count, endless ? `Вопрос ${at + 1}` : `Вопрос ${Math.min(at + 1, queue.length)} из ${queue.length}`);
    bar.style.width = `${(at / queue.length) * 100}%`;
    const foot = h('div.row.start');
    const card = questionCard(q, { exam, onAnswer: (right, response) => {
      logAnswer(q, right, response);
      const again = answers.some((a) => a.q === q);
      if (!again) answers.push({ q, right, response });
      if (!right && repeat && queue.filter((x) => x === q).length < 3) queue.splice(Math.min(queue.length, at + 4), 0, q);
      at++;
      bar.style.width = `${(at / queue.length) * 100}%`;
      fill(foot, button(at >= queue.length && !endless ? 'Показать результат' : 'Следующий вопрос', { icon: 'next', kind: 'primary', onclick: next }));
      foot.querySelector('button').focus({ preventScroll: true });
    } });
    fill(stage, answers.some((a) => a.q === q) ? h('p.again', icon('reset', 18), 'Здесь была ошибка. Попробуй ещё раз') : null, card, foot);
    if (el.isConnected && stage.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
    return undefined;
  };

  const finish = () => {
    const right = answers.filter((a) => a.right).length;
    const wrong = answers.filter((a) => !a.right);
    const percent = Math.round((right / Math.max(1, answers.length)) * 100);
    const result = { percent, right, total: answers.length, wrong, passed: percent >= pass };
    onFinish?.(result);
    fill(count, 'Готово');
    bar.style.width = '100%';
    fill(stage, h('div.quiz-result', { class: result.passed ? 'ok' : 'bad' },
      h('p.big-number', `${percent}%`), h('h2', exam ? `Оценка: ${gradeOf(percent).toLowerCase()}` : result.passed ? 'Тест сдан' : 'Нужно ещё немного'),
      h('p', `Верно ${right} из ${answers.length}. ${result.passed ? '' : `Чтобы сдать, нужно ${pass}%.`}`),
      h('div.row.start', actions(result))),
    wrong.length ? h('section.review', h('h3', `Разбор: ${plural(wrong.length, 'ошибка', 'ошибки', 'ошибок')}`), wrong.map(({ q, response }) => {
      const box = h('div');
      showVerdict(box, q, false);
      box.querySelector('.verdict').remove();
      const lesson = lessonById(q.lesson);
      const term = q.terms?.map((id) => course.terms.get(id)).find((t) => t?.step && t.lesson === q.lesson);
      const step = lesson && stepById(lesson, q.step ?? term?.step);
      return h('article.question', h('h3', { html: inline(q.q) }), q.code ? sideways(h('pre.mono.box', [].concat(q.code).join('\n'))) : null,
        q.commands ? sideways(h('pre.mono.box', q.commands.join('\n'))) : null,
        h('p', 'Твой ответ: ', q.type === 'choice' || q.type === 'order' || q.type === 'match' ? h('span', { html: inline(responseText(q, response)) }) : h('code', responseText(q, response) || 'пусто')), box,
        lesson ? h('p', h('a', { href: href('lesson', lesson.id, ...(step ? [step.id] : [])) }, icon('book', 18), ` Где это объяснялось: урок ${lesson.number}${step ? `, «${step.title}»` : ''}`)) : null);
    })) : null);
    el.scrollIntoView({ block: 'start' });
  };
  next();
  return el;
}
export { dialog };
