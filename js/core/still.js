// Приложение с экрана «Домой» на iPhone: страницу нельзя оттянуть за край, поэтому верхняя панель не съезжает.
// В CSS то же самое делает overscroll-behavior, а здесь запасной вариант для старых версий iOS.

const page = () => document.scrollingElement;
/** Есть ли куда прокрутить элемент в эту сторону. down: палец идёт вниз, содержимое едет к началу. */
const canScroll = (el, down) => (down ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1);

/** Свой список с прокруткой (терминал, окно, меню) должен листаться как раньше. */
function innerScroll(target, down) {
  for (let el = target; el instanceof Element && el !== document.body; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY) && canScroll(el, down)) return true;
  }
  return false;
}

export function keepStill(on = navigator.standalone === true) {
  if (!on) return;
  let x = 0;
  let y = 0;
  addEventListener('touchstart', (e) => { ({ clientX: x, clientY: y } = e.touches[0]); }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!e.cancelable || e.touches.length > 1 || (window.visualViewport?.scale ?? 1) > 1.01) return;
    const dx = e.touches[0].clientX - x;
    const dy = e.touches[0].clientY - y;
    if (!dy || Math.abs(dx) > Math.abs(dy)) return;
    if (!canScroll(page(), dy > 0) && !innerScroll(e.target, dy > 0)) e.preventDefault();
  }, { passive: false });
}
