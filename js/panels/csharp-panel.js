// Панель C#: код и консоль, пошаговое выполнение, блок-схема, автопроверка.
import { button, fill, h, toast } from '../core/dom.js';
import { sideways } from '../core/sideways.js';
import { icon } from '../core/icons.js';
import { store } from '../core/store.js';
import { checkCode } from '../core/code-check.js';
import { run } from '../sim/csharp/index.js';
import { CodeEditor } from './editor.js';
import { FlowView } from './flow-view.js';
import { Visualizer } from './visualizer.js';

const text = (v) => (Array.isArray(v) ? v.join('\n') : v ?? '');

export class CSharpPanel {
  /** practice: { starter, tests, rules, input }, key: под каким именем хранить код студента. */
  constructor({ practice = {}, key = null, onSolved } = {}) {
    this.practice = practice;
    this.key = key;
    this.onSolved = onSolved;
    this.starter = text(practice.starter);
    this.inputs = [];
    this.editor = new CodeEditor({
      value: (key && store.code(key)) ?? this.starter,
      onChange: (v) => {
        if (key) store.saveCode(key, v);
        this.fresh = false;
      },
      onRun: () => this.start(),
    });
    this.console = h('div.console', { role: 'log', 'aria-live': 'polite' }, h('p.muted', 'Здесь появится то, что напечатает программа.'));
    this.report = h('div.report', { role: 'status' });
    this.codeTab = h('div.code-tab',
      sideways(this.editor.el, { still: true }),
      h('div.code-actions',
        button('Запустить', { icon: 'play', kind: 'primary', title: 'Ctrl+Enter', onclick: () => this.start() }),
        practice.tests ? button('Проверить решение', { icon: 'check', onclick: () => this.check() }) : null,
        button('', { icon: 'reset', kind: 'quiet', title: 'Вернуть исходный код', onclick: () => this.resetCode() })),
      this.report, this.console);
    const tabs = [['code', 'Код', 'code'], ['steps', 'По шагам', 'steps'], ['flow', 'Блок-схема', 'flow']];
    this.tabs = h('div.tabs', { role: 'tablist' }, tabs.map(([id, label, name]) => h('button', { type: 'button', role: 'tab', dataset: { tab: id }, onclick: () => this.show(id) }, icon(name, 18), h('span', label))));
    this.body = h('div.panel-body');
    this.el = h('div.panel', sideways(this.tabs), this.body);
    this.show('code');
  }
  destroy() {
    this.viz?.destroy();
  }

  show(id) {
    this.viz?.destroy();
    this.viz = null;
    for (const t of this.tabs.children) t.setAttribute('aria-selected', String(t.dataset.tab === id));
    if (id === 'code') fill(this.body, this.codeTab);
    else if (id === 'steps') {
      this.viz = new Visualizer({ code: this.editor.value, inputs: this.practice.input ?? this.practice.tests?.[0]?.input ?? [] });
      fill(this.body, this.viz.el);
    } else {
      this.flow ??= new FlowView();
      this.flow.setCode(this.editor.value);
      fill(this.body, h('div.flow-tab', this.flow.el));
    }
  }

  resetCode() {
    const mine = this.editor.value;
    this.editor.value = this.starter;
    if (this.key) store.dropCode(this.key);
    fill(this.report);
    toast('Исходный код возвращён');
    this.previous = mine;
  }

  // ---------- Запуск с вводом в консоли ----------

  start() {
    this.inputs = [];
    // После каждого ввода программа проигрывается сначала, и Random должен выдать те же числа.
    this.seed = Math.floor(Math.random() * 1e9);
    this.step();
  }
  step() {
    const r = run(this.editor.value, { inputs: this.inputs, seed: this.seed });
    this.editor.clearMarks();
    const out = [];
    for (const p of r.pieces) {
      if (p.k === 'clear') out.length = 0;
      else out.push(h('span', { class: p.k === 'in' ? 'typed' : '' }, p.text));
    }
    fill(this.console, out);
    for (const w of r.warnings) this.console.append(h('p.warn', `Предупреждение, строка ${w.line}: ${w.message}`));
    if (r.needInput) {
      const field = h('input.console-input', { type: 'text', 'aria-label': 'Ввод для программы', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'введи и нажми Enter' });
      this.console.append(h('form.console-line', { onsubmit: (e) => {
        e.preventDefault();
        this.inputs.push(field.value);
        this.step();
      } }, field, button('Enter', { kind: 'small', type: 'submit' })));
      field.focus({ preventScroll: this.inputs.length > 0 });
    } else if (r.error) {
      this.showError(r.error);
    } else {
      if (!r.pieces.length) this.console.append(h('p.muted', 'Программа отработала, но ничего не напечатала.'));
      this.console.append(h('p.done-line', 'Программа завершена.'));
      // Если решение уже верное, засчитываем сразу, без отдельной кнопки.
      if (this.practice.tests && checkCode(this.editor.value, this.practice).ok) this.passed();
    }
    this.console.scrollTop = this.console.scrollHeight;
  }

  showError(e, box = this.console) {
    this.editor.mark(e.line, 'error');
    box.append(h('div.cs-error', h('b', e.kind === 'runtime' ? 'Программа упала во время работы' : 'Программа не собралась'), h('p', `Строка ${e.line}: ${e.message}`), e.hint ? h('p.hint', e.hint) : null, e.code ? h('small', `В Visual Studio эта ошибка: ${e.code}`) : null));
  }

  passed(results = this.practice.tests.length) {
    fill(this.report, h('p.verdict.ok', icon('check', 22), `Всё верно: проверок пройдено ${results}`));
    this.onSolved?.();
  }

  check() {
    const r = checkCode(this.editor.value, this.practice);
    this.editor.clearMarks();
    fill(this.report);
    if (r.error) {
      this.showError(r.error, this.report);
      return;
    }
    this.report.append(h('div.tests',
      r.rules.map((t) => h('div.test.bad', icon('close', 18), h('p', t))),
      r.results.map((t, i) => h('div.test', { class: t.ok ? 'ok' : 'bad' }, icon(t.ok ? 'check' : 'close', 18),
        h('div', h('p', h('b', t.title || (t.input.length ? `Ввод: ${t.input.join(', ')}` : `Проверка ${i + 1}`)), t.ok ? ' верно' : ''),
          t.ok ? null : [t.error ? h('p', `Строка ${t.error.line}: ${t.error.message}`) : h('p', 'Ожидалось: ', h('code', t.expected), ', получилось: ', h('code', t.actual.trim() || 'ничего')), t.say ? h('p.hint', t.say) : null])))));
    if (r.ok) this.passed(r.results.length);
    else this.report.querySelector('.bad')?.scrollIntoView({ block: 'nearest' });
  }
  setCode(code) {
    this.editor.value = code;
    if (this.key) store.saveCode(this.key, code);
  }
}
