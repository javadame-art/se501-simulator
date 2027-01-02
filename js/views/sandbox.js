// Песочница: все симуляторы без заданий.
import { fill, h } from '../core/dom.js';
import { t, tAll } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { appear } from '../core/motion.js';
import { store } from '../core/store.js';
import { World } from '../sim/world.js';
import { CSharpPanel } from '../panels/csharp-panel.js';
import { FlowEditor } from '../panels/flow-editor.js';
import { Workspace } from '../panels/workspace.js';
import { sectionHero } from './section.js';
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
  // Терминал и draw.io это один и тот же учебный компьютер: сохранённая схема видна в папках.
  const computer = (open) => {
    const saved = store.world('sandbox');
    const world = new World(saved);
    if (!saved) world.run([tAll({ do: 'repo', owner: 'teacher', name: 'csharp-examples', desc: 'Примеры программ на C# для студентов', files: { 'README.md': ['# csharp-examples', 'Примеры для первого курса.'], 'Hello.cs': ['Console.WriteLine("Привет!");'] } })]);
    world.onChange(() => store.saveWorld('sandbox', world.snapshot()));
    return new Workspace(world, { open, windows: ['terminal', 'explorer', 'drawio', 'github', 'scope'] });
  };
  const make = {
    code: () => new CSharpPanel({ practice: { starter: t(STARTER) }, key: 'sandbox/code' }),
    computer: () => computer('terminal'),
    flow: () => new FlowEditor({ key: 'sandbox/flow' }),
    drawio: () => computer('drawio'),
  };
  const tools = h('div.tools.tone', { role: 'group', 'aria-label': 'Симулятор' }, [['code', 'Код C#', 'code'], ['computer', 'Терминал и GitHub', 'terminal'], ['drawio', 'draw.io', 'edit'], ['flow', 'Блок-схема с проверкой', 'flow']].map(([id, label, name]) => h('button', { type: 'button', dataset: { id }, onclick: () => show(id) }, h('span.mark', icon(name, 22)), h('b', label))));
  const show = (id) => {
    leaveSandbox();
    view = make[id]();
    for (const t of tools.children) t.setAttribute('aria-pressed', String(t.dataset.id === id));
    fill(body, view.el);
    appear(body);
  };
  show('code');
  return page('sandbox', [sectionHero('sandbox', 'Песочница', 'Пробуй что угодно: сломать ничего нельзя.'), tools, body]);
}
