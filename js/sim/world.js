// Учебный «компьютер»: диск, терминал и GitHub вместе. Его видят все окна симулятора.
import { HOME, Vfs, base, join, resolve } from './fs.js';
import { GitHub } from './github.js';
import { Shell } from './shell.js';
import { diagramXml, emptyGraph, pictureUrl, readDiagram } from './drawio.js';
import { checkFlow } from './flow-run.js';
import { addCommit, compareTrees, fileState, headId, isAncestor, resolveRef, short, status } from './git.js';

export class World {
  constructor(data = null) {
    this.listeners = new Set();
    this.load(data);
  }

  load(data) {
    this.fs = new Vfs(data?.root && structuredClone(data.root));
    this.cwd = data?.cwd ?? HOME;
    this.oldCwd = null;
    this.cfg = { ...(data?.cfg ?? { name: 'Student', email: 'student@example.com' }) };
    this.clock = data?.clock ?? 0;
    this.hub = new GitHub(data?.hub && structuredClone(data.hub), () => this.now());
    this.history = [...(data?.history ?? [])];
    this.log = [];
    this.done = [...(data?.done ?? [])];
    this.diagram = structuredClone(data?.diagram ?? newDiagram());
    this.shell = new Shell(this);
  }
  snapshot() {
    return { root: this.fs.root, cwd: this.cwd, cfg: this.cfg, clock: this.clock, hub: this.hub.d, history: this.history.slice(-50), done: this.done, diagram: this.diagram };
  }
  restore(data) {
    const kind = this.shell.kind;
    this.load(data);
    this.shell.kind = kind;
    this.touch();
  }

  // Время всегда идёт вперёд, чтобы коммиты не менялись местами.
  now() {
    this.clock = Math.max(this.clock + 1000, Date.now());
    return this.clock;
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  touch() {
    if (!this.fs.isDir(this.cwd)) {
      while (!this.fs.isDir(this.cwd)) this.cwd = resolve(this.cwd, '..');
    }
    for (const fn of this.listeners) fn();
  }
  commandDone(line, ok, lines = []) {
    this.history.push(line);
    this.log.push({ line: line.replace(/\s+/g, ' '), ok });
    if (!ok) this.onFail?.(line, lines);
    this.touch();
  }

  /** Путь для показа человеку: ~ в bash, C:\Users\student в PowerShell. */
  show(path, full = false) {
    if (this.shell.ps) return `C:${path.replace(HOME, '/Users/student').replace(/\//g, '\\') || '\\'}`;
    if (full || !(path === HOME || path.startsWith(`${HOME}/`))) return path || '/';
    return `~${path.slice(HOME.length)}`;
  }

  repoAt(path) {
    const root = this.fs.repoRoot(resolve(HOME, path ?? this.cwd));
    return root ? { root, repo: this.fs.get(root).git, work: this.fs.files(root) } : null;
  }

  // ---------- Действия: подготовка заданий и показ решения ----------

  /** Строка это команда терминала, объект это действие мышкой в проводнике или на GitHub. */
  act(action) {
    if (typeof action === 'string') {
      const r = this.shell.run(action);
      return r;
    }
    const a = action;
    const path = a.path && resolve(HOME, a.path);
    switch (a.do) {
      case 'mkdir': this.fs.mkdir(path, true); break;
      case 'write': this.fs.mkdir(path.slice(0, path.lastIndexOf('/')), true); this.fs.write(path, textOf(a.text)); break;
      case 'delete': this.fs.remove(path); break;
      case 'rename': this.fs.move(path, join(path, '..', a.to).replace(/\/[^/]+\/\.\.\//, '/')); break;
      case 'terminal': this.cwd = path; break;
      case 'config': Object.assign(this.cfg, { name: a.name ?? '', email: a.email ?? '' }); break;
      case 'repo': this.hub.createRepo({ ...a, files: a.files && Object.fromEntries(Object.entries(a.files).map(([k, v]) => [k, textOf(v)])) }); break;
      case 'commit': this.hub.commitFile({ ...a, text: a.text === null ? null : textOf(a.text) }); break;
      case 'fork': this.hub.fork(a.repo); break;
      case 'star': this.hub.star(a.repo); break;
      case 'issue': this.hub.createIssue(a); break;
      case 'pull': this.hub.createPull(a); break;
      case 'review': this.hub.review(a); break;
      case 'merge': this.hub.mergePull(a); break;
      case 'gist': this.hub.createGist({ ...a, text: textOf(a.text) }); break;
      case 'release': this.hub.createRelease(a); break;
      case 'visit': this.hub.visit(a.page); break;
      case 'watch': this.hub.watch(a.repo); break;
      case 'newDiagram': this.diagram = newDiagram(); break;
      case 'draw': this.diagram = { ...newDiagram(), graph: graphOf(a), dirty: true }; break;
      case 'saveDiagram': this.saveDiagram(path); break;
      case 'exportDiagram': this.exportDiagram(path); break;
      case 'sshkey': this.hub.addKey({ title: a.title, key: this.fs.read(resolve(HOME, a.path)) }); break;
      default: throw new Error(`Неизвестное действие: ${a.do}`);
    }
    this.touch();
    return { ok: true, lines: [] };
  }

  // ---------- draw.io ----------

  /** «Сохранить как…»: схема становится файлом .drawio на учебном диске. */
  saveDiagram(path) {
    this.fs.mkdir(path.slice(0, path.lastIndexOf('/')), true);
    this.fs.write(path, diagramXml(this.diagram.graph));
    Object.assign(this.diagram, { path, name: base(path).replace(/\.drawio$/, ''), dirty: false });
  }
  /** «Экспорт»: картинка. Её видно в «Папках» и на GitHub. */
  exportDiagram(path) {
    this.fs.mkdir(path.slice(0, path.lastIndexOf('/')), true);
    this.fs.write(path, pictureUrl(this.diagram.graph));
  }
  /** Открыть файл .drawio с учебного диска. */
  openDiagram(path) {
    const graph = readDiagram(this.fs.read(path));
    if (!graph) return false;
    this.diagram = { graph, path, name: base(path).replace(/\.drawio$/, ''), dirty: false };
    return true;
  }

  run(actions = []) {
    for (const a of actions) {
      const r = this.act(a);
      if (!r.ok) throw new Error(`Команда «${a}» не сработала: ${r.lines.join(' / ')}`);
    }
  }

  // ---------- Проверки целей ----------

  /** Проверяет одну цель задания из файла урока. */
  check(goal) {
    const g = goal;
    const path = g.path && resolve(HOME, g.path);
    const node = path && this.fs.get(path);
    const local = () => this.repoAt(g.in ?? g.path);
    const hub = () => this.hub.repo(g.repo?.includes('/') ? g.repo : `student/${g.repo}`);
    const hubTree = (branch) => {
      const r = hub();
      return r?.commits[r.branches[branch ?? r.default]]?.tree ?? {};
    };
    const fits = (text) => text !== undefined && text.trim() !== '' && (g.contains === undefined || [].concat(g.contains).every((c) => text.includes(c)))
      && (g.not === undefined || ![].concat(g.not).some((c) => text.includes(c))) && (!g.lines || text.trim().split('\n').length >= g.lines);
    switch (g.check) {
      case 'dir': return node?.t === 'd';
      case 'file': return node?.t === 'f' && (g.contains === undefined && !g.nonEmpty && !g.not && !g.lines ? true : fits(node.text));
      case 'absent': return !node;
      case 'cwd': return this.cwd === path;
      case 'drawn': return checkFlow(this.diagram.graph, g).ok;
      case 'shapes': return [].concat(g.shape).every((s) => this.diagram.graph.nodes.some((n) => n.shape === s && (!g.text || n.text.trim())));
      case 'diagram': return node?.t === 'f' && checkFlow(readDiagram(node.text) ?? emptyGraph(), g).ok;
      case 'command': return this.log.some((c) => c.ok && new RegExp(g.pattern, 'i').test(c.line));
      case 'config': return Boolean(this.cfg.name && this.cfg.email);
      case 'repo': return Boolean(node?.git);
      case 'state': {
        const r = local();
        return Boolean(r) && [].concat(g.files).every((f) => fileState(r.repo, r.work, f) === g.is);
      }
      case 'commits': {
        const r = local();
        if (!r) return false;
        const id = resolveRef(r.repo, g.branch ?? 'HEAD');
        let n = 0;
        const seen = new Set();
        const walk = (c) => {
          if (!c || seen.has(c)) return;
          seen.add(c);
          n++;
          r.repo.commits[c].parents.forEach(walk);
        };
        walk(id);
        return n >= g.min;
      }
      case 'committed': {
        const r = local();
        return fits(r?.repo.commits[resolveRef(r.repo, g.branch ?? 'HEAD')]?.tree[g.file]);
      }
      case 'uncommitted': {
        const r = local();
        const tree = r?.repo.commits[resolveRef(r.repo, g.branch ?? 'HEAD')]?.tree;
        return Boolean(tree) && !(g.file in tree);
      }
      case 'message': {
        // Последние коммиты ветки: подходит ли сообщение под выражение.
        const r = local();
        let id = r && resolveRef(r.repo, g.branch ?? 'HEAD');
        for (let n = g.last ?? 1; id && n > 0; n--) {
          if (new RegExp(g.pattern, 'i').test(r.repo.commits[id].msg)) return true;
          [id] = r.repo.commits[id].parents;
        }
        return false;
      }
      case 'stashed': return (local()?.repo.stash?.length ?? 0) >= (g.min ?? 1);
      case 'clean': {
        const r = local();
        if (!r || !headId(r.repo) || r.repo.merging || r.repo.rebasing) return false;
        const st = status(r.repo, r.work);
        return !st.staged.length && !st.unstaged.length && !st.untracked.length;
      }
      case 'conflict': return Boolean(local()?.repo.merging?.conflicts.length);
      case 'branch': return local()?.repo.head.branch === g.name;
      case 'branchExists': return Boolean(local()?.repo.branches[g.name]);
      case 'branchGone': return Boolean(local()) && !local().repo.branches[g.name];
      case 'merged': {
        const r = local();
        const into = r && resolveRef(r.repo, g.into ?? 'main');
        const from = r && resolveRef(r.repo, g.from);
        return Boolean(into && from) && isAncestor(r.repo, from, into);
      }
      case 'linear': {
        const r = local();
        let id = r && headId(r.repo);
        while (id) {
          if (r.repo.commits[id].parents.length > 1) return false;
          [id] = r.repo.commits[id].parents;
        }
        return Boolean(r && headId(r.repo));
      }
      case 'remote': {
        const url = local()?.repo.remotes[g.name ?? 'origin'];
        return Boolean(url) && (!g.repo || this.hub.byUrl(url)?.full === (g.repo.includes('/') ? g.repo : `student/${g.repo}`));
      }
      case 'fetched': return Boolean(local()?.repo.refs[g.ref]);
      case 'tag': return Boolean(local()?.repo.tags[g.name]);
      case 'ghRepo': return Boolean(hub()) && (g.private === undefined || hub().private === g.private);
      case 'ghFile': return fits(hubTree(g.branch)[g.file]) || (g.empty === true && g.file in hubTree(g.branch));
      case 'ghNoFile': return Boolean(hub()) && Object.keys(hub().branches).length > 0 && !(g.file in hubTree(g.branch));
      case 'ghBranch': return Boolean(hub()?.branches[g.name]);
      case 'ghTag': return Boolean(hub()?.tags[g.name]);
      case 'ghRelease': return Boolean(hub()?.releases.length);
      case 'ghCommits': return Object.keys(hub()?.commits ?? {}).length >= g.min;
      case 'pushed': {
        const r = local();
        const remote = r && this.hub.byUrl(r.repo.remotes.origin);
        const b = g.branch ?? 'main';
        return Boolean(remote && r.repo.branches[b]) && remote.branches[b] === r.repo.branches[b];
      }
      case 'synced': {
        // Локальная ветка содержит всё, что есть в ветке на GitHub.
        const r = local();
        const id = hub()?.branches[g.branch ?? 'main'];
        return Boolean(r && id && r.repo.commits[id] && r.repo.branches[g.branch ?? 'main']) && isAncestor(r.repo, id, r.repo.branches[g.branch ?? 'main']);
      }
      case 'ghSynced': {
        const from = this.hub.repo(g.from);
        const id = from?.branches.main;
        return Boolean(id && hub()?.branches.main) && Boolean(hub().commits[id]) && isAncestor(hub(), id, hub().branches.main);
      }
      // Открытый студентом Pull Request меняет нужный файл, и в нём есть всё, что должно быть.
      case 'pullFile': return Boolean(hub()?.pulls.some((p) => p.author === 'student' && this.hub.compare(hub().full, p.base, p.head)?.files.some((f) => f.path === g.file && fits(f.after))));
      case 'pull': return Boolean(hub()?.pulls.some((p) => (!g.state || p.state === g.state || (g.state === 'open' && p.state === 'merged')) && (!g.head || p.head === g.head) && (!g.fork || p.head.startsWith('student:')) && (!g.author || p.author === g.author) && (!g.method || p.method === g.method) && (!g.contains || `${p.title}\n${p.body}`.includes(g.contains))));
      case 'issue': return Boolean(hub()?.issues.some((i) => i.author === 'student' && (g.open === undefined || i.open === g.open) && (!g.labeled || i.labels?.length) && (!g.assigned || i.assignee)));
      case 'fork': return Boolean(this.hub.repo(`student/${g.repo.split('/')[1]}`)?.forkOf);
      case 'watch': return Boolean(hub()?.watching);
      case 'sshKey': return this.hub.keys.length > 0;
      case 'star': return Boolean(hub()?.starred);
      case 'gist': return this.hub.d.gists.some((x) => (!g.contains || x.text.includes(g.contains)) && (!g.ext || x.name.endsWith(g.ext)));
      case 'visited': return this.hub.d.visited.some((v) => new RegExp(g.page).test(v));
      default: throw new Error(`Неизвестная проверка: ${g.check}`);
    }
  }
}

const newDiagram = () => ({ graph: emptyGraph(), name: 'Диаграмма без названия', path: null, dirty: false });

/**
 * Короткая запись схемы для уроков: { nodes: ['a io Ввод a', …], edges: ['a>p', 'c>x:да:right'] }.
 * Место фигуры можно задать в конце: 'a io Ввод a @200,40'.
 */
export function graphOf({ nodes, edges }) {
  const kinds = { terminal: 3, io: 2, process: 4, decision: 7 };
  return {
    nodes: nodes.map((line, i) => {
      const [, id, shape, text, x, y] = /^(\S+) (\S+) (.*?)(?: @(\d+),(\d+))?$/.exec(line);
      return { id, shape, text, x: Number(x ?? 240), y: Number(y ?? 30 + i * 85), color: kinds[shape] };
    }),
    edges: edges.map((line, i) => {
      const [, from, to, label = '', exit = 'down'] = /^(\w+)>(\w+)(?::([^:]*))?(?::(\w+))?$/.exec(line);
      return { id: `e${i + 1}`, from, to, label, exit };
    }),
    next: 100,
  };
}

const textOf = (t) => (Array.isArray(t) ? `${t.join('\n')}\n` : t ?? '');

/** Человеческое описание действия для «Показать решение». */
export function describe(action) {
  if (typeof action === 'string') return { place: 'Терминал', code: action };
  const a = action;
  const text = {
    mkdir: () => ['Проводник', `Правой кнопкой по пустому месту → «Создать папку». Имя: ${base(a.path)}. Где: ${a.path.replace(/\/[^/]+$/, '') || '~'}`],
    write: () => ['Проводник', `Создай или открой файл ${a.path}, впиши текст и нажми «Сохранить»`, textOf(a.text)],
    delete: () => ['Проводник', `Удали ${a.path}`],
    rename: () => ['Проводник', `Переименуй ${a.path} в ${a.to}`],
    terminal: () => ['Проводник', `Правой кнопкой по папке ${base(a.path)} → «Открыть в терминале»`],
    repo: () => ['GitHub', `«Новый репозиторий». Имя: ${a.name}. Доступ: ${a.private ? 'private' : 'public'}. ${a.readme ? 'Галочка README включена' : 'Без README'}. «Создать репозиторий»`],
    commit: () => ['GitHub', `Открой файл ${a.path}, нажми «Изменить», поправь текст и нажми «Сохранить коммит»`, textOf(a.text)],
    fork: () => ['GitHub', `Открой ${a.repo} и нажми Fork`],
    star: () => ['GitHub', `Открой ${a.repo} и нажми Star`],
    watch: () => ['GitHub', `Открой ${a.repo} и нажми Watch`],
    newDiagram: () => ['draw.io', '«Файл» → «Создать…»'],
    draw: () => ['draw.io', 'Поставь фигуры, впиши текст и соедини стрелками:', a.nodes.map((line) => {
      const { nodes: [n] } = graphOf({ nodes: [line], edges: [] });
      const out = a.edges.map((e) => /^(\w+)>(\w+)(?::([^:]*))?/.exec(e)).filter((e) => e[1] === n.id).map((e) => `${e[3] ? `${e[3]} ` : ''}→ ${graphOf({ nodes: [a.nodes.find((l) => l.startsWith(`${e[2]} `))], edges: [] }).nodes[0].text}`);
      return `${{ terminal: 'Terminator', io: 'Data', process: 'Process', decision: 'Decision' }[n.shape]}: ${n.text}${out.length ? `   ${out.join(', ')}` : ''}`;
    }).join('\n')],
    saveDiagram: () => ['draw.io', `«Файл» → «Сохранить как…». Имя файла: ${base(a.path)}. Куда: Это устройство, папка ${a.path.replace(/\/[^/]+$/, '')}`],
    exportDiagram: () => ['draw.io', `«Файл» → «Экспорт…». Формат PNG. Имя файла: ${base(a.path)}, папка ${a.path.replace(/\/[^/]+$/, '')}`],
    sshkey: () => ['GitHub', `«Настройки» → «Добавить SSH-ключ». Вставь текст из файла ${a.path}`],
    issue: () => ['GitHub', `Вкладка Issues → «Новая задача». Заголовок: ${a.title}${a.labels?.length ? `. Метка: ${a.labels.join(', ')}` : ''}${a.assignee ? '. Назначь себя исполнителем' : ''}`],
    pull: () => ['GitHub', `Вкладка Pull requests → «Новый Pull Request». Куда: ${a.base ?? 'main'}, откуда: ${a.head}. Заголовок: ${a.title}.${a.body ? ` Описание: ${a.body}.` : ''} «Создать Pull Request»`],
    review: () => ['GitHub', 'Дождись проверки преподавателя'],
    merge: () => ['GitHub', `Открой Pull Request${a.method && a.method !== 'merge' ? `, выбери способ «${a.method === 'squash' ? 'Squash and merge' : 'Rebase and merge'}»` : ''} и нажми «Слить Pull Request»`],
    gist: () => ['GitHub', `Вкладка Gist → «Новый Gist». Имя файла: ${a.name}. Вставь код и нажми «Создать Gist»`, textOf(a.text)],
    release: () => ['GitHub', `Вкладка Releases → «Новый релиз». Тег: ${a.tag}`],
    visit: () => ['GitHub', `Открой страницу ${a.page.replace(/^repo:/, '')}`],
    config: () => ['Терминал', 'Настройка имени и почты'],
  }[a.do]();
  return { place: text[0], text: text[1], code: text[2] };
}

export { compareTrees, addCommit, short, HOME };
