// Команда git: разбирает аргументы, меняет репозиторий и печатает то же, что настоящий Git.
import {
  addCommit, ancestors, compareTrees, copyCommits, currentBranch, diffLines, headId, headTree, history, ignoreMatcher,
  isAncestor, isClean, makeId, mergeBase, mergeTrees, newRepo, refNames, resolveRef, setHead, short, status,
} from './git.js';
import { base, join, resolve } from './fs.js';
import { ME } from './github.js';
import { closest } from './csharp/errors.js';

// Цвет в выводе терминала: \u0001<класс>\u0002текст\u0003
const paint = (cls) => (text) => `\u0001${cls}\u0002${text}\u0003`;
export const G = paint('g');
export const R = paint('r');
export const Y = paint('y');
export const C = paint('c');
export const B = paint('b');
export const HINT = paint('h');

export const GIT_HELP = [
  'Начало работы:    git init, git clone, git config',
  'Каждый день:      git status, git add, git commit, git diff, git log, git show',
  'Ветки:            git branch, git switch, git checkout, git merge, git rebase, git tag',
  'Удалённый:        git remote, git push, git fetch, git pull',
  'Исправить ошибку: git restore, git reset, git rm, git revert, git commit --amend',
  'Отложить:         git stash, git stash pop',
  'Взять коммит:     git cherry-pick',
];
const SUB = ['init', 'status', 'add', 'commit', 'log', 'diff', 'show', 'branch', 'checkout', 'switch', 'merge', 'rebase', 'remote', 'push', 'pull', 'fetch', 'clone', 'config', 'restore', 'reset', 'rm', 'tag', 'revert', 'stash', 'cherry-pick', 'help', 'mv'];
export { SUB as GIT_COMMANDS };

export class GitFail extends Error {
  constructor(lines, hint = '') {
    super([].concat(lines).join('\n'));
    this.lines = [].concat(lines);
    this.hint = hint;
  }
}
const fail = (lines, hint) => {
  throw new GitFail(lines, hint);
};

/** Выполняет git-команду. Возвращает массив строк. */
export function runGit(world, args) {
  return new GitCli(world).run(args);
}

class GitCli {
  constructor(world) {
    this.world = world;
    this.fs = world.fs;
    this.hub = world.hub;
    this.out = [];
  }
  print(...lines) {
    this.out.push(...lines);
  }
  hint(text) {
    this.out.push(HINT(text));
  }

  run(args) {
    const [cmd, ...rest] = args;
    if (!cmd || cmd === 'help' || cmd === '--help') return this.help();
    if (cmd === '--version' || cmd === '-v') return ['git version 2.47.1.windows.1'];
    if (!SUB.includes(cmd)) {
      const near = closest(cmd, SUB, 2);
      fail([`git: '${cmd}' is not a git command. See 'git --help'.`, ...(near ? ['', 'The most similar command is', `\t${near}`] : [])], near ? `Опечатка? Попробуй git ${near}.` : 'Такой команды у Git нет. Список команд: git help.');
    }
    if (cmd === 'init') return this.init(rest);
    if (cmd === 'clone') return this.clone(rest);
    if (cmd === 'config') return this.config(rest);
    this.root = this.fs.repoRoot(this.world.cwd);
    if (!this.root) {
      fail('fatal: not a git repository (or any of the parent directories): .git', 'Эта папка не репозиторий. Перейди в нужную папку командой cd или создай репозиторий: git init.');
    }
    this.repo = this.fs.get(this.root).git;
    this[{ switch: 'switchCmd', rm: 'remove', mv: 'moveCmd', 'cherry-pick': 'cherryPick' }[cmd] ?? cmd](rest);
    return this.out;
  }

  help() {
    return ['usage: git <command> [<args>]', '', ...GIT_HELP];
  }

  // ---------- Рабочая папка ----------

  work() {
    return this.fs.files(this.root);
  }
  // Записывает дерево в рабочую папку, меняя только отличающиеся файлы.
  checkoutTree(from, to) {
    for (const f of compareTrees(from, to)) {
      const path = join(this.root, f.path);
      if (f.kind === 'deleted') {
        if (this.fs.get(path)) this.fs.remove(path);
        this.pruneDirs(path);
      } else {
        this.fs.mkdir(path.slice(0, path.lastIndexOf('/')), true);
        this.fs.write(path, to[f.path]);
      }
    }
  }
  pruneDirs(path) {
    let p = path.slice(0, path.lastIndexOf('/'));
    while (p !== this.root && this.fs.isDir(p) && !Object.keys(this.fs.get(p).c).length) {
      this.fs.remove(p);
      p = p.slice(0, p.lastIndexOf('/'));
    }
  }
  rel(arg) {
    const full = resolve(this.world.cwd, arg);
    if (full === this.root) return '';
    if (!full.startsWith(`${this.root}/`)) fail(`fatal: ${arg}: '${arg}' is outside repository at '${this.root}'`, 'Этот путь ведёт за пределы репозитория.');
    return full.slice(this.root.length + 1);
  }
  commit_(tree, msg, parents) {
    const { cfg } = this.world;
    if (!cfg.name || !cfg.email) {
      fail(['Author identity unknown', '', '*** Please tell me who you are.', '', 'Run', '', '  git config --global user.email "you@example.com"', '  git config --global user.name "Your Name"', '', "to set your account's default identity."], 'Git не знает, чем подписать коммит. Выполни две команды git config выше со своими данными, один раз на компьютер.');
    }
    return addCommit(this.repo, { tree, msg, parents, author: cfg.name, email: cfg.email, time: this.world.now() });
  }
  busy() {
    if (this.repo.merging) return 'merge';
    if (this.repo.rebasing) return 'rebase';
    return null;
  }

  // ---------- Создание и настройка ----------

  init(args) {
    const b = args.indexOf('-b') >= 0 ? args[args.indexOf('-b') + 1] : null;
    const name = args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '-b');
    const path = name ? resolve(this.world.cwd, name) : this.world.cwd;
    this.fs.mkdir(path, true);
    const node = this.fs.get(path);
    if (node.git) {
      this.print(`Reinitialized existing Git repository in ${this.world.show(path)}/.git/`);
      this.hint('Репозиторий здесь уже был. Ничего не сломалось: повторный git init безопасен.');
      return this.out;
    }
    node.git = newRepo();
    if (b ?? this.world.cfg.branch) node.git.head = { branch: b ?? this.world.cfg.branch };
    this.print(`Initialized empty Git repository in ${this.world.show(path)}/.git/`);
    this.hint('Создан пустой репозиторий: в папке появилась скрытая папка .git, в ней Git хранит всю историю.');
    return this.out;
  }

  config(args) {
    const { cfg } = this.world;
    const plain = args.filter((a) => !a.startsWith('-'));
    if (args.includes('--list') || args.includes('-l')) {
      this.print(...(cfg.name ? [`user.name=${cfg.name}`] : []), ...(cfg.email ? [`user.email=${cfg.email}`] : []), `init.defaultbranch=${cfg.branch ?? 'main'}`, 'core.autocrlf=true');
      if (!cfg.name || !cfg.email) this.hint('Имя или почта ещё не настроены.');
      return this.out;
    }
    const [key, value] = plain;
    const field = { 'user.name': 'name', 'user.email': 'email', 'init.defaultbranch': 'branch' }[key?.toLowerCase()];
    if (!key) fail('usage: git config [--global] <name> <value>', 'Например: git config --global user.name "Анна"');
    if (value === undefined) {
      this.print(field ? cfg[field] || '' : '');
      return this.out;
    }
    if (field) {
      if (plain.length > 2) this.hint(`Имя из нескольких слов бери в кавычки: git config --global ${key} "${plain.slice(1).join(' ')}"`);
      cfg[field] = plain.slice(1).join(' ');
      this.hint(`Запомнено для всех репозиториев на этом компьютере: ${key} = ${cfg[field]}. Настоящий Git в этом месте молчит, это нормально.`);
    } else this.hint(`Настройка ${key} записана.`);
    return this.out;
  }

  // ---------- Состояние ----------

  status(args) {
    const { repo } = this;
    const st = status(repo, this.work());
    if (args.includes('-s') || args.includes('--short')) {
      const rows = new Map();
      const set = (p, i, ch) => rows.set(p, [...(rows.get(p) ?? [' ', ' '])].map((x, k) => (k === i ? ch : x)));
      const letter = { new: 'A', modified: 'M', deleted: 'D' };
      st.staged.forEach((f) => set(f.path, 0, letter[f.kind]));
      st.unstaged.forEach((f) => set(f.path, 1, letter[f.kind]));
      st.conflicts.forEach((p) => rows.set(p, ['U', 'U']));
      this.collapse(st.untracked).forEach((p) => rows.set(p, ['?', '?']));
      for (const [p, [a, b]] of [...rows].sort()) this.print(`${a === '?' ? R('??') : G(a) + R(b)} ${p}`);
      return;
    }
    const branch = currentBranch(repo);
    if (repo.rebasing) this.print(`interactive rebase in progress; onto ${short(repo.rebasing.onto)}`);
    else this.print(branch ? `On branch ${branch}` : `${R('HEAD detached at')} ${short(headId(repo))}`);
    if (!headId(repo)) this.print('', 'No commits yet');
    const tracked = this.tracking();
    if (repo.merging) {
      this.print(...(tracked ? [''] : []), ...(st.conflicts.length
        ? ['You have unmerged paths.', '  (fix conflicts and run "git commit")', '  (use "git merge --abort" to abort the merge)']
        : ['All conflicts fixed but you are still merging.', '  (use "git commit" to conclude merge)']));
    }
    if (repo.rebasing) {
      this.print(...(st.conflicts.length ? ['  (fix conflicts and then run "git rebase --continue")', '  (use "git rebase --abort" to check out the original branch)'] : ['  (all conflicts fixed: run "git rebase --continue")']));
    }
    const word = { new: 'new file:   ', modified: 'modified:   ', deleted: 'deleted:    ' };
    if (st.staged.length) {
      this.print('', 'Changes to be committed:', headId(repo) ? '  (use "git restore --staged <file>..." to unstage)' : '  (use "git rm --cached <file>..." to unstage)');
      st.staged.forEach((f) => this.print(`\t${G(word[f.kind] + f.path)}`));
    }
    if (st.conflicts.length) {
      this.print('', 'Unmerged paths:', '  (use "git add <file>..." to mark resolution)');
      st.conflicts.forEach((p) => this.print(`\t${R(`both modified:   ${p}`)}`));
    }
    if (st.unstaged.length) {
      this.print('', 'Changes not staged for commit:', '  (use "git add <file>..." to update what will be committed)', '  (use "git restore <file>..." to discard changes in working directory)');
      st.unstaged.forEach((f) => this.print(`\t${R(word[f.kind] + f.path)}`));
    }
    if (st.untracked.length) {
      this.print('', 'Untracked files:', '  (use "git add <file>..." to include in what will be committed)');
      this.collapse(st.untracked).forEach((p) => this.print(`\t${R(p)}`));
    }
    if (st.staged.length) this.print('');
    else if (st.unstaged.length || st.conflicts.length) this.print('', 'no changes added to commit (use "git add" and/or "git commit -a")');
    else if (st.untracked.length) this.print('', 'nothing added to commit but untracked files present (use "git add" to track)');
    else {
      if (tracked || !headId(repo)) this.print('');
      this.print(headId(repo) ? 'nothing to commit, working tree clean' : 'nothing to commit (create/copy files and use "git add" to track)');
    }

    const parts = [];
    if (st.conflicts.length) parts.push('есть конфликт: открой файл, убери маркеры и выполни git add');
    if (st.staged.length) parts.push('зелёное уже в индексе и попадёт в коммит');
    if (st.unstaged.length) parts.push('modified: Git знает этот файл, но новые изменения ещё не добавлены');
    if (st.untracked.length) parts.push('untracked: новый файл, Git за ним пока не следит');
    if (parts.length) this.hint(`Кратко: ${parts.join('; ')}.`);
    else if (headId(repo)) this.hint('Кратко: всё сохранено в коммитах, новых изменений нет.');
  }
  // Целиком новую папку Git показывает одной строкой «папка/».
  collapse(paths) {
    const known = Object.keys(this.repo.index);
    return [...new Set(paths.map((p) => {
      const parts = p.split('/');
      for (let i = 1; i < parts.length; i++) {
        const d = `${parts.slice(0, i).join('/')}/`;
        if (!known.some((k) => k.startsWith(d))) return d;
      }
      return p;
    }))].sort();
  }
  tracking() {
    const { repo } = this;
    const up = repo.upstream[currentBranch(repo)];
    const remote = up && repo.refs[up];
    const mine = headId(repo);
    if (!remote || !mine) return false;
    const [a, b] = this.aheadBehind(mine, remote);
    const n = (k) => `${k} commit${k > 1 ? 's' : ''}`;
    if (a && b) this.print(`Your branch and '${up}' have diverged,`, `and have ${a} and ${b} different commits each, respectively.`, '  (use "git pull" if you want to integrate the remote branch with yours)');
    else if (a) this.print(`Your branch is ahead of '${up}' by ${n(a)}.`, '  (use "git push" to publish your local commits)');
    else if (b) this.print(`Your branch is behind '${up}' by ${n(b)}, and can be fast-forwarded.`, '  (use "git pull" to update your local branch)');
    else this.print(`Your branch is up to date with '${up}'.`);
    return true;
  }
  aheadBehind(a, b) {
    const x = ancestors(this.repo, a);
    const y = ancestors(this.repo, b);
    return [[...x].filter((c) => !y.has(c)).length, [...y].filter((c) => !x.has(c)).length];
  }

  // ---------- Индекс и коммит ----------

  add(args) {
    const { repo } = this;
    const all = args.some((a) => ['-A', '--all', '-u'].includes(a));
    const paths = args.filter((a) => !a.startsWith('-'));
    if (!all && !paths.length) fail(['Nothing specified, nothing added.', 'hint: Maybe you wanted to say \'git add .\'?'], 'Напиши, какой файл добавить: git add имя-файла. Все сразу: git add .');
    const work = this.work();
    const ignored = ignoreMatcher(work['.gitignore']);
    const take = (match, arg) => {
      const known = Object.keys(repo.index).filter(match);
      const present = Object.keys(work).filter(match);
      if (!known.length && !present.length) {
        const d = this.fs.get(resolve(this.world.cwd, arg));
        if (d?.t === 'd') {
          this.hint('В этой папке нет файлов. Пустые папки Git не хранит.');
          return;
        }
        const near = closest(base(arg), [...Object.keys(work), ...Object.keys(repo.index)].map(base), 3);
        fail(`fatal: pathspec '${arg}' did not match any files`, `Такого файла здесь нет.${near ? ` Возможно, нужен ${near}.` : ''} Проверь имя командой ls.`);
      }
      const blocked = present.filter((p) => ignored(p) && !(p in repo.index));
      if (blocked.length && arg !== '.' && !all && blocked.length === present.length) {
        fail(['The following paths are ignored by one of your .gitignore files:', ...blocked], 'Файл записан в .gitignore, поэтому Git его не берёт. Так и задумано.');
      }
      for (const p of present) if (!blocked.includes(p)) repo.index[p] = work[p];
      for (const p of known) if (!(p in work)) delete repo.index[p];
      const state = repo.merging ?? repo.rebasing;
      if (state) {
        for (const p of present) {
          if (state.conflicts.includes(p) && /^(<{7}|={7}|>{7})/m.test(work[p])) this.hint(`Внимание: в ${p} остались маркеры конфликта. Открой файл и убери строки <<<<<<<, ======= и >>>>>>>.`);
        }
        state.conflicts = state.conflicts.filter((p) => !match(p));
      }
    };
    if (all) take(() => true, '.');
    for (const arg of paths) {
      const rel = this.rel(arg);
      if (arg.includes('*')) {
        const re = new RegExp(`^${rel.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
        take((p) => re.test(p), arg);
      } else take((p) => !rel || p === rel || p.startsWith(`${rel}/`), arg);
    }
    if (!this.out.length) this.hint('Готово: изменения лежат в индексе. Git при успехе молчит. Проверь: git status.');
  }

  remove(args) {
    const cached = args.includes('--cached');
    const recursive = args.some((a) => /^-r/.test(a));
    const paths = args.filter((a) => !a.startsWith('-'));
    if (!paths.length) fail('usage: git rm [--cached] <file>...');
    for (const arg of paths) {
      const rel = this.rel(arg);
      const hit = Object.keys(this.repo.index).filter((p) => p === rel || p.startsWith(`${rel}/`));
      if (!hit.length) fail(`fatal: pathspec '${arg}' did not match any files`, 'Git за таким файлом не следит.');
      if (hit[0] !== rel && !recursive) fail(`fatal: not removing '${arg}' recursively without -r`, 'Для папки добавь ключ -r.');
      for (const p of hit) {
        delete this.repo.index[p];
        if (!cached && this.fs.get(join(this.root, p))) this.fs.remove(join(this.root, p));
        this.print(`rm '${p}'`);
      }
    }
    this.hint(cached ? 'Git перестал следить за файлом, но на диске он остался. Осталось сделать коммит.' : 'Файл удалён с диска и из индекса. Осталось сделать коммит.');
  }
  moveCmd(args) {
    const [from, to] = args.filter((a) => !a.startsWith('-'));
    if (!from || !to) fail('usage: git mv <source> <destination>');
    let target = resolve(this.world.cwd, to);
    if (this.fs.isDir(target)) target = join(target, base(from));
    this.fs.move(resolve(this.world.cwd, from), target);
    const old = this.rel(from);
    const text = this.repo.index[old];
    delete this.repo.index[old];
    this.repo.index[target.slice(this.root.length + 1)] = text;
  }

  commit(args) {
    const { repo } = this;
    let msg = null;
    let all = false;
    let amend = false;
    let allowEmpty = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--amend') amend = true;
      else if (a === '--allow-empty') allowEmpty = true;
      else if (a === '-a' || a === '--all') all = true;
      else if (a === '-m' || a === '--message' || a === '-am') {
        if (a === '-am') all = true;
        if (args[i + 1] === undefined) fail(`error: switch \`m' requires a value`, 'После -m нужен текст в кавычках: git commit -m "Что я сделал"');
        msg = msg === null ? args[++i] : `${msg}\n\n${args[++i]}`;
      } else if (a === '--no-edit') continue;
      else if (a.startsWith('-')) fail(`error: unknown option \`${a.replace(/^-+/, '')}'`);
      else fail(`error: pathspec '${a}' did not match any file(s) known to git`, 'Сообщение коммита из нескольких слов бери в кавычки: git commit -m "Добавил файл"');
    }
    if (all) {
      const work = this.work();
      for (const p of Object.keys(repo.index)) {
        if (p in work) repo.index[p] = work[p];
        else delete repo.index[p];
      }
      if (repo.merging) repo.merging.conflicts = [];
    }
    if (repo.merging?.conflicts.length) {
      fail(['error: Committing is not possible because you have unmerged files.', "hint: Fix them up in the work tree, and then use 'git add/rm <file>'", 'fatal: Exiting because of an unresolved conflict.'], `Конфликт ещё не решён: ${repo.merging.conflicts.join(', ')}. Открой файл, убери маркеры и выполни git add.`);
    }
    if (repo.rebasing) fail('fatal: rebase in progress', 'Идёт rebase. После git add выполни git rebase --continue.');
    const parent = headId(repo);
    if (repo.merging) msg ??= repo.merging.msg;
    if (amend) {
      if (!parent) fail('fatal: You have nothing to amend.', 'Коммитов ещё нет, исправлять нечего.');
      msg ??= repo.commits[parent].msg;
    }
    if (msg === null) {
      fail('Aborting commit due to empty commit message.', 'Без ключа -m настоящий Git откроет редактор для текста. Проще сразу написать: git commit -m "Что я сделал"');
    }
    if (!msg.trim()) fail('Aborting commit due to empty commit message.', 'Сообщение коммита не может быть пустым.');
    const changes = compareTrees(amend ? repo.commits[repo.commits[parent].parents[0]]?.tree ?? {} : headTree(repo), repo.index);
    if (!changes.length && !repo.merging && !amend && !allowEmpty) {
      const st = status(repo, this.work());
      this.status([]);
      const lines = this.out.filter((l) => !l.startsWith('\u0001h'));
      fail(lines, st.unstaged.length || st.untracked.length ? 'Коммит пустой: изменения не добавлены в индекс. Сначала git add.' : 'Сохранять нечего: с прошлого коммита ничего не изменилось.');
    }
    const parents = amend ? repo.commits[parent].parents : repo.merging ? [parent, repo.merging.theirs] : parent ? [parent] : [];
    const id = this.commit_(repo.index, msg, parents);
    setHead(repo, id);
    repo.merging = null;
    this.print(`[${currentBranch(repo) ?? 'detached HEAD'}${parents.length ? '' : ' (root-commit)'} ${short(id)}] ${msg.split('\n')[0]}`);
    const old = parents.length ? repo.commits[parents[0]].tree : {};
    this.stat(changes.map((f) => ({ ...f, before: old[f.path], after: repo.index[f.path] })));
    this.hint('Снимок сохранён в локальном репозитории. На GitHub он попадёт только после git push.');
  }
  // Короткая сводка изменений, как после commit и merge.
  stat(changes) {
    let plus = 0;
    let minus = 0;
    for (const c of changes) {
      const before = c.before ?? '';
      const after = c.after ?? '';
      for (const d of diffLines(before, after)) {
        if (d.t === '+') plus++;
        if (d.t === '-') minus++;
      }
    }
    const n = changes.length;
    this.print(` ${n} file${n === 1 ? '' : 's'} changed${plus ? `, ${plus} insertion${plus > 1 ? 's' : ''}(+)` : ''}${minus ? `, ${minus} deletion${minus > 1 ? 's' : ''}(-)` : ''}`);
    for (const c of changes) if (c.kind !== 'modified') this.print(` ${c.kind === 'new' ? 'create' : 'delete'} mode 100644 ${c.path}`);
  }

  // ---------- История и сравнение ----------

  decorate(id) {
    const refs = refNames(this.repo, id);
    if (!refs.length) return '';
    return ` ${Y('(')}${refs.map((r) => (r.kind === 'current' ? `${C('HEAD ->')} ${G(r.name)}` : r.kind === 'tag' ? Y(`tag: ${r.name}`) : r.kind === 'remote' ? R(r.name) : r.kind === 'head' ? C(r.name) : G(r.name))).join(Y(', '))}${Y(')')}`;
  }

  log(args) {
    const { repo } = this;
    if (!headId(repo)) fail(`fatal: your current branch '${currentBranch(repo)}' does not have any commits yet`, 'Истории пока нет. Сделай первый коммит: git add и git commit.');
    const oneline = args.includes('--oneline');
    const n = args.find((a) => /^-\d+$/.test(a))?.slice(1) ?? (args.includes('-n') ? args[args.indexOf('-n') + 1] : null);
    const names = args.filter((a, i) => !a.startsWith('-') && args[i - 1] !== '-n');
    const starts = args.includes('--all')
      ? [headId(repo), ...Object.values(repo.branches), ...Object.values(repo.refs)]
      : names.length ? names.map((r) => resolveRef(repo, r) ?? fail(`fatal: ambiguous argument '${r}': unknown revision or path not in the working tree.`, 'Такой ветки или коммита нет.')) : [headId(repo)];
    let list = history(repo, ...starts);
    if (n) list = list.slice(0, Number(n));
    const graph = args.includes('--graph') ? new Lanes() : null;
    list.forEach((c, i) => {
      if (graph) {
        this.logGraph(graph, c, oneline);
        return;
      }
      const star = '';
      if (oneline) {
        this.print(`${star}${Y(short(c.id))}${this.decorate(c.id)} ${c.msg.split('\n')[0]}`);
        return;
      }
      if (i) this.print('');
      this.print(`${star}${Y(`commit ${c.id}`)}${this.decorate(c.id)}`);
      if (c.parents.length > 1) this.print(`Merge: ${c.parents.map(short).join(' ')}`);
      this.print(`Author: ${c.author} <${c.email}>`, `Date:   ${gitDate(c.time)}`, '', ...c.msg.split('\n').map((l) => `    ${l}`));
    });
  }

  // Одна запись журнала с рисунком веток слева.
  logGraph(lanes, c, oneline) {
    this.print(...lanes.join(c.id));
    const [star, side] = lanes.place(c.id, c.parents.length > 1);
    const title = c.msg.split('\n')[0];
    if (oneline) this.print(`${star}${Y(short(c.id))}${this.decorate(c.id)} ${title}`);
    else this.print(`${star}${Y(`commit ${c.id}`)}${this.decorate(c.id)}`, `${side}Author: ${c.author} <${c.email}>`, `${side}Date:   ${gitDate(c.time)}`, side, `${side}    ${title}`, side);
    this.print(...lanes.next(c));
  }

  printDiff(path, before, after) {
    this.print(B(`diff --git a/${path} b/${path}`));
    if (before === undefined) this.print(B('new file mode 100644'));
    if (after === undefined) this.print(B('deleted file mode 100644'));
    this.print(B(`--- ${before === undefined ? '/dev/null' : `a/${path}`}`), B(`+++ ${after === undefined ? '/dev/null' : `b/${path}`}`));
    const ops = diffLines(before ?? '', after ?? '');
    // Собираем куски с тремя строками контекста вокруг изменений.
    const keep = new Set();
    ops.forEach((o, i) => {
      if (o.t !== ' ') for (let k = i - 3; k <= i + 3; k++) keep.add(k);
    });
    let [a, b] = [0, 0];
    let chunk = null;
    const flush = () => {
      if (!chunk) return;
      const range = (s, len) => (len === 1 ? `${s}` : `${len ? s : s - 1},${len}`);
      this.print(C(`@@ -${range(chunk.a, chunk.na)} +${range(chunk.b, chunk.nb)} @@`), ...chunk.lines);
      chunk = null;
    };
    ops.forEach((o, i) => {
      if (keep.has(i)) {
        chunk ??= { a: a + 1, b: b + 1, na: 0, nb: 0, lines: [] };
        if (o.t !== '+') chunk.na++;
        if (o.t !== '-') chunk.nb++;
        chunk.lines.push(o.t === '+' ? G(`+${o.line}`) : o.t === '-' ? R(`-${o.line}`) : ` ${o.line}`);
      } else flush();
      if (o.t !== '+') a++;
      if (o.t !== '-') b++;
    });
    flush();
  }

  diff(args) {
    const { repo } = this;
    const staged = args.includes('--staged') || args.includes('--cached');
    const names = args.filter((a) => !a.startsWith('-'));
    const refs = names.flatMap((n) => n.split('..')).filter((n) => resolveRef(repo, n) && !this.fs.get(resolve(this.world.cwd, n)));
    const files = names.filter((n) => !n.split('..').every((x) => refs.includes(x))).map((n) => this.rel(n));
    let [before, after] = [repo.index, this.work()];
    if (staged) [before, after] = [headTree(repo), repo.index];
    if (refs.length) before = repo.commits[resolveRef(repo, refs[0])].tree;
    if (refs.length > 1) after = repo.commits[resolveRef(repo, refs[1])].tree;
    let list = compareTrees(before, after);
    if (!staged && refs.length < 2) list = list.filter((f) => f.kind !== 'new' || (refs.length && f.path in repo.index));
    if (files.length) list = list.filter((f) => files.some((p) => !p || f.path === p || f.path.startsWith(`${p}/`)));
    list.forEach((f) => this.printDiff(f.path, before[f.path], after[f.path]));
    if (!list.length) {
      const st = status(repo, this.work());
      this.hint(st.staged.length && !staged ? 'Разницы нет: изменения уже в индексе. Посмотреть их: git diff --staged.' : st.untracked.length ? 'Разницы нет. Новые файлы git diff не показывает, их видно в git status.' : 'Разницы нет: файлы такие же, как в последнем снимке.');
    } else this.hint('Красные строки с минусом были раньше, зелёные с плюсом появились.');
  }

  show(args) {
    const { repo } = this;
    const name = args.find((a) => !a.startsWith('-')) ?? 'HEAD';
    const id = resolveRef(repo, name);
    if (!id) fail(`fatal: ambiguous argument '${name}': unknown revision or path not in the working tree.`, 'Такого коммита нет. Скопируй начало хеша из git log --oneline.');
    const c = repo.commits[id];
    this.print(`${Y(`commit ${c.id}`)}${this.decorate(id)}`, `Author: ${c.author} <${c.email}>`, `Date:   ${gitDate(c.time)}`, '', ...c.msg.split('\n').map((l) => `    ${l}`), '');
    const before = repo.commits[c.parents[0]]?.tree ?? {};
    for (const f of compareTrees(before, c.tree)) this.printDiff(f.path, before[f.path], c.tree[f.path]);
    this.hint('Это один коммит целиком: кто, когда, зачем и какие строки изменил.');
  }

  // ---------- Ветки ----------

  branch(args) {
    const { repo } = this;
    const flags = args.filter((a) => a.startsWith('-'));
    const names = args.filter((a) => !a.startsWith('-'));
    const cur = currentBranch(repo);
    if (flags.some((f) => /^-[mM]$/.test(f))) {
      const [from, to] = names.length > 1 ? names : [cur, names[0]];
      if (!to) fail('fatal: branch name required');
      if (repo.branches[from]) {
        const id = repo.branches[from];
        delete repo.branches[from];
        repo.branches[to] = id;
      }
      if (repo.upstream[from] && from !== to) delete repo.upstream[from];
      if (from === cur) repo.head = { branch: to };
      this.hint(`Ветка теперь называется ${to}.`);
      return;
    }
    if (flags.some((f) => /^(-[dD]|--delete)$/.test(f))) {
      if (!names.length) fail('fatal: branch name required', 'Напиши имя ветки: git branch -d имя');
      for (const n of names) {
        if (n === cur) fail(`error: cannot delete branch '${n}' used by worktree at '${this.world.show(this.root)}'`, 'Нельзя удалить ветку, в которой стоишь. Сначала перейди: git switch main.');
        if (!repo.branches[n]) fail(`error: branch '${n}' not found`, 'Такой ветки нет. Список: git branch.');
        if (!flags.includes('-D') && !isAncestor(repo, repo.branches[n], headId(repo))) {
          fail([`error: the branch '${n}' is not fully merged`, `hint: If you are sure you want to delete it, run 'git branch -D ${n}'`], 'В ветке есть коммиты, которых нет в текущей. Git бережёт их от случайного удаления.');
        }
        this.print(`Deleted branch ${n} (was ${short(repo.branches[n])}).`);
        delete repo.branches[n];
        delete repo.upstream[n];
      }
      return;
    }
    if (names.length) {
      const from = names[1] ? resolveRef(repo, names[1]) : headId(repo);
      if (!from) fail(`fatal: not a valid object name: '${names[1] ?? cur}'`, 'Сначала сделай хотя бы один коммит: ветке нужно на что-то указывать.');
      if (repo.branches[names[0]]) fail(`fatal: a branch named '${names[0]}' already exists`, 'Такая ветка уже есть. Перейти в неё: git switch.');
      this.checkBranchName(names[0]);
      repo.branches[names[0]] = from;
      this.hint(`Ветка ${names[0]} создана, но ты всё ещё в ${cur}. Перейти: git switch ${names[0]}.`);
      return;
    }
    const remote = flags.includes('-r');
    const all = flags.includes('-a');
    const verbose = flags.some((f) => /^-v/.test(f));
    if (!cur) this.print(`* ${G(`(HEAD detached at ${short(headId(repo))})`)}`);
    const tail = (id) => (verbose ? ` ${short(id)} ${repo.commits[id].msg.split('\n')[0]}` : '');
    if (!remote) for (const n of Object.keys(repo.branches).sort()) this.print((n === cur ? `* ${G(n)}` : `  ${n}`) + tail(repo.branches[n]));
    if (remote || all) for (const n of Object.keys(repo.refs).sort()) this.print(`  ${R(all ? `remotes/${n}` : n)}${tail(repo.refs[n])}`);
    if (!Object.keys(repo.branches).length) this.hint('Веток пока нет: ветка main появится вместе с первым коммитом.');
  }
  checkBranchName(name) {
    if (!/^[^\s~^:?*[\\]+$/.test(name) || name.startsWith('-') || name.includes('..')) fail(`fatal: '${name}' is not a valid branch name`, 'В имени ветки не бывает пробелов и знаков ~ ^ : ? *. Слова соединяй дефисом: new-feature.');
  }

  moveTo(target, id) {
    const { repo } = this;
    const from = headTree(repo);
    const to = id ? repo.commits[id].tree : {};
    const work = this.work();
    const changed = compareTrees(from, to).map((f) => f.path);
    const st = status(repo, work);
    const dirty = [...st.staged, ...st.unstaged].map((f) => f.path);
    const blocked = changed.filter((p) => dirty.includes(p));
    if (this.busy()) fail(`fatal: cannot switch branch while ${this.busy() === 'merge' ? 'merging' : 'rebasing'}`, 'Сначала закончи слияние или отмени его.');
    if (blocked.length) {
      fail(['error: Your local changes to the following files would be overwritten by checkout:', ...blocked.map((p) => `\t${p}`), 'Please commit your changes or stash them before you switch branches.', 'Aborting'], 'У тебя есть несохранённые изменения. Сначала сделай коммит, потом переходи.');
    }
    const clash = changed.filter((p) => st.untracked.includes(p));
    if (clash.length) fail(['error: The following untracked working tree files would be overwritten by checkout:', ...clash.map((p) => `\t${p}`), 'Aborting'], 'В папке лежит новый файл с таким же именем. Добавь его в коммит или переименуй.');
    const index = { ...repo.index };
    this.checkoutTree(from, to);
    for (const p of changed) {
      if (p in to) index[p] = to[p];
      else delete index[p];
    }
    repo.index = index;
    repo.head = target;
  }

  goTo(name, { create = false, detach = false, from = null } = {}) {
    const { repo } = this;
    if (create) {
      this.checkBranchName(name);
      if (repo.branches[name]) fail(`fatal: a branch named '${name}' already exists`, `Такая ветка уже есть. Перейти в неё: git switch ${name}.`);
      const id = from ? resolveRef(repo, from) : headId(repo);
      if (from && !id) fail(`fatal: invalid reference: ${from}`);
      if (id) {
        if (id !== headId(repo)) this.moveTo({ branch: name }, id);
        repo.branches[name] = id;
      }
      repo.head = { branch: name };
      if (from && repo.refs[from]) repo.upstream[name] = from;
      this.print(`Switched to a new branch '${name}'`);
      this.hint('Ветка создана, и ты уже в ней. Новые коммиты пойдут сюда, main не изменится.');
      return;
    }
    if (name === currentBranch(repo)) {
      this.print(`Already on '${name}'`);
      return;
    }
    if (repo.branches[name]) {
      this.moveTo({ branch: name }, repo.branches[name]);
      this.print(`Switched to branch '${name}'`);
      this.tracking();
      this.hint(`Файлы в папке теперь такие, как в ветке ${name}.`);
      return;
    }
    const remote = Object.keys(repo.refs).find((r) => r.split('/').slice(1).join('/') === name);
    if (remote) {
      this.moveTo({ branch: name }, repo.refs[remote]);
      repo.branches[name] = repo.refs[remote];
      repo.upstream[name] = remote;
      this.print(`branch '${name}' set up to track '${remote}'.`, `Switched to a new branch '${name}'`);
      return;
    }
    const id = resolveRef(repo, name);
    if (id && detach) {
      this.moveTo({ id }, id);
      this.print(`HEAD is now at ${short(id)} ${repo.commits[id].msg.split('\n')[0]}`);
      this.hint('Ты смотришь старый снимок без ветки (detached HEAD). Вернуться: git switch main.');
      return;
    }
    const near = closest(name, Object.keys(repo.branches), 3);
    fail(detach ? `error: pathspec '${name}' did not match any file(s) known to git` : `fatal: invalid reference: ${name}`, `Ветки ${name} нет.${near ? ` Возможно, нужна ${near}.` : ''} Создать новую: git switch -c ${name}.`);
  }

  switchCmd(args) {
    const i = args.findIndex((a) => a === '-c' || a === '-C' || a === '--create');
    const names = args.filter((a) => !a.startsWith('-'));
    if (!names.length) fail('fatal: missing branch or commit argument', 'Напиши имя ветки: git switch main.');
    this.goTo(names[0], { create: i >= 0, from: names[1], detach: args.includes('--detach') });
  }
  checkout(args) {
    const sep = args.indexOf('--');
    if (sep >= 0) return this.restore(args.slice(sep + 1));
    const i = args.findIndex((a) => a === '-b' || a === '-B');
    const names = args.filter((a) => !a.startsWith('-'));
    if (!names.length) fail('fatal: missing branch name', 'Напиши имя ветки: git checkout main.');
    if (i < 0 && !this.repo.branches[names[0]] && names[0] in this.repo.index) return this.restore(names);
    if (names[0] === '.' && i < 0) return this.restore(names);
    return this.goTo(names[0], { create: i >= 0, from: names[1], detach: true });
  }

  // ---------- Слияние и перенос ----------

  requireClean(what) {
    const st = status(this.repo, this.work());
    if (!isClean(st)) fail([`error: cannot ${what}: You have unstaged changes.`, 'error: Please commit or stash them.'], 'Сначала сохрани изменения коммитом, потом повтори команду.');
  }

  merge(args) {
    const { repo } = this;
    if (args.includes('--abort')) {
      if (!repo.merging) fail('fatal: There is no merge to abort (MERGE_HEAD missing).', 'Сейчас никакого слияния нет.');
      this.checkoutTree(this.work(), { ...this.untrackedFiles(), ...headTree(repo) });
      repo.index = { ...headTree(repo) };
      repo.merging = null;
      this.hint('Слияние отменено, всё как было до git merge.');
      return;
    }
    const name = args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '-m');
    if (repo.merging) fail(['error: Merging is not possible because you have unmerged files.', 'fatal: Exiting because of an unresolved conflict.'], 'Прошлое слияние ещё не закончено: реши конфликт, затем git add и git commit.');
    if (!name) fail('fatal: No remote for the current branch.', 'Напиши, какую ветку влить: git merge имя-ветки.');
    const id = resolveRef(repo, name);
    if (!id) fail(`merge: ${name} - not something we can merge`, `Ветки ${name} нет. Список веток: git branch.`);
    this.mergeCommit(id, name, args.includes('--no-ff'), args.includes('-m') ? args[args.indexOf('-m') + 1] : null);
  }
  untrackedFiles() {
    const work = this.work();
    return Object.fromEntries(Object.entries(work).filter(([p]) => !(p in this.repo.index) && !(p in headTree(this.repo))));
  }

  mergeCommit(id, name, noFf = false, message = null) {
    const { repo } = this;
    const mine = headId(repo);
    if (mine && isAncestor(repo, id, mine)) {
      this.print('Already up to date.');
      this.hint('Сливать нечего: здесь уже есть все эти коммиты.');
      return;
    }
    const st = status(repo, this.work());
    const theirTree = repo.commits[id].tree;
    const touched = compareTrees(headTree(repo), theirTree).map((f) => f.path);
    const dirty = [...st.staged, ...st.unstaged].map((f) => f.path).filter((p) => touched.includes(p));
    if (dirty.length) fail(['error: Your local changes to the following files would be overwritten by merge:', ...dirty.map((p) => `\t${p}`), 'Please commit your changes or stash them before you merge.', 'Aborting'], 'Сначала сделай коммит своих изменений, потом повтори слияние.');
    const clash = st.untracked.filter((p) => touched.includes(p));
    if (clash.length) fail(['error: The following untracked working tree files would be overwritten by merge:', ...clash.map((p) => `\t${p}`), 'Aborting'], 'В папке лежит новый файл с таким же именем. Добавь его в коммит или переименуй.');
    const before = headTree(repo);
    const listed = (tree) => compareTrees(before, tree).map((f) => ({ ...f, before: before[f.path], after: tree[f.path] }));
    if (!mine || (isAncestor(repo, mine, id) && !noFf)) {
      this.print(...(mine ? [`Updating ${short(mine)}..${short(id)}`, 'Fast-forward'] : []));
      this.checkoutTree(before, theirTree);
      repo.index = { ...theirTree };
      setHead(repo, id);
      this.stat(listed(theirTree));
      this.hint('Fast-forward: своих новых коммитов здесь не было, поэтому Git просто передвинул ветку вперёд.');
      return;
    }
    const root = mergeBase(repo, mine, id);
    const { tree, conflicts } = mergeTrees(repo.commits[root]?.tree ?? {}, before, theirTree, 'HEAD', name);
    const cur = currentBranch(repo);
    const msg = message ?? (name.includes('/') ? `Merge remote-tracking branch '${name}'${cur === 'main' ? '' : ` into ${cur}`}` : `Merge branch '${name}'${cur === 'main' ? '' : ` into ${cur}`}`);
    this.checkoutTree(before, tree);
    repo.index = { ...tree };
    for (const p of compareTrees(before, theirTree).filter((f) => f.kind === 'modified' && tree[f.path] !== theirTree[f.path])) this.print(`Auto-merging ${p.path}`);
    if (conflicts.length) {
      repo.merging = { theirs: id, label: name, conflicts, msg };
      conflicts.forEach((p) => this.print(R(`CONFLICT (content): Merge conflict in ${p}`)));
      this.print('Automatic merge failed; fix conflicts and then commit the result.');
      this.hint('Обе ветки изменили одно и то же место. Открой файл, выбери нужный текст, удали маркеры, затем git add и git commit.');
      return;
    }
    setHead(repo, this.commit_(tree, msg, [mine, id]));
    this.print("Merge made by the 'ort' strategy.");
    this.stat(listed(tree));
    this.hint('Создан коммит слияния: у него два родителя, по одному от каждой ветки.');
  }

  rebase(args) {
    const { repo } = this;
    if (args.includes('--abort')) {
      if (!repo.rebasing) fail('fatal: No rebase in progress?', 'Сейчас rebase не идёт.');
      const { branch, orig } = repo.rebasing;
      this.checkoutTree(this.work(), { ...this.untrackedFiles(), ...repo.commits[orig].tree });
      repo.index = { ...repo.commits[orig].tree };
      repo.head = { branch };
      repo.branches[branch] = orig;
      repo.rebasing = null;
      this.hint('Rebase отменён, ветка вернулась в прежнее состояние.');
      return;
    }
    if (args.includes('--continue')) {
      if (!repo.rebasing) fail('fatal: No rebase in progress?', 'Сейчас rebase не идёт.');
      if (repo.rebasing.conflicts.length) fail(['You must edit all merge conflicts and then', 'mark them as resolved using git add'], 'Сначала убери маркеры и выполни git add.');
      const c = repo.commits[repo.rebasing.queue.shift()];
      if (compareTrees(headTree(repo), repo.index).length) repo.head.id = this.commit_(repo.index, c.msg, [repo.head.id]);
      this.rebaseNext();
      return;
    }
    if (args.includes('-i')) fail('error: interactive rebase is not available in the simulator', 'Интерактивный rebase откроет редактор. В симуляторе доступен обычный: git rebase main.');
    const name = args.find((a) => !a.startsWith('-'));
    if (!name) fail('usage: git rebase <branch>', 'Напиши, на какую ветку перенести: git rebase main.');
    const onto = resolveRef(repo, name);
    if (!onto) fail(`fatal: invalid upstream '${name}'`, `Ветки ${name} нет.`);
    this.requireClean('rebase');
    const branch = currentBranch(repo);
    const mine = headId(repo);
    if (isAncestor(repo, onto, mine)) {
      this.print(`Current branch ${branch} is up to date.`);
      return;
    }
    const baseSet = ancestors(repo, onto);
    const queue = history(repo, mine).filter((c) => !baseSet.has(c.id) && c.parents.length < 2).reverse().map((c) => c.id);
    this.checkoutTree(headTree(repo), repo.commits[onto].tree);
    repo.index = { ...repo.commits[onto].tree };
    repo.head = { id: onto };
    repo.rebasing = { onto, branch, orig: mine, queue, conflicts: [] };
    this.rebaseNext();
  }
  rebaseNext() {
    const { repo } = this;
    const r = repo.rebasing;
    while (r.queue.length) {
      const c = repo.commits[r.queue[0]];
      const before = headTree(repo);
      const { tree, conflicts } = mergeTrees(repo.commits[c.parents[0]]?.tree ?? {}, before, c.tree, 'HEAD', `${short(c.id)} (${c.msg.split('\n')[0]})`);
      this.checkoutTree(before, tree);
      repo.index = { ...tree };
      if (conflicts.length) {
        r.conflicts = conflicts;
        conflicts.forEach((p) => this.print(R(`CONFLICT (content): Merge conflict in ${p}`)));
        this.print(`error: could not apply ${short(c.id)}... ${c.msg.split('\n')[0]}`, 'hint: Resolve all conflicts manually, mark them as resolved with', 'hint: "git add <file>", then run "git rebase --continue".');
        this.hint('Реши конфликт в файле, затем git add и git rebase --continue. Передумал: git rebase --abort.');
        return;
      }
      r.queue.shift();
      if (compareTrees(before, tree).length) repo.head.id = this.commit_(tree, c.msg, [repo.head.id]);
    }
    repo.branches[r.branch] = repo.head.id;
    repo.head = { branch: r.branch };
    repo.rebasing = null;
    this.print(`Successfully rebased and updated refs/heads/${r.branch}.`);
    this.hint('Твои коммиты созданы заново поверх другой ветки: история прямая, а хеши у них новые.');
  }

  // ---------- Исправление ошибок ----------

  restore(args) {
    const { repo } = this;
    const staged = args.includes('--staged') || args.includes('-S');
    const paths = args.filter((a) => !a.startsWith('-'));
    if (!paths.length) fail('fatal: you must specify path(s) to restore', 'Напиши имя файла: git restore имя-файла.');
    const source = staged ? headTree(repo) : repo.index;
    for (const arg of paths) {
      const rel = this.rel(arg);
      const hit = [...new Set([...Object.keys(source), ...(staged ? Object.keys(repo.index) : [])])].filter((p) => !rel || p === rel || p.startsWith(`${rel}/`));
      if (!hit.length) fail(`error: pathspec '${arg}' did not match any file(s) known to git`, 'Git не знает этот файл. Если он новый (untracked), восстанавливать нечего.');
      for (const p of hit) {
        if (staged) {
          if (p in source) repo.index[p] = source[p];
          else delete repo.index[p];
        } else {
          this.fs.mkdir(join(this.root, p).slice(0, join(this.root, p).lastIndexOf('/')), true);
          this.fs.write(join(this.root, p), source[p]);
        }
      }
    }
    this.hint(staged ? 'Файл убран из индекса. Сам текст в файле не изменился.' : 'Файл возвращён к последней сохранённой версии. Несохранённые правки пропали.');
  }

  reset(args) {
    const { repo } = this;
    const mode = ['--soft', '--mixed', '--hard'].find((m) => args.includes(m)) ?? '--mixed';
    const names = args.filter((a) => !a.startsWith('-'));
    const target = names.length ? resolveRef(repo, names[0]) : headId(repo);
    const files = (target && names.length ? names.slice(1) : names).filter((n) => n !== '--');
    if (files.length || (names.length && !target)) {
      if (names[0]?.startsWith('HEAD') && !target) fail(`fatal: ambiguous argument '${names[0]}': unknown revision or path not in the working tree.`, 'Так далеко назад история не идёт.');
      return this.restore(['--staged', ...files.length ? files : names]);
    }
    if (!target) fail("fatal: Failed to resolve 'HEAD' as a valid ref.", 'Коммитов ещё нет.');
    const steps = this.aheadBehind(headId(repo), target)[0];
    if (mode === '--hard') {
      const work = this.work();
      const keep = Object.fromEntries(Object.entries(work).filter(([p]) => !(p in repo.index) && !(p in headTree(repo))));
      this.checkoutTree(work, { ...keep, ...repo.commits[target].tree });
    }
    setHead(repo, target);
    repo.merging = null;
    if (mode !== '--soft') repo.index = { ...repo.commits[target].tree };
    if (mode === '--hard') this.print(`HEAD is now at ${short(target)} ${repo.commits[target].msg.split('\n')[0]}`);
    else if (mode === '--mixed') {
      const un = status(repo, this.work()).unstaged;
      if (un.length) this.print('Unstaged changes after reset:', ...un.map((f) => `${f.kind === 'deleted' ? 'D' : 'M'}\t${f.path}`));
    }
    const undo = steps ? `Отменено коммитов: ${steps}. ` : '';
    this.hint(undo + { '--soft': 'Изменения остались в индексе, можно сразу сделать новый коммит.', '--mixed': 'Изменения остались в файлах, но убраны из индекса.', '--hard': 'Файлы возвращены к этому снимку, несохранённые правки удалены.' }[mode]);
    return undefined;
  }

  revert(args) {
    const { repo } = this;
    const name = args.find((a) => !a.startsWith('-'));
    const id = name && resolveRef(repo, name);
    if (!id) fail(`fatal: bad revision '${name ?? ''}'`, 'Напиши, какой коммит отменить: git revert HEAD.');
    this.requireClean('revert');
    const c = repo.commits[id];
    const { tree, conflicts } = mergeTrees(c.tree, headTree(repo), repo.commits[c.parents[0]]?.tree ?? {}, 'HEAD', `parent of ${short(id)}`);
    if (conflicts.length) fail([`error: could not revert ${short(id)}... ${c.msg}`], 'Эти строки менялись и позже, автоматически отменить не получилось.');
    this.checkoutTree(headTree(repo), tree);
    repo.index = { ...tree };
    const next = this.commit_(tree, `Revert "${c.msg.split('\n')[0]}"\n\nThis reverts commit ${id}.`, [headId(repo)]);
    setHead(repo, next);
    this.print(`[${currentBranch(repo)} ${short(next)}] Revert "${c.msg.split('\n')[0]}"`);
    this.hint('Создан новый коммит, который отменяет изменения старого. История не переписана, это безопасно и после push.');
  }

  // Переносит в текущую ветку один коммит из другой.
  cherryPick(args) {
    const { repo } = this;
    const name = args.find((a) => !a.startsWith('-'));
    const id = name && resolveRef(repo, name);
    if (!id) fail(`fatal: bad revision '${name ?? ''}'`, 'Напиши хеш коммита, который хочешь взять: git cherry-pick 4fb7f02. Хеш видно в git log --oneline имя-ветки.');
    this.requireClean('cherry-pick');
    const c = repo.commits[id];
    const before = headTree(repo);
    const { tree, conflicts } = mergeTrees(repo.commits[c.parents[0]]?.tree ?? {}, before, c.tree, 'HEAD', short(id));
    const title = c.msg.split('\n')[0];
    if (conflicts.length) fail([`error: could not apply ${short(id)}... ${title}`, ...conflicts.map((f) => `CONFLICT (content): Merge conflict in ${f}`)], 'Эти строки в твоей ветке уже другие. Симулятор вернул всё как было, перенеси правку руками.');
    if (!compareTrees(before, tree).length) fail('The previous cherry-pick is now empty, possibly due to conflict resolution.', 'Эти изменения в текущей ветке уже есть.');
    this.checkoutTree(before, tree);
    repo.index = { ...tree };
    const next = this.commit_(tree, c.msg, [headId(repo)]);
    setHead(repo, next);
    this.print(`[${currentBranch(repo)} ${short(next)}] ${title}`);
    this.stat(compareTrees(before, tree).map((f) => ({ ...f, before: before[f.path], after: tree[f.path] })));
    this.hint('Коммит скопирован в твою ветку. У копии новый хеш, а в старой ветке всё осталось как было.');
  }

  // Прячет несохранённые изменения и возвращает их обратно.
  stash(args) {
    const { repo } = this;
    repo.stash ??= [];
    const at = args.findIndex((a) => !a.startsWith('-'));
    const sub = at < 0 ? 'push' : args[at];
    const rest = args.filter((a, i) => i !== at);
    const label = (s, i) => `stash@{${i}}: ${s.msg}`;
    if (sub === 'list') {
      this.print(...repo.stash.map(label));
      if (!repo.stash.length) this.hint('Ничего не отложено.');
      return;
    }
    if (['pop', 'apply', 'drop', 'show'].includes(sub)) {
      const n = Number(/\d+/.exec(rest.find((a) => /^(stash@)?\{?\d+\}?$/.test(a)) ?? '0')[0]);
      const item = repo.stash[n];
      if (!item) fail(repo.stash.length ? `error: stash@{${n}} is not a valid reference` : 'No stash entries found.', 'Отложенных изменений нет. Список: git stash list.');
      if (sub === 'show') {
        this.stat(compareTrees(item.base, item.work).map((f) => ({ ...f, before: item.base[f.path], after: item.work[f.path] })));
        return;
      }
      const drop = () => {
        repo.stash.splice(n, 1);
        this.print(`Dropped refs/stash@{${n}} (${item.id})`);
      };
      if (sub === 'drop') {
        drop();
        this.hint('Отложенные изменения удалены.');
        return;
      }
      const work = this.work();
      const touched = compareTrees(item.base, item.work).map((f) => f.path);
      const st = status(repo, work);
      const dirty = [...st.staged, ...st.unstaged].map((f) => f.path).filter((f) => touched.includes(f));
      if (dirty.length) fail(['error: Your local changes to the following files would be overwritten by merge:', ...dirty.map((f) => `\t${f}`), 'Please commit your changes or stash them before you merge.', 'Aborting'], 'В этих файлах уже есть новые правки. Сначала сделай коммит.');
      const { tree, conflicts } = mergeTrees(item.base, headTree(repo), item.work, 'Updated upstream', 'Stashed changes');
      this.checkoutTree(headTree(repo), tree);
      for (const f of touched) if (!(f in headTree(repo)) && item.tracked.includes(f)) repo.index[f] = tree[f];
      if (conflicts.length) {
        this.print(...conflicts.map((f) => R(`CONFLICT (content): Merge conflict in ${f}`)), 'The stash entry is kept in case you need it again.');
        this.hint('Отложенная правка и новая версия меняют одно место. Открой файл, оставь нужный текст и убери маркеры.');
        return;
      }
      this.status([]);
      this.out = this.out.filter((l) => !l.startsWith('\u0001h'));
      if (sub === 'pop') drop();
      this.hint(sub === 'pop' ? 'Изменения вернулись в файлы, из списка отложенных они убраны.' : 'Изменения вернулись в файлы. В списке отложенных они тоже остались.');
      return;
    }
    if (!['push', 'save'].includes(sub)) fail(`fatal: subcommand wasn't specified; 'push' can't be assumed due to unexpected token '${sub}'`, 'Отложить: git stash. Вернуть: git stash pop. Список: git stash list.');
    if (!headId(repo)) fail('You do not have the initial commit yet', 'Сначала сделай первый коммит.');
    if (this.busy()) fail('error: could not write index', 'Сначала закончи слияние.');
    const work = this.work();
    const st = status(repo, work);
    const withNew = args.some((a) => a === '-u' || a === '--include-untracked');
    if (isClean(st) && !(withNew && st.untracked.length)) {
      this.print('No local changes to save');
      this.hint(st.untracked.length ? 'Новые файлы git stash не берёт. С ними: git stash -u.' : 'Откладывать нечего: новых изменений нет.');
      return;
    }
    const base = headTree(repo);
    const taken = Object.fromEntries(Object.entries(work).filter(([f]) => f in repo.index || (withNew && st.untracked.includes(f))));
    const m = args.findIndex((a) => a === '-m' || a === '--message');
    const cur = currentBranch(repo) ?? '(no branch)';
    const msg = m >= 0 && args[m + 1] ? `On ${cur}: ${args[m + 1]}` : `WIP on ${cur}: ${short(headId(repo))} ${repo.commits[headId(repo)].msg.split('\n')[0]}`;
    repo.stash.unshift({ id: makeId(`${msg}${this.world.now()}`), msg, base: { ...base }, work: taken, tracked: Object.keys(repo.index) });
    this.checkoutTree(taken, base);
    repo.index = { ...base };
    this.print(`Saved working directory and index state ${msg}`);
    this.hint(`Изменения спрятаны, папка чистая. Вернуть их: git stash pop.${!withNew && st.untracked.length ? ' Новые файлы остались на месте: их берёт только git stash -u.' : ''}`);
  }

  tag(args) {
    const { repo } = this;
    const names = args.filter((a, i) => !a.startsWith('-') && args[i - 1] !== '-m');
    if (args.includes('-d')) {
      if (!repo.tags[names[0]]) fail(`error: tag '${names[0]}' not found.`);
      delete repo.tags[names[0]];
      this.print(`Deleted tag '${names[0]}'`);
      return;
    }
    if (!names.length) {
      this.print(...Object.keys(repo.tags).sort());
      if (!this.out.length) this.hint('Тегов пока нет.');
      return;
    }
    const id = names[1] ? resolveRef(repo, names[1]) : headId(repo);
    if (!id) fail("fatal: Failed to resolve 'HEAD' as a valid ref.", 'Сначала сделай коммит.');
    if (repo.tags[names[0]]) fail(`fatal: tag '${names[0]}' already exists`);
    repo.tags[names[0]] = { id, msg: args.includes('-m') ? args[args.indexOf('-m') + 1] : null };
    this.hint(`Тег ${names[0]} приклеен к коммиту ${short(id)}. Отправить на GitHub: git push origin ${names[0]}.`);
  }

  // ---------- Удалённые репозитории ----------

  remote(args) {
    const { repo } = this;
    const [sub, name, url] = args.filter((a) => !a.startsWith('-'));
    if (!sub) {
      for (const [n, u] of Object.entries(repo.remotes)) {
        if (args.includes('-v')) this.print(`${n}\t${u} (fetch)`, `${n}\t${u} (push)`);
        else this.print(n);
      }
      if (!Object.keys(repo.remotes).length) this.hint('Удалённых репозиториев пока нет. Добавить: git remote add origin адрес.');
      return;
    }
    if (sub === 'add') {
      if (!name || !url) fail('usage: git remote add <name> <url>', 'Нужны имя и адрес: git remote add origin https://github.com/student/homework.git');
      if (repo.remotes[name]) fail(`error: remote ${name} already exists.`, `Имя ${name} уже занято. Посмотреть: git remote -v. Поменять адрес: git remote set-url ${name} новый-адрес.`);
      repo.remotes[name] = url;
      const found = this.hub.byUrl(url);
      this.hint(found ? `Адрес запомнен под именем ${name}. Файлы пока никуда не отправлены.` : 'Адрес записан, но на учебном GitHub такого репозитория нет. Проверь адрес.');
      return;
    }
    if (!repo.remotes[name]) fail(`error: No such remote '${name}'`, 'Такого имени нет. Список: git remote -v.');
    if (sub === 'remove' || sub === 'rm') {
      delete repo.remotes[name];
      for (const r of Object.keys(repo.refs)) if (r.startsWith(`${name}/`)) delete repo.refs[r];
    } else if (sub === 'set-url') {
      if (!url) fail('usage: git remote set-url <name> <newurl>');
      repo.remotes[name] = url;
      this.hint('Адрес обновлён.');
    } else if (sub === 'rename') {
      repo.remotes[url] = repo.remotes[name];
      delete repo.remotes[name];
    } else fail(`error: unknown subcommand: \`${sub}'`);
  }

  hubRepo(remote) {
    const url = this.repo.remotes[remote] ?? (this.hub.byUrl(remote) ? remote : null);
    if (!url) {
      fail([`fatal: '${remote}' does not appear to be a git repository`, 'fatal: Could not read from remote repository.', '', 'Please make sure you have the correct access rights', 'and the repository exists.'], `Адрес для ${remote} не задан. Сначала: git remote add ${remote} адрес-с-GitHub.`);
    }
    const hub = this.hub.byUrl(url);
    if (!hub) fail(['remote: Repository not found.', `fatal: repository '${url}' not found`], 'На GitHub нет репозитория с таким адресом. Создай его на сайте или исправь адрес: git remote set-url.');
    return [hub, url];
  }

  push(args) {
    const { repo } = this;
    const flags = args.filter((a) => a.startsWith('-'));
    const [remoteArg, ...refs] = args.filter((a) => !a.startsWith('-'));
    const cur = currentBranch(repo);
    const setUp = flags.some((f) => f === '-u' || f === '--set-upstream');
    const up = repo.upstream[cur];
    if (!remoteArg && !up) {
      if (!Object.keys(repo.remotes).length) fail(['fatal: No configured push destination.', 'Either specify the URL from the command-line or configure a remote repository using', '', '    git remote add <name> <url>'], 'Git не знает, куда отправлять. Сначала git remote add origin адрес.');
      fail([`fatal: The current branch ${cur} has no upstream branch.`, 'To push the current branch and set the remote as upstream, use', '', `    git push --set-upstream origin ${cur}`], `Первый раз ветку отправляют так: git push -u origin ${cur}. Потом хватит короткого git push.`);
    }
    const remote = remoteArg ?? up.split('/')[0];
    const [hub, url] = this.hubRepo(remote);
    if (!this.hub.canWrite(hub)) {
      fail([`remote: Permission to ${hub.full}.git denied to ${ME}.`, `fatal: unable to access '${url}': The requested URL returned error: 403`], 'Это чужой репозиторий, прав на запись нет. Сделай fork на сайте и отправляй в свой форк.');
    }
    const lines = [];
    const tags = flags.includes('--tags') ? Object.keys(repo.tags) : refs.filter((r) => !repo.branches[r] && repo.tags[r]);
    if (flags.includes('--delete') || flags.includes('-d')) {
      for (const b of refs) {
        if (!hub.branches[b]) fail(`error: unable to delete '${b}': remote ref does not exist`);
        delete hub.branches[b];
        delete repo.refs[`${remote}/${b}`];
        lines.push(` - [deleted]         ${b}`);
      }
      this.print(`To ${url}`, ...lines);
      return;
    }
    const branches = refs.length ? refs.filter((r) => !tags.includes(r)) : flags.includes('--tags') ? [] : flags.includes('--all') ? Object.keys(repo.branches) : [cur];
    for (const spec of branches) {
      const [src, dst = src] = spec.split(':');
      const id = src === 'HEAD' ? headId(repo) : repo.branches[src];
      if (!id) {
        fail([`error: src refspec ${src} does not match any`, `error: failed to push some refs to '${url}'`], Object.keys(repo.commits).length ? `Ветки ${src} у тебя нет. Посмотри имя: git branch.` : 'Отправлять нечего: ещё нет ни одного коммита. Сначала git add и git commit.');
      }
      const old = hub.branches[dst];
      if (old === id) {
        if (setUp) repo.upstream[src] = `${remote}/${dst}`;
        repo.refs[`${remote}/${dst}`] = id;
        continue;
      }
      const force = flags.some((f) => f === '-f' || f.startsWith('--force'));
      if (old && !isAncestor(repo, old, id) && !force) {
        fail([`To ${url}`, R(` ! [rejected]        ${src} -> ${dst} (${repo.commits[old] ? 'non-fast-forward' : 'fetch first'})`), `error: failed to push some refs to '${url}'`, 'hint: Updates were rejected because the remote contains work that you do not', 'hint: have locally. Use \'git pull\' before pushing again.'], 'На GitHub есть коммиты, которых нет у тебя. Сначала git pull, потом снова git push.');
      }
      copyCommits(repo, hub, id);
      hub.branches[dst] = id;
      repo.refs[`${remote}/${dst}`] = id;
      if (Object.keys(hub.branches).length === 1) hub.default = dst;
      if (setUp) repo.upstream[src] = `${remote}/${dst}`;
      lines.push(old ? ` ${force && !isAncestor(repo, old, id) ? '+' : ' '} ${short(old)}..${short(id)}  ${src} -> ${dst}` : ` * [new branch]      ${src} -> ${dst}`);
      if (setUp) lines.push(`branch '${src}' set up to track '${remote}/${dst}'.`);
    }
    for (const t of tags) {
      if (hub.tags[t]) continue;
      copyCommits(repo, hub, repo.tags[t].id);
      hub.tags[t] = { ...repo.tags[t] };
      lines.push(` * [new tag]         ${t} -> ${t}`);
    }
    if (!lines.length) {
      this.print('Everything up-to-date');
      this.hint('На GitHub уже есть все твои коммиты. Новые правки сначала нужно закоммитить.');
      return;
    }
    this.print('Enumerating objects, done.', 'Writing objects: 100%, done.', `To ${url}`, ...lines);
    this.hint(`Коммиты отправлены в ${hub.full}. Открой вкладку GitHub и посмотри.`);
  }

  /** Забирает новые коммиты в origin/…, рабочие файлы не трогает. */
  fetchFrom(remote, quiet = false) {
    const { repo } = this;
    const [hub, url] = this.hubRepo(remote);
    const lines = [];
    for (const [b, id] of Object.entries(hub.branches)) {
      const ref = `${remote}/${b}`;
      if (repo.refs[ref] === id) continue;
      copyCommits(hub, repo, id);
      lines.push(repo.refs[ref] ? `   ${short(repo.refs[ref])}..${short(id)}  ${b.padEnd(10)} -> ${ref}` : ` * [new branch]      ${b.padEnd(10)} -> ${ref}`);
      repo.refs[ref] = id;
    }
    for (const [t, v] of Object.entries(hub.tags)) if (!repo.tags[t]) {
      copyCommits(hub, repo, v.id);
      repo.tags[t] = { ...v };
      lines.push(` * [new tag]         ${t} -> ${t}`);
    }
    if (lines.length && !quiet) this.print(`From ${url.replace(/\.git$/, '')}`, ...lines);
    return lines.length;
  }
  fetch(args) {
    const names = args.includes('--all') ? Object.keys(this.repo.remotes) : [args.find((a) => !a.startsWith('-')) ?? (this.repo.upstream[currentBranch(this.repo)]?.split('/')[0] ?? 'origin')];
    let n = 0;
    for (const r of names) n += this.fetchFrom(r);
    this.hint(n ? `Новые коммиты скачаны, но твои файлы не изменились. Посмотреть: git log ${names[0]}/main --oneline. Влить: git merge ${names[0]}/main.` : 'Нового на GitHub нет.');
  }

  pull(args) {
    const { repo } = this;
    const [remoteArg, branchArg] = args.filter((a) => !a.startsWith('-'));
    const cur = currentBranch(repo);
    const up = repo.upstream[cur];
    if (!remoteArg && !up) {
      const remote = Object.keys(repo.remotes)[0];
      if (!remote) fail(['fatal: No remote repository specified.  Please, specify either a URL or a', 'remote name from which new revisions should be fetched.'], 'Удалённый репозиторий не подключён: git remote add origin адрес.');
      fail(['There is no tracking information for the current branch.', 'Please specify which branch you want to merge with.', '', `    git pull ${remote} ${cur}`], `Скажи, откуда брать: git pull ${remote} ${cur}.`);
    }
    const remote = remoteArg ?? up.split('/')[0];
    const b = branchArg ?? (up?.startsWith(`${remote}/`) ? up.slice(remote.length + 1) : cur);
    this.fetchFrom(remote);
    const id = repo.refs[`${remote}/${b}`];
    if (!id) fail(`fatal: couldn't find remote ref ${b}`, `На GitHub нет ветки ${b}.`);
    if (args.includes('--rebase') && headId(repo) && !isAncestor(repo, id, headId(repo))) return this.rebase([`${remote}/${b}`]);
    this.mergeCommit(id, `${remote}/${b}`);
    return undefined;
  }

  clone(args) {
    const [url, name] = args.filter((a) => !a.startsWith('-'));
    if (!url) fail('fatal: You must specify a repository to clone.', 'Нужен адрес: git clone https://github.com/student/homework.git');
    const hub = this.hub.byUrl(url);
    if (!hub) fail([`Cloning into '${name ?? base(url).replace(/\.git$/, '')}'...`, 'remote: Repository not found.', `fatal: repository '${url}' not found`], 'Проверь адрес: скопируй его на странице репозитория кнопкой Code.');
    if (hub.private && hub.owner !== ME) fail(['remote: Repository not found.', `fatal: repository '${url}' not found`], 'Это закрытый репозиторий, у тебя нет доступа.');
    const folder = name ?? hub.name;
    const path = resolve(this.world.cwd, folder);
    const exists = this.fs.get(path);
    if (exists && (exists.t === 'f' || Object.keys(exists.c).length || exists.git)) fail(`fatal: destination path '${folder}' already exists and is not an empty directory.`, 'Папка с таким именем уже есть. Склонируй в другое место или под другим именем: git clone адрес новое-имя.');
    this.fs.mkdir(path, true);
    this.root = path;
    this.repo = newRepo();
    this.fs.get(path).git = this.repo;
    this.repo.remotes.origin = url;
    this.print(`Cloning into '${folder}'...`);
    this.fetchFrom('origin', true);
    const id = hub.branches[hub.default];
    this.repo.head = { branch: hub.default };
    if (id) {
      this.repo.branches[hub.default] = id;
      this.repo.upstream[hub.default] = `origin/${hub.default}`;
      this.checkoutTree({}, hub.commits[id].tree);
      this.repo.index = { ...hub.commits[id].tree };
      this.print('Receiving objects: 100%, done.');
    } else this.print('warning: You appear to have cloned an empty repository.');
    this.hint(`Готово: репозиторий лежит в папке ${folder}, origin уже настроен. Зайди в неё: cd ${folder}.`);
    return this.out;
  }
}

// Рисунок веток для git log --graph. Дорожка это коммит, который ещё предстоит напечатать.
class Lanes {
  constructor() {
    this.open = [];
  }
  bars(from = 0, to = this.open.length) {
    return this.open.slice(from, to).map(() => '| ').join('');
  }
  // Две дорожки пришли к одному коммиту: справа налево сводим их вместе.
  join(id) {
    const out = [];
    const first = this.open.indexOf(id);
    for (let j = this.open.lastIndexOf(id); first >= 0 && j > first; j = this.open.lastIndexOf(id)) {
      out.push(R(`${this.bars(0, j - 1)}|/${this.bars(j + 1) ? ` ${this.bars(j + 1)}` : ''}`.trimEnd()));
      this.open.splice(j, 1);
    }
    return out;
  }
  place(id, merge) {
    if (!this.open.includes(id)) this.open.push(id);
    const i = this.open.indexOf(id);
    const row = this.open.map((_, k) => (k === i ? '* ' : '| ')).join('');
    return [R(row) + (merge ? '  ' : ''), R(this.bars()) + (merge ? '  ' : '')];
  }
  next({ id, parents: [a, b] }) {
    const i = this.open.indexOf(id);
    if (!a) this.open.splice(i, 1);
    else this.open[i] = a;
    if (!b) return [];
    const row = R(`${this.bars(0, i)}|\\ ${this.bars(i + 1)}`.trimEnd());
    this.open.splice(i + 1, 0, b);
    return [row];
  }
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function gitDate(time) {
  const d = new Date(time);
  const two = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  return `${DAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())} ${d.getFullYear()} ${off < 0 ? '-' : '+'}${two(Math.floor(Math.abs(off) / 60))}${two(Math.abs(off) % 60)}`;
}
