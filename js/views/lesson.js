// Экран урока: панель сверху, объяснение слева, симулятор справа, «Назад» и «Далее» снизу.
import { sceneArt, sceneHue } from './scenery.js';
import { button, dialog, fill, h, plural, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { inline, parseMarkdown } from '../core/markdown.js';
import { renderBlock, renderMarkdown } from '../core/render.js';
import { go } from '../core/router.js';
import { audioFor, bestVoice, speaker, speechOf, speechSupported } from '../core/speech.js';
import { store } from '../core/store.js';
import { partOf, partsOf } from '../core/content.js';
import { gate, isOpen, lessonProgress, nextLesson, partProgress, partStart, progressText } from '../core/progress.js';
import { mountPractice } from '../panels/practice.js';
import { openSettings, rateSelect, voiceSelect } from './shell.js';
import { pick, quizSession } from './quiz.js';
import { lessonRing, tint } from './ring.js';

let cleanup = () => {};
let cameByNext = false;
let lastPlace = { lesson: '', at: 0 }; // откуда пришли: вперёд страница выезжает справа, назад слева

export function leaveLesson() {
  cleanup();
  cleanup = () => {};
  speaker.stop();
}

const exit = (lesson) => {
  toast(`Место в уроке сохранено. ${progressText(lessonProgress(lesson))}`);
  go('home');
};

function frame(lesson, position, content, nav) {
  // Полоска и счёт показывают короткую часть урока, а не весь урок.
  const part = position === 'quiz' ? null : partOf(lesson, lesson.steps[position]);
  const total = part?.steps.length ?? 1;
  const now = part ? position - part.steps[0].index + 1 : 1;
  const bar = h('header.top.lesson-top',
    button('Уроки', { icon: 'back', kind: 'flat leave', title: 'Выйти к списку уроков', onclick: () => exit(lesson) }),
    lessonRing(lesson, { title: 'Меню урока', onclick: () => lessonMenu(lesson, position) }),
    h('div.lesson-name', h('strong', lesson.title), h('span', part ? `Шаг ${now} из ${total}` : 'Проверь себя')),
    h('div.top-actions', button('', { icon: 'gear', kind: 'round bare', title: 'Настройки', onclick: openSettings })),
    h('div.track', { role: 'progressbar', 'aria-label': 'Прогресс части', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': now }, part ? part.steps.map((s) => h('i', { class: stateOf(lesson, s, lesson.steps[position]) })) : h('i.now')));
  const at = part ? position : lesson.steps.length;
  const way = lastPlace.lesson === lesson.id ? Math.sign(at - lastPlace.at) : 0;
  lastPlace = { lesson: lesson.id, at };
  return h('div.lesson.tone-in', { class: way ? 'step' : 'opens', style: `--hue:${sceneHue(lesson.id)};--dx:${way * 30}px` }, bar, content, nav);
}

let scrolled = 0;
addEventListener('scroll', () => { scrolled = performance.now(); }, { passive: true });
/** Нижняя панель. Касание, которым останавливают прокрутку, нажатием не считается. */
function bottomBar(...items) {
  let stray = false;
  const bar = h('footer.lesson-nav', items);
  bar.addEventListener('pointerdown', () => { stray = performance.now() - scrolled < 160; }, true);
  bar.addEventListener('click', (e) => {
    if (!stray || !e.detail) return; // detail 0: нажали с клавиатуры
    stray = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);
  return bar;
}

/** Как показать шаг на линии: сделан, пропущен, открыт сейчас. */
const stateOf = (lesson, s, current) => `${store.isDone(lesson.id, s.id) ? 'done' : store.isSkipped(lesson.id, s.id) ? 'miss' : ''} ${s === current ? 'now' : ''}`;

/** Шапка страницы: рисунок темы, раздел, название и линия шагов этой части. */
function hero(lesson, section, title, step = null) {
  const steps = step ? partOf(lesson, step).steps : [];
  // Шаг, с которого только что пришли по «Далее»: галочка рисуется, линия дотягивается до нового кружка.
  const from = cameByNext && step ? lesson.steps[step.index - 1] : null;
  const line = steps.length > 1 ? h('ol.line', { 'aria-label': 'Шаги этой части' }, steps.map((s) => h('li', { class: `${stateOf(lesson, s, step)} ${s === from && store.isDone(lesson.id, s.id) ? 'just' : ''}` },
      h('button', { type: 'button', title: s.title, 'aria-label': s.title, 'aria-current': s === step ? 'step' : null, onclick: () => go('lesson', lesson.id, s.id) }, store.isDone(lesson.id, s.id) && s !== step ? icon('check', 16) : null)))) : null;
  const el = h('header.hero', sceneArt(lesson.id), h('p.section-name', section), h('h1', title), line);
  // Пока шапка видна, полоска в верхней панели не нужна: на линии то же самое. Появляется, когда шапка уехала вверх.
  new IntersectionObserver(([e]) => el.closest('.lesson')?.classList.toggle('past', !e.isIntersecting), { rootMargin: '-62px 0px 0px' }).observe(line ?? el);
  return el;
}

/** Все шаги урока: сколько сделано, что дальше, разделы раскрываются по одному. */
export function lessonMenu(lesson, position) {
  const p = lessonProgress(lesson);
  const state = (st) => (store.isDone(lesson.id, st.id) ? 'done' : store.isSkipped(lesson.id, st.id) ? 'miss' : '');
  const next = lesson.steps.find((st) => !state(st)) ?? p.skipped[0] ?? null;
  const here = position === -1 ? next : lesson.steps[position];
  const open = (id) => {
    close();
    go('lesson', lesson.id, id);
  };
  const row = (id, title, c, note) => h('li', { class: c }, h('button', { type: 'button', 'aria-current': c.includes('now') ? 'step' : null, onclick: () => open(id) },
    h('span', c.includes('done') ? icon('check', 16) : null), h('b', title), note ? h('small', note) : null));
  const chapter = (title, count, opened, rows) => h('details', { name: 'chapters', open: opened }, h('summary', h('span', title), count, icon('down', 20)), h('ol.steps', rows));
  const bars = h('div.bars', { role: 'img', 'aria-label': progressText(p) }, lesson.sections.map((sec) => {
    const share = (kind) => `width:${(sec.steps.filter((st) => state(st) === kind).length / sec.steps.length) * 100}%`;
    return h('i', { style: `flex:${sec.steps.length}` }, h('u', { style: share('done') }), h('u.miss', { style: share('miss') }));
  }));
  const close = dialog({
    title: `Урок ${lesson.number}. ${lesson.title}`, kind: 'sheet tone', hue: sceneHue(lesson.id),
    head: [sceneArt(lesson.id), h('div', h('small', `Урок ${lesson.number}`), h('h2', { tabindex: '-1', autofocus: true }, lesson.title))],
    body: [
      h('p', lesson.summary),
      h('div.score', h('div.score-row', h('span', `Пройдено ${p.doneSteps} из ${p.steps}`, p.skipped.length ? `, пропущено ${p.skipped.length}` : ''), h('b.pct', { class: p.percent ? 'on' : '', style: tint(p.percent) }, `${p.percent}%`)), bars),
      h('div.chapters', lesson.sections.map((sec) => {
        const done = sec.steps.filter((st) => state(st) === 'done').length;
        const all = done === sec.steps.length;
        return chapter(sec.title, all ? icon('check', 20) : h('small', `${done} из ${sec.steps.length}`), sec.steps.includes(here),
          sec.steps.map((st) => row(st.id, st.title, `${state(st)} ${st === here ? 'now' : ''}`, state(st) === 'miss' ? 'пропущено' : '')));
      }), chapter('Проверка', h('small', p.quiz?.passed ? 'пройдена' : 'вопросы'), !here, [row('quiz', 'Проверь себя: вопросы с объяснениями', p.quiz?.passed ? 'done' : !here ? 'now' : '')])),
      position === -1 ? null : button('Выйти к списку уроков', { icon: 'home', kind: 'wide-btn', onclick: () => {
        close();
        exit(lesson);
      } }),
    ],
    foot: h('button.btn.primary', { type: 'button', onclick: () => open(next?.id ?? 'quiz') }, h('span', p.status === 'none' ? 'Начать урок' : next ? 'Продолжить' : 'Проверить себя'), h('small', next?.title ?? 'Вопросы по всему уроку'), icon('next', 22)),
  });
}

// На телефоне панель стоит не справа, а под текстом.
const placed = (text) => {
  if (!matchMedia('(max-width: 920px)').matches) return text;
  return [].concat(text).map((l) => l.replace(/Справа(?! налево| внизу| вверху)/g, 'Ниже').replace(/справа(?! налево| внизу| вверху)/g, 'ниже'));
};

export function lessonView(lesson, step) {
  leaveLesson();
  store.setLast(lesson.id, step.id);
  const prev = lesson.steps[step.index - 1];
  const part = partOf(lesson, step);
  // После последнего шага части показываем итог, а не сразу следующий раздел.
  const forwardTo = part.steps.at(-1) === step ? `part-${part.n}` : lesson.steps[step.index + 1].id;
  const p = step.practice;
  let solved = !p || store.isDone(lesson.id, step.id);
  let hintAt = 0;

  // ---------- Правая панель ----------
  const skipped = !solved && store.isSkipped(lesson.id, step.id);
  // Пропущенный шаг не засчитывается, но идти дальше можно.
  const forward = h('button.btn.primary.big.next', { type: 'button', disabled: !solved && !skipped, onclick: () => {
    if (solved) store.markDone(lesson.id, step.id);
    cameByNext = true;
    go('lesson', lesson.id, forwardTo);
  } }, h('span', 'Далее'), h('small', part.steps.at(-1) === step ? 'Итог части' : lesson.steps[step.index + 1].title), icon('next', 22));
  const skip = () => {
    const first = !lesson.steps.some((s) => store.isSkipped(lesson.id, s.id));
    store.markSkipped(lesson.id, step.id);
    if (first) toast('Задание пропущено. Вернуться к нему можно через кольцо с процентом вверху');
    cameByNext = true;
    go('lesson', lesson.id, forwardTo);
  };
  const navNote = h('span.nav-note', solved ? null : [
    h('button.link', { type: 'button', onclick: () => task.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, h('span.long', skipped ? 'Задание пропущено. Выполни его, и шаг засчитается' : 'Выполни задание, и «Далее» включится'), h('span.short', skipped ? 'Пропущено' : 'К заданию')),
    skipped ? null : button('Пропустить задание', { kind: 'glass small skip-task', onclick: skip }),
  ]);
  const success = h('div.success', { role: 'status' });
  const panel = mountPractice(lesson, step, () => {
    const first = !store.isDone(lesson.id, step.id);
    solved = true;
    store.markDone(lesson.id, step.id);
    forward.disabled = false;
    fill(navNote);
    fill(success, h('p.verdict.ok', icon('check', 24), p.done ?? 'Получилось!'), p.review ? h('details', { open: first }, h('summary', 'Разбор: правильный порядок шагов'), renderMarkdown(p.review)) : null);
    if (first) forward.classList.add('ready');
  });

  // ---------- Объяснение ----------
  const blocks = parseMarkdown(placed(step.text));
  const body = blocks.map((b, i) => {
    const el = renderBlock(b);
    el.dataset.block = i;
    return el;
  });
  const hints = h('div.hints', { 'aria-live': 'polite' });
  const hintBtn = p?.hints?.length ? button('Подсказка', { icon: 'hint', kind: 'glass', onclick: () => {
    const list = p.hints;
    if (hintAt >= list.length) {
      return;
    }
    store.recordHelp(lesson.id, step.id, 'hint');
    hints.append(h('p.hint-item', icon('hint', 18), h('span', { html: inline(list[hintAt++]) })));
    hints.lastChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (hintAt >= list.length) hintBtn.disabled = true;
  } }) : null;

  const task = p ? h('section.task',
    h('h2', p.type === 'questions' ? 'Проверь себя' : 'Твоя задача'),
    p.task ? renderMarkdown(placed(p.task)) : null,
    p.memo ? h('details.memo', h('summary', 'Памятка: с чего начать и в каком порядке'), h('ol', p.memo.map((m) => h('li', { html: inline(m) })))) : null,
    panel.goals ?? null, hints,
    h('div.row.start',
      p.type === 'questions' ? null : button('Показать решение', { icon: 'key', kind: 'quiet', onclick: () => {
        store.recordHelp(lesson.id, step.id, 'solution');
        const body2 = panel.solution();
        dialog({ title: 'Решение', wide: true, body: [body2, p.type === 'trace' ? null : h('p.muted', 'Прочитай, закрой окно и повтори сам. Так запоминается намного лучше.')], actions: [{ label: 'Понятно', kind: 'primary' }] });
      } }),
      panel.reset ? button('Начать задание заново', { icon: 'reset', kind: 'quiet', onclick: () => {
        panel.reset();
        fill(success);
      } }) : null),
    success) : null;

  const voice = voicePlayer(lesson, step, blocks);
  const text = h('article.lesson-text',
    hero(lesson, step.section, step.title, step),
    h('div.voice', voice.el, hintBtn),
    h('div.prose', body), task);
  if (solved && p) fill(success, h('p.verdict.ok', icon('check', 24), 'Задание выполнено'), p.review ? h('details', h('summary', 'Разбор: правильный порядок шагов'), renderMarkdown(p.review)) : null);

  const main = h('main.lesson-main', { id: 'main', class: panel ? `two ${p?.type === 'questions' ? 'ask' : ''}` : 'one' }, text, panel ? h('section.lesson-panel', { 'aria-label': 'Практика' }, panel.el) : null);
  // «Назад» ходит только внутри части. На первом шаге её нет: случайное касание не должно уносить в другую часть. Выйти можно кнопкой «Уроки» вверху.
  const nav = bottomBar(part.steps[0] === step ? null : button('Назад', { icon: 'back', kind: 'glass big prev', onclick: () => go('lesson', lesson.id, prev.id) }), navNote, forward);
  cleanup = () => {
    panel?.destroy?.();
    voice.off();
    offSpeech();
  };

  // Подсвечиваем абзац, который звучит сейчас.
  const offSpeech = speaker.onChange(({ state, block }) => {
    body.forEach((el, i) => el.classList.toggle('speaking', state === 'playing' && i === block));
  });
  if (cameByNext && store.settings.autoVoice) setTimeout(() => speak(lesson, step, blocks), 350);
  cameByNext = false;
  return frame(lesson, step.index, main, nav);
}

// ---------- Озвучка ----------

function speak(lesson, step, blocks) {
  const items = step.voice
    ? [{ block: -1, text: [].concat(step.voice).join(' ') }]
    : [{ block: -1, text: `${step.title}.` }, ...blocks.map((b, i) => ({ block: i, text: speechOf(b) })).filter((x) => x.text)];
  speaker.start(items, { url: audioFor(lesson.id, step.id, store.settings.voice), rate: store.settings.rate });
}

function voicePlayer(lesson, step, blocks) {
  const slider = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Место в озвучке', oninput: (e) => speaker.seek(Number(e.target.value) / 1000) });
  const restart = () => {
    if (speaker.state !== 'idle') speak(lesson, step, blocks);
  };
  const extra = h('div.player', { hidden: true }, slider, rateSelect(), voiceSelect(restart), button('', { icon: 'stop', kind: 'quiet small', title: 'Остановить', onclick: () => speaker.stop() }));
  const main = button('Озвучить', { icon: 'sound', kind: 'glass', onclick: () => {
    if (speaker.state === 'playing') speaker.pause();
    else if (speaker.state === 'paused') speaker.resume();
    else {
      speak(lesson, step, blocks);
      if (speaker.source !== 'audio' && !(speechSupported() && bestVoice())) toast('Записи для этого шага ещё нет, а русский голос в браузере не найден. Попробуй Edge или Chrome.', 'bad');
    }
  } });
  const el = h('div.voice-box', main, extra);
  const off = speaker.onChange(({ state, progress }) => {
    if (!el.isConnected && state === 'idle') return;
    fill(main, icon({ playing: 'pause', paused: 'play', idle: 'sound' }[state]), h('span', { playing: 'Пауза', paused: 'Дальше', idle: 'Озвучить' }[state]));
    extra.hidden = state === 'idle';
    if (document.activeElement !== slider) slider.value = Math.round(progress * 1000);
  });
  return { el, off };
}

// ---------- Часть пройдена ----------

export function partDoneView(lesson, n) {
  leaveLesson();
  const parts = partsOf(lesson);
  const part = parts[n - 1] ?? parts[0];
  const p = partProgress(lesson, part);
  const next = parts[part.n];
  const { count } = store.streak;
  const rest = p.total - p.done;
  const title = p.status === 'done' ? 'Часть пройдена!' : 'Почти готово';
  const forward = next ? { label: `Дальше: ${next.title}`, to: partStart(lesson, next).id } : { label: 'Дальше: проверь себя', to: 'quiz' };
  return h('main.part-end.tone-in', { id: 'main', class: p.status, style: `--hue:${sceneHue(lesson.id)}` },
    h('div.part-mark', icon(p.status === 'done' ? 'check' : 'steps', 54)),
    h('h1', title),
    h('p.lead', p.status === 'done' ? [part.title, part.pieces > 1 ? ['. ', `Часть ${part.piece} из ${part.pieces}`] : null] : p.skipped.length ? `Пропущено заданий: ${p.skipped.length}. Когда выполнишь их, часть станет зелёной.` : `Осталось шагов: ${rest}. Когда пройдёшь их, часть станет зелёной.`),
    count ? h('p.streak.on', icon('flame', 26), h('b', plural(count, 'день подряд', 'дня подряд', 'дней подряд'))) : null,
    h('div.part-actions',
      button(forward.label, { icon: 'next', kind: 'primary big', onclick: () => go('lesson', lesson.id, forward.to) }),
      rest ? button(p.skipped.length ? 'Сделать пропущенное' : 'Пройти оставшееся', { icon: 'steps', kind: 'glass big', onclick: () => go('lesson', lesson.id, partStart(lesson, part).id) }) : null,
      button('На главную', { icon: 'home', kind: 'quiet big', onclick: () => go('home') })));
}

// ---------- Тест в конце урока ----------

export function lessonQuizView(lesson) {
  leaveLesson();
  store.setLast(lesson.id, 'quiz');
  const { quiz } = lesson;
  const pass = quiz.pass ?? 70;
  const main = h('main.lesson-main.one', { id: 'main' });
  const saved = store.quiz(lesson.id);
  const start = () => fill(main, h('article.lesson-text', hero(lesson, `Урок ${lesson.number}`, 'Проверь себя'), quizSession({
    questions: pick(quiz.questions, quiz.size ?? 8), pass, repeat: true,
    onFinish: ({ percent, right, total }) => store.saveScore('quiz', lesson.id, percent, pass, right, total),
    actions: ({ passed }) => finishActions(lesson, passed, start),
  })));
  fill(main, h('article.lesson-text', hero(lesson, `Урок ${lesson.number}`, 'Проверь себя'),
    h('p', `${plural(quiz.size ?? 8, 'вопрос', 'вопроса', 'вопросов')} по уроку. После каждого ответа сразу будет объяснение, а вопрос с ошибкой вернётся ещё раз. Чтобы урок засчитался, нужно ${pass}%.`),
    saved ? h('p.verdict', { class: saved.passed ? 'ok' : 'bad' }, icon(saved.passed ? 'check' : 'reset', 22), `Прошлый результат: ${saved.last}%, лучший: ${saved.best}%`) : null,
    h('div.row.start', button(saved ? 'Пройти ещё раз' : 'Начать тест', { kind: 'primary big', onclick: start }), ...(saved?.passed ? finishActions(lesson, true, null) : []))));
  return frame(lesson, 'quiz', main, null); // нижней панели нет: случайное касание сбросило бы ответы
}

function finishActions(lesson, passed, retry) {
  const out = [];
  const missing = lesson.steps.filter((s) => !store.isDone(lesson.id, s.id));
  const next = nextLesson(lesson);
  if (passed && missing.length) {
    out.push(h('p.note-line', `Тест сдан, но часть шагов пропущена: ${missing.length}. Урок засчитается, когда выполнишь их все.`),
      button(`Пройти пропущенное: ${missing[0].title}`, { icon: 'steps', onclick: () => go('lesson', lesson.id, missing[0].id) }));
  }
  if (passed && lesson.test) out.push(button(`Тест урока ${lesson.number} без подсказок`, { icon: 'check', onclick: () => go('test', lesson.id) }));
  if (passed && next && isOpen(next)) out.push(button(`Урок ${next.number}: ${next.title}`, { icon: 'next', kind: 'primary', onclick: () => go('lesson', next.id, store.position(next.id) ?? next.steps[0].id) }));
  else if (passed && next && !missing.length) {
    const first = gate();
    out.push(button(`Сначала урок ${first.number}: ${first.title}`, { icon: 'back', kind: 'primary', onclick: () => go('lesson', first.id, store.position(first.id) ?? first.steps[0].id) }));
  }
  if (passed && !next && lessonProgress(lesson).done) out.push(button('К итоговым экзаменам', { icon: 'next', kind: 'primary', onclick: () => go('exams') }));
  if (retry) out.push(button('Пройти ещё раз', { icon: 'reset', kind: passed ? 'quiet' : 'primary', onclick: retry }));
  return out;
}
