// Учебный компьютер: терминал, папки, GitHub и «Что внутри» во вкладках одного окна.
import { fill, h } from '../core/dom.js';
import { sideways } from '../core/sideways.js';
import { icon } from '../core/icons.js';
import { TerminalView } from './terminal.js';
import { ExplorerView } from './explorer.js';
import { HubView } from './hub.js';
import { ScopeView } from './scope.js';
import { DrawioView } from './drawio.js';

const TABS = {
  terminal: ['Терминал', 'terminal'],
  explorer: ['Папки', 'folder'],
  github: ['GitHub', 'branch'],
  scope: ['Что внутри', 'flow'],
  drawio: ['draw.io', 'edit'],
};

export class Workspace {
  constructor(world, { windows = ['terminal', 'explorer', 'github', 'scope'], open = windows[0], exam = false, diagram = null } = {}) {
    this.world = world;
    this.tabs = h('div.tabs', { role: 'tablist' }, windows.map((id) => h('button', { type: 'button', role: 'tab', id: `tab-${id}`, dataset: { tab: id }, onclick: () => this.show(id) }, icon(TABS[id][1], 18), h('span', TABS[id][0]))));
    this.body = h('div.panel-body');
    this.el = h('div.panel', sideways(this.tabs), this.body);
    this.views = {};
    const make = {
      terminal: () => new TerminalView(world, { exam, onOpen: (path) => this.openFile(path), onExplore: (path) => this.explore(path) }),
      explorer: () => new ExplorerView(world, { onTerminal: () => this.show('terminal'), onDiagram: windows.includes('drawio') ? (path) => this.openDiagram(path) : null }),
      github: () => new HubView(world),
      scope: () => new ScopeView(world),
      drawio: () => new DrawioView(world, { task: diagram }),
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
    if (id === 'drawio') this.views.drawio.shown();
    if (id === 'explorer' && !this.views.explorer.file) this.views.explorer.go(this.views.explorer.path);
  }
  openDiagram(path) {
    if (this.views.drawio.open(path)) this.show('drawio', false);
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
