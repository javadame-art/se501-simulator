// Проводник: папки и файлы, меню правой кнопки, блокнот. Работает с тем же диском, что и терминал.
import { add, button, dialog, fill, h, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { HOME, base, join, parent, split } from '../sim/fs.js';
import { fileState } from '../sim/git.js';
import { CodeEditor, hasConflict, highlightConflict } from './editor.js';
import { highlight } from '../core/highlight.js';

const STATE_TITLES = { untracked: 'новый, Git не следит', modified: 'изменён', staged: 'в индексе', committed: 'сохранён в коммите', ignored: 'в .gitignore', conflict: 'конфликт' };

export class ExplorerView {
  constructor(world, { onTerminal, onDiagram } = {}) {
    this.world = world;
    this.onDiagram = onDiagram;
    this.onTerminal = onTerminal;
    this.path = world.cwd;
    this.hidden = false;
    this.el = h('div.explorer');
    this.off = world.onChange(() => this.render());
    this.closeMenu = () => {
      this.menu?.remove();
      this.menu = null;
    };
    document.addEventListener('pointerdown', this.outside = (e) => {
      if (this.menu && !this.menu.contains(e.target)) this.closeMenu();
    });
    this.render();
  }
  destroy() {
    this.off();
    document.removeEventListener('pointerdown', this.outside);
    this.closeMenu();
  }

  go(path) {
    this.path = path;
    this.file = null;
    this.render();
  }
  open(path) {
    this.path = parent(path);
    this.file = path;
    this.editor = null;
    this.render();
  }

  attempt(fn) {
    try {
      fn();
      this.world.touch();
      return true;
    } catch (e) {
      const text = { EEXIST: 'Такое имя уже есть. Придумай другое.', EINVAL: e.hint || 'Такое имя не подходит.', ENOENT: 'Файл или папка не найдены.' }[e.code];
      if (!text) throw e;
      toast(text, 'bad');
      return false;
    }
  }

  render() {
    const { fs } = this.world;
    while (!fs.isDir(this.path)) this.path = parent(this.path);
    if (this.file && !fs.isFile(this.file)) this.file = null;
    if (this.file) return this.renderFile();
    const crumbs = split(this.path);
    const from = this.path.startsWith(HOME) ? 2 : 0;
    const parts = crumbs.slice(from).map((name, i) => ({ name, path: `/${crumbs.slice(0, from + i + 1).join('/')}` }));
    const items = fs.list(this.path, this.hidden);
    const git = this.world.repoAt(this.path);
    fill(this.el,
      h('div.win-bar',
        button('', { icon: 'up', kind: 'quiet small', title: 'На уровень выше', disabled: this.path === '/', onclick: () => this.go(parent(this.path)) }),
        h('nav.crumbs', { 'aria-label': 'Путь' }, h('button', { type: 'button', onclick: () => this.go(from ? HOME : '/') }, from ? 'Домашняя папка' : 'Диск'), parts.map((p) => [icon('next', 14), h('button', { type: 'button', onclick: () => this.go(p.path) }, p.name)])),
        button('Создать', { icon: 'plus', kind: 'small', onclick: (e) => this.showMenu(e.currentTarget, null) })),
      h('div.ex-list', { oncontextmenu: (e) => this.context(e, null), tabindex: '-1' },
        items.map((i) => this.row(i, git)),
        items.length ? null : h('div.empty', h('p', 'Папка пустая.'), h('p', 'Щёлкни здесь правой кнопкой мыши или нажми «Создать».'))),
      h('div.ex-foot', h('label.check', h('input', { type: 'checkbox', checked: this.hidden, onchange: (e) => {
        this.hidden = e.target.checked;
        this.render();
      } }), 'Показывать скрытые'), h('span', this.world.show(this.path))));
    return undefined;
  }

  row(item, git) {
    const path = join(this.path, item.name);
    const state = git && item.type === 'file' ? fileState(git.repo, git.work, path.slice(git.root.length + 1)) : null;
    let timer;
    const row = h('div.ex-row', { class: `${item.type} ${item.name.startsWith('.') ? 'hidden-item' : ''}` },
      h('button.ex-open', { type: 'button', onclick: () => this.openItem(item, path), oncontextmenu: (e) => this.context(e, item) },
        icon(item.type === 'dir' ? 'folder' : 'file', 26), h('span.ex-name', item.name),
        state && state !== 'none' ? h('span.state', { class: state, title: STATE_TITLES[state] }, STATE_TITLES[state]) : null),
      item.system ? null : button('', { icon: 'more', kind: 'quiet small', title: `Действия: ${item.name}`, onclick: (e) => this.showMenu(e.currentTarget, item) }));
    // Долгое нажатие на телефоне заменяет правую кнопку.
    row.addEventListener('touchstart', (e) => {
      timer = setTimeout(() => this.context(e.touches[0], item), 550);
    }, { passive: true });
    for (const ev of ['touchend', 'touchmove', 'touchcancel']) row.addEventListener(ev, () => clearTimeout(timer), { passive: true });
    return row;
  }

  openItem(item, path) {
    if (item.system) toast('Внутри .git лежит история репозитория. Руками там ничего не меняют.');
    else if (item.type === 'dir') this.go(path);
    else if (this.onDiagram && item.name.endsWith('.drawio')) this.onDiagram(path);
    else this.open(path);
  }

  context(e, item) {
    e.preventDefault?.();
    e.stopPropagation?.();
    if (item?.system) return;
    this.showMenu(null, item, e.clientX, e.clientY);
  }

  showMenu(anchor, item, x, y) {
    this.closeMenu();
    const path = item ? join(this.path, item.name) : this.path;
    const act = (label, name, fn) => h('button', { type: 'button', role: 'menuitem', onclick: () => {
      this.closeMenu();
      fn();
    } }, icon(name, 18), label);
    const list = item
      ? [act('Открыть', item.type === 'dir' ? 'folder' : 'file', () => this.openItem(item, path)),
        item.type === 'dir' ? act('Открыть в терминале', 'terminal', () => this.terminal(path)) : null,
        act('Переименовать', 'edit', () => this.ask(`Переименовать «${item.name}»`, item.name, 'Переименовать', (name) => this.attempt(() => this.world.fs.move(path, join(this.path, name))))),
        act('Удалить', 'trash', () => dialog({ title: `Удалить «${item.name}»?`, body: h('p', item.type === 'dir' ? 'Папка удалится вместе со всем содержимым.' : 'Файл удалится с учебного диска.'), actions: [{ label: 'Отмена' }, { label: 'Удалить', kind: 'danger', onclick: () => this.attempt(() => this.world.fs.remove(path)) }] }))]
      : [act('Создать папку', 'folder', () => this.ask('Новая папка', '', 'Создать папку', (name) => this.attempt(() => this.world.fs.mkdir(join(this.path, name))))),
        act('Создать текстовый файл', 'file', () => this.ask('Новый файл', '', 'Создать файл', (name) => {
          const full = /\./.test(name) ? name : `${name}.txt`;
          return this.attempt(() => {
            if (this.world.fs.get(join(this.path, full))) throw Object.assign(new Error(), { code: 'EEXIST' });
            this.world.fs.write(join(this.path, full), '');
          });
        }, 'Имя с расширением, например notes.txt')),
        act('Открыть в терминале', 'terminal', () => this.terminal(this.path))];
    this.menu = h('div.menu', { role: 'menu' }, list);
    document.body.append(this.menu);
    const r = anchor?.getBoundingClientRect();
    const box = this.menu.getBoundingClientRect();
    this.menu.style.left = `${Math.max(8, Math.min(x ?? r.right - box.width, innerWidth - box.width - 8))}px`;
    this.menu.style.top = `${Math.max(8, Math.min(y ?? r.bottom + 6, innerHeight - box.height - 8))}px`;
    this.menu.querySelector('button')?.focus();
    this.menu.addEventListener('keydown', (e) => {
      const all = [...this.menu.children];
      const i = all.indexOf(document.activeElement);
      if (e.key === 'Escape') this.closeMenu();
      if (e.key === 'ArrowDown') all[(i + 1) % all.length].focus();
      if (e.key === 'ArrowUp') all[(i - 1 + all.length) % all.length].focus();
    });
  }

  terminal(path) {
    this.world.cwd = path;
    this.world.touch();
    this.onTerminal?.();
  }

  ask(title, value, action, done, note = '') {
    const input = h('input.field', { type: 'text', value, 'aria-label': 'Имя', autocomplete: 'off', spellcheck: 'false' });
    const ok = () => {
      const name = input.value.trim();
      if (!name) {
        input.focus();
        return false;
      }
      return done(name);
    };
    const close = dialog({ title, body: [h('label.stack', 'Имя', input), note ? h('p.muted', note) : null], actions: [{ label: 'Отмена' }, { label: action, kind: 'primary', onclick: ok }] });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && ok() !== false) close();
    });
    input.focus();
    const dot = value.lastIndexOf('.');
    input.setSelectionRange(0, dot > 0 ? dot : value.length);
  }

  // ---------- Блокнот ----------

  renderFile() {
    const saved = this.world.fs.read(this.file);
    if (saved.startsWith('data:image/')) {
      this.editor = null;
      fill(this.el,
        h('div.win-bar', button('', { icon: 'back', kind: 'quiet small', title: 'Вернуться к папке', onclick: () => this.go(parent(this.file)) }), h('strong.ed-title', base(this.file))),
        h('div.picture', h('img', { src: saved, alt: `Картинка ${base(this.file)}` })));
      return;
    }
    if (this.editor && this.editorFile === this.file) {
      // Файл поменяли из терминала, а в блокноте нет своих правок: показываем новое.
      if (!this.dirty && this.editor.value !== saved) this.editor.value = saved;
      this.status();
      return;
    }
    this.editorFile = this.file;
    this.dirty = false;
    this.editor = new CodeEditor({
      value: saved, label: `Текст файла ${base(this.file)}`,
      highlight: (t) => (hasConflict(t) ? highlightConflict(t) : /\.cs$/.test(this.file) ? highlight(t) : highlightConflict(t)),
      onChange: () => {
        this.dirty = this.editor.value !== this.world.fs.read(this.file);
        this.status();
      },
      onRun: () => this.save(),
    });
    this.editor.input.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && /^[sы]$/i.test(e.key)) {
        e.preventDefault();
        this.save();
      }
    });
    this.saveBtn = button('Сохранить', { kind: 'primary small', onclick: () => this.save() });
    this.note = h('div.ed-note', { role: 'status' });
    fill(this.el,
      h('div.win-bar',
        button('', { icon: 'back', kind: 'quiet small', title: 'Вернуться к папке', onclick: () => {
          if (this.dirty) this.save();
          this.go(parent(this.file));
        } }),
        h('strong.ed-title', base(this.file)), this.saveBtn),
      this.note, this.editor.el);
    this.status();
    if (matchMedia('(pointer: fine)').matches) this.editor.input.focus({ preventScroll: true });
  }
  status() {
    this.saveBtn.disabled = !this.dirty;
    const conflict = hasConflict(this.editor.value);
    this.note.className = `ed-note ${conflict ? 'warn' : ''}`;
    fill(this.note, conflict
      ? 'В файле конфликт. Между <<<<<<< и ======= твой вариант, между ======= и >>>>>>> вариант другой ветки. Оставь нужный текст и удали три строки-маркера.'
      : this.dirty ? 'Есть несохранённые изменения.' : 'Сохранено на диске.');
  }
  save() {
    this.dirty = false;
    let text = this.editor.value;
    if (text && !text.endsWith('\n')) text += '\n';
    this.world.fs.write(this.file, text);
    this.editor.value = text;
    toast('Файл сохранён', 'ok');
    this.world.touch();
  }
}
export { add };
