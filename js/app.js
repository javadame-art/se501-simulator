// Запуск приложения: загрузка уроков, адреса страниц.
import { button, fill, h } from './core/dom.js';
import { t } from './core/i18n.js';
import { course, lessonById, loadCourse, stepById } from './core/content.js';
import { setupTermPopovers } from './core/render.js';
import { route, startRouter } from './core/router.js';
import { loadAudioManifest } from './core/speech.js';
import { keepStill } from './core/still.js';
import { loadStore, store } from './core/store.js';
import { applyTheme } from './core/theme.js';
import { homeView, leaveHome } from './views/home.js';
import { leaveLesson, lessonQuizView, lessonView, partDoneView } from './views/lesson.js';
import { testView } from './views/test.js';
import { homeworkView } from './views/homework.js';
import { trainerView } from './views/trainer.js';
import { examsView } from './views/exams.js';
import { cheatsheetView } from './views/cheatsheet.js';
import { glossaryView } from './views/glossary.js';
import { leaveSandbox, sandboxView } from './views/sandbox.js';

const app = document.getElementById('app');
const PAGES = { home: homeView, homework: homeworkView, trainer: trainerView, exams: examsView, cheatsheet: cheatsheetView, glossary: glossaryView, sandbox: sandboxView };
const TITLES = { homework: 'Домашние задания', trainer: 'Тренажёр', exams: 'Экзамены', cheatsheet: 'Шпаргалка', glossary: 'Глоссарий', sandbox: 'Песочница' };

function show({ name, parts }) {
  leaveLesson();
  leaveSandbox();
  leaveHome();
  let view;
  let title = TITLES[name];
  if (name === 'lesson') {
    const lesson = lessonById(parts[0]);
    if (lesson) {
      title = lesson.title;
      view = parts[1] === 'quiz' ? lessonQuizView(lesson) : /^part-\d+$/.test(parts[1] ?? '') ? partDoneView(lesson, Number(parts[1].slice(5))) : lessonView(lesson, stepById(lesson, parts[1]) ?? lesson.steps[0]);
    }
  }
  if (name === 'test' && lessonById(parts[0])?.test) {
    const lesson = lessonById(parts[0]);
    title = `Тест урока ${lesson.number}`;
    view = testView(lesson);
  }
  view ??= (PAGES[name] ?? homeView)(parts);
  document.title = title ? `${t(title)} | ${course.title}` : course.title;
  fill(app, view);
  scrollTo(0, 0);
}

async function start() {
  loadStore();
  document.documentElement.lang = store.settings.lang;
  applyTheme();
  keepStill();
  try {
    await Promise.all([loadCourse(store.settings.lang), loadAudioManifest()]);
  } catch (e) {
    const local = location.protocol === 'file:';
    fill(app, h('div.crash', h('h1', 'Уроки не загрузились'),
      h('p', local ? 'Страница открыта двойным щелчком как файл, а браузер в таком режиме не разрешает читать уроки. Запусти сайт через локальный сервер: в папке проекта выполни python -m http.server и открой http://localhost:8000' : e.message),
      button('Попробовать снова', { kind: 'primary', onclick: () => location.reload() })));
    return;
  }
  const skip = document.querySelector('.skip');
  if (skip) fill(skip, 'К содержанию');
  setupTermPopovers();
  startRouter(show);
  addEventListener('app:refresh', () => route(true));
}
start();
