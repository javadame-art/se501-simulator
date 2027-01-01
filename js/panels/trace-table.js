// Таблица трассировки: студент сам считает цикл по шагам, затем сверяется с визуализатором.
import { button, dialog, fill, h, plural } from '../core/dom.js';
import { sideways } from '../core/sideways.js';
import { icon } from '../core/icons.js';
import { traceRows } from '../core/questions.js';
import { CodeEditor } from './editor.js';
import { Visualizer } from './visualizer.js';

export class TraceTable {
  /** practice: { code, input, counter: 'i', sums: ['sum'] } */
  constructor({ practice, onSolved }) {
    this.code = [].concat(practice.code).join('\n');
    this.practice = practice;
    this.onSolved = onSolved;
    const sums = practice.sums ?? ['sum'];
    const { rows, cond } = traceRows(this.code, practice.input ?? [], practice.counter, sums, practice.loop ?? 0);
    this.rows = rows;
    const cell = (label) => h('input.cell', { type: 'text', inputmode: 'numeric', autocomplete: 'off', 'aria-label': label });
    this.cells = rows.map((r) => ({
      counter: cell(`Проверка ${r.n}, ${practice.counter}`),
      cond: h('select.cell', { 'aria-label': `Проверка ${r.n}, условие` }, ['', 'true', 'false'].map((v) => h('option', { value: v }, v || '?'))),
      sums: sums.map((s) => cell(`Проверка ${r.n}, ${s}`)),
    }));
    this.message = h('p.verdict', { role: 'status' });
    const source = new CodeEditor({ value: this.code, readOnly: true, label: 'Код цикла' });
    this.el = h('div.panel', h('div.panel-body.pad',
      practice.input?.length ? h('p.trace-in', 'Пользователь вводит: ', practice.input.map((v) => h('code', v)).flatMap((x, i) => (i ? [', ', x] : [x]))) : null,
      sideways(source.el),
      sideways(h('div.scroll-x', h('table.trace', h('thead', h('tr', h('th', '№'), h('th', practice.counter), h('th', cond), sums.map((s) => h('th', `${s} после тела`)))),
        h('tbody', this.cells.map((c, i) => h('tr', h('td', i + 1), h('td', c.counter), h('td', c.cond), c.sums.map((s) => h('td', s)))))))),
      h('p.muted', `В таблице ${plural(rows.length, 'проверка', 'проверки', 'проверок')} условия. Если условие false, тело не выполняется и значения остаются прежними.`),
      h('div.row.start', button('Проверить таблицу', { icon: 'check', kind: 'primary', onclick: () => this.check() }), button('Сверить с визуализатором', { icon: 'steps', onclick: () => this.compare() })),
      this.message));
  }
  destroy() {}

  check() {
    let wrong = 0;
    const mark = (el, right) => {
      el.classList.toggle('ok', right);
      el.classList.toggle('bad', !right);
      if (!right) wrong++;
    };
    const same = (a, b) => a.trim().replace(',', '.') === b;
    this.cells.forEach((c, i) => {
      const r = this.rows[i];
      mark(c.counter, same(c.counter.value, r.counter));
      mark(c.cond, c.cond.value === String(r.cond));
      c.sums.forEach((s, k) => mark(s, same(s.value, r.sums[k])));
    });
    this.message.className = `verdict ${wrong ? 'bad' : 'ok'}`;
    fill(this.message, icon(wrong ? 'close' : 'check', 22), wrong ? `Неверных клеток: ${wrong}. Они отмечены красным. Начни с самой верхней: дальше ошибка могла просто повториться.` : 'Таблица заполнена верно');
    if (!wrong) this.onSolved?.();
  }
  solve() {
    this.cells.forEach((c, i) => {
      const r = this.rows[i];
      c.counter.value = r.counter;
      c.cond.value = String(r.cond);
      c.sums.forEach((s, k) => {
        s.value = r.sums[k];
      });
    });
  }
  compare() {
    const viz = new Visualizer({ code: this.code, inputs: this.practice.input ?? [] });
    dialog({ title: 'Как это считает компьютер', body: viz.el, full: true, onclose: () => viz.destroy() });
  }
}
