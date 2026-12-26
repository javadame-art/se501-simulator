// Виртуальная файловая система. Один и тот же диск видят проводник и терминал.
// Папка: { t: 'd', c: { имя: узел }, git? }, файл: { t: 'f', text }.

export const HOME = '/home/student';

export const dir = (c = {}) => ({ t: 'd', c });
export const file = (text = '') => ({ t: 'f', text });

export class VfsError extends Error {
  constructor(code, path, hint = '') {
    super(code);
    this.code = code; // ENOENT, EEXIST, ENOTDIR, EISDIR, ENOTEMPTY, EINVAL
    this.path = path;
    this.hint = hint;
  }
}

export const split = (path) => path.split('/').filter(Boolean);
export const join = (...parts) => `/${parts.flatMap(split).join('/')}`;
export const parent = (path) => `/${split(path).slice(0, -1).join('/')}`;
export const base = (path) => split(path).at(-1) ?? '/';

/** Превращает введённый путь (~, .., C:\…) в полный. */
export function resolve(cwd, input) {
  let p = input.replace(/\\/g, '/');
  if (/^c:/i.test(p)) p = p.slice(2).replace(/^\/users\/student/i, HOME) || '/';
  p = p.replace(/^\/c\/users\/student/i, HOME);
  if (p === '~' || p.startsWith('~/')) p = HOME + p.slice(1);
  const parts = p.startsWith('/') ? [] : split(cwd);
  for (const part of split(p)) {
    if (part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return `/${parts.join('/')}`;
}

export class Vfs {
  constructor(root) {
    this.root = root ?? dir({ home: dir({ student: dir({ Desktop: dir(), Documents: dir() }) }) });
  }

  get(path) {
    let node = this.root;
    for (const part of split(path)) {
      if (node.t !== 'd') return null;
      node = Object.hasOwn(node.c, part) ? node.c[part] : null;
      if (!node) return null;
    }
    return node;
  }
  isDir(path) {
    return this.get(path)?.t === 'd';
  }
  isFile(path) {
    return this.get(path)?.t === 'f';
  }

  parentOf(path) {
    const p = this.get(parent(path));
    if (!p) throw new VfsError('ENOENT', parent(path));
    if (p.t !== 'd') throw new VfsError('ENOTDIR', parent(path));
    return p;
  }

  mkdir(path, deep = false) {
    if (this.get(path)) {
      if (deep && this.isDir(path)) return;
      throw new VfsError('EEXIST', path);
    }
    if (deep && !this.get(parent(path))) this.mkdir(parent(path), true);
    checkName(base(path));
    this.parentOf(path).c[base(path)] = dir();
  }

  write(path, text) {
    const node = this.get(path);
    if (node?.t === 'd') throw new VfsError('EISDIR', path);
    if (node) node.text = text;
    else {
      checkName(base(path));
      this.parentOf(path).c[base(path)] = file(text);
    }
  }

  read(path) {
    const node = this.get(path);
    if (!node) throw new VfsError('ENOENT', path);
    if (node.t === 'd') throw new VfsError('EISDIR', path);
    return node.text;
  }

  remove(path) {
    if (!this.get(path)) throw new VfsError('ENOENT', path);
    if (path === '/' || HOME.startsWith(path)) throw new VfsError('EINVAL', path);
    delete this.parentOf(path).c[base(path)];
  }

  move(from, to) {
    const node = this.get(from);
    if (!node) throw new VfsError('ENOENT', from);
    if (to === from) return;
    if (`${to}/`.startsWith(`${from}/`)) throw new VfsError('EINVAL', to);
    if (this.get(to)) throw new VfsError('EEXIST', to);
    checkName(base(to));
    this.parentOf(to).c[base(to)] = node;
    delete this.parentOf(from).c[base(from)];
  }

  copy(from, to) {
    const node = this.get(from);
    if (!node) throw new VfsError('ENOENT', from);
    if (`${to}/`.startsWith(`${from}/`)) throw new VfsError('EINVAL', to);
    checkName(base(to));
    this.parentOf(to).c[base(to)] = structuredClone(node);
  }

  /** Содержимое папки: сначала папки, потом файлы, по алфавиту. */
  list(path, all = false) {
    const node = this.get(path);
    if (!node) throw new VfsError('ENOENT', path);
    const items = Object.entries(node.c).map(([name, n]) => ({ name, type: n.t === 'd' ? 'dir' : 'file', size: n.t === 'f' ? new Blob([n.text]).size : 0 }));
    if (node.git && all) items.push({ name: '.git', type: 'dir', size: 0, system: true });
    return items
      .filter((i) => all || !i.name.startsWith('.'))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'ru') : a.type === 'dir' ? -1 : 1));
  }

  /** Все файлы внутри папки: { 'путь/файл.txt': текст }. Вложенные репозитории пропускаем. */
  files(path) {
    const out = {};
    const walk = (node, prefix) => {
      for (const [name, n] of Object.entries(node.c)) {
        if (n.t === 'f') out[prefix + name] = n.text;
        else if (!n.git) walk(n, `${prefix}${name}/`);
      }
    };
    walk(this.get(path), '');
    return out;
  }

  /** Ближайшая папка с репозиторием вверх по дереву. */
  repoRoot(path) {
    const parts = split(path);
    for (;;) {
      const p = `/${parts.join('/')}`;
      if (this.get(p)?.git) return p;
      if (!parts.length) return null;
      parts.pop();
    }
  }
}

function checkName(name) {
  if (!name || /[<>:"|?*\\/]/.test(name)) {
    throw new VfsError('EINVAL', name, 'В имени нельзя использовать символы < > : " / \\ | ? *');
  }
}
