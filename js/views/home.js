// Главный экран: дорожка курса. Каждый урок поделён на короткие части, открытая сейчас часть выделена.
import { button, dialog, h, plural } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { afterBoot, calm } from '../core/motion.js';
import { course } from '../core/content.js';
import { lessonProgress, partStart, trail } from '../core/progress.js';
import { go } from '../core/router.js';
import { store } from '../core/store.js';
import { shapePath } from '../panels/flow-shapes.js';
import { lessonMenu } from './lesson.js';
import { lockedDialog } from './locked.js';
import { reminderOffer } from './reminders.js';
import { lessonRing, tint } from './ring.js';
import { sceneArt, sceneHue, scenery } from './scenery.js';
import { page } from './shell.js';

// Дорожка читается как блок-схема: части урока это действия, вопросы это ромб, тест это конец.
const SHAPES = { part: ['process', 86, 60], quiz: ['decision', 108, 76], test: ['terminal', 102, 60], exam: ['terminal', 102, 60] };
const BEND = [-64, -26, 26, 64, 26, -26];
const ROW = 116;
const outline = (shape, w, hh) => (shape === 'process' ? `M16 0H${w - 16}Q${w} 0 ${w} 16V${hh - 16}Q${w} ${hh} ${w - 16} ${hh}H16Q0 ${hh} 0 ${hh - 16}V16Q0 0 16 0Z` : shapePath(shape, w, hh));
const keyOf = (n) => `${n.lesson?.id}/${n.kind}${n.part?.n ?? ''}`;
let entered = false; // появление показываем один раз за посещение
let before = null; // что было пройдено, когда главную видели в прошлый раз
const isFresh = (n) => n.status === 'done' && before !== null && before.get(keyOf(n)) !== 'done';

let cleanup = () => {};
export function leaveHome() {
  cleanup();
  cleanup = () => {};
}

export function open(node) {
  const { lesson, kind, part } = node;
  if (kind === 'exam') go('exams');
  else if (kind === 'test') go('test', lesson.id);
  else go('lesson', lesson.id, kind === 'quiz' ? 'quiz' : partStart(lesson, part).id);
}
const nameOf = ({ kind, part, lesson }) => (kind === 'part' ? part.title : kind === 'quiz' ? 'Проверь себя' : kind === 'test' ? `Тест урока ${lesson.number}` : 'Итоговые экзамены');
const noteOf = ({ kind, status, p, part, result }) => {
  if (kind === 'exam') return '';
  if (kind === 'quiz' || kind === 'test') return status === 'done' ? `пройден на ${result.best}%` : status === 'started' ? `лучший результат ${result.best}%` : kind === 'quiz' ? 'вопросы с объяснениями' : 'без подсказок';
  if (status === 'done') return 'пройдено';
  if (p.skipped.length) return `пропущено: ${p.skipped.length}`;
  if (status === 'started') return `сделано ${p.done} из ${p.total}`;
  return part.pieces > 1 ? `часть ${part.piece} из ${part.pieces}` : plural(p.total, 'шаг', 'шага', 'шагов');
};

/** Окно части: рисунок и цвет урока, шаги дорожкой и большая кнопка. Закрытых частей нет, вперёд тоже можно. */
function preview(node, ahead) {
  const { lesson, kind, part, status, result } = node;
  const label = status === 'done' ? 'Повторить' : status === 'started' ? 'Продолжить' : ahead ? 'Перейти сюда' : 'Начать';
  const state = (s) => (store.isDone(lesson.id, s.id) ? 'done' : store.isSkipped(lesson.id, s.id) ? 'miss' : '');
  const next = kind === 'part' ? partStart(lesson, part) : null;
  const close = dialog({
    title: nameOf(node), kind: 'sheet tone', hue: sceneHue(lesson.id),
    head: [sceneArt(lesson.id), h('div', h('small', `Урок ${lesson.number}. ${lesson.title}`), h('h2', { tabindex: '-1', autofocus: true }, nameOf(node)))],
    body: kind === 'part' ? [
      h('div.score', h('div.score-row', h('span', status === 'done' ? 'Всё пройдено' : `Сделано ${node.p.done} из ${node.p.total}`)),
        h('div.bars', { 'aria-hidden': 'true' }, part.steps.map((s) => h('i', { style: 'flex:1' }, state(s) ? h('u', { class: state(s), style: 'width:100%' }) : null)))),
      h('ol.steps', part.steps.map((s) => h('li', { class: `${state(s)} ${s === next && status !== 'done' ? 'now' : ''}` }, h('button', { type: 'button', onclick: () => {
        close();
        go('lesson', lesson.id, s.id);
      } }, h('span', state(s) === 'done' ? icon('check', 16) : null), h('b', s.title), state(s) === 'miss' ? h('small', 'пропущено') : null)))),
      ahead && status === 'none' ? h('p.muted', 'Обычно сюда приходят после предыдущих частей, но можно начать и сейчас.') : null,
    ] : [
      result ? h('div.score', h('div.score-row', h('span', 'Лучший результат'), h('b.pct.on', { style: tint(result.best) }, `${result.best}%`)), h('div.bars', { 'aria-hidden': 'true' }, h('i', { style: 'flex:1' }, h('u', { style: `width:${result.best}%` })))) : null,
      h('p', kind === 'quiz' ? 'Вопросы по всему уроку. После каждого ответа сразу будет объяснение, а ошибки вернутся ещё раз.' : 'Отдельный тест без подсказок. Правильные ответы откроются в конце.'),
    ],
    foot: h('button.btn.primary', { type: 'button', onclick: () => {
      close();
      open(node);
    } }, h('span', label), h('small', next ? next.title : kind === 'quiz' ? 'Вопросы с объяснениями' : 'Чтобы сдать, нужно 70%'), icon('next', 24)),
  });
}

function unit(title, head, nodes, now, passedNow) {
  const rows = nodes.map((n) => (n === now ? ROW + 34 : ROW));
  const points = nodes.map((_, i) => [130 + BEND[i % BEND.length], rows.slice(0, i).reduce((a, b) => a + b, 0) + rows[i] / 2]);
  const height = rows.reduce((a, b) => a + b, 0);
  const lines = points.slice(1).map(([x, y], i) => {
    const [px, py] = points[i];
    const mid = (py + y) / 2;
    return `<path pathLength="100" class="${nodes[i].status === 'done' ? 'done' : ''} ${isFresh(nodes[i]) ? 'fresh' : ''}" d="M${px} ${py}C${px} ${mid} ${x} ${mid} ${x} ${y}"/>`;
  }).join('');
  const track = h('div.unit-line', { 'aria-hidden': 'true', html: `<svg viewBox="0 0 260 ${height}" width="260" height="${height}">${lines}</svg>` });
  const list = h('ol.unit-nodes', { style: `height:${height}px` }, nodes.map((node, i) => {
    const x = BEND[i % BEND.length];
    const [shape, w, hh] = SHAPES[node.kind];
    const ahead = passedNow(node);
    const go2 = () => (node.kind === 'exam' ? open(node) : preview(node, ahead));
    const btn = h('button.node-btn', { type: 'button', 'aria-label': [node.lesson ? t(`Урок ${node.lesson.number}.`) : '', t(nameOf(node))].join(' ').trim(), onclick: go2 });
    btn.innerHTML = `<svg viewBox="-4 -4 ${w + 8} ${hh + 8}" width="${w + 8}" height="${hh + 8}" aria-hidden="true"><path d="${outline(shape, w, hh)}"/></svg>`;
    btn.append(node.status === 'done' ? icon('check', 28) : node.kind === 'part' ? h('b', String(node.part.n)) : icon({ quiz: 'hint', test: 'edit', exam: 'cup' }[node.kind], 26));
    return h('li.node', { class: `${node.kind} ${node.status} ${isFresh(node) ? 'fresh' : ''} ${node.p?.skipped.length ? 'missed' : ''} ${node === now ? 'now' : ''} ${x < 0 ? 'right' : 'left'}`, 'aria-current': node === now ? 'step' : null, style: `--x:${x}px;--half:${w / 2}px;height:${rows[i]}px` }, btn,
      h('div.node-label', { onclick: (e) => !e.target.closest('button') && go2() }, h('strong', nameOf(node)), h('small', noteOf(node)),
        node === now ? button(node.status === 'started' ? 'Продолжить' : 'Начать', { kind: 'primary small', onclick: () => open(node) }) : null));
  }));
  return h('section.unit.tone', { 'aria-label': title, style: `--hue:${sceneHue(nodes[0].lesson?.id)}` }, head, h('div.unit-path', track, list));
}

/** При первом открытии части на экране появляются одна за другой. Остальные стоят на месте: прокрутка должна быть лёгкой. */
function enliven(root) {
  if (calm() || entered) return;
  entered = true;
  root.classList.add('waiting');
  afterBoot(() => {
    const shown = [...root.querySelectorAll('.node')].filter((n) => {
      const { top, bottom } = n.getBoundingClientRect();
      return bottom > 0 && top < innerHeight;
    });
    shown.forEach((n, i) => {
      n.style.setProperty('--wait', `${i * 60}ms`);
      n.classList.add('enter');
    });
    root.classList.remove('waiting');
  });
}

export function homeView() {
  const { nodes, now, open: free } = trail();
  const at = now ? nodes.indexOf(now) : nodes.length;
  const ahead = (n) => nodes.indexOf(n) > at;
  const parts = nodes.filter((n) => n.kind === 'part');
  const { count, today } = store.streak;

  const units = course.lessons.map((lesson) => {
    if (!free.has(lesson)) return h('section.unit.shut', h('button.unit-head', { type: 'button', onclick: () => lockedDialog(lesson) }, h('i.dial', icon('lock', 22)), h('span', h('small', `Урок ${lesson.number}`), h('b', lesson.title)), h('span.only-read', 'Урок пока закрыт')));
    const p = lessonProgress(lesson);
    const steps = () => lessonMenu(lesson, -1);
    const head = h('header.unit-head', { class: p.status, onclick: (e) => !e.target.closest('button') && steps() },
      lessonRing(lesson, { title: 'Все шаги урока', onclick: steps }),
      h('div', h('small', `Урок ${lesson.number}`), h('h2', lesson.title)), icon('down', 20));
    return unit(lesson.title, head, nodes.filter((n) => n.lesson === lesson), now, ahead);
  });
  const exam = { kind: 'exam', status: 'none' };
  units.push(unit('Итоговые экзамены', h('header.unit-head', h('div', h('small', 'Конец курса'), h('h2', 'Экзамены'))), [exam], now ?? exam, ahead));

  const root = h('div.trail', units);
  const ids = [...course.lessons.map((l) => l.id), 'exams'];
  const view = scenery((now ?? exam).lesson?.id ?? 'exams');
  let stop = () => {};
  enliven(root);
  before = new Map(nodes.map((n) => [keyOf(n), n.status]));
  const jump = button('', { icon: 'down', kind: 'glass round jump', title: 'К текущей части', hidden: true, onclick: () => root.querySelector('.node.now')?.scrollIntoView({ block: 'center', behavior: 'smooth' }) });
  requestAnimationFrame(() => {
    if (root.isConnected) stop = view.watch(new Map(units.map((u, i) => [u, ids[i]]).filter(([u]) => !u.classList.contains('shut'))));
    cleanup = () => stop();
    const target = root.querySelector('.node.now');
    if (!root.isConnected || !target) return;
    if (target.getBoundingClientRect().bottom > innerHeight - 40) target.scrollIntoView({ block: 'center' });
    const watch = new IntersectionObserver(([e]) => {
      jump.hidden = e.isIntersecting;
      jump.classList.toggle('to-top', e.boundingClientRect.top < 0);
    });
    watch.observe(target);
    cleanup = () => {
      stop();
      watch.disconnect();
    };
  });

  return page('home', [
    h('h1.only-read', course.title),
    h('p.streak', { class: today ? 'on' : '' }, icon('flame', 24), h('span', count ? h('b', plural(count, 'день подряд', 'дня подряд', 'дней подряд')) : 'Начни серию дней сегодня'),
      h('span.muted', `Частей пройдено: ${parts.filter((n) => n.status === 'done').length} из ${parts.length}`)),
    reminderOffer(), root, jump, view.el,
  ]);
}
