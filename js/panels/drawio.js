// Окно draw.io на учебном компьютере. Порядок работы и названия кнопок как в настоящей программе:
// фигуры слева, стрелки вокруг выделенной фигуры, «Файл» → «Сохранить как…» и «Экспорт…».
// Файлы .drawio настоящие: их открывает app.diagrams.net.
import { button, dialog, fill, h, saveFile, toast } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { HOME, base, join, parent } from '../sim/fs.js';
import { COLORS, diagramXml, pictureSvg, realUrl, routeOf, sceneOf, shapeSvg } from '../sim/drawio.js';
import { checkFlow, inspectFlow, runFlow } from '../sim/flow-run.js';
import { arrowHead, polyline, shapePath } from './flow-shapes.js';

const SHAPES = {
  terminator: { shape: 'terminal', name: 'Terminator', note: 'начало и конец' },
  data: { shape: 'io', name: 'Data', note: 'ввод и вывод' },
  process: { shape: 'process', name: 'Process', note: 'действие' },
  decision: { shape: 'decision', name: 'Decision', note: 'условие' },
  ellipse: { shape: 'terminal', kind: 'ellipse', name: 'Ellipse', note: 'овал' },
  parallelogram: { shape: 'io', name: 'Parallelogram', note: 'параллелограмм' },
  rectangle: { shape: 'process', name: 'Rectangle', note: 'прямоугольник' },
  diamond: { shape: 'decision', name: 'Diamond', note: 'ромб' },
};
const SECTIONS = [['Блок-схемы', ['terminator', 'data', 'process', 'decision']], ['Общие', ['rectangle', 'ellipse', 'diamond', 'parallelogram']]];
const COLOR_NAMES = ['Без цвета', 'Серый', 'Голубой', 'Зелёный', 'Оранжевый', 'Жёлтый', 'Красный', 'Фиолетовый'];
const DIRS = { up: 'M-5 3L0 -3L5 3', right: 'M-3 -5L3 0L-3 5', down: 'M-5 -3L0 3L5 -3', left: 'M3 -5L-3 0L3 5' };
const NS = 'http://www.w3.org/2000/svg';
const GRID = 10;
const GAP = 26; // от фигуры до кнопки-стрелки
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5];

const preview = (s) => `<svg viewBox="-2 -2 48 30" width="44" height="28" aria-hidden="true"><path d="${shapePath(s.kind ?? s.shape, 44, 26)}"/></svg>`;

export class DrawioView {
  /** task: { tests, need } для кнопки «Проверить схему». Без него это свободный лист. */
  constructor(world, { task = null } = {}) {
    this.world = world;
    this.task = task;
    this.zoom = 1;
    this.selected = null; // { node: id } или { edge: id }
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'flow dio-canvas');
    this.svg.addEventListener('pointerdown', (e) => this.down(e));
    this.svg.addEventListener('pointermove', (e) => this.move(e));
    this.svg.addEventListener('pointerup', (e) => this.up(e));
    this.svg.addEventListener('pointercancel', () => this.cancel());
    this.sheet = h('div.dio-sheet', this.svg);
    this.stage = h('div.dio-stage', { tabindex: '0', role: 'application', 'aria-label': 'Лист для схемы', onkeydown: (e) => this.key(e) }, this.sheet);
    this.bar = h('div.win-bar.dio-bar');
    this.format = h('div.dio-format');
    this.report = h('div.report', { role: 'status' });
    this.el = h('div.dio', this.bar,
      h('div.dio-main', h('div.dio-side', { role: 'group', 'aria-label': 'Фигуры' }, SECTIONS.map(([title, ids]) => h('div.dio-group', { class: title === 'Общие' ? 'extra' : '' }, h('b', title), h('div', ids.map((id) => this.shapeButton(SHAPES[id])))))), h('div.dio-work', this.format, this.stage)),
      h('div.dio-foot', h('div.row.start',
        task ? button('Проверить схему', { icon: 'check', kind: 'small primary', onclick: () => this.check() }) : null,
        button('Пройти по шагам', { icon: 'play', kind: 'small', onclick: () => this.play() })), this.report));
    this.take();
    this.off = world.onChange(() => {
      if (world.diagram !== this.doc) this.take();
      else this.drawBar();
    });
  }
  destroy() {
    clearInterval(this.timer);
    this.commit(true);
    this.closeMenu();
    this.off();
  }
  shown() {
    this.center();
  }

  // ---------- Документ и отмена ----------

  get graph() {
    return this.doc.graph;
  }
  /** Подхватить схему из учебного компьютера: новую, открытую или восстановленную. */
  take() {
    clearInterval(this.timer);
    this.doc = this.world.diagram;
    this.past = [JSON.stringify(this.graph)];
    this.future = [];
    this.selected = null;
    this.picker = null;
    fill(this.report);
    this.draw();
  }
  /** Запомнить изменение. quiet: человек ещё печатает, поэтому поле ввода не трогаем. */
  commit(quiet = false) {
    clearTimeout(this.later);
    const now = JSON.stringify(this.graph);
    if (now === this.past.at(-1)) return false;
    this.past.push(now);
    this.future = [];
    this.doc.dirty = true;
    this.bad = null;
    if (quiet) this.drawCanvas();
    else this.draw();
    this.world.touch();
    return true;
  }
  travel(from, to) {
    if (from === this.past ? from.length < 2 : !from.length) return;
    to.push(from.pop());
    this.doc.graph = JSON.parse(this.past.at(-1));
    this.doc.dirty = true;
    this.selected = null;
    this.draw();
    this.world.touch();
  }
  undo() {
    this.travel(this.past, this.future);
  }
  redo() {
    if (!this.future.length) return;
    this.past.push(this.future.pop());
    this.doc.graph = JSON.parse(this.past.at(-1));
    this.doc.dirty = true;
    this.selected = null;
    this.draw();
    this.world.touch();
  }
  open(path) {
    if (!this.world.openDiagram(path)) {
      toast('Этот файл не похож на схему draw.io.', 'bad');
      return false;
    }
    this.world.touch();
    return true;
  }

  // ---------- Фигуры ----------

  /** Нажатие ставит фигуру на лист, перетаскивание ставит её туда, где отпустил. */
  shapeButton(s) {
    const b = h('button.dio-shape', { type: 'button', title: `${s.name}: ${t(s.note)}`, 'aria-label': `${s.name}, ${t(s.note)}` });
    b.innerHTML = preview(s);
    b.append(h('span', s.name), h('small', s.note));
    let start = null;
    let ghost = null;
    b.addEventListener('pointerdown', (e) => {
      start = [e.clientX, e.clientY];
      b.setPointerCapture(e.pointerId);
    });
    b.addEventListener('pointermove', (e) => {
      if (!start || (!ghost && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 8)) return;
      if (!ghost) {
        ghost = h('div.dio-ghost', { html: preview(s) });
        document.body.append(ghost);
      }
      ghost.style.transform = `translate(${e.clientX - 22}px,${e.clientY - 14}px)`;
    });
    const end = (e, drop) => {
      ghost?.remove();
      const moved = Boolean(ghost);
      ghost = null;
      start = null;
      if (!drop || !moved) return;
      this.skipClick = true;
      setTimeout(() => { this.skipClick = false; }, 0);
      const r = this.stage.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      const [x, y] = this.point(e);
      this.add(s, x, y - 18);
    };
    b.addEventListener('pointerup', (e) => end(e, true));
    b.addEventListener('pointercancel', (e) => end(e, false));
    b.addEventListener('click', () => !this.skipClick && this.add(s));
    return b;
  }
  /** Новая фигура. Без координат она встаёт под выделенной или в середину видимой части листа. */
  add(s, x, y) {
    const { boxes } = sceneOf(this.graph);
    const under = boxes.get(this.selected?.node);
    if (x === undefined) {
      // На узком экране держимся левее, чтобы справа осталось место для второй ветки.
      x = under ? under.cx : (this.stage.scrollLeft + (this.stage.clientWidth < 500 ? 110 : this.stage.clientWidth / 2)) / this.zoom;
      y = under ? under.y + under.h + 45 : boxes.size ? Math.max(...[...boxes.values()].map((b) => b.y + b.h)) + 45 : this.stage.scrollTop / this.zoom + 30;
      while ([...boxes.values()].some((b) => Math.abs(b.cx - x) < 90 && Math.abs(b.y - y) < 55)) y += 80;
    }
    const node = { id: `n${this.graph.next++}`, shape: s.shape, text: '', x: snap(Math.max(70, x)), y: snap(Math.max(10, y)), ...(s.kind ? { kind: s.kind } : {}) };
    this.graph.nodes.push(node);
    this.selected = { node: node.id };
    this.picker = null;
    this.commit();
    this.reveal(node);
    this.focusText();
    return node;
  }
  connect(from, to, exit) {
    if (from === to) return;
    this.graph.edges = this.graph.edges.filter((e) => !(e.from === from && e.to === to && e.exit === exit));
    const edge = { id: `e${this.graph.next++}`, from, to, label: '', exit };
    this.graph.edges.push(edge);
    this.picker = null;
    this.selected = { edge: edge.id };
    this.commit();
    // Из ромба выходят «да» и «нет», поэтому сразу предлагаем подписать стрелку.
    if (this.node(from).shape !== 'decision') this.select({ node: to });
  }
  remove() {
    const { node, edge } = this.selected ?? {};
    if (!node && !edge) return;
    this.graph.nodes = this.graph.nodes.filter((n) => n.id !== node);
    this.graph.edges = this.graph.edges.filter((e) => e.id !== edge && e.from !== node && e.to !== node);
    this.selected = null;
    this.commit();
  }
  node(id) {
    return this.graph.nodes.find((n) => n.id === id);
  }
  edge(id) {
    return this.graph.edges.find((e) => e.id === id);
  }
  select(what) {
    this.selected = what;
    this.picker = null;
    if (!this.commit()) this.draw();
  }

  // ---------- Мышь, палец, клавиатура ----------

  point(e) {
    const r = this.svg.getBoundingClientRect();
    return [(e.clientX - r.left) / this.zoom, (e.clientY - r.top) / this.zoom];
  }
  hit(e) {
    const t = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-node],[data-edge],[data-dir]');
    return t && this.svg.contains(t) ? t.dataset : {};
  }
  down(e) {
    if (e.button) return;
    clearInterval(this.timer);
    const t = this.hit(e);
    const [x, y] = this.point(e);
    if (this.picker && t.node) {
      this.connect(this.picker.from, t.node, this.picker.dir);
      return;
    }
    if (t.dir) {
      this.link = { from: this.selected.node, dir: t.dir, x, y, moved: false };
      this.svg.setPointerCapture(e.pointerId);
      return;
    }
    const id = t.node ?? t.edge ?? null;
    const twice = id && this.tap?.id === id && Date.now() - this.tap.time < 400;
    this.tap = { id, time: Date.now(), twice };
    if (t.node) {
      const n = this.node(t.node);
      this.drag = { id: t.node, dx: x - n.x, dy: y - n.y, moved: false };
      this.svg.setPointerCapture(e.pointerId);
      this.select({ node: t.node });
    } else this.select(t.edge ? { edge: t.edge } : null);
    this.stage.focus({ preventScroll: true });
  }
  move(e) {
    const [x, y] = this.point(e);
    if (this.link) {
      if (Math.hypot(x - this.link.x, y - this.link.y) > 8) this.link.moved = true;
      if (this.link.moved) {
        this.link.to = [x, y];
        this.link.over = this.hit(e).node ?? null;
        this.drawCanvas();
      }
      return;
    }
    if (!this.drag) return;
    const n = this.node(this.drag.id);
    const nx = Math.max(60, snap(x - this.drag.dx));
    const ny = Math.max(6, snap(y - this.drag.dy));
    if (nx === n.x && ny === n.y) return;
    this.drag.moved = true;
    n.x = nx;
    n.y = ny;
    this.drawCanvas();
  }
  up(e) {
    if (this.link) {
      const { from, dir, moved, over } = this.link;
      const at = this.point(e);
      this.link = null;
      if (moved && over && over !== from) this.connect(from, over, dir);
      else {
        this.picker = { from, dir, at: moved ? at : null };
        this.draw();
      }
      return;
    }
    const { drag } = this;
    this.drag = null;
    if (drag?.moved) this.commit();
    else if (this.tap?.twice) this.focusText(true);
  }
  cancel() {
    this.drag = null;
    this.link = null;
    this.draw();
  }
  key(e) {
    if (e.target !== this.stage) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const step = { ArrowLeft: [-GRID, 0], ArrowRight: [GRID, 0], ArrowUp: [0, -GRID], ArrowDown: [0, GRID] }[e.key];
    if (e.key === 'Delete' || e.key === 'Backspace') this.remove();
    else if (e.key === 'Escape') this.select(null);
    else if (ctrl && /^[zя]$/i.test(e.key)) (e.shiftKey ? this.redo() : this.undo());
    else if (ctrl && /^[yн]$/i.test(e.key)) this.redo();
    else if (ctrl && /^[sы]$/i.test(e.key)) this.save();
    else if (step && this.selected?.node) {
      const n = this.node(this.selected.node);
      n.x = Math.max(60, n.x + step[0]);
      n.y = Math.max(6, n.y + step[1]);
      this.commit();
    } else if (e.key.length === 1 && !ctrl && this.selected) {
      // Как в draw.io: выделил фигуру и сразу печатаешь.
      this.focusText(true);
      this.field.value = '';
      return;
    } else return;
    e.preventDefault();
  }
  /** На телефоне клавиатура открывается только после двойного касания, чтобы не закрывать лист. */
  focusText(always = false) {
    if (!this.field || !(always || matchMedia('(pointer: fine)').matches)) return;
    this.field.focus({ preventScroll: true });
    this.field.select();
  }

  // ---------- Рисование ----------

  draw() {
    this.drawBar();
    this.drawFormat();
    this.drawCanvas();
  }
  drawBar() {
    const { doc } = this;
    const act = (name, title, fn, disabled) => button('', { icon: name, kind: 'quiet small', title, disabled, onclick: fn });
    fill(this.bar,
      button('Файл', { icon: 'down', kind: 'small', 'aria-haspopup': 'menu', onclick: (e) => this.menuFile(e.currentTarget) }),
      h('div.dio-name', h('b', doc.name), h('small', { class: doc.dirty ? 'warn' : '' }, doc.dirty ? 'Не сохранено' : doc.path ? `Сохранено: ${this.world.show(doc.path)}` : 'Пустой лист')),
      h('div.dio-tools', act('reset', 'Отменить (Ctrl+Z)', () => this.undo(), this.past.length < 2), act('next', 'Вернуть (Ctrl+Shift+Z)', () => this.redo(), !this.future.length),
        act('zoomout', 'Уменьшить', () => this.setZoom(-1), this.zoom === ZOOMS[0]), h('span', `${this.zoom * 100}%`), act('zoomin', 'Увеличить', () => this.setZoom(1), this.zoom === ZOOMS.at(-1))));
  }
  setZoom(step) {
    this.zoom = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(this.zoom) + step))];
    this.draw();
  }

  /** Строка над листом: текст, цвет и подсказка, что делать дальше. */
  drawFormat() {
    const n = this.node(this.selected?.node);
    const edge = this.edge(this.selected?.edge);
    this.field = null;
    const trash = () => button('', { icon: 'trash', kind: 'small quiet', title: 'Удалить (Delete)', onclick: () => this.remove() });
    const text = (value, placeholder, set) => {
      this.field = h('input.field.small', { type: 'text', value, placeholder, 'aria-label': 'Текст', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', oninput: (e) => {
        set(e.target.value);
        this.drawCanvas();
        clearTimeout(this.later);
        this.later = setTimeout(() => this.commit(true), 500);
      }, onchange: () => this.commit(true), onkeydown: (e) => {
        if (e.key !== 'Enter') return;
        this.commit(true);
        this.stage.focus({ preventScroll: true });
      } });
      return this.field;
    };
    if (this.picker) {
      fill(this.format, h('p', 'Выбери следующую фигуру или нажми на готовую, к которой нужна стрелка.'), button('Отмена', { kind: 'small quiet', onclick: () => this.select(this.selected) }));
    } else if (n) {
      fill(this.format, text(n.text, { terminal: 'Начало или Конец', io: 'Ввод a', process: 's = a + b', decision: 'a > b' }[n.shape], (v) => { n.text = v; }),
        h('div.dio-colors', { role: 'group', 'aria-label': 'Цвет' }, COLORS.map((c, i) => h('button', { type: 'button', title: COLOR_NAMES[i], 'aria-label': COLOR_NAMES[i], 'aria-pressed': String((n.color ?? 0) === i), style: c ? `background:${c[0]};border-color:${c[1]}` : '', onclick: () => {
          n.color = i;
          this.commit();
        } }))), trash());
    } else if (edge) {
      const quick = (label) => button(label, { kind: 'small', 'aria-pressed': String(edge.label === label), onclick: () => {
        edge.label = label;
        this.commit();
      } });
      fill(this.format, text(edge.label, 'Подпись стрелки', (v) => { edge.label = v; }), quick(t('да')), quick(t('нет')), trash());
    } else {
      fill(this.format, h('p.muted', this.graph.nodes.length ? 'Нажми на фигуру: появятся стрелки по краям. Двойное нажатие меняет текст.' : 'Нажми на фигуру или перетащи её на лист.'));
    }
  }

  drawCanvas(active, answer) {
    const { boxes, edges, area } = sceneOf(this.graph);
    const keep = (name) => (this.drag || this.link ? Number(this.svg.dataset[name] ?? 0) : 0);
    const w = Math.max(this.stage.clientWidth / this.zoom - 2, 300, keep('w'), area.right + 70);
    const height = Math.max(this.stage.clientHeight / this.zoom - 2, 240, keep('h'), area.bottom + 90);
    Object.assign(this.svg.dataset, { w, h: height });
    this.svg.setAttribute('viewBox', `0 0 ${w} ${height}`);
    this.svg.setAttribute('width', w * this.zoom);
    this.svg.setAttribute('height', height * this.zoom);
    const lines = edges.map((e) => `<g class="dio-edge ${this.selected?.edge === e.id ? 'selected' : ''}" data-edge="${e.id}"><path class="dio-hit" d="${polyline(e.pts)}"/><path class="fl-edge" d="${polyline(e.pts)}"/><path class="fl-arrow" d="${arrowHead(e.pts)}"/>${e.label ? `<text class="fl-label" x="${e.at[0]}" y="${e.at[1]}" text-anchor="${e.at[2]}">${e.label.replace(/[&<>]/g, '')}</text>` : ''}</g>`).join('');
    const nodes = this.graph.nodes.map((n) => shapeSvg(n, boxes.get(n.id))).join('');
    this.svg.innerHTML = lines + nodes + this.drawArrows(boxes) + this.drawLink(boxes);
    for (const g of this.svg.querySelectorAll('.fl-node')) {
      const id = g.dataset.node;
      g.classList.toggle('selected', id === this.selected?.node);
      g.classList.toggle('target', Boolean(this.picker && id !== this.picker.from) || id === this.link?.over);
      g.classList.toggle('wrong', Boolean(this.bad?.has(id)));
      g.classList.toggle('active', id === active);
      if (id === active && answer) g.classList.add(answer);
    }
    this.drawPicker(boxes);
  }
  /** Четыре кнопки-стрелки вокруг выделенной фигуры. */
  drawArrows(boxes) {
    const b = boxes.get(this.selected?.node);
    if (!b || this.drag?.moved || this.link?.moved) return '';
    const at = { up: [b.cx, b.y - GAP], right: [b.x + b.w + GAP, b.y + b.h / 2], down: [b.cx, b.y + b.h + GAP], left: [b.x - GAP, b.y + b.h / 2] };
    return Object.entries(at).map(([dir, [x, y]]) => `<g class="dio-dir ${this.picker?.dir === dir ? 'on' : ''}" data-dir="${dir}" transform="translate(${x} ${y})" role="button" aria-label="Стрелка"><circle class="dio-hit" r="20"/><circle r="12"/><path d="${DIRS[dir]}"/></g>`).join('');
  }
  drawLink(boxes) {
    if (!this.link?.moved) return '';
    const [x, y] = this.link.to;
    const to = boxes.get(this.link.over) ?? { x: x - 1, y: y - 1, w: 2, h: 2, cx: x };
    const { pts } = routeOf(boxes.get(this.link.from), to, this.link.dir);
    return `<path class="fl-edge dio-draft" d="${polyline(pts)}"/><path class="fl-arrow" d="${arrowHead(pts)}"/>`;
  }
  drawPicker(boxes) {
    this.pickerEl?.remove();
    this.pickerEl = null;
    if (!this.picker) return;
    const { from, dir, at } = this.picker;
    const b = boxes.get(from);
    const list = SECTIONS[0][1].map((id) => {
      const s = SHAPES[id];
      const el = h('button', { type: 'button', title: s.name, 'aria-label': `${s.name}, ${t(s.note)}`, onpointerdown: (e) => { e.currentTarget.dataset.pressed = '1'; }, onclick: (e) => {
        // На телефоне список открывается под пальцем, и то же касание могло бы сразу выбрать фигуру.
        if (e.detail && !e.currentTarget.dataset.pressed) return;
        const side = { right: 1, left: -1 }[dir] ?? 0;
        const [x, y] = at ? [at[0], at[1] - 10] : side ? [b.cx + side * (b.w / 2 + 130), b.y + b.h / 2 - 19] : [b.cx, dir === 'down' ? b.y + b.h + 45 : Math.max(10, b.y - 85)];
        const node = { id: `n${this.graph.next++}`, shape: s.shape, text: '', x: snap(Math.max(70, x)), y: snap(y) };
        this.graph.nodes.push(node);
        this.connect(from, node.id, dir);
        this.select({ node: node.id });
        this.reveal(node);
        this.focusText();
      } });
      el.innerHTML = preview(s);
      return el;
    });
    const spot = at ?? { up: [b.cx, b.y - GAP], right: [b.x + b.w + GAP, b.y + b.h / 2], down: [b.cx, b.y + b.h + GAP], left: [b.x - GAP, b.y + b.h / 2] }[dir];
    this.pickerEl = h('div.dio-picker', { role: 'group', 'aria-label': 'Следующая фигура' }, list);
    this.sheet.append(this.pickerEl);
    // Окошко не должно выходить за видимую часть листа.
    const left = spot[0] * this.zoom - this.pickerEl.offsetWidth / 2;
    this.pickerEl.style.left = `${Math.max(this.stage.scrollLeft + 6, Math.min(left, this.stage.scrollLeft + this.stage.clientWidth - this.pickerEl.offsetWidth - 6))}px`;
    this.pickerEl.style.top = `${spot[1] * this.zoom + 20}px`;
  }
  reveal(node) {
    const b = sceneOf(this.graph).boxes.get(node.id);
    const { stage: s, zoom: z } = this;
    const top = (b.y + b.h + 60) * z > s.scrollTop + s.clientHeight ? (b.y + b.h + 60) * z - s.clientHeight : b.y * z < s.scrollTop ? b.y * z - 20 : s.scrollTop;
    const left = (b.x + b.w + 40) * z > s.scrollLeft + s.clientWidth ? (b.x + b.w + 40) * z - s.clientWidth : b.x * z < s.scrollLeft ? b.x * z - 20 : s.scrollLeft;
    s.scrollTo({ top, left, behavior: 'smooth' });
  }
  center() {
    this.drawCanvas();
    if (!this.graph.nodes.length) return;
    const { area } = sceneOf(this.graph);
    this.stage.scrollLeft = ((area.left + area.right) / 2) * this.zoom - this.stage.clientWidth / 2;
  }

  // ---------- Меню «Файл» ----------

  closeMenu() {
    this.menu?.remove();
    this.menu = null;
    document.removeEventListener('pointerdown', this.outside);
  }
  menuFile(anchor) {
    if (this.menu) {
      this.closeMenu();
      return;
    }
    const item = (label, name, fn, disabled) => h('button', { type: 'button', role: 'menuitem', disabled, onclick: () => {
      this.closeMenu();
      fn();
    } }, icon(name, 18), label);
    const empty = !this.graph.nodes.length;
    this.menu = h('div.menu', { role: 'menu' },
      item('Создать…', 'plus', () => this.create()), item('Открыть…', 'folder', () => this.browse()),
      item('Сохранить', 'check', () => this.save(), empty), item('Сохранить как…', 'edit', () => this.saveAs(), empty),
      item('Экспорт…', 'down', () => this.exportAs(), empty), item('Открыть в настоящем draw.io', 'link', () => window.open(realUrl(diagramXml(this.graph, this.doc.name)), '_blank', 'noopener'), empty));
    document.body.append(this.menu);
    const r = anchor.getBoundingClientRect();
    this.menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - this.menu.offsetWidth - 8))}px`;
    this.menu.style.top = `${Math.max(8, Math.min(r.bottom + 6, innerHeight - this.menu.offsetHeight - 8))}px`;
    this.outside = (e) => !this.menu?.contains(e.target) && !anchor.contains(e.target) && this.closeMenu();
    document.addEventListener('pointerdown', this.outside);
  }
  create() {
    const start = () => {
      this.world.act({ do: 'newDiagram' });
    };
    if (!this.doc.dirty) start();
    else dialog({ title: 'Создать новую схему?', body: h('p', 'Текущая схема не сохранена и пропадёт.'), actions: [{ label: 'Отмена' }, { label: 'Создать', kind: 'danger', onclick: start }] });
  }
  browse() {
    const { fs } = this.world;
    const found = folders(fs).flatMap((dir) => fs.list(dir).filter((f) => f.type === 'file' && f.name.endsWith('.drawio')).map((f) => join(dir, f.name)));
    const close = dialog({ title: 'Открыть схему', body: found.length
      ? h('div.stack', found.map((path) => button(this.world.show(path), { icon: 'file', onclick: () => {
        close();
        this.open(path);
      } })))
      : h('p', 'На учебном диске пока нет файлов .drawio. Нарисуй схему и сохрани её.'), actions: [{ label: 'Отмена' }] });
  }
  save() {
    if (!this.graph.nodes.length) return;
    if (!this.doc.path) {
      this.saveAs();
      return;
    }
    this.world.saveDiagram(this.doc.path);
    toast('Схема сохранена', 'ok');
    this.world.touch();
  }

  /** Окно «Сохранить как» и «Экспорт»: имя, формат, куда. */
  where({ title, formats, action, places, done, extra = null }) {
    const { fs } = this.world;
    let format = formats[0];
    let place = 'device';
    const started = this.doc.path ? base(this.doc.path).replace(/\.\w+$/, '') : '';
    const name = h('input.field', { type: 'text', value: started, placeholder: 'например, sum', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const here = this.doc.path ? parent(this.doc.path) : this.world.cwd.startsWith(HOME) ? this.world.cwd : HOME;
    const folder = h('select.field', folders(fs).map((dir) => h('option', { value: dir, selected: dir === here }, this.world.show(dir))));
    const row = h('label.stack', 'Папка', folder);
    const note = h('p.muted');
    const pick = (label, list, get, set) => {
      const box = h('div.seg', { role: 'group', 'aria-label': label });
      const paint = () => fill(box, list.map(([id, text]) => h('button', { type: 'button', 'aria-pressed': String(get() === id), onclick: () => {
        set(id);
        paint();
      } }, text)));
      paint();
      return box;
    };
    const explain = () => {
      row.hidden = place !== 'device';
      fill(note, { device: 'Файл появится во вкладке «Папки».', download: 'Скачается настоящий файл на твой телефон или компьютер.', cloud: 'В настоящем draw.io сюда можно сохранить после входа в аккаунт. На учебном компьютере облако не подключено.' }[place]);
    };
    explain();
    const finish = () => {
      const file = name.value.trim().replace(/\.(drawio|png|svg)$/i, '');
      if (!file || /[\\/:*?"<>|]/.test(file)) {
        toast(file ? 'В имени нельзя использовать \\ / : * ? " < > |' : 'Впиши имя файла.', 'bad');
        name.focus();
        return false;
      }
      if (place === 'cloud') {
        toast('Выбери «Это устройство» или «Скачать».', 'bad');
        return false;
      }
      done({ file: `${file}.${format}`, format, folder: folder.value, place });
      return true;
    };
    const close = dialog({ title, body: h('div.stack.dio-dialog',
      h('label.stack', 'Имя файла', name), h('div.stack', h('b', 'Формат'), pick('Формат', formats.map((f) => [f, `.${f}`]), () => format, (v) => { format = v; })),
      h('div.stack', h('b', 'Куда'), pick('Куда', places, () => place, (v) => {
        place = v;
        explain();
      })), row, note, extra), actions: [{ label: 'Отмена' }, { label: action, kind: 'primary', onclick: finish }] });
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && finish()) close();
    });
    name.focus();
  }
  saveAs() {
    this.where({ title: 'Сохранить как', formats: ['drawio', 'png'], action: 'Сохранить', places: [['device', 'Это устройство'], ['download', 'Скачать'], ['cloud', 'Google Диск']], done: (r) => this.put(r) });
  }
  exportAs() {
    let size = 2;
    const box = h('div.seg', { role: 'group', 'aria-label': 'Размер' });
    const paint = () => fill(box, [1, 2, 3].map((n) => h('button', { type: 'button', 'aria-pressed': String(size === n), onclick: () => {
      size = n;
      paint();
    } }, `${n}×`)));
    paint();
    this.where({ title: 'Экспорт', formats: ['png', 'svg'], action: 'Экспорт', places: [['device', 'Это устройство'], ['download', 'Скачать']], extra: h('div.stack', h('b', 'Размер'), box), done: (r) => this.put(r, size) });
  }
  put({ file, format, folder, place }, size = 2) {
    if (place === 'download') {
      const svg = pictureSvg(this.graph);
      if (format === 'drawio') saveFile(file, diagramXml(this.graph, this.doc.name), 'application/xml');
      else if (format === 'svg') saveFile(file, svg, 'image/svg+xml');
      else toPng(svg, size).then((blob) => saveFile(file, blob, 'image/png'), () => toast('Браузер не смог сделать картинку. Попробуй формат .svg.', 'bad'));
      return;
    }
    const path = join(folder, file);
    if (format === 'drawio') this.world.saveDiagram(path);
    else this.world.exportDiagram(path);
    toast(`Сохранено: ${this.world.show(path)}`, 'ok');
    this.world.touch();
  }

  // ---------- Проверка и запуск ----------

  problems(issues) {
    this.bad = new Set(issues.map((i) => i.node).filter(Boolean));
    this.selected = null;
    this.draw();
    fill(this.report, issues.map((i) => h('div.test.bad', icon('close', 18), h('p', i.text))));
  }
  check() {
    clearInterval(this.timer);
    const r = checkFlow(this.graph, this.task);
    if (r.issues.length) {
      this.problems(r.issues);
      return;
    }
    this.bad = null;
    this.drawCanvas();
    fill(this.report, r.ok ? h('p.verdict.ok', icon('check', 22), 'Схема работает правильно') : null, r.results.map((t) => h('div.test', { class: t.ok ? 'ok' : 'bad' }, icon(t.ok ? 'check' : 'close', 18), h('div', h('p', h('b', t.input.length ? `Ввод: ${t.input.join(', ')}` : 'Запуск')), h('p', t.ok ? 'верно' : t.error?.message || t.say || `Ожидалось: ${t.expected}, получилось: ${t.actual || 'ничего'}`)))));
  }
  play() {
    clearInterval(this.timer);
    const issues = inspectFlow(this.graph);
    if (issues.length) this.problems(issues);
    else this.runWith([]);
  }
  runWith(inputs) {
    const r = runFlow(this.graph, inputs);
    if (r.needInput) {
      const field = h('input.field.small', { type: 'text', 'aria-label': 'Ввод', autocomplete: 'off' });
      fill(this.report, h('form.row.start', { onsubmit: (e) => {
        e.preventDefault();
        this.runWith([...inputs, field.value]);
      } }, h('span', inputs.length ? `Введено: ${inputs.join(', ')}. Дальше:` : 'Схема ждёт ввод:'), field, button('Ввести', { kind: 'small primary', type: 'submit' })));
      field.focus({ preventScroll: true });
      return;
    }
    if (!r.trace.length) {
      this.problems([{ text: r.error.message }]);
      return;
    }
    let i = 0;
    this.selected = null;
    this.bad = null;
    this.drawFormat();
    const show = () => {
      const s = r.trace[i];
      this.drawCanvas(s.node, / → да\.$/.test(s.note) ? 'yes' : / → нет\.$/.test(s.note) ? 'no' : null);
      const vars = Object.entries(s.vars);
      fill(this.report, h('div.fe-run', h('p', s.note), vars.length ? h('p.mono', vars.map(([k, v]) => `${k} = ${v}`).join('   ')) : null, h('p', 'Вывод: ', h('code', r.output.slice(0, s.out ?? 0).join(' ') || 'пока пусто')), i === r.trace.length - 1 && r.error ? h('p.bad-text', r.error.message) : null));
      if (++i >= r.trace.length) clearInterval(this.timer);
    };
    show();
    this.timer = setInterval(show, 850);
  }
}

const snap = (n) => Math.round(n / GRID) * GRID;

/** Домашняя папка и всё внутри неё, кроме служебной .git. */
function folders(fs, dir = HOME, depth = 0) {
  return [dir, ...(depth > 3 ? [] : fs.list(dir).filter((f) => f.type === 'dir').flatMap((f) => folders(fs, join(dir, f.name), depth + 1)))];
}

function toPng(svg, size) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = h('canvas', { width: img.width * size, height: img.height * size });
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png'))), 'image/png');
    };
    img.onerror = reject;
    img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  });
}
