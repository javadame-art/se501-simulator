// Запуск приложения: загрузка уроков, адреса страниц.
import { mustEnter, startAccount } from './core/account.js';
import { button, fill, h } from './core/dom.js';
import { t } from './core/i18n.js';
import { course, lessonById, loadCourse, loadLessons, stepById } from './core/content.js';
import { setupTermPopovers } from './core/render.js';
import { isOpen, trail } from './core/progress.js';
import { go, route, startRouter } from './core/router.js';
import { startOffline } from './core/offline.js';
import { keepPlan, startReminders } from './core/reminders.js';
import { loadAudioManifest } from './core/speech.js';
import { keepStill } from './core/still.js';
import { loadStore, store } from './core/store.js';
import { startMotion } from './core/motion.js';
import { applyTheme, paintTop } from './core/theme.js';
import { homeView, leaveHome } from './views/home.js';
import { leaveLesson, lessonQuizView, lessonView, partDoneView } from './views/lesson.js';
import { lockedView } from './views/locked.js';
import { askReminders } from './views/reminders.js';
import { askLogin } from './views/login.js';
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

/** Какие уроки нужны странице целиком. Остальным страницам хватает оглавления. */
function needed({ name, parts }) {
  if (['trainer', 'exams', 'glossary'].includes(name)) return course.lessons;
  const lesson = ['lesson', 'test'].includes(name) && lessonById(parts[0]);
  return lesson && isOpen(lesson) ? [lesson] : [];
}

/** Первая страница готова: заставка из index.html может уходить. */
const shown = () => {
  window.bootDone?.();
  delete window.bootDone;
};

let visit = 0;
async function show(where) {
  leaveLesson();
  leaveSandbox();
  leaveHome();
  const mine = ++visit;
  const waiting = needed(where).filter((l) => !l.ready);
  if (waiting.length) {
    const slow = setTimeout(() => mine === visit && fill(app, h('div.crash', h('p.lead', { role: 'status' }, 'Загружаю урок…'))), 250);
    try {
      await loadLessons(waiting);
    } catch {
      if (mine === visit) {
        fill(app, h('div.crash', h('h1', 'Урок не загрузился'), h('p', 'Похоже, нет интернета, а этот урок ещё не сохранён на устройстве. Подключись и попробуй снова.'),
          h('div.row.start', button('Попробовать снова', { kind: 'primary', onclick: () => route(true) }), button('К списку уроков', { icon: 'home', kind: 'quiet', onclick: () => go('home') }))));
        shown();
      }
      return;
    } finally {
      clearTimeout(slow);
    }
    if (mine !== visit) return; // пока урок загружался, открыли другую страницу
  }
  draw(where);
  shown();
  keepPlan();
}

function draw({ name, parts }) {
  let view;
  let title = TITLES[name];
  if (name === 'lesson') {
    const lesson = lessonById(parts[0]);
    if (lesson) {
      title = lesson.title;
      view = !isOpen(lesson) ? lockedView(lesson) : parts[1] === 'quiz' ? lessonQuizView(lesson) : /^part-\d+$/.test(parts[1] ?? '') ? partDoneView(lesson, Number(parts[1].slice(5))) : lessonView(lesson, stepById(lesson, parts[1]) ?? lesson.steps[0]);
    }
  }
  if (name === 'test' && lessonById(parts[0])?.test) {
    const lesson = lessonById(parts[0]);
    title = `Тест урока ${lesson.number}`;
    view = isOpen(lesson) ? testView(lesson) : lockedView(lesson);
  }
  view ??= (PAGES[name] ?? homeView)(parts);
  document.title = title ? `${t(title)} | ${course.title}` : course.title;
  fill(app, view);
  paintTop();
  scrollTo(0, 0);
}

async function start() {
  loadStore();
  document.documentElement.lang = store.settings.lang;
  applyTheme();
  keepStill();
  startMotion();
  try {
    await Promise.all([loadCourse(store.settings.lang), loadAudioManifest()]);
  } catch (e) {
    const local = location.protocol === 'file:';
    fill(app, h('div.crash', h('h1', 'Уроки не загрузились'),
      h('p', local ? 'Страница открыта двойным щелчком как файл, а браузер в таком режиме не разрешает читать уроки. Запусти сайт через локальный сервер: в папке проекта выполни python -m http.server и открой http://localhost:8000' : e.message),
      button('Попробовать снова', { kind: 'primary', onclick: () => location.reload() })));
    shown();
    return;
  }
  const skip = document.querySelector('.skip');
  if (skip) fill(skip, 'К содержанию');
  if (mustEnter()) await askLogin();
  setupTermPopovers();
  startRouter(show);
  addEventListener('app:refresh', () => route(true));
  // С другого устройства пришёл прогресс: дорожка показывает его сразу, а открытый урок не трогаем.
  addEventListener('progress:merged', () => document.querySelector('.page-home') && !document.querySelector('dialog[open]') && route(true));
  startOffline();
  startReminders();
  startAccount();
  askReminders();
  // Урок, который откроют следующим, готовим заранее.
  const next = trail().now?.lesson;
  if (next) setTimeout(() => loadLessons([next]).then(keepPlan).catch(() => {}), 600);
}
start();
