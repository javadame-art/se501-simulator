// Редактор блок-схем: студент ставит блоки, пишет в них текст и соединяет стрелками.
import { button, fill, h, toast } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { store } from '../core/store.js';
import { measure } from '../sim/csharp/flow.js';
import { branch, checkFlow, inspectFlow, isStart, runFlow } from '../sim/flow-run.js';
import { arrowHead, nodeSvg, polyline, shapePath } from './flow-shapes.js';

const SHAPES = [['terminal', 'Начало или конец'], ['io', 'Ввод и вывод'], ['process', 'Действие'], ['decision', 'Условие']];
const START_TEXT = { terminal: 'Конец', io: 'Ввод n', process: 'sum = 0', decision: 'n > 0' };
const NS = 'http://www.w3.org/2000/svg';
const GRID = 10;

export class FlowEditor {
  /** practice: { blocks: [{shape, text}], tests, need }. Без practice это свободный редактор. */
  constructor({ practice = {}, key = null, onSolved } = {}) {
    this.practice = practice;
    this.key = key;
    this.onSolved = onSolved;
    let saved = null;
    try {
      saved = key && JSON.parse(store.code(key) ?? 'null');
    } catch { /* старый формат: начнём заново */ }
    this.graph = saved ?? this.initial();
    this.selected = null;
    this.linking = null;

    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'flow fe-canvas');
    this.svg.addEventListener('pointerdown', (e) => this.down(e));
    this.svg.addEventListener('pointermove', (e) => this.move(e));
    this.svg.addEventListener('pointerup', () => this.up());
    this.svg.addEventListener('pointercancel', () => this.up());
    this.svg.addEventListener('dblclick', () => this.field?.focus());
    this.stage = h('div.fe-stage', { tabindex: '0', 'aria-label': 'Поле для блок-схемы', onkeydown: (e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && e.target === this.stage) this.remove();
      if (e.key === 'Escape') this.cancelLink();
    } }, this.svg);
    this.inspector = h('div.fe-inspector');
    this.report = h('div.report', { role: 'status' });
    this.el = h('div.panel', h('div.panel-body.pad',
      h('div.fe-palette', { role: 'group', 'aria-label': 'Добавить блок' }, SHAPES.map(([shape, label]) => {
        const b = h('button.fe-add', { type: 'button', onclick: () => this.addNode(shape) });
        b.innerHTML = `<svg viewBox="-2 -2 48 30" width="44" height="28" aria-hidden="true"><path d="${shapePath(shape, 44, 26)}"/></svg>`;
        b.append(h('span', label));
        return b;
      })),
      this.inspector, this.stage,
      h('div.row.start',
        practice.tests ? button('Проверить схему', { icon: 'check', kind: 'primary', onclick: () => this.check() }) : null,
        button('Пройти по шагам', { icon: 'play', onclick: () => this.play() }),
        button('Начать заново', { icon: 'reset', kind: 'quiet', onclick: () => {
          this.graph = this.initial();
          this.selected = null;
          this.save();
          this.draw();
          fill(this.report);
        } })),
      this.report));
    this.draw();
  }
  destroy() {
    clearInterval(this.timer);
  }

  initial() {
    const blocks = this.practice.blocks ?? [{ shape: 'terminal', text: t('Начало') }];
    const nodes = blocks.map((b, i) => ({ id: `n${i + 1}`, shape: b.shape, text: b.text, x: 130 + (i % 2) * 230, y: 20 + Math.floor(i / 2) * 90 }));
    return { nodes, edges: [], next: nodes.length + 1 };
  }
  save() {
    if (this.key) store.saveCode(this.key, JSON.stringify(this.graph));
  }
  node(id) {
    return this.graph.nodes.find((n) => n.id === id);
  }

  addNode(shape) {
    const id = `n${this.graph.next++}`;
    const hasStart = this.graph.nodes.some(isStart);
    const low = Math.max(0, ...this.graph.nodes.map((n) => n.y + measure(n.shape, n.text).h));
    const from = this.node(this.selected);
    const y = from ? from.y + measure(from.shape, from.text).h + 40 : low + 30;
    this.graph.nodes.push({ id, shape, text: t(shape === 'terminal' && !hasStart ? 'Начало' : START_TEXT[shape]), x: from?.x ?? 200, y: this.freeY(from?.x ?? 200, y) });
    this.selected = id;
    this.save();
    this.draw();
    if (matchMedia('(pointer: fine)').matches) {
      this.field?.focus();
      this.field?.select();
    }
    this.stage.scrollTo({ top: this.node(id).y - 160, behavior: 'smooth' });
  }
  freeY(x, y) {
    while (this.graph.nodes.some((n) => Math.abs(n.x - x) < 100 && Math.abs(n.y - y) < 60)) y += 80;
    return y;
  }
  remove() {
    if (!this.selected) return;
    this.graph.nodes = this.graph.nodes.filter((n) => n.id !== this.selected);
    this.graph.edges = this.graph.edges.filter((e) => e.from !== this.selected && e.to !== this.selected);
    this.selected = null;
    this.cancelLink(false);
    this.save();
    this.draw();
  }

  // ---------- Стрелки ----------

  startLink(label = '') {
    this.linking = { from: this.selected, label };
    this.draw();
  }
  cancelLink(redraw = true) {
    this.linking = null;
    if (redraw) this.draw();
  }
  finishLink(to) {
    const { from, label } = this.linking;
    this.linking = null;
    if (from === to) toast('Стрелка должна вести в другой блок.', 'bad');
    else {
      this.graph.edges = this.graph.edges.filter((e) => !(e.from === from && (e.label ?? '') === label));
      this.graph.edges.push({ from, to, label });
      this.save();
      this.selected = to;
    }
    this.draw();
  }

  // ---------- Мышь и палец ----------

  point(e) {
    const r = this.svg.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  down(e) {
    const id = e.target.closest('[data-node]')?.dataset.node;
    if (this.linking) {
      if (id) this.finishLink(id);
      else this.cancelLink();
      return;
    }
    if (!id) {
      this.selected = null;
      this.draw();
      return;
    }
    const [x, y] = this.point(e);
    const n = this.node(id);
    this.selected = id;
    this.drag = { id, dx: x - n.x, dy: y - n.y };
    this.svg.setPointerCapture(e.pointerId);
    this.draw();
  }
  move(e) {
    if (!this.drag) return;
    const [x, y] = this.point(e);
    const n = this.node(this.drag.id);
    n.x = Math.max(60, Math.round((x - this.drag.dx) / GRID) * GRID);
    n.y = Math.max(6, Math.round((y - this.drag.dy) / GRID) * GRID);
    this.drawCanvas();
  }
  up() {
    if (!this.drag) return;
    this.drag = null;
    this.save();
    this.drawCanvas();
  }

  // ---------- Рисование ----------

  draw() {
    this.drawCanvas();
    this.drawInspector();
  }
  boxes() {
    return new Map(this.graph.nodes.map((n) => {
      const m = measure(n.shape, n.text || ' ');
      return [n.id, { ...m, id: n.id, shape: n.shape, cx: n.x, x: n.x - m.w / 2, y: n.y }];
    }));
  }
  drawCanvas(active) {
    const box = this.boxes();
    // Пока блок тянут, поле не уменьшается: иначе прокрутка прыгает и блок убегает из-под мыши.
    const keep = (name) => (this.drag ? Number(this.svg.getAttribute(name)) : 0);
    const width = Math.max(460, keep('width'), ...[...box.values()].map((b) => b.x + b.w + 60));
    const height = Math.max(420, keep('height'), ...[...box.values()].map((b) => b.y + b.h + 70));
    this.svg.setAttribute('width', width);
    this.svg.setAttribute('height', height);
    const edges = this.graph.edges.filter((e) => box.has(e.from) && box.has(e.to)).map((e) => {
      const { pts, at } = route(box.get(e.from), box.get(e.to), e.label, this.graph.edges);
      return `<path class="fl-edge" d="${polyline(pts)}"/><path class="fl-arrow" d="${arrowHead(pts)}"/>${e.label ? `<text class="fl-label" x="${at[0]}" y="${at[1]}">${e.label}</text>` : ''}`;
    }).join('');
    const nodes = [...box.values()].map((b) => nodeSvg(b, `style="cursor:${this.linking ? 'pointer' : 'grab'}"`)).join('');
    this.svg.innerHTML = edges + nodes;
    for (const g of this.svg.querySelectorAll('.fl-node')) {
      const id = g.dataset.node;
      if (id === this.selected) g.classList.add('selected');
      if (this.linking && id !== this.linking.from) g.classList.add('target');
      if (this.badNodes?.has(id)) g.classList.add('wrong');
      if (id === active) g.classList.add('active');
    }
  }
  drawInspector() {
    const n = this.node(this.selected);
    this.field = null;
    if (this.linking) {
      fill(this.inspector, h('p', 'Теперь нажми на блок, к которому должна прийти стрелка.'), button('Отмена', { kind: 'small quiet', onclick: () => this.cancelLink() }));
      return;
    }
    if (!n) {
      fill(this.inspector, h('p.muted', this.graph.nodes.length > 1 ? 'Нажми на блок, чтобы двигать его, менять текст и рисовать стрелки.' : 'Добавь блоки кнопками выше.'));
      return;
    }
    this.field = h('input.field', { type: 'text', value: n.text, 'aria-label': 'Текст блока', autocomplete: 'off', spellcheck: 'false', oninput: (e) => {
      n.text = e.target.value;
      this.save();
      this.drawCanvas();
    } });
    const has = (label) => this.graph.edges.some((e) => e.from === n.id && branch(e.label ?? '') === branch(label));
    const isEnd = n.shape === 'terminal' && !isStart(n);
    const link = (label, title) => button(title, { icon: has(label) ? 'check' : 'next', kind: 'small', onclick: () => this.startLink(label) });
    fill(this.inspector, this.field,
      n.shape === 'decision' ? [link(t('да'), 'Стрелка «да»'), link(t('нет'), 'Стрелка «нет»')] : isEnd ? null : link('', 'Стрелка к…'),
      button('', { icon: 'trash', kind: 'small quiet', title: 'Удалить блок', onclick: () => this.remove() }));
  }

  // ---------- Проверка и запуск ----------

  check() {
    clearInterval(this.timer);
    const r = checkFlow(this.graph, this.practice);
    this.badNodes = new Set(r.issues.map((i) => i.node).filter(Boolean));
    this.drawCanvas();
    fill(this.report,
      r.issues.map((i) => h('div.test.bad', icon('close', 18), h('p', i.text))),
      r.results.map((t) => h('div.test', { class: t.ok ? 'ok' : 'bad' }, icon(t.ok ? 'check' : 'close', 18), h('div', h('p', h('b', t.input.length ? `Ввод: ${t.input.join(', ')}` : 'Запуск')), t.ok ? h('p', 'верно') : h('p', t.error?.message || t.say || `Ожидалось: ${t.expected}, получилось: ${t.actual || 'ничего'}`)))));
    if (r.ok) {
      this.report.prepend(h('p.verdict.ok', icon('check', 22), 'Схема работает правильно'));
      this.onSolved?.();
    }
  }
  play() {
    clearInterval(this.timer);
    this.badNodes = null;
    const issues = inspectFlow(this.graph);
    if (issues.length) {
      this.badNodes = new Set(issues.map((i) => i.node).filter(Boolean));
      this.drawCanvas();
      fill(this.report, issues.map((i) => h('div.test.bad', icon('close', 18), h('p', i.text))));
      return;
    }
    const inputs = this.practice.tests?.[0]?.input ?? [];
    this.runWith([...inputs]);
  }
  runWith(inputs) {
    const r = runFlow(this.graph, inputs);
    if (r.needInput) {
      const field = h('input.field.small', { type: 'text', 'aria-label': 'Ввод', autocomplete: 'off' });
      fill(this.report, h('form.row.start', { onsubmit: (e) => {
        e.preventDefault();
        this.runWith([...inputs, field.value]);
      } }, h('span', 'Схема ждёт ввод:'), field, button('Ввести', { kind: 'small primary', type: 'submit' })));
      field.focus({ preventScroll: true });
      return;
    }
    let i = 0;
    const show = () => {
      const s = r.trace[i];
      this.selected = null;
      this.drawCanvas(s?.node);
      const vars = Object.entries(s?.vars ?? {});
      fill(this.report, h('div.fe-run', h('p', s?.note ?? ''), vars.length ? h('p.mono', vars.map(([k, v]) => `${k} = ${v}`).join('   ')) : null, h('p', 'Вывод: ', h('code', r.output.slice(0, s?.out ?? 0).join(' ') || 'пока пусто')), i === r.trace.length - 1 && r.error ? h('p.bad-text', r.error.message) : null));
      if (++i >= r.trace.length) clearInterval(this.timer);
    };
    if (!r.trace.length) {
      fill(this.report, h('div.test.bad', icon('close', 18), h('p', r.error.message)));
      return;
    }
    show();
    this.timer = setInterval(show, 850);
  }
}

// Маршрут стрелки прямыми отрезками: вниз к следующему блоку, вбок от ромба, в обход при возврате вверх.
function route(a, b, label, edges) {
  const bottom = [a.cx, a.y + a.h];
  const top = [b.cx, b.y];
  const below = b.y > a.y + a.h + 8;
  if (a.shape === 'decision' && branch(label) === 'нет') {
    const right = b.cx >= a.cx - 10;
    const side = right ? [a.x + a.w, a.y + a.h / 2] : [a.x, a.y + a.h / 2];
    const at = [side[0] + (right ? 6 : -30), side[1] - 7];
    if (below && Math.abs(b.cx - side[0]) > 12 && (right ? b.cx > side[0] : b.cx < side[0])) return { pts: [side, [b.cx, side[1]], top], at };
    const lane = right ? Math.max(a.x + a.w, b.x + b.w) + 26 : Math.min(a.x, b.x) - 26;
    const y = b.y - 16;
    return { pts: [side, [lane, side[1]], [lane, y], [b.cx, y], top], at };
  }
  const at = [a.cx + 8, a.y + a.h + 16];
  if (below) {
    if (Math.abs(a.cx - b.cx) < 4) return { pts: [bottom, top], at };
    const mid = Math.max(a.y + a.h + 14, b.y - 18);
    return { pts: [bottom, [a.cx, mid], [b.cx, mid], top], at };
  }
  // Возврат вверх идёт слева, чтобы не пересекать стрелку «нет».
  const taken = edges.some((e) => e.from === a.id && branch(e.label) === 'нет');
  const lane = Math.max(8, Math.min(a.x, b.x) - (taken ? 34 : 24));
  return { pts: [bottom, [a.cx, a.y + a.h + 14], [lane, a.y + a.h + 14], [lane, b.y - 14], [b.cx, b.y - 14], top], at };
}
