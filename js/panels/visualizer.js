// Пошаговое выполнение: строка кода, блок схемы, переменные и таблица цикла меняются вместе.
import { button, fill, h } from '../core/dom.js';
import { sideways } from '../core/sideways.js';
import { inline } from '../core/markdown.js';
import { run } from '../sim/csharp/index.js';
import { CodeEditor } from './editor.js';
import { FlowView } from './flow-view.js';

const SPEEDS = [[1600, 'медленно'], [900, 'обычно'], [350, 'быстро']];

export class Visualizer {
  constructor({ code, inputs = [], flow = true }) {
    this.code = code;
    this.inputs = [...inputs];
    this.at = 0;
    this.delay = 900;
    this.source = new CodeEditor({ value: code, readOnly: true, label: 'Код, который выполняется' });
    this.flow = flow ? new FlowView({ code }) : null;
    this.note = h('div.viz-note', { role: 'status', 'aria-live': 'polite' });
    this.seed = Math.floor(Math.random() * 1e9);
    this.varsTitle = h('h4', 'Переменные');
    this.vars = h('div.viz-vars');
    this.loops = h('div.viz-loops');
    this.output = h('pre.viz-out');
    this.slider = h('input', { type: 'range', min: 0, value: 0, 'aria-label': 'Номер шага', oninput: (e) => {
      this.stop();
      this.show(Number(e.target.value));
    } });
    this.count = h('span.viz-count');
    this.playBtn = button('Запустить', { icon: 'play', kind: 'small primary', onclick: () => (this.timer ? this.stop() : this.play()) });
    this.prevBtn = button('', { icon: 'back', kind: 'small', title: 'Шаг назад', onclick: () => {
      this.stop();
      this.show(this.at - 1);
    } });
    this.nextBtn = button('Шаг', { icon: 'next', kind: 'small', title: 'Следующий шаг', onclick: () => {
      this.stop();
      this.show(this.at + 1);
    } });
    this.ask = h('div.viz-ask');
    this.el = h('div.viz', { class: this.flow ? '' : 'no-flow' },
      h('div.viz-controls', this.playBtn, this.prevBtn, this.nextBtn, button('', { icon: 'reset', kind: 'small', title: 'Сначала', onclick: () => {
        this.stop();
        this.inputs = [...inputs];
        this.execute();
        this.show(0);
      } }), this.slider, this.count,
      h('select.field.small', { 'aria-label': 'Скорость', onchange: (e) => {
        this.delay = Number(e.target.value);
      } }, SPEEDS.map(([ms, label]) => h('option', { value: ms, selected: ms === 900 }, label)))),
      this.ask, this.note,
      h('div.viz-main', h('div.viz-left', sideways(this.source.el), h('section', this.varsTitle, this.vars), this.loops, h('section', h('h4', 'Экран программы'), this.output)), this.flow?.el));
    this.execute();
    this.show(0);
  }
  destroy() {
    this.stop();
  }

  execute() {
    this.result = run(this.code, { inputs: this.inputs, trace: true, seed: this.seed });
    const { error, needInput, steps } = this.result;
    this.slider.max = Math.max(0, steps.length - 1);
    if (!steps.length && error) {
      this.fatal = error;
      return;
    }
    this.fatal = null;
    this.waits = needInput;
  }

  play() {
    if (this.at >= this.result.steps.length - 1 && !this.waits) this.show(0);
    this.timer = setInterval(() => {
      if (this.at >= this.result.steps.length - 1) this.stop();
      else this.show(this.at + 1);
    }, this.delay);
    const speed = this.delay;
    this.tick = () => {
      if (this.delay !== speed && this.timer) {
        this.stop();
        this.play();
      }
    };
    fill(this.playBtn, h('span', 'Пауза'));
  }
  stop() {
    clearInterval(this.timer);
    this.timer = null;
    if (this.playBtn) fill(this.playBtn, h('span', 'Запустить'));
  }

  show(n) {
    this.tick?.();
    const { steps, pieces, error, pending } = this.result;
    if (this.fatal) {
      this.note.className = 'viz-note bad';
      fill(this.note, `Строка ${this.fatal.line}: ${this.fatal.message}`, this.fatal.hint ? h('small', this.fatal.hint) : null);
      this.source.mark(this.fatal.line, 'error');
      for (const b of [this.playBtn, this.prevBtn, this.nextBtn]) b.disabled = true;
      return;
    }
    this.at = Math.min(Math.max(0, n), steps.length - 1);
    const s = steps[this.at];
    const last = this.at === steps.length - 1;
    this.slider.value = this.at;
    fill(this.count, `${this.at + 1} из ${steps.length}`);
    this.prevBtn.disabled = this.at === 0;
    this.nextBtn.disabled = last;
    this.source.mark(s.line, 'current', s.range);
    this.flow?.highlight(s.node, s.cond?.value);
    this.note.className = `viz-note ${s.cond ? (s.cond.value ? 'yes' : 'no') : ''}`;
    fill(this.note, h('span', { html: inline(s.note) }));
    fill(this.ask);
    if (last && error) {
      this.note.className = 'viz-note bad';
      fill(this.note, `Строка ${error.line}: ${error.message}`, error.hint ? h('small', error.hint) : null);
      this.source.mark(error.line, 'error');
    } else if (last && this.waits) this.askInput(pending);
    fill(this.varsTitle, s.method ? `Переменные метода ${s.method}` : 'Переменные');
    this.drawVars(s.vars);
    this.drawLoop();
    let text = '';
    for (const p of pieces.slice(0, s.out)) text = p.k === 'clear' ? '' : text + p.text;
    this.output.textContent = text || ' ';
  }

  askInput(pending) {
    this.stop();
    if (pending) {
      this.source.mark(pending.line, 'current', pending.range);
      this.flow?.highlight(pending.node);
    }
    fill(this.note, 'Программа остановилась на Console.ReadLine() и ждёт ввод.');
    const field = h('input.field.small', { type: 'text', 'aria-label': 'Ввод для программы', autocomplete: 'off', placeholder: 'например, 5' });
    fill(this.ask, h('form.row', { onsubmit: (e) => {
      e.preventDefault();
      this.inputs.push(field.value);
      const { at } = this;
      this.execute();
      this.show(at + 1);
    } }, field, button('Ввести', { kind: 'small primary', type: 'submit' })));
    if (matchMedia('(pointer: fine)').matches) field.focus({ preventScroll: true });
  }

  drawVars(vars) {
    fill(this.vars, vars.length ? h('table.vars', h('thead', h('tr', ['Имя', 'Тип', 'Значение'].map((t) => h('th', t)))),
      h('tbody', vars.map((v) => h('tr', { class: v.changed ? 'changed' : '' }, h('td', v.name), h('td.type', v.type.replace(/,(?!\])/g, ', ')), h('td.value', this.value(v)))))) : h('p.muted', 'Пока ни одной.'));
  }
  // Массив показываем клетками с номерами, остальное текстом.
  value(v) {
    if (!v.items) return v.text;
    if (!v.items.length) return 'пусто';
    // Стек рисуем стопкой: последний положенный сверху.
    const pile = /^Stack</.test(v.type);
    const from = pile ? Math.max(0, v.items.length - 30) : 0;
    return h('ol.cells', { class: pile ? 'pile' : '', 'aria-label': v.text }, v.items.slice(from, from + 30).map((x, k) => {
      const i = from + k;
      return h('li', { class: v.changedItems?.includes(i) ? 'fresh' : '' }, h('span', x), h('small', v.labels ? v.labels[i] || '\u00a0' : i));
    }), v.items.length > 30 ? h('li.more', '…') : null);
  }

  // История проверок цикла: счётчик, условие и накопленные значения на каждом повторе.
  drawLoop() {
    const { steps } = this.result;
    const upto = steps.slice(0, this.at + 1);
    const lastCheck = upto.findLast((s) => s.loop !== undefined);
    if (!lastCheck) {
      fill(this.loops);
      this.loops.hidden = true;
      return;
    }
    this.loops.hidden = false;
    // Только текущий запуск этого цикла: вложенный цикл каждый раз начинается заново.
    let rows = upto.filter((s) => s.loop === lastCheck.loop);
    const from = rows.findLastIndex((s) => s.iter === 1);
    rows = rows.slice(from);
    const names = lastCheck.vars.filter((v) => rows.some((r) => r.vars.find((x) => x.slot === v.slot)?.text !== rows[0].vars.find((x) => x.slot === v.slot)?.text) || lastCheck.cond.text.includes(v.name)).map((v) => v.name).slice(0, 5);
    const shown = rows.slice(-12);
    fill(this.loops, h('h4', `Цикл: проверка условия ${lastCheck.cond.text}`),
      h('div.scroll-x', h('table.loop', h('thead', h('tr', h('th', '№'), names.map((n) => h('th', n)), h('th', 'условие'), h('th', 'итог'))),
        h('tbody', shown.map((r) => h('tr', { class: r === lastCheck ? 'changed' : '' }, h('td', r.iter), names.map((n) => h('td.value', r.vars.find((v) => v.name === n)?.text ?? '')), h('td', r.cond.shown), h('td', h('b', { class: r.cond.value ? 'yes' : 'no' }, String(r.cond.value)))))))));
  }
}
