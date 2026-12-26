// Просмотр блок-схемы: масштаб и подсветка текущего блока.
import { button, h } from '../core/dom.js';
import { compile } from '../sim/csharp/index.js';
import { buildFlow } from '../sim/csharp/flow.js';
import { flowToSvg } from './flow-shapes.js';

export class FlowView {
  constructor({ code = '', tools = true } = {}) {
    this.zoom = 1;
    this.stage = h('div.flow-stage');
    this.el = h('div.flow-view',
      tools ? h('div.flow-tools', button('', { icon: 'zoomout', kind: 'small', title: 'Уменьшить схему', onclick: () => this.scale(this.zoom / 1.2) }), button('', { icon: 'zoomin', kind: 'small', title: 'Увеличить схему', onclick: () => this.scale(this.zoom * 1.2) })) : null,
      this.stage);
    if (code) this.setCode(code);
  }
  setCode(code) {
    if (code === this.code) return;
    this.code = code;
    const r = compile(code);
    if (r.error) {
      this.stage.replaceChildren(h('div.empty', h('p', 'Схема появится, когда в коде не будет ошибок.'), h('p', `Строка ${r.error.line}: ${r.error.message}`)));
      this.svg = null;
      return;
    }
    this.stage.innerHTML = flowToSvg(buildFlow(r.program, code));
    this.svg = this.stage.firstElementChild;
    this.width = Number(this.svg.getAttribute('width'));
    this.scale(this.zoom);
  }
  scale(z) {
    this.zoom = Math.min(2, Math.max(0.5, z));
    if (!this.svg) return;
    this.svg.style.width = `${Math.round(this.width * this.zoom)}px`;
    this.svg.style.height = 'auto';
    this.svg.style.maxWidth = this.zoom <= 1 ? '100%' : 'none';
  }
  highlight(id, verdict) {
    if (!this.svg) return;
    const next = id === null ? null : this.svg.querySelector(`[data-node="${id}"]`);
    if (id !== null && !next) return; // шаг без своего блока (например, break внутри switch)
    this.svg.querySelector('.active')?.classList.remove('active', 'yes', 'no');
    if (!next) return;
    next.classList.add('active');
    if (verdict !== undefined) next.classList.add(verdict ? 'yes' : 'no');
    const a = next.getBoundingClientRect();
    const b = this.stage.getBoundingClientRect();
    if (a.top < b.top + 30 || a.bottom > b.bottom - 30) this.stage.scrollBy({ top: a.top - b.top - b.height / 2.6, behavior: 'smooth' });
  }
}
