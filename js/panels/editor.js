// Редактор кода: поле ввода поверх подсвеченного текста, номера строк, отступы, отметка ошибки.
import { fill, h } from '../core/dom.js';
import { highlight as csharp } from '../core/highlight.js';

export class CodeEditor {
  constructor({ value = '', label = 'Код программы', highlight = csharp, readOnly = false, onChange, onRun } = {}) {
    this.highlight = highlight;
    this.onChange = onChange;
    this.gutter = h('div.ed-gutter', { 'aria-hidden': 'true' });
    this.pre = h('pre.ed-code', { 'aria-hidden': 'true' });
    this.marks = h('div.ed-marks', { 'aria-hidden': 'true' });
    this.input = h('textarea.ed-input', {
      spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', wrap: 'off', readOnly, 'aria-label': label,
      oninput: () => this.changed(),
      onkeydown: (e) => this.key(e, onRun),
    });
    this.el = h('div.editor', { class: readOnly ? 'readonly' : '' }, this.gutter, h('div.ed-body', this.marks, this.pre, this.input));
    this.value = value;
  }

  get value() {
    return this.input.value;
  }
  set value(text) {
    this.input.value = text;
    this.render();
  }

  changed() {
    this.clearMarks();
    this.render();
    this.onChange?.(this.value);
  }
  render() {
    const text = this.value;
    this.pre.innerHTML = `${this.highlight(text)}\n`;
    const n = text.split('\n').length;
    if (this.lines !== n) {
      this.lines = n;
      fill(this.gutter, Array.from({ length: n }, (_, i) => h('span', i + 1)));
    }
  }

  /** Отмечает строку: kind = 'error' | 'current' | 'warn'. range: позиции в тексте. */
  mark(line, kind, range) {
    this.clearMarks();
    if (!line) return;
    this.marks.append(h('i', { class: kind, style: `top:calc(var(--lh) * ${line - 1} + var(--ed-pad))` }));
    if (range) {
      const before = this.value.slice(0, range[0]);
      const row = before.split('\n').length - 1;
      const text = this.value.slice(...range).split('\n')[0];
      const col = before.length - (before.lastIndexOf('\n') + 1);
      this.marks.append(h('b', { class: kind, style: `top:calc(var(--lh) * ${row} + var(--ed-pad)); left:calc(${col}ch + var(--ed-pad)); width:${text.length}ch` }));
    }
    this.gutter.children[line - 1]?.classList.add(kind);
    const top = (line - 1) * 26;
    if (top < this.el.scrollTop || top > this.el.scrollTop + this.el.clientHeight - 60) this.el.scrollTo({ top: Math.max(0, top - this.el.clientHeight / 2), behavior: 'smooth' });
  }
  clearMarks() {
    this.marks.replaceChildren();
    for (const s of this.gutter.children) s.className = '';
  }

  insert(text, from = this.input.selectionStart, to = this.input.selectionEnd) {
    this.input.setSelectionRange(from, to);
    // execCommand сохраняет отмену по Ctrl+Z; если его нет, вставляем напрямую.
    if (!document.execCommand?.('insertText', false, text)) {
      this.input.setRangeText(text, from, to, 'end');
      this.changed();
    }
  }

  key(e, onRun) {
    const el = this.input;
    if (el.readOnly) return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      onRun?.();
      return;
    }
    if (e.key === 'Escape') {
      this.leave = true; // после Esc клавиша Tab снова переводит фокус дальше
      return;
    }
    if (e.key === 'Tab' && !this.leave) {
      e.preventDefault();
      const { selectionStart: a, selectionEnd: b, value } = el;
      const start = value.lastIndexOf('\n', a - 1) + 1;
      if (a !== b && value.slice(a, b).includes('\n')) {
        const block = value.slice(start, b);
        const next = e.shiftKey ? block.replace(/^ {1,4}/gm, '') : block.replace(/^/gm, '    ');
        this.insert(next, start, b);
        el.setSelectionRange(start, start + next.length);
      } else if (e.shiftKey) {
        const spaces = /^ {1,4}/.exec(value.slice(start))?.[0].length ?? 0;
        if (spaces) {
          this.insert('', start, start + spaces);
          el.setSelectionRange(Math.max(start, a - spaces), Math.max(start, a - spaces));
        }
      } else this.insert('    ');
      return;
    }
    this.leave = false;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      const { selectionStart: a, value } = el;
      const line = value.slice(value.lastIndexOf('\n', a - 1) + 1, a);
      const indent = /^\s*/.exec(line)[0];
      const opens = /\{\s*$/.test(line);
      const closes = value[el.selectionEnd] === '}';
      this.insert(`\n${indent}${opens ? '    ' : ''}${opens && closes ? `\n${indent}` : ''}`);
      if (opens && closes) el.setSelectionRange(a + indent.length + 5, a + indent.length + 5);
      return;
    }
    if (e.key === '}') {
      const { selectionStart: a, value } = el;
      const start = value.lastIndexOf('\n', a - 1) + 1;
      const line = value.slice(start, a);
      if (/^\s{4,}$/.test(line)) {
        e.preventDefault();
        this.insert('}', a - 4, a);
      }
    }
  }
}

/** Подсветка обычного текста: выделяет маркеры конфликта слияния. */
export function highlightConflict(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let side = '';
  return text.split('\n').map((l) => {
    if (l.startsWith('<<<<<<<')) {
      side = 'ours';
      return `<span class="c-mark">${esc(l)}</span>`;
    }
    if (l.startsWith('=======') && side) {
      side = 'theirs';
      return `<span class="c-mark">${esc(l)}</span>`;
    }
    if (l.startsWith('>>>>>>>')) {
      side = '';
      return `<span class="c-mark">${esc(l)}</span>`;
    }
    return side ? `<span class="c-${side}">${esc(l) || ' '}</span>` : esc(l);
  }).join('\n');
}
export const hasConflict = (text) => /^<{7}/m.test(text) || /^>{7}/m.test(text) || /^={7}$/m.test(text);
