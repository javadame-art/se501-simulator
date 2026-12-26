// «Что внутри»: где сейчас лежит каждый файл и как выглядит дерево коммитов.
import { fill, h } from '../core/dom.js';
import { fileState, headId, history, refNames, short } from '../sim/git.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
};

export class ScopeView {
  constructor(world) {
    this.world = world;
    this.el = h('div.scope');
    this.off = world.onChange(() => this.render());
    this.render();
  }
  destroy() {
    this.off();
  }

  render() {
    const here = this.world.repoAt(this.world.cwd);
    if (!here) {
      fill(this.el, h('div.empty', h('p', 'Терминал сейчас стоит в обычной папке, репозитория здесь нет.'), h('p', 'Когда выполнишь git init или зайдёшь в репозиторий, тут появятся файлы и коммиты.')));
      return;
    }
    const { repo, work } = here;
    const names = [...new Set([...Object.keys(work), ...Object.keys(repo.index)])].sort();
    const zones = [
      ['Рабочая папка', 'новое и изменённое', names.filter((n) => ['untracked', 'modified', 'conflict'].includes(fileState(repo, work, n)))],
      ['Индекс', 'готово к коммиту', names.filter((n) => fileState(repo, work, n) === 'staged')],
      ['Репозиторий', 'сохранено в коммите', names.filter((n) => fileState(repo, work, n) === 'committed')],
    ];
    const remote = Object.entries(repo.remotes).map(([name, url]) => ({ name, hub: this.world.hub.byUrl(url) }));
    fill(this.el,
      h('div.zones', zones.map(([title, note, files], i) => [i ? h('span.zone-arrow', { 'aria-hidden': 'true' }, ['git add', 'git commit'][i - 1]) : null, h('section', h('h4', title), h('small', note), files.length ? files.map((f) => h('span.chip', { class: fileState(repo, work, f) }, f)) : h('span.zone-empty', 'пусто'))])),
      h('div.remotes', remote.length ? remote.map((r) => h('p', h('b', r.name), ' → ', r.hub ? r.hub.full : 'адрес не найден')) : h('p', 'Удалённых репозиториев нет: всё хранится только на этом компьютере.')),
      headId(repo) ? this.graph(repo) : h('p.muted', 'Коммитов пока нет.'));
  }

  graph(repo) {
    const tips = [headId(repo), ...Object.values(repo.branches), ...Object.values(repo.refs)];
    const list = history(repo, ...tips).slice(0, 14);
    // Каждому коммиту своя дорожка: первый родитель продолжает дорожку, остальные получают новую.
    const lane = new Map();
    let free = 0;
    const main = repo.branches.main ?? headId(repo);
    const walk = (id, l) => {
      while (id && !lane.has(id)) {
        lane.set(id, l);
        const { parents } = repo.commits[id];
        for (const p of parents.slice(1)) if (!lane.has(p)) pending.push(p);
        [id] = parents;
      }
    };
    const pending = [];
    walk(main, free++);
    for (const t of [...tips, ...pending]) if (t && !lane.has(t)) walk(t, free++);
    while (pending.length) {
      const t = pending.shift();
      if (!lane.has(t)) walk(t, free++);
    }
    const row = new Map(list.map((c, i) => [c.id, i]));
    const X = (l) => 16 + l * 22;
    const Y = (r) => 20 + r * 34;
    const left = X(Math.max(...list.map((c) => lane.get(c.id)))) + 20;
    const g = svg('svg', { class: 'graph', viewBox: `0 0 560 ${list.length * 34 + 8}`, role: 'img', 'aria-label': 'Дерево коммитов' });
    for (const c of list) {
      for (const p of c.parents) {
        if (!row.has(p)) continue;
        const [x1, y1, x2, y2] = [X(lane.get(c.id)), Y(row.get(c.id)), X(lane.get(p)), Y(row.get(p))];
        g.append(svg('path', { class: `g-line l${(x1 > x2 ? lane.get(c.id) : lane.get(p)) % 4}`, d: x1 === x2 ? `M${x1} ${y1}V${y2}` : `M${x1} ${y1}C${x1} ${y1 + 20} ${x2} ${y2 - 20} ${x2} ${y2}` }));
      }
    }
    for (const c of list) {
      const y = Y(row.get(c.id));
      g.append(svg('circle', { class: `g-dot l${lane.get(c.id) % 4} ${c.id === headId(repo) ? 'head' : ''}`, cx: X(lane.get(c.id)), cy: y, r: 6 }));
      let x = left;
      const refs = refNames(repo, c.id);
      for (const r of refs) {
        const text = r.kind === 'current' ? `HEAD → ${r.name}` : r.name;
        const w = text.length * 8.45 + 14;
        g.append(svg('rect', { class: `g-ref ${r.kind}`, x, y: y - 11, width: w, height: 22, rx: 6 }), svg('text', { class: `g-ref-text ${r.kind}`, x: x + 7, y: y + 4 }, text));
        x += w + 6;
      }
      const msg = c.msg.split('\n')[0];
      const room = Math.max(8, Math.floor((556 - x) / 8.5) - 9);
      g.append(svg('text', { class: 'g-msg', x, y: y + 4 }, `${short(c.id)}  ${msg.length > room ? `${msg.slice(0, room - 1)}…` : msg}`));
    }
    return h('div.graph-box', h('h4', 'Коммиты и ветки'), g);
  }
}
