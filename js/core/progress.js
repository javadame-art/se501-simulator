// Что считать пройденным. Все страницы берут статусы отсюда, чтобы цифры везде совпадали.
import { course } from './content.js';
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

/** Урок для большой карточки: начатый последним, а если он пройден, следующий по порядку. */
export function currentLesson() {
  const last = course.lessons.find((l) => l.id === store.last?.lesson);
  if (last && !lessonProgress(last).done) return last;
  const from = last ? course.lessons.indexOf(last) + 1 : 0;
  return course.lessons.slice(from).find((l) => !lessonProgress(l).done) ?? course.lessons.find((l) => !lessonProgress(l).done) ?? course.lessons.at(-1);
}

/** Шаг, с которого продолжать урок. */
export function resumeStep(lesson) {
  const saved = store.position(lesson.id);
  if (saved === 'quiz' || lesson.steps.some((s) => s.id === saved)) return saved;
  return lesson.steps[0].id;
}
