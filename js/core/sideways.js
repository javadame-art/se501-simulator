// Блоки, которые листаются вбок: длинный код, широкие таблицы, схемы, вкладки.
// Пока справа есть продолжение, у края видны затемнение и стрелка. Когда блок появляется на экране, он один раз сам сдвигается и возвращается.
import { h } from './dom.js';
import { icon } from './icons.js';
import { afterBoot, calm } from './motion.js';

const LITTLE = 6; // меньше этого прокручивать нечего
const PAUSE = 550; // сначала человек видит блок на месте
const OUT = 750;
const HOLD = 350;
const BACK = 650;
const smooth = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2);
const rest = (box) => box.scrollWidth - box.clientWidth - box.scrollLeft;

/** Сдвинуть блок и вернуть. Если человек сам взялся за него, блок сразу слушается человека. */
function nudge(box) {
  const far = Math.min(rest(box), 110);
  if (calm() || box.scrollLeft || far <= LITTLE || box.contains(document.activeElement)) return;
  const stop = new AbortController();
  for (const name of ['pointerdown', 'wheel', 'keydown']) box.addEventListener(name, () => stop.abort(), { passive: true, signal: stop.signal });
  let start = 0;
  const step = (now) => {
    start ||= now;
    const past = now - start;
    if (stop.signal.aborted || !box.isConnected) return;
    box.scrollLeft = far * (past < OUT ? smooth(past / OUT) : past < OUT + HOLD ? 1 : 1 - smooth(Math.min(1, (past - OUT - HOLD) / BACK)));
    if (past < OUT + HOLD + BACK) requestAnimationFrame(step);
    else stop.abort();
  };
  requestAnimationFrame(step);
}

const timers = new WeakMap();
let free = 0; // несколько блоков на экране показывают это по очереди
const eye = new IntersectionObserver((list) => {
  for (const { target, intersectionRatio, intersectionRect } of list) {
    clearTimeout(timers.get(target));
    if (intersectionRatio < 0.6 && intersectionRect.height < 160) continue;
    timers.set(target, setTimeout(() => afterBoot(() => {
      if (!target.isConnected || rest(target.firstChild) <= LITTLE) return;
      eye.unobserve(target);
      const wait = Math.max(0, free - performance.now());
      free = performance.now() + wait + OUT + HOLD + BACK;
      setTimeout(() => nudge(target.firstChild), wait);
    }), PAUSE));
  }
}, { rootMargin: '-70px 0px -110px', threshold: [0, 0.3, 0.6, 0.9] });

/** Оборачивает блок, который может не поместиться по ширине. still: сам не сдвигается (там, где печатают). */
export function sideways(box, { still = false } = {}) {
  const el = h('div.sideways', box, h('span.more', { 'aria-hidden': 'true' }, icon('next', 18)));
  const check = () => el.classList.toggle('has-more', rest(box) > LITTLE);
  box.addEventListener('scroll', check, { passive: true });
  const size = new ResizeObserver(check);
  for (const x of [box, ...box.children]) size.observe(x);
  // Стрелка не ловит касания, чтобы листать пальцем можно было и с неё. Нажатие на неё листает дальше.
  el.addEventListener('click', (e) => {
    if (!el.classList.contains('has-more') || !e.detail || e.clientX < el.getBoundingClientRect().right - 46) return;
    e.stopPropagation();
    e.preventDefault();
    box.scrollBy({ left: box.clientWidth * 0.7, behavior: calm() ? 'auto' : 'smooth' });
  }, true);
  if (!still) eye.observe(el);
  return el;
}
