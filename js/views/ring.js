// Кольцо урока: показывает процент и открывает окно со всеми шагами. Выглядит не так, как меню и настройки, чтобы их не путать.
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { afterBoot } from '../core/motion.js';
import { lessonProgress } from '../core/progress.js';

/** Цвет процентов: мало красный, середина жёлтый, 100% зелёный, между ними плавно. */
export const tint = (n) => `--to-mid:${Math.min(n, 50) * 2}%;--to-high:${Math.max(n - 50, 0) * 2}%`;

const shown = new Map(); // какой процент был на кольце в прошлый раз

export function lessonRing(lesson, { title, onclick }) {
  const { done, percent } = lessonProgress(lesson);
  const from = shown.get(lesson.id) ?? 0;
  shown.set(lesson.id, percent);
  const el = h('button.ring.dial', { type: 'button', class: `${percent ? 'on' : ''} ${done ? 'full' : ''}`, style: tint(percent), title, 'aria-label': `${title}, сделано ${percent}%`, onclick, html: `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21"/><circle class="value" cx="24" cy="24" r="21" pathLength="100" stroke-dasharray="${from} 100"/></svg>` }, done ? icon('check', 22) : h('b', `${percent}%`));
  // Дуга доезжает от прошлого значения до нового, поэтому видно, сколько прибавилось.
  if (from !== percent) afterBoot(() => requestAnimationFrame(() => el.querySelector('.value').setAttribute('stroke-dasharray', `${percent} 100`)));
  return el;
}
