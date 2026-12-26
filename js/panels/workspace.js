// Учебный компьютер: терминал, папки, GitHub и «Что внутри» во вкладках одного окна.
import { fill, h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { TerminalView } from './terminal.js';
import { ExplorerView } from './explorer.js';
import { HubView } from './hub.js';
import { ScopeView } from './scope.js';

const TABS = {
  terminal: ['Терминал', 'terminal'],
  explorer: ['Папки', 'folder'],
  github: ['GitHub', 'branch'],
  scope: ['Что внутри', 'flow'],
};

export class Workspace {
  constructor(world, { windows = ['terminal', 'explorer', 'github', 'scope'], open = windows[0], exam = false } = {}) {
    this.world = world;
    this.tabs = h('div.tabs', { role: 'tablist' }, windows.map((id) => h('button', { type: 'button', role: 'tab', id: `tab-${id}`, dataset: { tab: id }, onclick: () => this.show(id) }, icon(TABS[id][1], 18), h('span', TABS[id][0]))));
    this.body = h('div.panel-body');
    this.el = h('div.panel', this.tabs, this.body);
    this.views = {};
    const make = {
      terminal: () => new TerminalView(world, { exam, onOpen: (path) => this.openFile(path), onExplore: (path) => this.explore(path) }),
      explorer: () => new ExplorerView(world, { onTerminal: () => this.show('terminal') }),
      github: () => new HubView(world),
      scope: () => new ScopeView(world),
    };
    for (const id of windows) this.views[id] = make[id]();
    this.show(open, false);
  }
  show(id, focus = true) {
    if (!this.views[id]) return;
    this.current = id;
    for (const t of this.tabs.children) t.setAttribute('aria-selected', String(t.dataset.tab === id));
    fill(this.body, this.views[id].el);
    if (id === 'terminal') {
      const { terminal } = this.views;
      terminal.screen.scrollTop = terminal.screen.scrollHeight;
      if (focus) terminal.focus();
    }
    if (id === 'explorer' && !this.views.explorer.file) this.views.explorer.go(this.views.explorer.path);
  }
  openFile(path) {
    this.views.explorer?.open(path);
    this.show('explorer', false);
  }
  explore(path) {
    this.views.explorer?.go(path);
    this.show('explorer', false);
  }
  destroy() {
    for (const v of Object.values(this.views)) v.destroy();
  }
}
