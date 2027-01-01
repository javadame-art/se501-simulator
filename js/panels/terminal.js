// Окно терминала: вывод, строка ввода, история стрелками, дополнение по Tab.
import { dialog, fill, h } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { paintTerminal } from '../core/highlight.js';
import { store } from '../core/store.js';
import { GIT_HELP } from '../sim/git-cli.js';
import { HELP } from '../sim/shell.js';

const codes = (text) => h('dt', text.replace(/[()]/g, '').split(/,\s*|\s{2,}/).map((c) => h('code', c)));
/** Список команд отдельным окном: в терминал ничего не печатается, закрыл и работаешь дальше. */
function showCommands() {
  const group = (title, rows) => h('section.stack', h('h3', title), h('dl.commands', rows));
  dialog({
    title: 'Список команд',
    kind: 'sheet plain',
    body: [
      HELP.map(([title, lines]) => group(title, lines.map((line) => {
        const [, command, note] = t(line).match(/^ {2}(.+?) {2,}(?=[^\s(])(.+)$/);
        return h('div', codes(command), h('dd', note.split(/(ls -a|cd \.\.)/).map((x, i) => (i % 2 ? h('code', x) : x))));
      }))),
      group('Git', GIT_HELP.map((line) => {
        const [, note, list] = t(line).match(/^(.+?): +(.+)$/);
        return h('div.wide', codes(list), h('dd', note));
      })),
    ],
  });
}

export class TerminalView {
  constructor(world, { onOpen, onExplore, exam = false } = {}) {
    this.exam = exam; // на тесте нет русских пояснений и списка команд
    this.world = world;
    this.onOpen = onOpen;
    this.onExplore = onExplore;
    world.shell.kind = store.settings.shell;
    this.at = null;
    this.log = h('div.term-log', { role: 'log', 'aria-live': 'polite' });
    this.prompt = h('span.term-prompt');
    this.input = h('input.term-input', { type: 'text', 'aria-label': 'Команда терминала', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'send', onkeydown: (e) => this.key(e) });
    this.screen = h('div.term-screen', { onclick: () => !getSelection()?.toString() && this.input.focus({ preventScroll: true }) }, this.log, h('label.term-line', this.prompt, this.input));
    this.kinds = h('div.seg', { role: 'group', 'aria-label': 'Вид терминала' }, [['bash', 'Git Bash'], ['powershell', 'PowerShell']].map(([id, label]) => h('button', { type: 'button', dataset: { kind: id }, onclick: () => this.setKind(id) }, label)));
    const press = (key) => () => {
      this.key({ key, preventDefault() {} });
      this.input.focus();
    };
    this.el = h('div.terminal',
      h('div.win-bar', this.kinds, exam ? null : h('button.link', { type: 'button', onclick: showCommands }, 'Список команд')),
      this.screen,
      h('div.term-keys', { 'aria-label': 'Клавиши для телефона' }, [['Tab', 'Tab'], ['ArrowUp', '↑'], ['ArrowDown', '↓']].map(([k, l]) => h('button', { type: 'button', onclick: press(k) }, l)),
        ['-', '"', '.', '/', '>'].map((ch) => h('button', { type: 'button', onclick: () => {
          this.input.setRangeText(ch, this.input.selectionStart, this.input.selectionEnd, 'end');
          this.input.focus();
        } }, ch))));
    world.screen ??= [];
    this.off = world.onChange(() => this.refresh());
    this.redraw();
  }
  destroy() {
    this.off();
  }

  setKind(kind) {
    store.set('shell', kind);
    this.world.shell.kind = kind;
    this.refresh();
    this.input.focus();
  }

  redraw() {
    this.log.replaceChildren();
    if (!this.world.screen.length) this.print({ cls: 'dim', text: this.exam ? 'Введи команду и нажми Enter.' : 'Введи команду и нажми Enter. Не знаешь, с чего начать? Набери help.' }, false);
    else for (const line of this.world.screen) this.print(line, false);
    this.refresh();
  }
  refresh() {
    const { shell } = this.world;
    for (const b of this.kinds.children) b.setAttribute('aria-pressed', String(b.dataset.kind === shell.kind));
    if (shell.pending) {
      fill(this.prompt);
      return;
    }
    fill(this.prompt, this.promptParts());
  }
  promptParts() {
    const p = this.world.shell.prompt();
    if (this.world.shell.ps) return [`PS ${p.path}> `];
    return [h('b', 'student'), ' ', h('i', p.path), p.branch ? h('em', ` (${p.branch})`) : null, ' $ '];
  }

  print(item, remember = true) {
    if (remember) {
      this.world.screen.push(item);
      if (this.world.screen.length > 400) this.world.screen.splice(0, 100);
    }
    if (item.prompt) this.log.append(h('div.term-cmd', { html: `${item.prompt}<span>${paintTerminal(item.text)}</span>` }));
    else {
      if ((this.exam || !store.settings.explain) && item.text.startsWith('\u0001h')) return;
      this.log.append(h('div', { class: item.cls ?? '', html: paintTerminal(t(item.text)) || '&nbsp;' }));
    }
  }

  execute(line) {
    const wasInput = Boolean(this.world.shell.pending);
    this.print({ prompt: wasInput ? ' ' : h('div', this.promptParts()).innerHTML, text: line });
    const r = this.world.shell.run(line);
    if (r.clear) {
      this.world.screen.length = 0;
      this.log.replaceChildren();
    }
    for (const text of r.lines.flatMap((l) => l.split('\n'))) this.print({ text, cls: line.trim() === 'help' ? 'hang' : '' });
    this.at = null;
    this.refresh();
    this.screen.scrollTop = this.screen.scrollHeight;
    if (r.open) this.onOpen?.(r.open);
    if (r.explore) this.onExplore?.(r.explore);
    return r;
  }

  key(e) {
    const { input } = this;
    if (e.key === 'Enter') {
      e.preventDefault();
      const line = input.value;
      input.value = '';
      this.execute(line);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const { history } = this.world;
      const next = (this.at ?? history.length) + (e.key === 'ArrowUp' ? -1 : 1);
      if (next < 0) return;
      this.at = Math.min(next, history.length);
      input.value = history[this.at] ?? '';
      input.setSelectionRange(input.value.length, input.value.length);
    } else if (e.key === 'Tab' && !e.shiftKey) {
      if (!input.value.trim()) return;
      e.preventDefault();
      const r = this.world.shell.complete(input.value);
      input.value = r.line;
      if (r.options.length) {
        this.print({ cls: 'dim', text: r.options.join('   ') });
        this.screen.scrollTop = this.screen.scrollHeight;
      }
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault();
      this.world.screen.length = 0;
      this.log.replaceChildren();
    } else if (e.key === 'c' && e.ctrlKey && !getSelection()?.toString()) {
      this.print({ prompt: h('div', this.promptParts()).innerHTML, text: `${input.value}^C` });
      input.value = '';
      this.world.shell.interrupt();
      this.refresh();
    }
  }
  focus() {
    if (matchMedia('(pointer: fine)').matches) this.input.focus({ preventScroll: true });
  }
}
