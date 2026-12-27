// Загрузка учебного контента. Урок добавляется файлом в content/lessons и строкой в content/index.json.
import { localize, setLanguage } from './i18n.js';
import { reloadVoices, setPronunciation } from './speech.js';

export const course = { lessons: [], terms: new Map(), questions: [], homework: [], cheatsheet: [], exams: [], trainer: { templates: [], tasks: [] } };

async function json(path) {
  const r = await fetch(new URL(`../../content/${path}`, import.meta.url));
  if (!r.ok) throw new Error(`Файл content/${path} не найден (${r.status}).`);
  const text = await r.text();
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`В файле content/${path} ошибка записи JSON: ${e.message}`);
  }
}

/** Все словари языка одним списком. Если словаря для файла нет, этот урок останется на русском. */
async function dictionary(code, files) {
  const parts = await Promise.all(files.map((f) => json(`${code}/${f}`).catch(() => ({}))));
  return Object.assign({}, ...parts);
}

export async function loadCourse(code = 'ru') {
  let index = await json('index.json');
  const loaded = Promise.all([
    Promise.all(index.lessons.map((f) => json(`lessons/${f}`))),
    json('glossary.json'), json('cheatsheet.json'), json('exams.json'), json('trainer.json'), json(code === 'ru' ? 'pronunciation.json' : `${code}/pronunciation.json`),
  ]);
  const words = code === 'ru' ? null : await dictionary(code, ['ui.json', 'common.json', ...index.lessons.map((f) => `lessons/${f}`)]);
  setLanguage(code, words);
  reloadVoices();
  let [lessons, glossary, cheatsheet, exams, trainer, pronunciation] = await loaded;
  if (words) [index, lessons, glossary, cheatsheet, exams, trainer] = localize([index, lessons, glossary, cheatsheet, exams, trainer], words);
  setPronunciation(pronunciation);
  Object.assign(course, assemble(lessons, glossary.terms), { title: index.title, subtitle: index.subtitle, author: index.author, cheatsheet: cheatsheet.groups, exams: exams.exams, trainer });
  return course;
}

/** Собирает из файлов уроков общий курс: шаги, термины, банк вопросов, домашние задания. */
export function assemble(lessons, extraTerms = []) {
  const terms = new Map();
  const questions = [];
  const homework = [];
  for (const lesson of lessons) {
    lesson.steps = lesson.sections.flatMap((s, n) => s.steps.map((step) => Object.assign(step, { section: s.title, sectionIndex: n, lesson: lesson.id })));
    lesson.steps.forEach((s, i) => {
      s.index = i;
      (s.practice?.questions ?? []).forEach((q, k) => Object.assign(q, { id: `${lesson.id}/${s.id}#${k + 1}`, lesson: lesson.id, step: s.id }));
    });
    for (const t of lesson.glossary ?? []) terms.set(t.id, { ...t, lesson: lesson.id, step: t.step ?? lesson.steps.find((s) => String(s.text).includes(`[[${t.id}`))?.id });
    (lesson.quiz?.questions ?? []).forEach((q, i) => questions.push(Object.assign(q, { id: `${lesson.id}-q${i + 1}`, lesson: lesson.id })));
    (lesson.test?.questions ?? []).forEach((q, i) => Object.assign(q, { id: `${lesson.id}-t${i + 1}`, lesson: lesson.id }));
    for (const hw of lesson.homework ?? []) homework.push({ ...hw, lesson: lesson.id });
  }
  for (const t of extraTerms) if (!terms.has(t.id)) terms.set(t.id, t);
  return { lessons, terms, questions, homework };
}

export const lessonById = (id) => course.lessons.find((l) => l.id === id);
export const stepById = (lesson, id) => lesson?.steps.find((s) => s.id === id);

// ---------- Части урока ----------
// Урок пройти за один раз трудно, поэтому он делится на короткие части: в каждой не больше пяти шагов одного раздела.

const PART = 5;
const partCache = new WeakMap();
/** [{ n, title, piece, pieces, steps }]. Длинный раздел делится поровну: 11 шагов это 4, 4 и 3. */
export function partsOf(lesson) {
  if (partCache.has(lesson)) return partCache.get(lesson);
  const parts = [];
  for (const { title, steps } of lesson.sections) {
    const pieces = Math.ceil(steps.length / PART);
    let from = 0;
    for (let piece = 1; piece <= pieces; piece++) {
      const size = Math.floor(steps.length / pieces) + (piece <= steps.length % pieces ? 1 : 0);
      parts.push({ n: parts.length + 1, title, piece, pieces, steps: steps.slice(from, from + size) });
      from += size;
    }
  }
  partCache.set(lesson, parts);
  return parts;
}
export const partOf = (lesson, step) => partsOf(lesson).find((p) => p.steps.includes(step));
