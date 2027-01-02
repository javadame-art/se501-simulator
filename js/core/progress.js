// Что считать пройденным. Все страницы берут статусы отсюда, чтобы цифры везде совпадали.
import { course, partsOf } from './content.js';
import { mayBeAdmin } from './session.js';
import { store } from './store.js';

export const STATUS = { done: 'пройден', started: 'начат', none: 'не пройден' };

export function lessonProgress(lesson) {
  const doneSteps = lesson.steps.filter((s) => store.isDone(lesson.id, s.id)).length;
  const skipped = lesson.steps.filter((s) => store.isSkipped(lesson.id, s.id));
  const quiz = store.quiz(lesson.id);
  const total = lesson.steps.length + 1;
  const done = doneSteps === lesson.steps.length && Boolean(quiz?.passed);
  const place = store.position(lesson.id);
  const opened = Boolean(place) && place !== lesson.steps[0].id;
  return {
    doneSteps, skipped, steps: lesson.steps.length, quiz, done,
    status: done ? 'done' : doneSteps || skipped.length || quiz || opened ? 'started' : 'none',
    percent: Math.round(((doneSteps + (quiz?.passed ? 1 : 0)) / total) * 100),
  };
}

/** Подпись под уроком: сколько сделано на самом деле и сколько заданий пропущено. */
export const progressText = (p) => `Сделано ${p.percent}%${p.skipped.length ? `, пропущено заданий: ${p.skipped.length}` : ''}`;

/** Процент курса: только полностью пройденные уроки. */
export function courseProgress() {
  const done = course.lessons.filter((l) => lessonProgress(l).done).length;
  return { done, total: course.lessons.length, percent: Math.round((done / course.lessons.length) * 100) };
}

export const nextLesson = (lesson) => course.lessons[course.lessons.indexOf(lesson) + 1] ?? null;

// ---------- Какие уроки открыты ----------
/** Следующий урок открывается, когда все уроки выше пройдены на 100%. Пройденный урок не закрывается, а в режиме умника открыты все. */
export function openLessons() {
  let free = true;
  return new Set(course.lessons.filter((lesson) => {
    const { done } = lessonProgress(lesson);
    const open = free || done || (store.settings.admin && mayBeAdmin());
    free &&= done;
    return open;
  }));
}
export const isOpen = (lesson) => openLessons().has(lesson);
/** Урок, который держит остальные: первый непройденный. */
export const gate = () => course.lessons.find((l) => !lessonProgress(l).done) ?? null;

// ---------- Части урока ----------
export function partProgress(lesson, part) {
  const done = part.steps.filter((s) => store.isDone(lesson.id, s.id)).length;
  const skipped = part.steps.filter((s) => store.isSkipped(lesson.id, s.id));
  return { done, skipped, total: part.steps.length, status: done === part.steps.length ? 'done' : done || skipped.length ? 'started' : 'none', left: part.steps.length - done - skipped.length };
}
/** С какого шага открыть часть: первый несделанный, а в пройденной части самый первый. */
export const partStart = (lesson, part) => part.steps.find((s) => !store.isDone(lesson.id, s.id) && !store.isSkipped(lesson.id, s.id)) ?? part.steps.find((s) => !store.isDone(lesson.id, s.id)) ?? part.steps[0];

/** Дорожка курса: части урока, вопросы по уроку, отдельный тест. */
export function trail() {
  const nodes = course.lessons.flatMap((lesson) => {
    const quiz = store.quiz(lesson.id);
    const test = store.test(lesson.id);
    return [
      ...partsOf(lesson).map((part) => {
        const p = partProgress(lesson, part);
        return { lesson, kind: 'part', part, status: p.status, p, passed: p.left === 0 };
      }),
      { lesson, kind: 'quiz', status: quiz?.passed ? 'done' : quiz ? 'started' : 'none', result: quiz, passed: Boolean(quiz?.passed) },
      lesson.test ? { lesson, kind: 'test', status: test?.passed ? 'done' : test ? 'started' : 'none', result: test, passed: Boolean(test?.passed) } : null,
    ].filter(Boolean);
  });
  // Текущая часть: первая несделанная в уроке, где занимались в последний раз. Просто открытый урок не считается.
  const open = openLessons();
  const can = nodes.filter((n) => open.has(n.lesson));
  const last = can.findIndex((n) => n.lesson.id === store.last?.lesson && n.status !== 'none');
  const place = can.findIndex((n) => n.kind === 'part' && n.status !== 'none' && n.lesson.id === store.last?.lesson && n.part.steps.some((s) => s.id === store.last.step));
  const from = Math.max(0, place >= 0 ? place : last);
  const now = can.slice(from).find((n) => !n.passed) ?? can.find((n) => !n.passed) ?? can.find((n) => n.status !== 'done') ?? null;
  return { nodes, now, open };
}
