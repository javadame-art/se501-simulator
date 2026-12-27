// Главный экран: карточка текущего урока, прогресс и лента всех уроков.
import { button, copyText, dialog, fill, h, plural, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { course } from '../core/content.js';
import { STATUS, courseProgress, currentLesson, lessonProgress, progressText, resumeStep } from '../core/progress.js';
import { buildReport, reportFile, reportText, restoreFrom } from '../core/report.js';
import { go } from '../core/router.js';
import { store } from '../core/store.js';
import { shapePath } from '../panels/flow-shapes.js';
import { applyTheme, page } from './shell.js';

// Урок на карте отмечен фигурой блок-схемы, которая ему подходит по смыслу.
export function lessonShape(lesson, big = false) {
  const [w, hh] = big ? [132, 92] : [72, 50];
  const shape = lesson.shape ?? 'process';
  const { status } = lessonProgress(lesson);
  const el = h('span.shape', { class: status });
  el.innerHTML = `<svg viewBox="-3 -3 ${w + 6} ${hh + 6}" width="${w + 6}" height="${hh + 6}" aria-hidden="true"><path d="${shapePath(shape, w, hh)}"/></svg><b>${lesson.number}</b>`;
  return el;
}

/** Плавно превращает карточку в экран урока. */
export function openLesson(lesson, card) {
  const move = () => go('lesson', lesson.id, resumeStep(lesson));
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return move();
  card.style.viewTransitionName = 'lesson';
  const t = document.startViewTransition(() => new Promise((done) => {
    addEventListener('hashchange', () => setTimeout(done, 0), { once: true });
    move();
  }));
  // Браузер отменяет анимацию, если экран повернули или изменили размер. Урок при этом всё равно откроется.
  t.ready.catch(() => {});
  t.finished.catch(() => {}).finally(() => {
    card.style.viewTransitionName = '';
  });
  return t;
}

export function homeView() {
  const lesson = currentLesson();
  const p = lessonProgress(lesson);
  const all = courseProgress();
  const step = lesson.steps.find((s) => s.id === resumeStep(lesson));
  const card = h('article.hero-card', { onclick: (e) => !e.target.closest('button') && openLesson(lesson, card) },
    lessonShape(lesson, true),
    h('h1', lesson.title), h('p', lesson.summary),
    p.status === 'started' ? h('div.hero-progress', h('p', progressText(p)), h('div.track', { role: 'progressbar', 'aria-label': 'Прогресс урока', 'aria-valuenow': p.percent, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: `width:${p.percent}%` }))) : null,
    p.status === 'started' && step ? h('p.muted', `Остановились на шаге ${step.index + 1} из ${lesson.steps.length}: ${step.title}`) : null,
    button(p.done ? `Повторить урок ${lesson.number}` : p.status === 'started' ? `Продолжить урок ${lesson.number}` : `Начать урок ${lesson.number}`, { kind: 'primary big', onclick: () => openLesson(lesson, card) }));

  return page('home', [
    course.author ? h('p.author', 'Сделано: ', h('b', course.author)) : null,
    h('div.hero', card),
    h('section.progress-row',
      h('div.progress-main', h('p', h('b', `${all.percent}%`), ` пройдено ${all.done} из ${plural(all.total, 'урока', 'уроков', 'уроков')}`), h('div.track', { role: 'progressbar', 'aria-label': 'Прогресс курса', 'aria-valuenow': all.percent, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: `width:${all.percent}%` }))),
      h('div.row.start', button('Отчёт для разбора', { icon: 'file', kind: 'glass', onclick: makeReport }), button('Загрузить прогресс', { icon: 'up', kind: 'glass', onclick: loadProgress }), button('Сбросить', { icon: 'reset', kind: 'quiet', title: 'Сбросить прогресс', onclick: resetProgress }))),
    h('section.map', h('h2', 'Все уроки по порядку'), h('ol.lessons', course.lessons.map((l) => {
      const lp = lessonProgress(l);
      const t = store.test(l.id);
      const row = h('li', { class: `${lp.status} ${l === lesson ? 'now' : ''}` }, h('button.lesson-row', { type: 'button', onclick: () => openLesson(l, row) },
        lessonShape(l),
        h('span.lesson-info', h('strong', l.title), h('span', l.summary), lp.status === 'started' ? h('span.track', h('i', { style: `width:${lp.percent}%` })) : null),
        h('span.lesson-state', { class: lp.status }, lp.done ? icon('check', 18) : null, lp.status === 'started' ? `сделано ${lp.percent}%` : STATUS[lp.status], lp.skipped.length ? h('small', `пропущено: ${lp.skipped.length}`) : null)),
      l.test ? h('div.test-side', button(`Тест урока ${l.number}`, { icon: 'edit', kind: 'glass small', onclick: () => go('test', l.id) }), h('small', { class: t?.passed ? 'ok' : '' }, testStatus(t))) : null);
      return row;
    }))),
  ]);
}

export const testStatus = (t) => (t?.passed ? `пройден на ${t.best}%` : t ? `не пройден, лучший ${t.best}%` : 'не пройден');

function makeReport() {
  const report = buildReport();
  const text = reportText(report);
  // На телефоне файл надёжнее отдать через «Поделиться»: там есть «Сохранить в Файлы».
  const phoneFile = new File([reportFile(report)], 'progress-report.json', { type: 'application/json' });
  const phone = matchMedia('(pointer:coarse)').matches && Boolean(navigator.canShare?.({ files: [phoneFile] }));
  const share = () => navigator.share({ files: [phoneFile] }).catch((e) => e.name !== 'AbortError' && toast('Телефон не дал сохранить файл. Попробуй ещё раз.', 'bad'));
  const file = () => {
    const url = URL.createObjectURL(new Blob([reportFile(report)], { type: 'application/json' }));
    const a = h('a', { href: url, download: 'progress-report.json' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  if (!phone) file();
  copyText(text);
  dialog({ title: 'Отчёт готов', wide: true, body: [
    h('p', phone ? 'Нажми «Сохранить файл» и выбери «Сохранить в Файлы»: из этого файла можно вернуть весь прогресс. А текст отчёта уже скопирован, его можно вставить в чат.' : 'Файл progress-report.json скачивается, а этот текст уже в буфере обмена. Вставь его в чат сочетанием Ctrl+V.'),
    h('textarea.field.mono', { rows: 14, readOnly: true, 'aria-label': 'Текст отчёта', value: text }),
  ], actions: [phone ? { label: 'Сохранить файл', onclick: () => (share(), false) } : { label: 'Скачать ещё раз', onclick: () => (file(), false) }, { label: 'Скопировать ещё раз', onclick: () => (copyText(text), false) }, { label: 'Готово', kind: 'primary' }] });
}

function loadProgress() {
  const input = h('input', { type: 'file', accept: '.json,application/json' });
  const note = h('p', { role: 'status' });
  const close = dialog({ title: 'Загрузить прогресс', body: [
    h('p', 'Выбери файл progress-report.json с другого устройства. Прогресс на этом устройстве заменится тем, что в файле.'),
    h('label.drop', input, h('span', 'Выбрать файл')), note,
  ], actions: [{ label: 'Отмена' }] });
  input.addEventListener('change', async () => {
    try {
      restoreFrom(await input.files[0].text());
      close();
      applyTheme();
      toast('Прогресс восстановлен', 'ok');
      go('home');
      dispatchEvent(new Event('app:refresh'));
    } catch (e) {
      note.className = 'bad-text';
      fill(note, e.message);
    }
  });
}

function resetProgress() {
  dialog({ title: 'Сбросить прогресс?', body: h('p', 'Пройденные шаги, результаты тестов и твой код удалятся на этом устройстве. Вернуть их можно только из файла отчёта, поэтому сначала скачай его.'), actions: [
    { label: 'Отмена' },
    { label: 'Сбросить всё', kind: 'danger', onclick: () => {
      store.reset();
      toast('Прогресс сброшен');
      dispatchEvent(new Event('app:refresh'));
    } },
  ] });
}
