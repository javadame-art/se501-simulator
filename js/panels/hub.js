// Учебный GitHub: страницы репозиториев, коммитов, Pull Request, Issues, Gist и релизов.
import { locale } from '../core/i18n.js';
import { button, copyText, fill, h, plural, toast } from '../core/dom.js';
import { sideways } from '../core/sideways.js';
import { icon } from '../core/icons.js';
import { parseMarkdown, inline } from '../core/markdown.js';
import { GitHub, HubError, ME } from '../sim/github.js';
import { diffLines, history, short } from '../sim/git.js';

const when = (t) => new Date(t).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const firstLine = (m) => m.split('\n')[0];
const LABELS = [['bug', 'ошибка'], ['enhancement', 'улучшение'], ['documentation', 'документация']];
const METHODS = [['merge', 'Create a merge commit'], ['squash', 'Squash and merge'], ['rebase', 'Rebase and merge']];

export class HubView {
  constructor(world) {
    this.world = world;
    this.page = world.hubPage ?? { name: 'home' };
    this.el = h('div.hub');
    this.off = world.onChange(() => {
      if (!this.el.contains(document.activeElement) || !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) this.render();
    });
    this.render();
  }
  destroy() {
    this.off();
  }
  get hub() {
    return this.world.hub;
  }

  go(name, params = {}) {
    this.page = { name, ...params };
    this.world.hubPage = this.page;
    this.hub.visit(`${name}:${params.repo ?? ''}${params.n ? `#${params.n}` : ''}${params.path ? `/${params.path}` : ''}`);
    this.render();
    this.el.querySelector('.hub-page').scrollTop = 0;
    this.world.touch();
  }
  attempt(fn, message) {
    try {
      const r = fn();
      if (message) toast(message, 'ok');
      this.world.touch();
      return r ?? true;
    } catch (e) {
      if (!(e instanceof HubError)) throw e;
      toast(e.message, 'bad');
      return null;
    }
  }

  render() {
    const p = this.page;
    const repo = p.repo && this.hub.repo(p.repo);
    if (p.repo && !repo) this.page = { name: 'home' };
    const address = { home: ME, new: 'new', gists: `gist/${ME}`, explore: 'explore', settings: 'settings/keys' }[this.page.name] ?? [p.repo, { commits: 'commits', issues: 'issues', pulls: 'pulls', releases: 'releases', file: `blob/${p.branch ?? 'main'}/${p.path}`, pull: `pull/${p.n}`, issue: `issues/${p.n}` }[p.name]].filter(Boolean).join('/');
    const tab = (id, label) => h('button', { type: 'button', 'aria-current': this.page.name === id ? 'page' : null, onclick: () => this.go(id) }, label);
    fill(this.el,
      h('div.win-bar', h('div.address', icon('lock', 15), `github.com/${address}`), h('span.sim-note', 'учебная копия')),
      h('nav.hub-nav', { 'aria-label': 'Разделы GitHub' }, tab('home', 'Мои репозитории'), tab('explore', 'Чужие репозитории'), tab('gists', 'Gist'), tab('settings', 'Настройки'), button('Новый репозиторий', { icon: 'plus', kind: 'small', onclick: () => this.go('new') })),
      h('div.hub-page', repo ? this.repoFrame(repo) : this[`${this.page.name}Page`]()));
  }

  // ---------- Общие страницы ----------

  repoList(list, empty) {
    return list.length ? h('ul.hub-list', list.map((r) => h('li',
      h('button.link.big', { type: 'button', onclick: () => this.go('code', { repo: r.full }) }, r.owner === ME ? r.name : r.full), h('span.tag', r.private ? 'Private' : 'Public'),
      r.forkOf ? h('small', `форк ${r.forkOf}`) : null, r.desc ? h('p', r.desc) : null))) : h('div.empty', empty);
  }
  homePage() {
    const mine = this.hub.repos.filter((r) => r.owner === ME).sort((a, b) => b.created - a.created);
    return [h('h3', 'Репозитории'), this.repoList(mine, [h('p', 'Здесь пока нет репозиториев.'), button('Создать первый', { icon: 'plus', kind: 'primary', onclick: () => this.go('new') })])];
  }
  explorePage() {
    return [h('h3', 'Публичные репозитории других людей'), this.repoList(this.hub.repos.filter((r) => r.owner !== ME && !r.private), h('p', 'В этом задании чужих репозиториев нет.'))];
  }
  newPage() {
    const name = h('input.field', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'homework' });
    const desc = h('input.field', { type: 'text', autocomplete: 'off' });
    const readme = h('input', { type: 'checkbox' });
    const radio = (value, label, note, checked) => h('label.option', h('input', { type: 'radio', name: 'vis', value, checked }), h('span', h('b', label), h('small', note)));
    const form = h('form.stack', { onsubmit: (e) => {
      e.preventDefault();
      const repo = this.attempt(() => this.hub.createRepo({ name: name.value, desc: desc.value, private: form.elements.vis.value === 'private', readme: readme.checked }), 'Репозиторий создан');
      if (repo) this.go('code', { repo: repo.full });
    } },
    h('h3', 'Новый репозиторий'),
    h('label.stack', 'Имя репозитория', name), h('label.stack', 'Описание, если хочется', desc),
    h('fieldset', h('legend', 'Кто увидит'), radio('public', 'Public', 'Увидит любой человек в интернете', true), radio('private', 'Private', 'Только ты и те, кого пригласишь')),
    h('label.check', readme, 'Добавить файл README.md'),
    h('p.muted', 'Если у тебя уже есть готовый локальный репозиторий, README здесь не нужен: иначе истории разойдутся.'),
    h('div', button('Создать репозиторий', { kind: 'primary', type: 'submit' })));
    return form;
  }
  gistsPage() {
    const { gists } = this.hub.d;
    if (this.page.add) {
      const name = h('input.field', { type: 'text', placeholder: 'sum.cs', autocomplete: 'off', spellcheck: 'false' });
      const desc = h('input.field', { type: 'text', autocomplete: 'off' });
      const text = h('textarea.field.mono', { rows: 9, spellcheck: 'false', placeholder: 'Вставь сюда кусочек кода' });
      const open = h('input', { type: 'checkbox' });
      return h('form.stack', { onsubmit: (e) => {
        e.preventDefault();
        if (this.attempt(() => this.hub.createGist({ name: name.value, desc: desc.value, text: text.value, public: open.checked }), 'Gist создан')) this.go('gists');
      } }, h('h3', 'Новый Gist'), h('label.stack', 'Описание', desc), h('label.stack', 'Имя файла с расширением', name), h('label.stack', 'Код', text),
      h('label.check', open, 'Публичный: виден всем в поиске'), h('div', button('Создать Gist', { kind: 'primary', type: 'submit' })));
    }
    return [h('div.row', h('h3', 'Gist'), button('Новый Gist', { icon: 'plus', kind: 'small primary', onclick: () => this.go('gists', { add: true }) })),
      gists.length ? gists.map((g) => h('article.hub-card', h('header', h('b', g.name), h('span.tag', g.public ? 'Public' : 'Secret'), button('Копировать ссылку', { icon: 'link', kind: 'quiet small', onclick: () => copyText(`https://gist.github.com/${ME}/${g.id}`) })), g.desc ? h('p', g.desc) : null, h('pre.mono', g.text)))
        : h('div.empty', h('p', 'Gist это маленькая заметка с кодом по ссылке, без целого репозитория.'))];
  }

  settingsPage() {
    const title = h('input.field', { type: 'text', placeholder: 'Мой ноутбук', autocomplete: 'off' });
    const key = h('textarea.field.mono', { rows: 4, spellcheck: 'false', placeholder: 'ssh-ed25519 AAAA…' });
    return h('div.stack', h('h3', 'SSH-ключи'), h('p', 'Открытый ключ показывает GitHub, что на связи именно твой компьютер.'),
      this.hub.keys.length ? h('ul.hub-list', this.hub.keys.map((k) => h('li', h('b', k.title), h('p', h('code', `${k.key.slice(0, 34)}…`))))) : null,
      h('form.stack', { onsubmit: (e) => {
        e.preventDefault();
        if (this.attempt(() => this.hub.addKey({ title: title.value, key: key.value }), 'Ключ добавлен')) this.go('settings');
      } }, h('label.stack', 'Название', title), h('label.stack', 'Текст из файла id_ed25519.pub', key), h('div', button('Добавить SSH-ключ', { kind: 'primary', type: 'submit' }))));
  }

  // ---------- Страницы репозитория ----------

  repoFrame(repo) {
    const p = this.page;
    const open = (l) => l.filter((x) => x.open ?? x.state === 'open').length;
    const tab = (id, name, label, n) => h('button', { type: 'button', 'aria-current': (id === p.name || (id === 'code' && ['file', 'edit', 'commits', 'commit', 'branches'].includes(p.name)) || (id === 'pulls' && ['pull', 'newPull'].includes(p.name)) || (id === 'issues' && ['issue', 'newIssue'].includes(p.name))) ? 'page' : null, onclick: () => this.go(id, { repo: repo.full }) }, icon(name, 17), label, n ? h('i.count', n) : null);
    const page = { code: 'codePage', file: 'filePage', edit: 'editPage', commits: 'commitsPage', commit: 'commitPage', branches: 'branchesPage', issues: 'issuesPage', issue: 'issuePage', newIssue: 'newIssuePage', pulls: 'pullsPage', pull: 'pullPage', newPull: 'newPullPage', releases: 'releasesPage' }[p.name];
    return [
      h('div.hub-head',
        h('div', h('h3', h('button.link', { type: 'button', onclick: () => this.go(repo.owner === ME ? 'home' : 'explore') }, repo.owner), ' / ', h('button.link.strong', { type: 'button', onclick: () => this.go('code', { repo: repo.full }) }, repo.name), h('span.tag', repo.private ? 'Private' : 'Public')),
          repo.forkOf ? h('small', 'форк репозитория ', h('button.link', { type: 'button', onclick: () => this.go('code', { repo: repo.forkOf }) }, repo.forkOf)) : null),
        h('div.hub-actions',
          button(repo.watching ? 'Слежу' : 'Watch', { icon: 'bell', kind: `small ${repo.watching ? 'on' : ''}`, title: 'Получать уведомления об изменениях', onclick: () => this.attempt(() => this.hub.watch(repo.full), repo.watching ? 'Уведомления выключены' : 'Теперь ты получишь уведомление о каждом изменении') }),
          button(`${repo.starred ? 'В избранном' : 'Star'} ${repo.stars}`, { icon: 'star', kind: `small ${repo.starred ? 'on' : ''}`, onclick: () => this.attempt(() => this.hub.star(repo.full)) }),
          button(`Fork ${repo.forks}`, { icon: 'fork', kind: 'small', onclick: () => {
            const mine = this.attempt(() => this.hub.fork(repo.full), 'Форк создан: это твоя копия на GitHub');
            if (mine) this.go('code', { repo: mine.full });
          } }))),
      h('nav.hub-tabs', { 'aria-label': 'Разделы репозитория' }, tab('code', 'code', 'Code'), tab('issues', 'issue', 'Issues', open(repo.issues)), tab('pulls', 'pull', 'Pull requests', open(repo.pulls)), tab('releases', 'tag', 'Releases', repo.releases.length)),
      this[page](repo),
    ];
  }

  codePage(repo) {
    const branch = this.page.branch && repo.branches[this.page.branch] ? this.page.branch : repo.default;
    const tip = repo.branches[branch];
    const https = GitHub.url(repo);
    if (!tip) {
      const lines = ['git init', 'git add .', 'git commit -m "Первый коммит"', `git remote add origin ${https}`, 'git push -u origin main'];
      return h('div.stack', h('h4', 'Репозиторий пустой'), h('p', 'Адрес репозитория:'), this.urlBox(repo), h('p', 'Чтобы отправить сюда папку с компьютера:'), h('pre.mono.box', lines.join('\n')));
    }
    const { tree } = repo.commits[tip];
    const dir = this.page.dir ?? '';
    const names = new Map();
    for (const p of Object.keys(tree)) {
      if (!p.startsWith(dir)) continue;
      const rest = p.slice(dir.length);
      const i = rest.indexOf('/');
      names.set(i < 0 ? rest : rest.slice(0, i), i >= 0);
    }
    const list = [...names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const last = repo.commits[tip];
    const count = history(repo, tip).length;
    const readme = !dir && Object.keys(tree).find((f) => /^readme\.md$/i.test(f));
    const select = h('select.field.small', { 'aria-label': 'Ветка', onchange: (e) => this.go('code', { repo: repo.full, branch: e.target.value }) }, Object.keys(repo.branches).map((b) => h('option', { value: b, selected: b === branch }, b)));
    return h('div.stack',
      h('div.row', h('div.row', icon('branch', 18), select, h('button.link', { type: 'button', onclick: () => this.go('branches', { repo: repo.full }) }, plural(Object.keys(repo.branches).length, 'ветка', 'ветки', 'веток'))),
        this.hub.canWrite(repo) ? button('Создать файл', { icon: 'plus', kind: 'small', onclick: () => this.go('edit', { repo: repo.full, branch, path: '' }) }) : null),
      this.urlBox(repo),
      h('div.hub-files',
        h('header', h('b', last.author), h('span', firstLine(last.msg)), h('button.link', { type: 'button', onclick: () => this.go('commits', { repo: repo.full, branch }) }, plural(count, 'коммит', 'коммита', 'коммитов'))),
        dir ? h('button.file-row', { type: 'button', onclick: () => this.go('code', { repo: repo.full, branch, dir: dir.replace(/[^/]+\/$/, '') }) }, icon('up', 18), '..') : null,
        list.map(([name, isDir]) => h('button.file-row', { type: 'button', onclick: () => (isDir ? this.go('code', { repo: repo.full, branch, dir: `${dir}${name}/` }) : this.go('file', { repo: repo.full, branch, path: dir + name })) }, icon(isDir ? 'folder' : 'file', 18), name))),
      readme ? h('div.hub-card', h('header', h('b', readme)), h('div.readme', markdown(tree[readme]))) : null);
  }
  urlBox(repo) {
    const box = h('div.url-box');
    const draw = (ssh) => {
      const url = GitHub.url(repo, ssh);
      fill(box, h('div.seg', ['HTTPS', 'SSH'].map((k) => h('button', { type: 'button', 'aria-pressed': String((k === 'SSH') === ssh), onclick: () => draw(k === 'SSH') }, k))), h('code', url), button('', { icon: 'copy', kind: 'small', title: 'Скопировать адрес', onclick: () => copyText(url) }));
    };
    draw(false);
    return box;
  }

  filePage(repo) {
    const { path, branch } = this.page;
    const text = repo.commits[repo.branches[branch]]?.tree[path];
    if (text === undefined) return h('div.empty', h('p', 'Этого файла в ветке больше нет.'));
    return h('div.hub-card', h('header', h('b', path), h('span.muted', branch),
      this.hub.canWrite(repo) ? h('span.row', button('Изменить', { icon: 'edit', kind: 'small', onclick: () => this.go('edit', { repo: repo.full, branch, path }) }), button('', { icon: 'trash', kind: 'small', title: 'Удалить файл', onclick: () => {
        if (this.attempt(() => this.hub.commitFile({ repo: repo.full, branch, path, text: null }), 'Файл удалён коммитом')) this.go('code', { repo: repo.full, branch });
      } })) : null),
    picture(text, path) ?? sideways(h('pre.mono.numbered', text.replace(/\n$/, '').split('\n').map((l) => h('span', l || ' ')))));
  }
  editPage(repo) {
    const { path, branch } = this.page;
    const old = path ? repo.commits[repo.branches[branch]].tree[path] : '';
    const name = h('input.field', { type: 'text', value: path, placeholder: 'имя файла', spellcheck: 'false', autocomplete: 'off' });
    const text = h('textarea.field.mono', { rows: 10, spellcheck: 'false', value: old });
    const msg = h('input.field', { type: 'text', placeholder: `${path ? 'Update' : 'Create'} ${path || 'файл'}`, autocomplete: 'off' });
    return h('form.stack', { onsubmit: (e) => {
      e.preventDefault();
      if (path && text.value === old) return toast('Текст не изменился, сохранять нечего.', 'bad');
      const ok = this.attempt(() => this.hub.commitFile({ repo: repo.full, branch, path: name.value, text: text.value, message: msg.value }), 'Коммит сделан прямо на GitHub');
      if (ok) this.go('file', { repo: repo.full, branch, path: name.value.trim() });
      return undefined;
    } }, h('label.stack', 'Файл', name), h('label.stack', 'Текст', text), h('label.stack', 'Сообщение коммита', msg), h('div', button('Сохранить коммит', { kind: 'primary', type: 'submit' })));
  }

  commitsPage(repo) {
    const branch = this.page.branch ?? repo.default;
    return h('div.stack', h('h4', `История ветки ${branch}`), h('ul.hub-list', history(repo, repo.branches[branch]).map((c) => h('li',
      h('button.link.big', { type: 'button', onclick: () => this.go('commit', { repo: repo.full, n: c.id }) }, firstLine(c.msg)), h('code.hash', short(c.id)), h('p', `${c.author}, ${when(c.time)}`)))));
  }
  commitPage(repo) {
    const c = repo.commits[this.page.n];
    const before = repo.commits[c.parents[0]]?.tree ?? {};
    const files = [...new Set([...Object.keys(before), ...Object.keys(c.tree)])].filter((p) => before[p] !== c.tree[p]);
    return h('div.stack', h('h4', firstLine(c.msg)), h('p.muted', `${c.author}, ${when(c.time)}, ${short(c.id)}`), files.map((path) => diffCard({ path, before: before[path], after: c.tree[path] })));
  }
  branchesPage(repo) {
    return h('div.stack', h('h4', 'Ветки'), h('ul.hub-list', Object.entries(repo.branches).map(([name, id]) => h('li', h('div.row', h('span', h('b', name), name === repo.default ? h('span.tag', 'default') : null),
      this.hub.canWrite(repo) && name !== repo.default ? button('Удалить', { icon: 'trash', kind: 'small quiet', onclick: () => this.attempt(() => this.hub.deleteBranch(repo.full, name), 'Ветка удалена на GitHub') }) : null), h('p', firstLine(repo.commits[id].msg))))));
  }

  // ---------- Issues ----------

  issuesPage(repo) {
    return h('div.stack', h('div.row', h('h4', 'Задачи и сообщения об ошибках'), button('Новая задача', { icon: 'plus', kind: 'small primary', onclick: () => this.go('newIssue', { repo: repo.full }) })),
      repo.issues.length ? h('ul.hub-list', [...repo.issues].reverse().map((i) => h('li', h('span.dot', { class: i.open ? 'open' : 'closed' }), h('button.link.big', { type: 'button', onclick: () => this.go('issue', { repo: repo.full, n: i.n }) }, i.title), h('p', `#${i.n}, ${i.author}, ${i.open ? 'открыта' : 'закрыта'}${i.assignee ? `, исполнитель ${i.assignee}` : ''} `, (i.labels ?? []).map((l) => h('span.tag', l)))))) : h('div.empty', h('p', 'Issue это запись о задаче или ошибке. Пока ни одной нет.')));
  }
  newIssuePage(repo) {
    const title = h('input.field', { type: 'text', autocomplete: 'off' });
    const body = h('textarea.field', { rows: 5 });
    const labels = LABELS.map(([id, note]) => [id, note, h('input', { type: 'checkbox' })]);
    const me = h('input', { type: 'checkbox' });
    return h('form.stack', { onsubmit: (e) => {
      e.preventDefault();
      const issue = this.attempt(() => this.hub.createIssue({ repo: repo.full, title: title.value, body: body.value, labels: labels.filter(([, , box]) => box.checked).map(([id]) => id), assignee: me.checked ? ME : null }), 'Задача создана');
      if (issue) this.go('issue', { repo: repo.full, n: issue.n });
    } }, h('h4', 'Новая задача'), h('label.stack', 'Заголовок', title), h('label.stack', 'Что случилось или что нужно сделать', body),
    h('fieldset.labels', h('legend', 'Метки (labels)'), labels.map(([id, note, box]) => h('label.check', box, h('span', h('span.tag', id), ` ${note}`)))),
    h('label.check', me, 'Назначить себя исполнителем (assignee)'), h('div', button('Создать задачу', { kind: 'primary', type: 'submit' })));
  }
  issuePage(repo) {
    const issue = repo.issues.find((i) => i.n === this.page.n);
    return h('div.stack', h('h4', `${issue.title} `, h('span.muted', `#${issue.n}`)), h('span.pill', { class: issue.open ? 'ok' : 'done' }, issue.open ? 'Открыта' : issue.closedBy ? `Закрыта через Pull Request #${issue.closedBy}` : 'Закрыта'),
      issue.labels?.length || issue.assignee ? h('p', (issue.labels ?? []).map((l) => h('span.tag', l)), issue.assignee ? ` Исполнитель: ${issue.assignee}` : '') : null,
      this.thread(repo, issue), h('div.row', button(issue.open ? 'Закрыть задачу' : 'Открыть снова', { kind: 'small', onclick: () => this.attempt(() => this.hub.toggleIssue(repo.full, issue.n)) })));
  }
  thread(repo, item) {
    const text = h('textarea.field', { rows: 3, 'aria-label': 'Комментарий', placeholder: 'Написать комментарий' });
    return [
      item.body ? h('div.comment', h('b', item.author), h('p', item.body)) : null,
      (item.reviews ?? []).map((r) => h('div.comment', { class: r.verdict === 'approve' ? 'approve' : 'changes' }, h('b', `${r.author} ${r.verdict === 'approve' ? 'одобрил изменения' : r.verdict === 'changes' ? 'просит исправить' : 'оставил отзыв'}`), r.text ? h('p', r.text) : null)),
      item.comments.map((c) => h('div.comment', h('b', c.author), h('p', c.text))),
      h('form.stack', { onsubmit: (e) => {
        e.preventDefault();
        if (this.attempt(() => this.hub.comment(repo.full, item.n, text.value))) this.render();
      } }, text, h('div', button('Отправить комментарий', { kind: 'small', type: 'submit' }))),
    ];
  }

  // ---------- Pull Request ----------

  pullsPage(repo) {
    const target = repo.forkOf ? this.hub.repo(repo.forkOf) : null;
    return h('div.stack', h('div.row', h('h4', 'Запросы на слияние'), button('Новый Pull Request', { icon: 'plus', kind: 'small primary', onclick: () => this.go('newPull', { repo: repo.full }) })),
      target ? h('p.muted', 'Это форк. Чтобы предложить изменения автору, выбери в форме репозиторий ', h('b', target.full), '.') : null,
      repo.pulls.length ? h('ul.hub-list', [...repo.pulls].reverse().map((p) => h('li', h('span.dot', { class: p.state }), h('button.link.big', { type: 'button', onclick: () => this.go('pull', { repo: repo.full, n: p.n }) }, p.title), h('p', `#${p.n}, ${p.author}: ${p.head} → ${p.base}, ${{ open: 'открыт', merged: 'слит', closed: 'закрыт' }[p.state]}`)))) : h('div.empty', h('p', 'Pull Request предлагает влить одну ветку в другую и обсудить изменения. Пока ни одного нет.')));
  }

  newPullPage(repo) {
    const upstream = repo.forkOf && this.hub.repo(repo.forkOf);
    const f = this.page;
    f.into ??= upstream ? upstream.full : repo.full;
    const into = this.hub.repo(f.into);
    const fork = repo.forkOf ? repo : this.hub.repos.find((r) => r.owner === ME && r.forkOf === repo.full);
    const heads = into === repo && !(upstream) ? [
      ...Object.keys(repo.branches).map((b) => ({ value: b, label: b })),
      ...(fork && fork !== repo ? Object.keys(fork.branches).map((b) => ({ value: `${ME}:${b}`, label: `${fork.full}: ${b}` })) : []),
    ] : into === repo ? Object.keys(repo.branches).map((b) => ({ value: b, label: b })) : Object.keys(fork.branches).map((b) => ({ value: `${ME}:${b}`, label: `${fork.full}: ${b}` }));
    f.base ??= into.default;
    if (!heads.some((x) => x.value === f.head)) f.head = heads.findLast((x) => x.value !== f.base && this.hub.compare(into.full, f.base, x.value)?.commits.length)?.value ?? heads.find((x) => x.value !== f.base)?.value ?? heads[0]?.value;
    const cmp = f.head && f.head !== f.base ? this.hub.compare(into.full, f.base, f.head) : null;
    const pick = (label, value, options, set) => h('label.stack', label, h('select.field', { onchange: (e) => {
      set(e.target.value);
      this.render();
    } }, options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label))));
    const title = h('input.field', { type: 'text', value: f.title ?? (cmp?.commits.length ? firstLine(cmp.commits[0].msg) : ''), autocomplete: 'off', oninput: (e) => {
      f.title = e.target.value;
    } });
    const body = h('textarea.field', { rows: 3, placeholder: 'Что и зачем изменено', value: f.body ?? '', oninput: (e) => {
      f.body = e.target.value;
    } });
    return h('form.stack', { onsubmit: (e) => {
      e.preventDefault();
      const pull = this.attempt(() => this.hub.createPull({ repo: into.full, base: f.base, head: f.head, title: title.value, body: body.value }), 'Pull Request создан');
      if (pull) this.go('pull', { repo: into.full, n: pull.n });
    } },
    h('h4', 'Новый Pull Request'),
    upstream ? pick('Репозиторий, куда предлагаешь', f.into, [upstream, repo].map((r) => ({ value: r.full, label: r.full })), (v) => {
      Object.assign(f, { into: v, base: null, head: null });
      f.base = undefined;
    }) : null,
    h('div.pr-pick', pick('Куда (base)', f.base, Object.keys(into.branches).map((b) => ({ value: b, label: b })), (v) => {
      f.base = v;
    }), icon('back', 22), pick('Откуда (compare)', f.head, heads, (v) => {
      f.head = v;
    })),
    cmp?.commits.length ? [
      h('p.note-line', { class: cmp.conflicts.length ? 'bad' : 'ok' }, cmp.conflicts.length ? `Есть конфликт: ${cmp.conflicts.join(', ')}.` : 'Можно слить автоматически: конфликтов нет.'),
      h('label.stack', 'Заголовок', title), h('label.stack', 'Описание', body),
      h('div', button('Создать Pull Request', { kind: 'primary', type: 'submit' })), h('h4', 'Что изменится'), cmp.files.map(diffCard),
    ] : h('div.empty', h('p', 'Между этими ветками нет разницы. Выбери ветку с новыми коммитами. Если её нет в списке, сначала отправь её командой git push.')));
  }

  pullPage(repo) {
    const pull = repo.pulls.find((p) => p.n === this.page.n);
    const open = pull.state === 'open';
    const cmp = open ? this.hub.compare(repo.full, pull.base, pull.head) : null;
    const files = cmp?.files ?? pull.files ?? [];
    const mine = this.hub.canWrite(repo);
    const branch = pull.head.split(':').at(-1);
    const way = h('select.field.small', { 'aria-label': 'Способ слияния' }, METHODS.map(([value, label]) => h('option', { value }, label)));
    return h('div.stack',
      h('h4', `${pull.title} `, h('span.muted', `#${pull.n}`)),
      h('p', h('span.pill', { class: { open: 'ok', merged: 'merged', closed: 'done' }[pull.state] }, { open: 'Открыт', merged: 'Слит', closed: 'Закрыт' }[pull.state]), ` ${pull.author} предлагает влить `, h('code', pull.head), ' в ', h('code', pull.base)),
      this.thread(repo, pull),
      open ? h('div.merge-box', { class: cmp?.conflicts.length ? 'bad' : '' },
        h('p', cmp?.conflicts.length ? `Конфликт в файлах: ${cmp.conflicts.join(', ')}. Реши его у себя: влей ${pull.base} в свою ветку, исправь и отправь снова.` : 'Конфликтов нет, ветку можно слить.'),
        mine ? h('div.row', h('label.row.start', 'Способ', way), button('Слить Pull Request', { icon: 'pull', kind: 'primary', disabled: Boolean(cmp?.conflicts.length), onclick: () => this.attempt(() => this.hub.mergePull({ repo: repo.full, n: pull.n, method: way.value }), 'Pull Request слит') }),
          pull.reviews.at(-1)?.verdict === 'approve' ? null : [
            button('Одобрить (Approve)', { icon: 'check', kind: 'small', onclick: () => this.attempt(() => this.hub.review({ repo: repo.full, n: pull.n, author: ME, text: 'Посмотрел, всё в порядке.' })) }),
            button('Попросить исправить (Request changes)', { icon: 'edit', kind: 'small', onclick: () => this.attempt(() => this.hub.review({ repo: repo.full, n: pull.n, author: ME, verdict: 'changes', text: 'Нужны правки. Сделай новый коммит в этой же ветке.' })) }),
          ],
          button('Закрыть без слияния', { kind: 'small quiet', onclick: () => this.attempt(() => this.hub.closePull(repo.full, pull.n)) }))
          : h('div.stack', h('p', `Слить может только владелец, ${repo.owner}. Твоя часть работы сделана.`), button('Показать, как ответит преподаватель', { kind: 'small', onclick: () => this.attempt(() => {
            this.hub.review({ repo: repo.full, n: pull.n, author: repo.owner, text: 'Спасибо! Изменения понятные, принимаю.' });
            this.hub.mergePull({ repo: repo.full, n: pull.n, author: repo.owner });
          }, 'Преподаватель проверил и слил') })))
        : pull.state === 'merged' && mine && repo.branches[branch] && branch !== repo.default ? h('div', button(`Удалить ветку ${branch}`, { icon: 'trash', kind: 'small', onclick: () => this.attempt(() => this.hub.deleteBranch(repo.full, branch), 'Ветка удалена на GitHub') })) : null,
      h('h4', `Files changed, изменённые файлы: ${files.length}`), files.map(diffCard));
  }

  releasesPage(repo) {
    const tag = h('input.field', { type: 'text', placeholder: 'v1.0', list: 'tags', autocomplete: 'off', spellcheck: 'false' });
    const title = h('input.field', { type: 'text', autocomplete: 'off' });
    return h('div.stack', h('h4', 'Релизы'),
      repo.releases.map((r) => h('article.hub-card', h('header', h('b', r.title), h('span.tag', r.tag)), h('p', `Готовая версия программы, ${when(r.time)}`))),
      Object.keys(repo.tags).length ? h('p', 'Теги: ', Object.keys(repo.tags).map((t) => h('span.tag', t))) : null,
      this.hub.canWrite(repo) ? h('form.stack', { onsubmit: (e) => {
        e.preventDefault();
        if (this.attempt(() => this.hub.createRelease({ repo: repo.full, tag: tag.value, title: title.value }), 'Релиз выпущен')) this.render();
      } }, h('label.stack', 'Тег', tag), h('label.stack', 'Название', title), h('div', button('Выпустить релиз', { kind: 'primary small', type: 'submit' }))) : null);
  }
}

const picture = (text, path) => (text?.startsWith('data:image/') ? h('div.picture', h('img', { src: text, alt: `Картинка ${path}` })) : null);

function diffCard({ path, before, after }) {
  return h('div.hub-card', h('header', h('b', path), h('span.tag', before === undefined ? 'новый' : after === undefined ? 'удалён' : 'изменён')),
    picture(after ?? before, path) ?? sideways(h('pre.mono.diff', diffLines(before ?? '', after ?? '').map((d) => h('span', { class: { '+': 'plus', '-': 'minus', ' ': '' }[d.t] }, `${d.t} ${d.line}`)))));
}
function markdown(text) {
  return parseMarkdown(text.replace(/^# /gm, '## ')).map((b) => {
    if (b.type === 'h') return h('h4', { html: inline(b.text) });
    if (b.type === 'list') return h(b.ordered ? 'ol' : 'ul', b.items.map((i) => h('li', { html: inline(i) })));
    if (b.type === 'code') return sideways(h('pre.mono.box', b.code));
    return h('p', { html: inline(b.text ?? '') });
  });
}
