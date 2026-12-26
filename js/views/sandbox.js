// Песочница: все симуляторы без заданий.
import { fill, h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { store } from '../core/store.js';
import { World } from '../sim/world.js';
import { CSharpPanel } from '../panels/csharp-panel.js';
import { FlowEditor } from '../panels/flow-editor.js';
import { Workspace } from '../panels/workspace.js';
import { page } from './shell.js';

const STARTER = `using System;

namespace Sandbox
{
    class Program
    {
        static void Main(string[] args)
        {
            for (int i = 1; i <= 3; i++)
            {
                Console.WriteLine("Шаг " + i);
            }
        }
    }
}`;

let view = null;
export function leaveSandbox() {
  view?.destroy();
  view = null;
}

export function sandboxView() {
  const body = h('div.sandbox-body');
  const make = {
    code: () => new CSharpPanel({ practice: { starter: STARTER }, key: 'sandbox/code' }),
    computer: () => {
      const saved = store.world('sandbox');
      const world = new World(saved);
      if (!saved) world.run([{ do: 'repo', owner: 'teacher', name: 'csharp-examples', desc: 'Примеры программ на C# для студентов', files: { 'README.md': ['# csharp-examples', 'Примеры для первого курса.'], 'Hello.cs': ['Console.WriteLine("Привет!");'] } }]);
      world.onChange(() => store.saveWorld('sandbox', world.snapshot()));
      return new Workspace(world);
    },
    flow: () => new FlowEditor({ key: 'sandbox/flow' }),
  };
  const tabs = h('div.seg.big', { role: 'group', 'aria-label': 'Симулятор' }, [['code', 'Код C#', 'code'], ['computer', 'Терминал и GitHub', 'terminal'], ['flow', 'Блок-схема', 'flow']].map(([id, label, name]) => h('button', { type: 'button', dataset: { id }, onclick: () => show(id) }, icon(name, 18), label)));
  const show = (id) => {
    leaveSandbox();
    view = make[id]();
    for (const t of tabs.children) t.setAttribute('aria-pressed', String(t.dataset.id === id));
    fill(body, view.el);
  };
  show('code');
  return page('sandbox', [h('h1', 'Песочница'), h('p.lead', 'Все симуляторы без заданий: пробуй что угодно, сломать ничего нельзя.'), tabs, body]);
}
