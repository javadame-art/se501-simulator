// Схема draw.io: чтение и запись настоящего формата .drawio, маршруты стрелок, картинка SVG.
// Работает без браузера, поэтому годится и для проверки уроков.
import { measure } from './csharp/flow.js';
import { arrowHead, polyline, shapePath } from '../panels/flow-shapes.js';

/** Готовые цвета фигур: [заливка, контур]. Первый вариант без цвета. */
export const COLORS = [null, ['#f5f5f5', '#666666'], ['#dae8fc', '#6c8ebf'], ['#d5e8d4', '#82b366'], ['#ffe6cc', '#d79b00'], ['#fff2cc', '#d6b656'], ['#f8cecc', '#b85450'], ['#e1d5e7', '#9673a6']];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const unesc = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const round = (n) => Math.round(n * 10) / 10;

export const emptyGraph = () => ({ nodes: [], edges: [], next: 1 });

/** Размеры и место каждой фигуры. В схеме хранится середина по горизонтали и верхний край. */
export function boxesOf(graph) {
  return new Map(graph.nodes.map((n) => {
    const m = measure(n.shape, n.text || ' ');
    const w = n.kind === 'ellipse' ? m.w + 14 : m.w;
    const h = n.kind === 'ellipse' ? m.h + 8 : m.h;
    return [n.id, { ...m, w, h, id: n.id, shape: n.shape, cx: n.x, x: n.x - w / 2, y: n.y }];
  }));
}

/** Точка на краю фигуры. */
export function anchor(b, side) {
  const slant = b.shape === 'io' ? 7 : 0;
  return { down: [b.cx, b.y + b.h], up: [b.cx, b.y], left: [b.x + slant, b.y + b.h / 2], right: [b.x + b.w - slant, b.y + b.h / 2] }[side];
}

/** Стрелка прямыми отрезками: выходит с выбранной стороны и обходит фигуры. */
export function routeOf(a, b, exit = 'down') {
  const from = anchor(a, exit);
  const go = (entry, ...middle) => ({ pts: [from, ...middle, anchor(b, entry)], entry });
  const cy = b.y + b.h / 2;
  if (exit === 'down') {
    if (b.y > a.y + a.h + 8) {
      if (Math.abs(a.cx - b.cx) < 4) return go('up');
      const mid = Math.max(a.y + a.h + 12, b.y - 18);
      return go('up', [a.cx, mid], [b.cx, mid]);
    }
    const lane = Math.min(a.x, b.x) - 28;
    return go('left', [a.cx, a.y + a.h + 16], [lane, a.y + a.h + 16], [lane, cy]);
  }
  if (exit === 'up') {
    if (b.y + b.h < a.y - 8) {
      if (Math.abs(a.cx - b.cx) < 4) return go('down');
      const mid = Math.min(a.y - 12, b.y + b.h + 18);
      return go('down', [a.cx, mid], [b.cx, mid]);
    }
    const lane = Math.max(a.x + a.w, b.x + b.w) + 28;
    return go('right', [a.cx, a.y - 16], [lane, a.y - 16], [lane, cy]);
  }
  const s = exit === 'right' ? 1 : -1;
  const back = exit === 'right' ? 'left' : 'right';
  const near = s === 1 ? b.x : b.x + b.w;
  if ((b.cx - from[0]) * s > 12 && b.y > from[1] + 8) return go('up', [b.cx, from[1]]);
  if ((near - from[0]) * s > 12) {
    if (Math.abs(cy - from[1]) < 4) return go(back);
    const mid = (from[0] + near) / 2;
    return go(back, [mid, from[1]], [mid, cy]);
  }
  const lane = s === 1 ? Math.max(a.x + a.w, b.x + b.w) + 28 : Math.min(a.x, b.x) - 28;
  return go(exit, [lane, from[1]], [lane, cy]);
}

const LABEL_AT = {
  down: ([x, y]) => [x + 8, y + 16, 'start'], up: ([x, y]) => [x + 8, y - 9, 'start'],
  right: ([x, y]) => [x + 7, y - 7, 'start'], left: ([x, y]) => [x - 7, y - 7, 'end'],
};

/** Всё, что нужно для рисования: размеры фигур, линии и подписи. */
export function sceneOf(graph) {
  const boxes = boxesOf(graph);
  const edges = graph.edges.filter((e) => boxes.has(e.from) && boxes.has(e.to)).map((e) => {
    const exit = e.exit ?? 'down';
    const r = routeOf(boxes.get(e.from), boxes.get(e.to), exit);
    return { ...e, exit, ...r, at: LABEL_AT[exit](r.pts[0]) };
  });
  const xs = [...[...boxes.values()].flatMap((b) => [b.x, b.x + b.w]), ...edges.flatMap((e) => e.pts.map((p) => p[0]))];
  const ys = [...[...boxes.values()].flatMap((b) => [b.y, b.y + b.h]), ...edges.flatMap((e) => e.pts.map((p) => p[1]))];
  const area = xs.length ? { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) } : { left: 0, top: 0, right: 100, bottom: 60 };
  return { boxes, edges, area };
}

export function shapeSvg(node, b, attrs = '') {
  const color = COLORS[node.color ?? 0];
  const paint = color ? ` style="fill:${color[0]};stroke:${color[1]}"` : '';
  const ink = color ? ' style="fill:#1b2130"' : '';
  const top = b.h / 2 - ((b.lines.length - 1) * 18) / 2;
  const text = b.lines.map((l, i) => `<tspan x="${b.w / 2}" y="${top + i * 18}">${esc(l)}</tspan>`).join('');
  return `<g class="fl-node fl-${node.shape}" data-node="${esc(node.id)}" transform="translate(${b.x} ${b.y})" ${attrs}><path d="${shapePath(node.kind ?? node.shape, b.w, b.h)}"${paint}/><text dominant-baseline="central" text-anchor="middle"${ink}>${text}</text></g>`;
}

/** Отдельная картинка, одинаковая в любой теме. Из неё получается PNG. */
export function pictureSvg(graph) {
  const { boxes, edges, area } = sceneOf(graph);
  const pad = 16;
  const w = Math.ceil(area.right - area.left + pad * 2 + (edges.some((e) => e.label) ? 20 : 0));
  const h = Math.ceil(area.bottom - area.top + pad * 2);
  const css = "text{font:13px Menlo,Consolas,'DejaVu Sans Mono',monospace;fill:#1b2130}.fl-node path{fill:#fff;stroke:#1b2130;stroke-width:1.4}.l{fill:none;stroke:#1b2130;stroke-width:1.3}.a{fill:#1b2130}";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${round(area.left - pad)} ${round(area.top - pad)} ${w} ${h}" width="${w}" height="${h}"><style>${css}</style><rect x="${round(area.left - pad)}" y="${round(area.top - pad)}" width="${w}" height="${h}" fill="#fff"/>${
    edges.map((e) => `<path class="l" d="${polyline(e.pts)}"/><path class="a" d="${arrowHead(e.pts)}"/>${e.label ? `<text x="${e.at[0]}" y="${e.at[1]}" text-anchor="${e.at[2]}">${esc(e.label)}</text>` : ''}`).join('')
  }${graph.nodes.map((n) => shapeSvg(n, boxes.get(n.id))).join('')}</svg>`;
}
export const pictureUrl = (graph) => `data:image/svg+xml;utf8,${encodeURIComponent(pictureSvg(graph))}`;

// ---------- Файл .drawio ----------

const STYLE = {
  terminal: 'rounded=1;whiteSpace=wrap;html=1;arcSize=50;', ellipse: 'ellipse;whiteSpace=wrap;html=1;', process: 'rounded=0;whiteSpace=wrap;html=1;',
  io: 'shape=parallelogram;perimeter=parallelogramPerimeter;whiteSpace=wrap;html=1;fixedSize=1;size=14;', decision: 'rhombus;whiteSpace=wrap;html=1;',
};
const PORT = { down: [0.5, 1], up: [0.5, 0], left: [0, 0.5], right: [1, 0.5] };

/** Настоящий файл draw.io: его открывает и сайт, и программа. */
export function diagramXml(graph, name = 'Страница-1') {
  const { boxes, edges } = sceneOf(graph);
  const cells = graph.nodes.map((n) => {
    const b = boxes.get(n.id);
    const c = COLORS[n.color ?? 0];
    return `        <mxCell id="${esc(n.id)}" value="${esc(esc(n.text))}" style="${STYLE[n.kind ?? n.shape]}${c ? `fillColor=${c[0]};strokeColor=${c[1]};` : ''}" vertex="1" parent="1">\n          <mxGeometry x="${round(b.x)}" y="${round(b.y)}" width="${round(b.w)}" height="${round(b.h)}" as="geometry"/>\n        </mxCell>`;
  });
  edges.forEach((e, i) => {
    const [ex, ey] = PORT[e.exit];
    const [nx, ny] = PORT[e.entry];
    const points = e.pts.slice(1, -1).map(([x, y]) => `<mxPoint x="${round(x)}" y="${round(y)}"/>`).join('');
    cells.push(`        <mxCell id="${esc(e.id ?? `e${i + 1}`)}" value="${esc(esc(e.label ?? ''))}" style="edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;exitX=${ex};exitY=${ey};exitDx=0;exitDy=0;entryX=${nx};entryY=${ny};entryDx=0;entryDy=0;" edge="1" parent="1" source="${esc(e.from)}" target="${esc(e.to)}">\n          <mxGeometry x="-0.8" relative="1" as="geometry">${points ? `<Array as="points">${points}</Array>` : ''}</mxGeometry>\n        </mxCell>`);
  });
  return `<mxfile host="app.diagrams.net">\n  <diagram id="page-1" name="${esc(name)}">\n    <mxGraphModel grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="827" pageHeight="1169">\n      <root>\n        <mxCell id="0"/>\n        <mxCell id="1" parent="0"/>\n${cells.join('\n')}\n      </root>\n    </mxGraphModel>\n  </diagram>\n</mxfile>\n`;
}

/** Ссылка, по которой эта же схема открывается в настоящем draw.io. */
export const realUrl = (xml) => `https://app.diagrams.net/?lang=ru#R${encodeURIComponent(xml.replace(/>\s+</g, '><'))}`;

const plainText = (v) => unesc(unesc(v).replace(/<br\s*\/?>|<\/(?:div|p)>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const shapeByStyle = (s) => (/rhombus|flowchart\.decision/.test(s) ? 'decision' : /parallelogram|flowchart\.data\b/.test(s) ? 'io' : /ellipse|terminator|flowchart\.start|arcSize=50/.test(s) ? 'terminal' : 'process');

/** Читает .drawio обратно в схему. Возвращает null, если это не такой файл. */
export function readDiagram(xml) {
  if (!/<mxGraphModel[\s>]/.test(xml ?? '')) return null;
  const graph = emptyGraph();
  const cells = [...xml.matchAll(/<mxCell\b((?:\s+[\w:-]+="[^"]*")*)\s*(?:\/>|>([\s\S]*?)<\/mxCell>)/g)].map((m) => ({
    ...Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])), body: m[2] ?? '',
  }));
  const num = (body, key) => Number(new RegExp(`<mxGeometry[^>]*\\s${key}="(-?[\\d.]+)"`).exec(body)?.[1] ?? 0);
  for (const c of cells) {
    if (c.vertex !== '1' || /edgeLabel/.test(c.style ?? '')) continue;
    const style = c.style ?? '';
    const color = COLORS.findIndex((p) => p && style.includes(`fillColor=${p[0]}`));
    graph.nodes.push({ id: c.id, shape: shapeByStyle(style), text: plainText(c.value ?? ''), x: num(c.body, 'x') + num(c.body, 'width') / 2, y: num(c.body, 'y'), ...(/ellipse/.test(style) ? { kind: 'ellipse' } : {}), ...(color > 0 ? { color } : {}) });
  }
  const has = (id) => graph.nodes.some((n) => n.id === id);
  for (const c of cells) {
    if (c.edge !== '1' || !has(c.source) || !has(c.target)) continue;
    const own = plainText(c.value ?? '') || plainText(cells.find((x) => x.parent === c.id && /edgeLabel/.test(x.style ?? ''))?.value ?? '');
    const at = [/exitX=([\d.]+)/.exec(c.style ?? '')?.[1], /exitY=([\d.]+)/.exec(c.style ?? '')?.[1]].map(Number);
    const exit = at[0] === 1 ? 'right' : at[0] === 0 ? 'left' : at[1] === 0 ? 'up' : 'down';
    graph.edges.push({ id: c.id, from: c.source, to: c.target, label: own, exit });
  }
  graph.next = Math.max(0, ...graph.nodes.map((n) => Number(/^n(\d+)$/.exec(n.id)?.[1] ?? 0)), ...graph.edges.map((e) => Number(/^e(\d+)$/.exec(e.id)?.[1] ?? 0))) + 1;
  return graph;
}
