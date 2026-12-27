// Рисование блок-схем в SVG. Работает со строками, поэтому одинаково годится для браузера и для тестов.

import { t } from '../core/i18n.js';

const esc = (s) => t(String(s)).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Контур блока: terminal (овал), process (прямоугольник), io (параллелограмм), decision (ромб). */
export function shapePath(shape, w, h) {
  const r = h / 2;
  switch (shape) {
    case 'terminal': return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 ${r} 0Z`;
    case 'ellipse': return `M0 ${h / 2}A${w / 2} ${h / 2} 0 0 1 ${w} ${h / 2}A${w / 2} ${h / 2} 0 0 1 0 ${h / 2}Z`;
    case 'io': return `M14 0H${w}L${w - 14} ${h}H0Z`;
    case 'decision': return `M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}Z`;
    default: return `M0 0H${w}V${h}H0Z`;
  }
}

export function nodeSvg(n, extra = '') {
  const top = n.h / 2 - ((n.lines.length - 1) * 18) / 2;
  const text = n.lines.map((l, i) => `<tspan x="${n.w / 2}" y="${top + i * 18}">${esc(l)}</tspan>`).join('');
  return `<g class="fl-node fl-${n.shape}" data-node="${esc(n.id)}" transform="translate(${n.x} ${n.y})" ${extra}><path d="${shapePath(n.shape, n.w, n.h)}"/><text dominant-baseline="central" text-anchor="middle">${text}</text></g>`;
}

/** Ломаная с чуть скруглёнными углами. */
export function polyline(pts, radius = 6) {
  const clean = pts.filter((p, i) => !i || Math.abs(p[0] - pts[i - 1][0]) > 0.5 || Math.abs(p[1] - pts[i - 1][1]) > 0.5);
  if (clean.length < 2) return '';
  let d = `M${clean[0].join(' ')}`;
  for (let i = 1; i < clean.length - 1; i++) {
    const [a, b, c] = [clean[i - 1], clean[i], clean[i + 1]];
    const la = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const r = Math.min(radius, la / 2, lc / 2);
    d += `L${b[0] - ((b[0] - a[0]) / la) * r} ${b[1] - ((b[1] - a[1]) / la) * r}Q${b[0]} ${b[1]} ${b[0] + ((c[0] - b[0]) / lc) * r} ${b[1] + ((c[1] - b[1]) / lc) * r}`;
  }
  return `${d}L${clean.at(-1).join(' ')}`;
}

export function arrowHead(pts, size = 6) {
  const [a, b] = [pts.at(-2), pts.at(-1)];
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const at = (da) => `${b[0] - size * 1.5 * Math.cos(angle + da)} ${b[1] - size * 1.5 * Math.sin(angle + da)}`;
  return `M${b.join(' ')}L${at(0.42)}L${at(-0.42)}Z`;
}

export function flowToSvg(flow, title = 'Блок-схема программы') {
  const edges = flow.edges
    .map((e) => `<path class="fl-edge" d="${polyline(e.pts)}"/>${e.arrow ? `<path class="fl-arrow" d="${arrowHead(e.pts)}"/>` : ''}`)
    .join('');
  const labels = flow.labels.map((l) => `<text class="fl-label" x="${l.x}" y="${l.y}">${t(l.text)}</text>`).join('');
  return `<svg class="flow" viewBox="0 0 ${flow.width} ${flow.height}" width="${flow.width}" height="${flow.height}" role="img" aria-label="${esc(title)}">${edges}${flow.nodes.map((n) => nodeSvg(n)).join('')}${labels}</svg>`;
}
