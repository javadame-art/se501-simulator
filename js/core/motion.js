// Движение: нажатия, переезд выделения, уход окон. Всё остальное описано в css/motion.css.
// Двигаются только transform и opacity: их считает видеокарта, страница при этом не пересчитывается.

export const EASE = 'cubic-bezier(.23,1,.32,1)';
const MOVE = 'cubic-bezier(.77,0,.175,1)';
const DRAWER = 'cubic-bezier(.32,.72,0,1)';
const SPRING = CSS.supports('transition-timing-function', 'linear(0,1)') ? 'linear(0,0.078,0.248,0.441,0.619,0.765,0.873,0.946,0.992,1.016,1.027,1.028,1.025,1.02,1.014,1.01,1.006,1.003,1)' : 'cubic-bezier(.34,1.15,.64,1)';
const less = matchMedia('(prefers-reduced-motion: reduce)');
/** Человек попросил систему убрать лишнее движение. */
export const calm = () => less.matches;

// ---------- Нажатия ----------
const PRESS = 'button,.btn,summary,.top-links a,.logo,label.setting,.unit-head';
// Там, где печатают и рисуют, всё должно отвечать сразу и стоять на месте.
const STILL = '.dio,.terminal,.keys,.editor,.term,.link,.bug-code,.node-btn,:disabled';
const HOLD = 90; // быстрое касание пальцем длится меньше, чем видно глазу: держим нажатие хотя бы столько

function press(e) {
  if (e.button) return;
  const el = e.target.closest?.(PRESS);
  if (!el || el.matches(':disabled')) return;
  el.dataset.push = '';
  const since = performance.now();
  // Большая кнопка сжимается на столько же точек, сколько маленькая, поэтому в процентах меньше.
  const scale = el.closest(STILL) || calm() ? 1 : Math.max(0.88, 1 - 7 / el.offsetWidth);
  const down = scale < 1 ? el.animate({ scale: [1, scale] }, { duration: HOLD, easing: 'ease-out', fill: 'forwards' }) : null;
  const up = () => {
    for (const name of ['pointerup', 'pointercancel']) removeEventListener(name, up);
    setTimeout(() => {
      delete el.dataset.push;
      if (!down) return;
      el.animate({ scale: [scale, 1] }, { duration: 420, easing: SPRING });
      down.cancel();
    }, Math.max(0, HOLD - (performance.now() - since)));
  };
  for (const name of ['pointerup', 'pointercancel']) addEventListener(name, up);
}

// ---------- Выделение переезжает ----------
/** Подложка (::before) выбранного элемента едет с прежнего места на новое. from: прежние границы. */
export function glide(el, from) {
  const to = el?.getBoundingClientRect();
  if (!to?.width || !from?.width || calm() || (from.left === to.left && from.top === to.top)) return;
  el.animate({ transform: [`translate(${from.left - to.left}px,${from.top - to.top}px) scale(${from.width / to.width},${from.height / to.height})`, 'none'] }, { duration: 320, easing: MOVE, pseudoElement: '::before' });
}
const CHOSEN = '[aria-pressed=true],[aria-selected=true]';
function slideChoice(e) {
  const group = e.target.closest?.('.seg,.tabs,.tools');
  const from = group?.querySelector(CHOSEN)?.getBoundingClientRect();
  if (from) requestAnimationFrame(() => group.isConnected && glide(group.querySelector(CHOSEN), from));
}

/** Список или окно сменились на том же месте: новое мягко проявляется. */
export const appear = (el) => calm() || el.animate({ opacity: [0, 1], transform: ['translateY(8px)', 'none'] }, { duration: 300, easing: EASE });

// ---------- Раскрывающиеся разделы ----------
const folds = new WeakMap(); // что сейчас раскрывается или сворачивается
function stretch(box, from, to, done) {
  box.style.overflow = 'clip';
  const a = box.animate({ height: [`${from}px`, `${to}px`] }, { duration: 400, easing: DRAWER });
  folds.set(box, a);
  a.onfinish = () => {
    folds.delete(box);
    box.style.overflow = '';
    done?.();
  };
}
/** Раздел открывается и закрывается плавно, а не прыжком. Второе нажатие на полпути поворачивает его обратно. */
function fold(e) {
  const box = e.target.closest?.('summary')?.parentElement;
  if (!box || e.defaultPrevented || calm()) return;
  e.preventDefault();
  const open = !box.open || 'shut' in box.dataset;
  // В группе открыт только один раздел: прежний сворачивается одновременно с этим.
  const others = open && box.name ? [...document.querySelectorAll('details[open]')].filter((d) => d !== box && d.name === box.name) : [];
  const from = [box, ...others].map((d) => d.offsetHeight);
  for (const d of [box, ...others]) folds.get(d)?.cancel();
  if (open) {
    delete box.dataset.shut;
    box.open = true;
    [box, ...others].forEach((d, i) => stretch(d, from[i], d.offsetHeight));
    return;
  }
  const c = getComputedStyle(box);
  const rim = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((n, k) => n + parseFloat(c[k]), 0);
  box.dataset.shut = '';
  stretch(box, from[0], box.firstElementChild.offsetHeight + rim, () => {
    delete box.dataset.shut;
    box.open = false;
  });
}

export function startMotion() {
  // Android при долгом нажатии на ссылку предлагает открыть её отдельно. Внутри приложения это только мешает.
  addEventListener('contextmenu', (e) => e.pointerType === 'touch' && e.target.closest?.('a[href^="#"]') && e.preventDefault());
  addEventListener('pointerdown', press, { passive: true });
  addEventListener('click', slideChoice, true);
  addEventListener('click', fold);
}

// ---------- Уход ----------
/** Элемент уходит с анимацией и только потом убирается. way: куда, по умолчанию чуть вниз. */
export function leave(el, { to = { opacity: 0, transform: 'translateY(8px) scale(.97)' }, duration = 180, easing = EASE, done = () => el.remove() } = {}) {
  if (calm() || !el.isConnected) return done();
  el.classList.add('leaving');
  el.style.pointerEvents = 'none';
  const a = el.animate(to, { duration, easing, fill: 'forwards' });
  a.onfinish = done;
  a.oncancel = done;
  return undefined;
}

const phone = matchMedia('(max-width: 640px)');
/** Как уходит окно: нижняя шторка вниз, остальные растворяются на месте. */
export const leaveDialog = (el, done) => (el.classList.contains('sheet') && phone.matches
  ? leave(el, { to: { transform: 'translateY(100%)' }, duration: 280, easing: DRAWER, done })
  : leave(el, { to: { opacity: 0, transform: 'scale(.96)' }, done }));

/** Шторку на телефоне можно смахнуть вниз за шапку. */
export function dragDown(el, handle, close) {
  let start = null;
  let y = 0;
  const end = (e) => {
    if (!start || e.pointerId !== start.id) return;
    const speed = y / Math.max(1, e.timeStamp - start.time);
    start = null;
    if (y > 120 || (y > 24 && speed > 0.45)) close();
    else {
      el.animate({ transform: [`translateY(${y}px)`, 'none'] }, { duration: 420, easing: SPRING });
      el.style.transform = '';
    }
  };
  handle.addEventListener('pointerdown', (e) => {
    if (start || !phone.matches || e.target.closest('button')) return;
    start = { id: e.pointerId, y: e.clientY, time: e.timeStamp };
    y = 0;
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (e.pointerId !== start?.id) return;
    const d = e.clientY - start.y;
    y = d > 0 ? d : d / 8; // вверх тянется туго: там уже край
    el.style.transform = `translateY(${y}px)`;
  });
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

// ---------- Начало ----------
/** Запускает, когда заставка ушла: под ней анимацию никто не увидит. */
export function afterBoot(fn) {
  if (document.getElementById('boot')) addEventListener('booted', fn, { once: true });
  else requestAnimationFrame(fn);
}
