// Терминал: разбор строки и команды bash / PowerShell. Команду git выполняет git-cli.js.
import { B, C, GitFail, GIT_COMMANDS, HINT, R, runGit } from './git-cli.js';
import { HOME, VfsError, base, join, parent, resolve, split } from './fs.js';
import { compile, run as runCSharp } from './csharp/index.js';
import { makeId } from './git.js';
import { GitHub, HubError, ME } from './github.js';
import { closest } from './csharp/errors.js';

const ALIASES = {
  dir: 'ls', gci: 'ls', 'get-childitem': 'ls', chdir: 'cd', sl: 'cd', 'set-location': 'cd', cls: 'clear', 'clear-host': 'clear',
  type: 'cat', gc: 'cat', 'get-content': 'cat', del: 'rm', erase: 'rm', ri: 'rm', 'remove-item': 'rm', rd: 'rmdir', md: 'mkdir',
  copy: 'cp', 'copy-item': 'cp', move: 'mv', 'move-item': 'mv', ren: 'mv', 'rename-item': 'mv', 'get-location': 'pwd', gl: 'pwd',
  'write-output': 'echo', 'write-host': 'echo', 'new-item': 'ni', nano: 'edit', vim: 'edit', vi: 'edit', notepad: 'edit', code: 'edit',
  start: 'explore', open: 'explore', explorer: 'explore', ii: 'explore',
};
/** Список команд: его печатает help и показывает окно «Список команд» (js/panels/terminal.js). */
export const HELP = [
  ['Команды терминала', [
    '  pwd               показать, в какой папке ты сейчас',
    '  ls  (dir)         что лежит в папке; ls -a покажет и скрытое',
    '  cd папка          перейти в папку; cd .. выйти на уровень выше',
    '  mkdir папка       создать папку',
    '  touch файл  (ni)  создать пустой файл',
    '  cat файл  (type)  показать текст файла',
    '  echo "текст" > ф  записать текст в файл; >> дописать в конец',
    '  cp, mv, rm        копировать, переместить или переименовать, удалить',
    '  notepad файл      открыть файл в блокноте',
    '  clear             очистить экран',
  ]],
  ['Программы', [
    '  git help          команды Git',
    '  dotnet new console, dotnet run   создать и запустить проект C#',
    '  gh auth login     войти в GitHub из терминала',
    '  ssh-keygen        создать SSH-ключ',
  ]],
];
export const COMMANDS = ['pwd', 'ls', 'dir', 'cd', 'mkdir', 'touch', 'ni', 'cat', 'type', 'echo', 'rm', 'rmdir', 'mv', 'cp', 'clear', 'cls', 'history', 'tree', 'whoami', 'help', 'git', 'dotnet', 'gh', 'ssh-keygen', 'ssh', 'notepad', 'code', 'nano'];

const GITIGNORE = `## Файлы, которые создаёт сборка .NET
bin/
obj/

## Личные настройки редакторов
.vs/
*.user

## Журналы
*.log
`;

class ShellFail extends Error {
  constructor(message, hint = '') {
    super(message);
    this.hint = hint;
  }
}

/** Делит строку на команды и слова с учётом кавычек. */
export function parseLine(line) {
  const commands = [{ words: [], redirect: null }];
  let word = null;
  let quote = null;
  const cur = () => commands.at(-1);
  const push = () => {
    if (word === null) return;
    const c = cur();
    if (c.redirect && c.redirect.file === null) c.redirect.file = word;
    else c.words.push(word);
    word = null;
  };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && /["\\$]/.test(line[i + 1] ?? '')) word += line[++i];
      else word += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      word ??= '';
    } else if (/\s/.test(ch)) push();
    else if (ch === '>' ) {
      push();
      const append = line[i + 1] === '>';
      if (append) i++;
      cur().redirect = { file: null, append };
    } else if ((ch === '&' && line[i + 1] === '&') || ch === ';') {
      push();
      if (ch === '&') i++;
      commands.push({ words: [], redirect: null, and: ch === '&' });
    } else if (ch === '|') throw new ShellFail('Соединять команды знаком | симулятор не умеет.', 'Выполни команды по одной.');
    else if ('“”«»„'.includes(ch)) throw new ShellFail(`Символ ${ch} это «красивая» кавычка, терминал её не понимает.`, 'Нужны прямые кавычки ". Они стоят на клавише с буквой Э в английской раскладке.');
    else word = (word ?? '') + ch;
  }
  if (quote) throw new ShellFail(`Не хватает закрывающей кавычки ${quote}`, 'Настоящий терминал в этом месте показал бы > и ждал продолжения. Закрой кавычку и повтори.');
  push();
  for (const c of commands) if (c.redirect && !c.redirect.file) throw new ShellFail("bash: syntax error near unexpected token `newline'", 'После > нужно имя файла: echo "текст" > файл.txt');
  return { commands: commands.filter((c) => c.words.length || c.redirect) };
}

export class Shell {
  constructor(world) {
    this.world = world;
    this.kind = 'bash';
    this.pending = null;
  }
  get ps() {
    return this.kind === 'powershell';
  }

  prompt() {
    const { cwd, fs } = this.world;
    const root = fs.repoRoot(cwd);
    const repo = root && fs.get(root).git;
    const branch = repo ? repo.head.branch ?? repo.head.id.slice(0, 7) : '';
    const state = repo?.merging ? '|MERGING' : repo?.rebasing ? '|REBASE' : '';
    return { path: this.world.show(cwd), branch: branch + state };
  }

  /** Выполняет введённую строку. Возвращает { lines, ok, clear, open, explore, waiting }. */
  run(line) {
    const result = { lines: [], ok: true };
    if (this.pending) return this.feed(line, result);
    if (!line.trim()) return result;
    try {
      for (const c of parseLine(line).commands) {
        if (c.and && !result.ok) break;
        this.one(c, result);
      }
    } catch (e) {
      this.catch(e, result);
    }
    this.world.commandDone(line.trim(), result.ok, result.lines);
    return result;
  }

  catch(e, result) {
    result.ok = false;
    if (e instanceof ShellFail) result.lines.push(R(e.message));
    else if (e instanceof GitFail) result.lines.push(...e.lines);
    else if (e instanceof VfsError) {
      const text = { ENOENT: 'No such file or directory', EEXIST: 'File exists', ENOTDIR: 'Not a directory', EISDIR: 'Is a directory', EINVAL: 'Invalid argument' }[e.code];
      const ru = { ENOENT: 'Такого файла или папки нет. Посмотри, что есть рядом: ls.', EEXIST: 'Такое имя уже занято.', ENOTDIR: 'Это файл, а не папка.', EISDIR: 'Это папка, а не файл.', EINVAL: 'Так сделать нельзя.' }[e.code];
      result.lines.push(R(`${e.path}: ${text}`));
      e.hint ||= ru;
    } else throw e;
    if (e.hint) result.lines.push(HINT(e.hint));
  }

  one({ words, redirect }, result) {
    const name = words[0] ?? '';
    const lower = name.toLowerCase();
    const cmd = Object.hasOwn(ALIASES, lower) ? ALIASES[lower] : lower;
    const args = words.slice(1);
    let lines;
    try {
      if (cmd === 'git') lines = runGit(this.world, args);
      else if (Object.hasOwn(this.table, cmd)) lines = this.table[cmd].call(this, args, result, name) ?? [];
      else if (!name) lines = [];
      else return void this.unknown(name);
    } finally {
      this.world.touch();
    }
    if (redirect) {
      const path = resolve(this.world.cwd, redirect.file);
      const text = lines.filter((l) => !l.startsWith('\u0001h')).map(strip).join('\n');
      const old = redirect.append && this.world.fs.isFile(path) ? this.world.fs.read(path) : '';
      const glue = old && !old.endsWith('\n') ? '\n' : '';
      this.world.fs.write(path, old + glue + (cmd === 'echo' || text ? `${text}\n` : ''));
      this.world.touch();
      result.lines.push(HINT(redirect.append ? `Строка дописана в конец файла ${redirect.file}.` : `Текст записан в файл ${redirect.file}. Прежнее содержимое, если было, заменено.`));
      return undefined;
    }
    result.lines.push(...lines);
    return undefined;
  }

  unknown(name) {
    const near = closest(name, COMMANDS, 2);
    const say = this.ps
      ? `${name} : The term '${name}' is not recognized as the name of a cmdlet, function, script file, or operable program.`
      : `bash: ${name}: command not found`;
    let hint = near ? `Такой команды нет. Возможно, ты хотел ${near}?` : 'Такой команды нет. Список доступных: help.';
    if (/^[а-яё]/i.test(name)) hint = 'Команды пишут английскими буквами. Переключи раскладку клавиатуры.';
    if (/^(console|int|string|using)\b/i.test(name)) hint = 'Это код на C#. Он пишется в файле программы, а не в терминале.';
    if (GIT_COMMANDS.includes(name.toLowerCase())) hint = `Команды Git начинаются со слова git: git ${name.toLowerCase()}.`;
    throw new ShellFail(say, hint);
  }

  // Имя пути в сообщениях: как ввёл пользователь.
  path(arg) {
    return resolve(this.world.cwd, arg);
  }
  need(args, usage) {
    if (!args.length) throw new ShellFail(`${usage.split(' ')[0]}: missing operand`, `Нужно так: ${usage}`);
  }
  noEntry(cmd, arg) {
    const path = this.path(arg);
    const siblings = this.world.fs.isDir(parent(path)) ? this.world.fs.list(parent(path), true).map((i) => i.name) : [];
    const near = closest(base(path), siblings, 3);
    const text = this.ps ? `${cmd} : Cannot find path '${this.world.show(path)}' because it does not exist.` : `${cmd === 'cd' ? 'bash: cd' : cmd}: ${arg}: No such file or directory`;
    return new ShellFail(text, `Здесь нет «${base(path)}».${near ? ` Возможно, нужно ${near}.` : ' Посмотри, что есть рядом: ls.'}`);
  }

  table = {
    pwd() {
      return this.ps ? ['', 'Path', '----', this.world.show(this.world.cwd), ''] : [this.world.show(this.world.cwd, true)];
    },

    ls(args) {
      const { fs } = this.world;
      const flags = args.filter((a) => a.startsWith('-')).join('').toLowerCase();
      const names = args.filter((a) => !a.startsWith('-') && !/^\/[a-z]$/i.test(a));
      const all = /a|force/.test(flags) || args.includes('/a');
      const target = this.path(names[0] ?? '.');
      const node = fs.get(target);
      if (!node) throw this.noEntry('ls', names[0]);
      if (node.t === 'f') return [names[0]];
      const items = fs.list(target, all);
      if (this.ps) {
        if (!items.length) return [];
        return ['', `    Directory: ${this.world.show(target)}`, '', 'Mode                 Length Name', '----                 ------ ----', ...items.map((i) => `${i.type === 'dir' ? 'd-----' : '-a----'}        ${String(i.type === 'dir' ? '' : i.size).padStart(13)} ${i.name}`), ''];
      }
      const label = (i) => (i.type === 'dir' ? C(`${i.name}/`) : i.name);
      if (/l/.test(flags)) return items.map((i) => `${i.type === 'dir' ? 'drwxr-xr-x' : '-rw-r--r--'} student ${String(i.size).padStart(6)} ${label(i)}`);
      if (!items.length) {
        const hidden = fs.list(target, true).length;
        return [HINT(hidden ? 'Видимых файлов нет, но есть скрытые: ls -a.' : 'Папка пустая.')];
      }
      return [items.map(label).join('  ')];
    },

    cd(args) {
      const { fs } = this.world;
      if (args.length > 1) throw new ShellFail('bash: cd: too many arguments', `Если в имени папки есть пробел, возьми его в кавычки: cd "${args.join(' ')}"`);
      const arg = args[0] ?? '~';
      const target = arg === '-' ? this.world.oldCwd ?? this.world.cwd : this.path(arg);
      const node = fs.get(target);
      if (!node) throw /^cd\.\.$/.test(arg) ? new ShellFail('bash: cd..: command not found', 'Нужен пробел: cd ..') : this.noEntry('cd', arg);
      if (node.t !== 'd') throw new ShellFail(`bash: cd: ${arg}: Not a directory`, 'Это файл. Перейти можно только в папку, а файл показывает команда cat.');
      this.world.oldCwd = this.world.cwd;
      this.world.cwd = target;
      return [];
    },
    'cd..'() {
      if (!this.ps) throw new ShellFail('bash: cd..: command not found', 'Нужен пробел: cd ..');
      return this.table.cd.call(this, ['..']);
    },

    mkdir(args) {
      const deep = args.includes('-p');
      const names = args.filter((a) => !a.startsWith('-'));
      this.need(names, 'mkdir имя-папки');
      for (const n of names) {
        const path = this.path(n);
        if (this.world.fs.get(path) && !deep) throw new ShellFail(`mkdir: cannot create directory '${n}': File exists`, 'Папка или файл с таким именем уже есть.');
        if (!deep && !this.ps && !this.world.fs.get(parent(path))) throw new ShellFail(`mkdir: cannot create directory '${n}': No such file or directory`, 'Папки выше ещё нет. Создать всю цепочку сразу: mkdir -p.');
        this.world.fs.mkdir(path, deep || this.ps);
      }
      return names.length > 1 && !names.some((n) => n.includes(' ')) ? [HINT(`Создано папок: ${names.length}. Для одного имени из двух слов нужны кавычки.`)] : [];
    },

    touch(args, _result, name) {
      this.need(args, 'touch имя-файла.txt');
      for (const n of args.filter((a) => !a.startsWith('-'))) {
        const path = this.path(n);
        if (!this.world.fs.get(parent(path))) throw this.noEntry('touch', n);
        if (!this.world.fs.get(path)) this.world.fs.write(path, '');
      }
      return this.ps && name === 'touch' ? [HINT('В настоящем PowerShell команды touch нет. Там пиши: ni имя-файла.txt')] : [];
    },
    ni(args) {
      const isDir = args.some((a) => /^(directory|dir)$/i.test(a));
      const names = args.filter((a) => !a.startsWith('-') && !/^(directory|dir|file)$/i.test(a));
      this.need(names, 'ni имя-файла.txt');
      for (const n of names) {
        const path = this.path(n);
        if (this.world.fs.get(path)) throw new ShellFail(`ni : The file '${this.world.show(path)}' already exists.`, 'Такое имя уже занято.');
        if (isDir) this.world.fs.mkdir(path, true);
        else this.world.fs.write(path, '');
      }
      return this.ps ? [] : [HINT('ni это команда PowerShell. В bash для этого есть touch.')];
    },

    cat(args) {
      this.need(args, 'cat имя-файла.txt');
      return args.filter((a) => !a.startsWith('-')).flatMap((n) => {
        const node = this.world.fs.get(this.path(n));
        if (!node) throw this.noEntry('cat', n);
        if (node.t === 'd') throw new ShellFail(`cat: ${n}: Is a directory`, 'Это папка. Её содержимое показывает команда ls.');
        if (node.text.startsWith('data:image/')) return [HINT('Это картинка, а не текст. Посмотри её во вкладке «Папки».')];
        return node.text ? node.text.replace(/\n$/, '').split('\n') : [HINT('Файл пустой.')];
      });
    },
    echo(args) {
      return [args.filter((a, i) => !(i === 0 && a === '-e')).join(' ')];
    },

    rm(args) {
      const flags = args.filter((a) => a.startsWith('-')).join('').toLowerCase();
      const names = args.filter((a) => !a.startsWith('-'));
      this.need(names, 'rm имя-файла.txt');
      for (const n of names) {
        const path = this.path(n);
        const node = this.world.fs.get(path);
        if (n === '.git' || n === './.git') {
          const dir = this.world.fs.get(this.world.cwd);
          if (!dir.git) throw this.noEntry('rm', n);
          if (!flags.includes('r')) throw new ShellFail("rm: cannot remove '.git': Is a directory");
          delete dir.git;
          return [HINT('Папка .git удалена вместе со всей историей. Теперь это обычная папка.')];
        }
        if (!node) {
          if (flags.includes('f')) continue;
          throw this.noEntry('rm', n);
        }
        if (node.t === 'd' && !flags.includes('r')) throw new ShellFail(`rm: cannot remove '${n}': Is a directory`, `Это папка. Удалить её вместе с содержимым: rm -r ${n}. Осторожно: корзины у терминала нет.`);
        if (`${this.world.cwd}/`.startsWith(`${path}/`)) throw new ShellFail(`rm: refusing to remove '${n}'`, 'Нельзя удалить папку, внутри которой ты стоишь. Сначала выйди: cd ..');
        this.world.fs.remove(path);
      }
      return [];
    },
    rmdir(args) {
      this.need(args, 'rmdir имя-папки');
      for (const n of args) {
        const node = this.world.fs.get(this.path(n));
        if (!node) throw this.noEntry('rmdir', n);
        if (node.t === 'f') throw new ShellFail(`rmdir: failed to remove '${n}': Not a directory`, 'Это файл, для него есть rm.');
        if (Object.keys(node.c).length || node.git) throw new ShellFail(`rmdir: failed to remove '${n}': Directory not empty`, `rmdir удаляет только пустые папки. С содержимым: rm -r ${n}`);
        this.world.fs.remove(this.path(n));
      }
      return [];
    },

    mv(args) {
      return this.transfer('mv', args);
    },
    cp(args) {
      return this.transfer('cp', args);
    },

    clear(_args, result) {
      result.clear = true;
      return [];
    },
    history() {
      return this.world.history.map((h, i) => `${String(i + 1).padStart(4)}  ${h}`);
    },
    whoami() {
      return ['student'];
    },
    tree() {
      const out = ['.'];
      const walk = (path, prefix) => {
        const items = this.world.fs.list(path);
        items.forEach((i, k) => {
          const last = k === items.length - 1;
          out.push(`${prefix}${last ? '└── ' : '├── '}${i.type === 'dir' ? C(i.name) : i.name}`);
          if (i.type === 'dir') walk(join(path, i.name), prefix + (last ? '    ' : '│   '));
        });
      };
      walk(this.world.cwd, '');
      return out;
    },
    edit(args, result, name) {
      if (!args.length || args[0] === '.') {
        result.explore = this.world.cwd;
        return [HINT('Папка открыта в проводнике.')];
      }
      const path = this.path(args[0]);
      if (this.world.fs.isDir(path)) {
        result.explore = path;
        return [];
      }
      if (!this.world.fs.get(path)) this.world.fs.write(path, '');
      result.open = path;
      return [HINT(`Файл открыт в блокноте${name === 'nano' || name === 'vim' ? ' (в симуляторе он заменяет редактор терминала)' : ''}. Измени текст и нажми «Сохранить».`)];
    },
    explore(args, result) {
      result.explore = this.path(args[0] ?? '.');
      if (!this.world.fs.isDir(result.explore)) throw this.noEntry('explorer', args[0]);
      return [];
    },
    help: () => HELP.flatMap(([title, lines]) => [B(title), ...lines]),

    dotnet(args, result) {
      return this.dotnet(args, result);
    },
    gh(args) {
      return this.gh(args);
    },
    'ssh-keygen'(args) {
      const { fs, cfg } = this.world;
      const file = join(HOME, '.ssh', 'id_ed25519');
      const c = args.indexOf('-C');
      const mail = c >= 0 && args[c + 1] ? args[c + 1] : cfg.email || 'student@example.com';
      if (fs.get(file)) throw new ShellFail(`${this.world.show(file)} already exists.`, 'Ключ уже создан. Его открытая часть лежит в ~/.ssh/id_ed25519.pub.');
      fs.mkdir(join(HOME, '.ssh'), true);
      fs.write(file, '(закрытый ключ: никому его не показывай и не отправляй)\n');
      const body = makeId(`${mail}${this.world.now()}`);
      fs.write(`${file}.pub`, `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI${body} ${mail}\n`);
      return ['Generating public/private ed25519 key pair.', `Your identification has been saved in ${this.world.show(file)}`, `Your public key has been saved in ${this.world.show(`${file}.pub`)}`, 'The key fingerprint is:', `SHA256:${body.slice(0, 32)} ${mail}`,
        HINT('Создана пара ключей. Файл с .pub открытый, его текст вставляют на GitHub. Второй файл закрытый. Настоящая команда ещё спросит, куда сохранить ключ и какой поставить пароль: можно просто нажимать Enter.')];
    },
    ssh(args) {
      if (!args.includes('git@github.com')) throw new ShellFail('usage: ssh -T git@github.com', 'В курсе эта команда нужна только для проверки ключа: ssh -T git@github.com');
      const { fs, hub } = this.world;
      const pub = join(HOME, '.ssh', 'id_ed25519.pub');
      const known = fs.isFile(pub) && hub.keys.some((k) => k.key.trim() === fs.read(pub).trim());
      if (!known) throw new ShellFail('git@github.com: Permission denied (publickey).', fs.isFile(pub) ? 'Ключ есть, но GitHub его не знает. Скопируй текст из ~/.ssh/id_ed25519.pub и добавь на GitHub: Настройки, SSH-ключи.' : 'Ключа ещё нет. Создай его: ssh-keygen -t ed25519 -C "почта"');
      return [`Hi ${ME}! You've successfully authenticated, but GitHub does not provide shell access.`, HINT('GitHub узнал твой ключ. Теперь можно пользоваться адресами вида git@github.com:…')];
    },
  };

  // ---------- GitHub CLI ----------

  gh(args) {
    const { cfg, hub } = this.world;
    const [what, sub] = args;
    const flag = (...names) => {
      const i = args.findIndex((a) => names.includes(a.split('=')[0]));
      return i < 0 ? null : args[i].includes('=') ? args[i].split('=').slice(1).join('=') : args[i + 1] ?? '';
    };
    if (what === '--version') return ['gh version 2.62.0'];
    if (!what || what === 'help' || what === '--help') return ['Команды: gh auth login, gh auth status, gh repo create, gh pr create'];
    if (what === 'auth' && sub === 'login') {
      cfg.gh = true;
      return ['? What account do you want to log into? GitHub.com', '? What is your preferred protocol for Git operations? HTTPS', '? How would you like to authenticate GitHub CLI? Login with a web browser', `\u2713 Logged in as ${ME}`, HINT('Настоящая команда задаёт вопросы и открывает браузер, где нужно подтвердить вход. После этого git push пароль не спрашивает.')];
    }
    if (what === 'auth' && sub === 'status') {
      if (!cfg.gh) throw new ShellFail('You are not logged into any GitHub hosts. To log in, run: gh auth login', 'Сначала войди: gh auth login.');
      return ['github.com', `  \u2713 Logged in to github.com account ${ME}`];
    }
    if (!cfg.gh) throw new ShellFail('To get started with GitHub CLI, please run:  gh auth login', 'Программа gh ещё не знает, кто ты. Войди: gh auth login.');
    const here = this.world.repoAt(this.world.cwd);
    try {
      if (what === 'repo' && sub === 'create') {
        const name = args[2] && !args[2].startsWith('-') ? args[2] : here && base(here.root);
        if (!args.some((a) => /^--(public|private)$/.test(a))) throw new ShellFail('`--public`, `--private`, or `--internal` required when not running interactively', 'Скажи, кто увидит репозиторий: добавь --public или --private.');
        const repo = hub.createRepo({ name, private: args.includes('--private') });
        const url = GitHub.url(repo);
        const out = [`\u2713 Created repository ${repo.full} on GitHub`, `  https://github.com/${repo.full}`];
        if (flag('--source') !== null) {
          if (!here) throw new ShellFail('current directory is not a git repository', 'Сначала git init и первый коммит.');
          here.repo.remotes[flag('--remote') || 'origin'] = url;
          out.push(`\u2713 Added remote ${url}`);
          if (args.includes('--push')) out.push(...runGit(this.world, ['push', '-u', 'origin', here.repo.head.branch]));
        }
        return out;
      }
      if (what === 'pr' && sub === 'create') {
        if (!here) throw new ShellFail('not a git repository', 'Перейди в папку проекта.');
        const target = hub.byUrl(here.repo.remotes.origin);
        if (!target) throw new ShellFail('no git remotes found', 'Репозиторий не связан с GitHub: git remote add origin адрес.');
        const branch = here.repo.head.branch;
        if (!target.branches[branch]) throw new ShellFail('aborted: you must first push the current branch to a remote', `Сначала отправь ветку: git push -u origin ${branch}`);
        const pull = hub.createPull({ repo: target.full, base: flag('--base', '-B') || target.default, head: branch, title: flag('--title', '-t') ?? '', body: flag('--body', '-b') ?? '' });
        return [`Creating pull request for ${branch} into ${pull.base} in ${target.full}`, '', `https://github.com/${target.full}/pull/${pull.n}`, HINT('Pull Request создан. Он уже виден на вкладке GitHub.')];
      }
    } catch (e) {
      if (e instanceof HubError) throw new ShellFail('GraphQL: request failed', e.message);
      throw e;
    }
    throw new ShellFail(`unknown command "${what} ${sub ?? ''}" for "gh"`, 'В симуляторе есть gh auth login, gh repo create и gh pr create.');
  }

  transfer(cmd, args) {
    const names = args.filter((a) => !a.startsWith('-'));
    if (names.length < 2) throw new ShellFail(`${cmd}: missing destination file operand`, `Нужны два имени: ${cmd} откуда куда`);
    const { fs } = this.world;
    const target = names.at(-1);
    for (const n of names.slice(0, -1)) {
      const from = this.path(n);
      const node = fs.get(from);
      if (!node) throw this.noEntry(cmd, n);
      let to = this.path(target);
      if (fs.isDir(to)) to = join(to, base(from));
      else if (names.length > 2) throw new ShellFail(`${cmd}: target '${target}' is not a directory`);
      if (cmd === 'cp' && node.t === 'd' && !args.some((a) => /^-r/i.test(a) || /^-recurse$/i.test(a))) throw new ShellFail(`cp: -r not specified; omitting directory '${n}'`, 'Чтобы скопировать папку целиком, добавь ключ -r.');
      if (!fs.get(parent(to))) throw this.noEntry(cmd, target);
      if (fs.isFile(to) && to !== from) fs.remove(to);
      if (cmd === 'cp') fs.copy(from, to);
      else {
        if (`${this.world.cwd}/`.startsWith(`${from}/`)) throw new ShellFail(`mv: cannot move '${n}': Device or resource busy`, 'Сначала выйди из этой папки: cd ..');
        fs.move(from, to);
      }
    }
    return [];
  }

  // ---------- dotnet ----------

  dotnet(args, result) {
    const { fs, cwd } = this.world;
    const [cmd, what] = args;
    if (!cmd || cmd === '--help' || cmd === 'help') return ['Команды: dotnet new console, dotnet run, dotnet build, dotnet --version'];
    if (cmd === '--version') return ['10.0.100'];
    if (cmd === 'new') {
      if (what === 'gitignore') {
        const file = join(cwd, '.gitignore');
        if (fs.get(file) && !args.includes('--force')) throw new ShellFail('Creating this template will make changes to existing files:\n  Overwrite   ./.gitignore', 'Файл .gitignore здесь уже есть. Открой его и допиши нужные строки.');
        fs.write(file, GITIGNORE);
        return ['The template "dotnet gitignore file" was created successfully.', HINT('В папке появился файл .gitignore с правилами для проектов .NET. Настоящий файл длиннее, главное в нём то же: bin/ и obj/.')];
      }
      if (what !== 'console') throw new ShellFail(`No templates or subcommands found matching: '${what ?? ''}'.`, 'Для нашего курса нужны шаблоны console и gitignore: dotnet new console');
      const at = args.findIndex((a) => ['-o', '-n', '--output', '--name'].includes(a));
      const folder = at > 0 ? args[at + 1] : null;
      const path = folder ? join(cwd, folder) : cwd;
      const name = base(path);
      if (fs.get(join(path, 'Program.cs'))) throw new ShellFail('Creating this template will make changes to existing files: Program.cs', 'Здесь уже есть проект. Создай новую папку или укажи имя: dotnet new console -o Имя');
      fs.mkdir(path, true);
      fs.write(join(path, 'Program.cs'), '// See https://aka.ms/new-console-template for more information\nConsole.WriteLine("Hello, World!");\n');
      fs.write(join(path, `${name}.csproj`), '<Project Sdk="Microsoft.NET.Sdk">\n\n  <PropertyGroup>\n    <OutputType>Exe</OutputType>\n    <TargetFramework>net10.0</TargetFramework>\n    <ImplicitUsings>enable</ImplicitUsings>\n    <Nullable>enable</Nullable>\n  </PropertyGroup>\n\n</Project>\n');
      fs.mkdir(join(path, 'obj'), true);
      fs.write(join(path, 'obj', 'project.assets.json'), '{}\n');
      return ['The template "Console App" was created successfully.', '', 'Processing post-creation actions...', 'Restore succeeded.', HINT(`Появились файлы Program.cs (код) и ${name}.csproj (описание проекта).${folder ? ` Перейди в проект: cd ${folder}.` : ' Запустить: dotnet run.'}`)];
    }
    if (cmd === 'run' || cmd === 'build') {
      const project = fs.list(cwd).find((i) => i.name.endsWith('.csproj'));
      if (!project) throw new ShellFail(cmd === 'run' ? "Couldn't find a project to run. Ensure a project exists in the current directory." : 'MSBUILD : error MSB1003: Specify a project or solution file.', 'В этой папке нет файла .csproj. Перейди в папку проекта: cd имя-проекта.');
      const src = this.sources(cwd);
      if (!src.length) throw new ShellFail('error CS5001: Program does not contain a static \'Main\' method suitable for an entry point', 'В проекте нет файла Program.cs.');
      const { error, program } = compile(src);
      if (error) {
        throw new ShellFail(`${this.world.show(join(cwd, error.file ?? src[0].name))}(${error.line},${error.col}): error ${error.code || 'CS1525'}: ${error.message}\n\nThe build failed. Fix the build errors and run again.`, src.length > 1 ? `Ошибка в файле ${error.file ?? src[0].name}, строка ${error.line}.${error.hint ? ` ${error.hint}` : ''}` : `Ошибка в строке ${error.line}.${error.hint ? ` ${error.hint}` : ''}`);
      }
      const name = project.name.replace('.csproj', '');
      const bin = join(cwd, 'bin', 'Debug', 'net10.0');
      fs.mkdir(bin, true);
      fs.write(join(bin, `${name}.dll`), '(скомпилированная программа)\n');
      if (cmd === 'build') return [`  ${name} -> ${this.world.show(join(bin, `${name}.dll`))}`, '', `Build succeeded.`, `    ${program.warnings.length} Warning(s)`, '    0 Error(s)'];
      this.pending = { src, inputs: [], shown: 0 };
      this.advance(result);
      return [];
    }
    throw new ShellFail(`Could not execute because the specified command '${cmd}' was not found.`, 'В симуляторе есть dotnet new console, dotnet run и dotnet build.');
  }

  /** Все файлы .cs проекта, как их собирает настоящий dotnet: и во вложенных папках, кроме bin и obj. */
  sources(root) {
    const { fs } = this.world;
    const found = [];
    const walk = (dir, prefix) => {
      for (const i of fs.list(dir)) {
        if (i.type === 'dir' && !(prefix === '' && /^(bin|obj)$/i.test(i.name))) walk(join(dir, i.name), `${prefix}${i.name}/`);
        else if (i.name.endsWith('.cs')) found.push({ name: prefix + i.name, text: fs.read(join(dir, i.name)) });
      }
    };
    walk(root, '');
    return found.sort((a, b) => (b.name === 'Program.cs') - (a.name === 'Program.cs'));
  }

  // Программа ждёт ввод: строка терминала уходит в Console.ReadLine().
  feed(line, result) {
    this.pending.inputs.push(line);
    this.advance(result, true);
    this.world.touch();
    return result;
  }
  advance(result, fromInput = false) {
    const p = this.pending;
    const r = runCSharp(p.src, { inputs: p.inputs });
    const fresh = r.pieces.slice(p.shown).filter((x, i) => !(fromInput && i === 0 && x.k === 'in'));
    p.shown = r.pieces.length;
    let text = '';
    for (const x of fresh) if (x.k === 'out') text += x.text;
    if (text) result.lines.push(...text.replace(/\n$/, '').split('\n'));
    if (r.needInput) {
      result.waiting = true;
      if (!fromInput) result.lines.push(HINT('Программа ждёт ввод. Напиши значение и нажми Enter.'));
      return;
    }
    this.pending = null;
    if (r.error) {
      result.ok = false;
      result.lines.push(R(`Unhandled exception. ${r.error.code}: ${r.error.message}`), R(`   at Program.Main() in ${r.error.file ?? 'Program.cs'}:line ${r.error.line}`), ...(r.error.hint ? [HINT(r.error.hint)] : []));
    }
  }
  interrupt() {
    this.pending = null;
  }

  // ---------- Автодополнение по Tab ----------

  complete(line) {
    const m = /(?:^|\s)("?)([^\s"]*)$/.exec(line);
    const word = m[2];
    const words = line.trimStart().split(/\s+/);
    const first = words.length === 1;
    let options;
    if (first) options = COMMANDS.filter((c) => c.startsWith(word)).map((c) => `${c} `);
    else if (words[0] === 'git' && words.length === 2) options = GIT_COMMANDS.filter((c) => c.startsWith(word)).map((c) => `${c} `);
    else {
      const slash = word.lastIndexOf('/') + 1;
      const folder = resolve(this.world.cwd, word.slice(0, slash) || '.');
      const part = word.slice(slash);
      const onlyDirs = words[0] === 'cd';
      options = this.world.fs.isDir(folder)
        ? this.world.fs.list(folder, part.startsWith('.')).filter((i) => i.name.toLowerCase().startsWith(part.toLowerCase()) && (!onlyDirs || i.type === 'dir'))
          .map((i) => word.slice(0, slash) + (i.name.includes(' ') ? `"${i.name}"` : i.name) + (i.type === 'dir' ? '/' : ' '))
        : [];
      if (words[0] === 'git' && /^(switch|checkout|merge|branch|rebase|push|pull|log)$/.test(words[1])) {
        const root = this.world.fs.repoRoot(this.world.cwd);
        const repo = root && this.world.fs.get(root).git;
        if (repo) {
          const refs = [...Object.keys(repo.branches), ...(/push|pull/.test(words[1]) ? Object.keys(repo.remotes) : Object.keys(repo.refs))];
          options = [...refs.filter((r) => r.startsWith(word)).map((r) => `${r} `), ...(words[1] === 'checkout' ? options : [])];
        }
      }
    }
    const head = line.slice(0, line.length - word.length);
    if (!options.length) return { line, options: [] };
    if (options.length === 1) return { line: head + options[0], options: [] };
    let common = options[0];
    for (const o of options) while (!o.startsWith(common)) common = common.slice(0, -1);
    return { line: head + (common.length > word.length ? common : word), options: options.map((o) => o.trim()) };
  }
}

export const strip = (s) => s.replace(/\u0001\w+\u0002|\u0003/g, '');
export { HOME, split };
