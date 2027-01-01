// Загрузка учебного контента. Урок добавляется файлом в content/lessons и строкой в content/index.json.
// При открытии сайта приходит только оглавление (outline.json, его делает npm run files), а сам урок загружается, когда его открыли.
import { addWords, lang, localize, setLanguage } from './i18n.js';
import { reloadVoices, setPronunciation } from './speech.js';

export const course = { lessons: [], terms: new Map(), questions: [], homework: [], cheatsheet: [], exams: [], trainer: { templates: [], tasks: [] } };
let extraTerms = [];
let common = {}; // общий словарь языка: кнопки, подписи, шпаргалка

async function json(path, missing) {
  const r = await fetch(new URL(`../../content/${path}`, import.meta.url));
  if (r.status === 404 && missing) return missing;
  if (!r.ok) throw new Error(`Файл content/${path} не найден (${r.status}).`);
  const text = await r.text();
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`В файле content/${path} ошибка записи JSON: ${e.message}`);
  }
}

export async function loadCourse(code = 'ru') {
  const own = code === 'ru' ? '' : `${code}/`;
  const files = ['glossary.json', 'cheatsheet.json', 'exams.json', 'trainer.json'].map((f) => json(f));
  const dictionaries = own ? [json(`${own}ui.json`, {}), json(`${own}common.json`, {})] : [];
  const [outline, pronunciation, ui = {}, rest = {}] = await Promise.all([json(`${own}outline.json`), json(`${own}pronunciation.json`), ...dictionaries]);
  common = { ...ui, ...rest };
  setLanguage(code, own ? common : null);
  reloadVoices();
  setPronunciation(pronunciation);
  const [glossary, cheatsheet, exams, trainer] = localize(await Promise.all(files), common);
  extraTerms = glossary.terms;
  const { title, subtitle, author, lessons } = outline;
  Object.assign(course, assemble(lessons, extraTerms), { title, subtitle, author, cheatsheet: cheatsheet.groups, exams: exams.exams, trainer });
  return course;
}

const loading = new Map();
/** Уроки целиком: тексты, задания, вопросы. Второй раз ничего не загружается. */
export async function loadLessons(list) {
  const waiting = list.filter((l) => !l.ready);
  if (!waiting.length) return;
  await Promise.all(waiting.map((lesson) => {
    if (!loading.has(lesson)) {
      loading.set(lesson, fetchLesson(lesson).catch((e) => {
        loading.delete(lesson); // не вышло: в следующий раз попробуем снова
        throw e;
      }));
    }
    return loading.get(lesson);
  }));
  if (waiting.every((l) => l.ready)) return; // другая страница ждала то же самое и уже всё собрала
  Object.assign(course, assemble(course.lessons, extraTerms));
  for (const lesson of waiting) lesson.ready = true;
}
async function fetchLesson(lesson) {
  const own = lang() === 'ru' ? '' : `${lang()}/`;
  const [full, words] = await Promise.all([json(`lessons/${lesson.file}`), own ? json(`${own}lessons/${lesson.file}`, {}) : {}]);
  if (own) addWords(words);
  Object.assign(lesson, own ? localize(full, { ...common, ...words }) : full);
  partCache.delete(lesson);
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
