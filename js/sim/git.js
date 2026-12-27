// Модель Git: коммиты, индекс, ветки, слияние, перенос. Без вывода на экран, только данные.

export const newRepo = () => ({
  head: { branch: 'main' },
  branches: {},
  tags: {},
  commits: {},
  index: {},
  remotes: {},
  refs: {},
  upstream: {},
  merging: null,
  rebasing: null,
  stash: [],
});

// ---------- Коммиты и ссылки ----------

export function makeId(seed) {
  let out = '';
  for (let k = 0; out.length < 40; k++) {
    let h = 0x811c9dc5 ^ (k * 0x9e3779b1);
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    out += ((h ^ (h >>> 13)) >>> 0).toString(16).padStart(8, '0');
  }
  return out.slice(0, 40);
}

export function addCommit(repo, { tree, msg, parents, author, email, time }) {
  const id = makeId(JSON.stringify([tree, msg, parents, author, time, Object.keys(repo.commits).length]));
  repo.commits[id] = { id, tree: { ...tree }, msg, parents, author, email, time };
  return id;
}

export const short = (id) => id.slice(0, 7);
export const headId = (repo) => (repo.head.branch !== undefined ? repo.branches[repo.head.branch] : repo.head.id) ?? null;
export const headTree = (repo) => repo.commits[headId(repo)]?.tree ?? {};
export const currentBranch = (repo) => repo.head.branch ?? null;

export function setHead(repo, id) {
  if (repo.head.branch !== undefined) repo.branches[repo.head.branch] = id;
  else repo.head = { id };
}

/** Находит коммит по имени: HEAD, HEAD~2, ветка, origin/main, тег, начало хеша. */
export function resolveRef(repo, name) {
  const m = /^(.+?)((?:~\d*|\^)*)$/.exec(name);
  if (!m) return null;
  let id;
  const own = (obj, key) => (Object.hasOwn(obj, key) ? obj[key] : undefined);
  if (m[1] === 'HEAD' || m[1] === '@') id = headId(repo);
  else id = own(repo.branches, m[1]) ?? own(repo.refs, m[1]) ?? own(repo.tags, m[1])?.id;
  if (!id && /^[0-9a-f]{4,40}$/.test(m[1])) id = Object.keys(repo.commits).find((c) => c.startsWith(m[1]));
  for (const step of m[2].match(/~\d*|\^/g) ?? []) {
    let n = step[0] === '~' ? Number(step.slice(1) || 1) : 1;
    while (id && n-- > 0) id = repo.commits[id]?.parents[0];
  }
  return id ?? null;
}

export function ancestors(repo, id) {
  const seen = new Set();
  const queue = id ? [id] : [];
  while (queue.length) {
    const c = queue.pop();
    if (seen.has(c) || !repo.commits[c]) continue;
    seen.add(c);
    queue.push(...repo.commits[c].parents);
  }
  return seen;
}
export const isAncestor = (repo, a, b) => !a || ancestors(repo, b).has(a);

export function mergeBase(repo, a, b) {
  const seen = ancestors(repo, a);
  let level = [b];
  const visited = new Set();
  while (level.length) {
    const next = [];
    for (const id of level) {
      if (seen.has(id)) return id;
      if (visited.has(id)) continue;
      visited.add(id);
      next.push(...(repo.commits[id]?.parents ?? []));
    }
    level = next;
  }
  return null;
}

/** История от коммита, новые сверху. */
export function history(repo, ...starts) {
  const ids = new Set();
  for (const s of starts) for (const id of ancestors(repo, s)) ids.add(id);
  const order = Object.keys(repo.commits);
  return [...ids]
    .map((id) => repo.commits[id])
    .sort((a, b) => b.time - a.time || order.indexOf(b.id) - order.indexOf(a.id));
}

export function copyCommits(from, to, id) {
  for (const c of [...ancestors(from, id)].reverse()) to.commits[c] ??= structuredClone(from.commits[c]);
}

/** Все имена, которые указывают на коммит (для подписей в журнале). */
export function refNames(repo, id) {
  const list = [];
  const head = currentBranch(repo);
  if (!head && headId(repo) === id) list.push({ name: 'HEAD', kind: 'head' });
  for (const [name, c] of Object.entries(repo.branches)) if (c === id) list.push({ name, kind: name === head ? 'current' : 'branch' });
  for (const [name, c] of Object.entries(repo.refs ?? {})) if (c === id) list.push({ name, kind: 'remote' });
  for (const [name, t] of Object.entries(repo.tags)) if (t.id === id) list.push({ name, kind: 'tag' });
  return list.sort((a, b) => (a.kind === 'current' ? -1 : 0) - (b.kind === 'current' ? -1 : 0));
}

// ---------- Состояние файлов ----------

export function ignoreMatcher(text = '') {
  const rules = text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((line) => {
    const not = line.startsWith('!');
    let p = not ? line.slice(1) : line;
    const onlyDir = p.endsWith('/');
    p = p.replace(/\/$/, '');
    const rooted = p.includes('/');
    p = p.replace(/^\//, '').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*');
    return { not, re: new RegExp(`${rooted ? '^' : '(^|/)'}${p}${onlyDir ? '/' : '($|/)'}`) };
  });
  return (path) => rules.reduce((hit, r) => (r.re.test(path) ? !r.not : hit), false);
}

const compare = (a, b) => {
  const out = [];
  for (const p of Object.keys(b)) {
    if (!(p in a)) out.push({ path: p, kind: 'new' });
    else if (a[p] !== b[p]) out.push({ path: p, kind: 'modified' });
  }
  for (const p of Object.keys(a)) if (!(p in b)) out.push({ path: p, kind: 'deleted' });
  return out.sort((x, y) => x.path.localeCompare(y.path));
};
export { compare as compareTrees };

/** Сравнивает последний коммит, индекс и рабочую папку. */
export function status(repo, work) {
  const ignored = ignoreMatcher(work['.gitignore']);
  const conflicts = (repo.merging ?? repo.rebasing)?.conflicts ?? [];
  const staged = compare(headTree(repo), repo.index).filter((f) => !conflicts.includes(f.path));
  const diff = compare(repo.index, work).filter((f) => !conflicts.includes(f.path));
  return {
    staged,
    unstaged: diff.filter((f) => f.kind !== 'new'),
    untracked: diff.filter((f) => f.kind === 'new' && !ignored(f.path)).map((f) => f.path),
    ignored: diff.filter((f) => f.kind === 'new' && ignored(f.path)).map((f) => f.path),
    conflicts: [...conflicts],
  };
}

export const isClean = (st) => !st.staged.length && !st.unstaged.length && !st.conflicts.length;

/** Состояние одного файла одним словом: untracked, modified, staged, committed, ignored, conflict, none. */
export function fileState(repo, work, path) {
  const st = status(repo, work);
  if (st.conflicts.includes(path)) return 'conflict';
  if (st.unstaged.some((f) => f.path === path)) return 'modified';
  if (st.staged.some((f) => f.path === path)) return 'staged';
  if (st.untracked.includes(path)) return 'untracked';
  if (st.ignored.includes(path)) return 'ignored';
  return path in headTree(repo) ? 'committed' : 'none';
}

// ---------- Сравнение и слияние текста ----------

const toLines = (text) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

// Наибольшая общая подпоследовательность строк: пары [номер в a, номер в b].
function matches(a, b) {
  const n = a.length;
  const m = b.length;
  const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i] === b[j]) out.push([i++, j++]);
    else if (t[i + 1][j] >= t[i][j + 1]) i++;
    else j++;
  }
  return out;
}

/** Построчная разница: [{ t: ' ' | '-' | '+', line }]. */
export function diffLines(before, after) {
  const a = toLines(before);
  const b = toLines(after);
  const out = [];
  let i = 0;
  let j = 0;
  for (const [x, y] of [...matches(a, b), [a.length, b.length]]) {
    while (i < x) out.push({ t: '-', line: a[i++] });
    while (j < y) out.push({ t: '+', line: b[j++] });
    if (x < a.length) out.push({ t: ' ', line: a[i] });
    i++;
    j++;
  }
  return out;
}

export function mergeText(baseText, oursText, theirsText, oursName, theirsName) {
  const [b, o, t] = [baseText, oursText, theirsText].map(toLines);
  const mo = new Map(matches(b, o));
  const mt = new Map(matches(b, t));
  const out = [];
  let conflict = false;
  let [i, x, y] = [0, 0, 0];
  const same = (p, q) => p.length === q.length && p.every((l, k) => l === q[k]);
  const region = (bi, oi, ti) => {
    const [rb, ro, rt] = [b.slice(i, bi), o.slice(x, oi), t.slice(y, ti)];
    if (same(ro, rb)) out.push(...rt);
    else if (same(rt, rb) || same(ro, rt)) out.push(...ro);
    else {
      conflict = true;
      out.push(`<<<<<<< ${oursName}`, ...ro, '=======', ...rt, `>>>>>>> ${theirsName}`);
    }
  };
  for (let k = 0; k < b.length; k++) {
    if (!mo.has(k) || !mt.has(k)) continue;
    region(k, mo.get(k), mt.get(k));
    out.push(b[k]);
    [i, x, y] = [k + 1, mo.get(k) + 1, mt.get(k) + 1];
  }
  region(b.length, o.length, t.length);
  return { text: out.length ? `${out.join('\n')}\n` : '', conflict };
}

/** Трёхстороннее слияние деревьев. Возвращает новое дерево и список конфликтов. */
export function mergeTrees(baseTree, ours, theirs, oursName, theirsName) {
  const tree = {};
  const conflicts = [];
  for (const p of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const [b, o, t] = [baseTree[p], ours[p], theirs[p]];
    if (o === t) tree[p] = o;
    else if (o === b) {
      if (t !== undefined) tree[p] = t;
    } else if (t === b) {
      if (o !== undefined) tree[p] = o;
    } else if (o === undefined || t === undefined) {
      tree[p] = o ?? t;
      conflicts.push(p);
    } else {
      const r = mergeText(b ?? '', o, t, oursName, theirsName);
      tree[p] = r.text;
      if (r.conflict) conflicts.push(p);
    }
  }
  return { tree, conflicts };
}
