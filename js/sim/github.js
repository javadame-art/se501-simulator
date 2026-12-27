// Модель учебного GitHub: репозитории, коммиты, Pull Request, Issues, форки, Gist, релизы.
import { addCommit, copyCommits, isAncestor, mergeBase, mergeTrees } from './git.js';

export const ME = 'student';

export class HubError extends Error {}

export class GitHub {
  constructor(data, now) {
    this.d = data ?? { repos: {}, gists: [], visited: [] };
    this.now = now;
  }

  repo(full) {
    return this.d.repos[full] ?? null;
  }
  /** Открытые SSH-ключи из настроек аккаунта. */
  get keys() {
    return (this.d.keys ??= []);
  }
  addKey({ title, key }) {
    if (!/^ssh-(ed25519|rsa) \S{20,}/.test(key?.trim() ?? '')) throw new HubError('Это не похоже на открытый ключ. Он начинается со слова ssh-ed25519 и лежит в файле с окончанием .pub.');
    if (this.keys.some((k) => k.key.trim() === key.trim())) throw new HubError('Такой ключ уже добавлен.');
    this.keys.push({ title: title?.trim() || 'Мой компьютер', key: key.trim(), time: this.now() });
  }

  get repos() {
    return Object.values(this.d.repos);
  }

  /** Адрес репозитория → сам репозиторий. Понимает HTTPS и SSH. */
  byUrl(url) {
    const m = /^(?:https?:\/\/(?:www\.)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url ?? '');
    return m ? this.repo(`${m[1]}/${m[2]}`) : null;
  }
  static url(repo, ssh = false) {
    return ssh ? `git@github.com:${repo.full}.git` : `https://github.com/${repo.full}.git`;
  }

  createRepo({ owner = ME, name, desc = '', private: isPrivate = false, readme = false, files = null, message = 'Initial commit' }) {
    const clean = (name ?? '').trim().replace(/\s+/g, '-');
    if (!clean) throw new HubError('Впиши имя репозитория.');
    if (!/^[\w.-]+$/.test(clean)) throw new HubError('В имени можно использовать только английские буквы, цифры, дефис, точку и подчёркивание.');
    const full = `${owner}/${clean}`;
    if (this.repo(full)) throw new HubError(`Репозиторий ${clean} уже существует. Придумай другое имя.`);
    const repo = {
      full, owner, name: clean, desc, private: isPrivate, default: 'main',
      branches: {}, commits: {}, tags: {}, issues: [], pulls: [], releases: [],
      stars: owner === ME ? 0 : 128, starred: false, forks: owner === ME ? 0 : 41, forkOf: null, nextNumber: 1, created: this.now(),
    };
    this.d.repos[full] = repo;
    const tree = files ?? (readme ? { 'README.md': `# ${clean}\n${desc ? `${desc}\n` : ''}` } : null);
    if (tree) repo.branches.main = addCommit(repo, { tree, msg: message, parents: [], author: owner, email: `${owner}@example.com`, time: this.now() });
    return repo;
  }

  must(full) {
    const repo = this.repo(full);
    if (!repo) throw new HubError(`Репозиторий ${full} не найден.`);
    return repo;
  }
  canWrite(repo, who = ME) {
    return repo.owner === who;
  }

  /** Коммит прямо на сайте: создать, изменить (text) или удалить (text = null) файл. */
  commitFile({ repo: full, branch, path, text, message, author = ME }) {
    const repo = this.must(full);
    if (author === ME && !this.canWrite(repo)) throw new HubError('Это чужой репозиторий, менять его нельзя. Сначала сделай fork.');
    const name = (path ?? '').trim();
    if (!name) throw new HubError('Впиши имя файла.');
    const b = branch ?? repo.default;
    const tip = repo.branches[b];
    const tree = { ...(repo.commits[tip]?.tree ?? {}) };
    if (text === null) delete tree[name];
    else tree[name] = text.endsWith('\n') || !text ? text : `${text}\n`;
    const verb = text === null ? 'Delete' : repo.commits[tip]?.tree[name] === undefined ? 'Create' : 'Update';
    repo.branches[b] = addCommit(repo, { tree, msg: message?.trim() || `${verb} ${name}`, parents: tip ? [tip] : [], author, email: `${author}@example.com`, time: this.now() });
    this.refreshPulls(repo);
    return repo.branches[b];
  }

  fork(full) {
    const src = this.must(full);
    if (src.owner === ME) throw new HubError('Это твой репозиторий, форк не нужен.');
    const mine = `${ME}/${src.name}`;
    if (this.repo(mine)) return this.repo(mine);
    const copy = structuredClone(src);
    Object.assign(copy, { full: mine, owner: ME, forkOf: full, issues: [], pulls: [], releases: [], stars: 0, starred: false, forks: 0, nextNumber: 1, created: this.now() });
    src.forks++;
    this.d.repos[mine] = copy;
    return copy;
  }
  star(full) {
    const repo = this.must(full);
    repo.starred = !repo.starred;
    repo.stars += repo.starred ? 1 : -1;
  }

  watch(full) {
    const repo = this.must(full);
    repo.watching = !repo.watching;
  }

  createIssue({ repo: full, title, body = '', labels = [], assignee = null, author = ME }) {
    const repo = this.must(full);
    if (!title?.trim()) throw new HubError('Впиши заголовок задачи.');
    const issue = { n: repo.nextNumber++, title: title.trim(), body, labels, assignee, author, open: true, comments: [], time: this.now() };
    repo.issues.push(issue);
    return issue;
  }
  toggleIssue(full, n) {
    const issue = this.must(full).issues.find((i) => i.n === n);
    issue.open = !issue.open;
  }
  comment(full, n, text, author = ME) {
    const repo = this.must(full);
    const item = repo.issues.find((i) => i.n === n) ?? repo.pulls.find((p) => p.n === n);
    if (!text.trim()) throw new HubError('Комментарий пустой.');
    item.comments.push({ author, text: text.trim(), time: this.now() });
  }

  // Ветка запроса: «ветка» или «владелец:ветка» для форка.
  headOf(repo, head) {
    const [owner, branch] = head.includes(':') ? head.split(':') : [repo.owner, head];
    const src = owner === repo.owner ? repo : this.repos.find((r) => r.owner === owner && r.forkOf === repo.full);
    return { src, branch, id: src?.branches[branch] };
  }

  /** Что даст Pull Request: коммиты, изменения, можно ли слить без конфликта. */
  compare(full, baseBranch, head) {
    const repo = this.must(full);
    const { src, id } = this.headOf(repo, head);
    const baseId = repo.branches[baseBranch];
    if (!id || !baseId) return null;
    const all = { commits: { ...src.commits, ...repo.commits } };
    const root = mergeBase(all, baseId, id);
    const commits = [];
    const walk = (c) => {
      if (!c || isAncestor(all, c, baseId) || commits.some((x) => x.id === c)) return;
      commits.push(all.commits[c]);
      all.commits[c].parents.forEach(walk);
    };
    walk(id);
    const before = all.commits[root]?.tree ?? {};
    const after = all.commits[id].tree;
    const merged = mergeTrees(before, all.commits[baseId].tree, after, baseBranch, head);
    const files = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((p) => before[p] !== after[p]).sort();
    return { commits, files: files.map((path) => ({ path, before: before[path], after: after[path] })), conflicts: merged.conflicts, tree: merged.tree, id, baseId, src };
  }

  createPull({ repo: full, base = 'main', head, title, body = '', author = ME }) {
    const repo = this.must(full);
    const cmp = this.compare(full, base, head);
    if (!cmp) throw new HubError('Такой ветки на GitHub нет. Сначала отправь её командой git push.');
    if (!cmp.commits.length) throw new HubError('В этой ветке нет новых коммитов, сравнивать нечего.');
    if (repo.pulls.some((p) => p.state === 'open' && p.head === head && p.base === base)) throw new HubError('Такой Pull Request уже открыт.');
    const pull = { n: repo.nextNumber++, title: title?.trim() || cmp.commits[0].msg.split('\n')[0], body, base, head, author, state: 'open', reviews: [], comments: [], time: this.now() };
    repo.pulls.push(pull);
    return pull;
  }
  refreshPulls(repo) {
    for (const p of repo.pulls) if (p.state === 'open') p.stale = false;
  }
  review({ repo: full, n, verdict = 'approve', text = '', author = 'teacher' }) {
    const pull = this.must(full).pulls.find((p) => p.n === n) ?? this.must(full).pulls.at(-1);
    pull.reviews.push({ author, verdict, text, time: this.now() });
  }
  /** method: merge (коммит слияния), squash (всё одним коммитом), rebase (коммиты по одному, без слияния). */
  mergePull({ repo: full, n, method = 'merge', author = ME }) {
    const repo = this.must(full);
    const pull = n ? repo.pulls.find((p) => p.n === n) : repo.pulls.findLast((p) => p.state === 'open');
    if (!pull || pull.state !== 'open') throw new HubError('Открытого Pull Request нет.');
    if (author === ME && !this.canWrite(repo)) throw new HubError('Слить Pull Request в чужом репозитории может только его владелец.');
    const cmp = this.compare(full, pull.base, pull.head);
    if (cmp.conflicts.length) throw new HubError(`Конфликт в файлах: ${cmp.conflicts.join(', ')}. Сначала реши его в своей ветке.`);
    copyCommits(cmp.src, repo, cmp.id);
    const add = (tree, msg, parents, who = author) => addCommit(repo, { tree, msg, parents, author: who, email: `${who}@example.com`, time: this.now() });
    if (method === 'squash') repo.branches[pull.base] = add(cmp.tree, `${pull.title} (#${pull.n})`, [cmp.baseId]);
    else if (method === 'rebase') {
      let tip = cmp.baseId;
      for (const c of [...cmp.commits].reverse()) {
        const { tree } = mergeTrees(repo.commits[c.parents[0]]?.tree ?? {}, repo.commits[tip].tree, c.tree, pull.base, pull.head);
        tip = add(tree, c.msg, [tip], c.author);
      }
      repo.branches[pull.base] = tip;
    } else repo.branches[pull.base] = add(cmp.tree, `Merge pull request #${pull.n} from ${pull.head.replace(':', '/')}\n\n${pull.title}`, [cmp.baseId, cmp.id]);
    Object.assign(pull, { state: 'merged', method, mergedBy: author, files: cmp.files, commits: cmp.commits.map((c) => c.id) });
    // «Fixes #12» в заголовке или описании закрывает задачу после слияния.
    for (const [, number] of `${pull.title}\n${pull.body}`.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi)) {
      const issue = repo.issues.find((i) => i.n === Number(number));
      if (issue?.open) Object.assign(issue, { open: false, closedBy: pull.n });
    }
    return pull;
  }
  closePull(full, n) {
    this.must(full).pulls.find((p) => p.n === n).state = 'closed';
  }
  deleteBranch(full, branch) {
    const repo = this.must(full);
    if (branch === repo.default) throw new HubError('Главную ветку удалить нельзя.');
    delete repo.branches[branch];
  }

  createGist({ name, text, desc = '', public: isPublic = false }) {
    if (!name?.trim()) throw new HubError('Впиши имя файла с расширением, например sum.cs.');
    if (!text?.trim()) throw new HubError('Вставь в поле кусочек кода.');
    const gist = { id: Math.abs(this.now() ^ (this.d.gists.length * 7919)).toString(16).padStart(8, '0'), name: name.trim(), text, desc, public: isPublic, time: this.now() };
    this.d.gists.unshift(gist);
    return gist;
  }

  createRelease({ repo: full, tag, title, body = '' }) {
    const repo = this.must(full);
    if (!this.canWrite(repo)) throw new HubError('Выпускать релизы может только владелец.');
    if (!tag?.trim()) throw new HubError('Впиши тег, например v1.0.');
    const tip = repo.branches[repo.default];
    if (!tip) throw new HubError('Репозиторий пустой, выпускать нечего.');
    repo.tags[tag.trim()] ??= { id: tip };
    repo.releases.unshift({ tag: tag.trim(), title: title?.trim() || tag.trim(), body, time: this.now() });
  }

  visit(page) {
    if (this.d.visited.at(-1) !== page) this.d.visited.push(page);
    if (this.d.visited.length > 200) this.d.visited.shift();
  }
}
