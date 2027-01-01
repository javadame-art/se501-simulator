// Правая панель шага: выбирает нужный симулятор и сообщает уроку, когда задание выполнено.
import { add, button, dialog, fill, h } from '../core/dom.js';
import { sideways } from '../core/sideways.js';
import { icon } from '../core/icons.js';
import { inline } from '../core/markdown.js';
import { highlight } from '../core/highlight.js';
import { store } from '../core/store.js';
import { answerText, instantiate } from '../core/questions.js';
import { logAnswer } from '../core/report.js';
import { strip } from '../sim/shell.js';
import { compile } from '../sim/csharp/index.js';
import { buildFlow } from '../sim/csharp/flow.js';
import { buildWorld, prepareWorld, worldName } from '../sim/practice-world.js';
import { describe } from '../sim/world.js';
import { CSharpPanel } from './csharp-panel.js';
import { FlowEditor } from './flow-editor.js';
import { flowToSvg } from './flow-shapes.js';
import { questionCard } from './question.js';
import { TraceTable } from './trace-table.js';
import { Visualizer } from './visualizer.js';
import { Workspace } from './workspace.js';

const joined = (v) => [].concat(v ?? '').join('\n');

/** Возвращает { el, goals, solution(), reset(), destroy() } или null, если шагу панель не нужна. */
export function mountPractice(lesson, step, onSolved) {
  const p = step.practice;
  if (!p) return step.demo ? mountDemo(step.demo) : null;
  return { workspace, code, flow, trace, questions }[p.type](lesson, step, onSolved);
}

function mountDemo(demo) {
  const viz = new Visualizer({ code: joined(demo.code), inputs: demo.input ?? [] });
  return { el: h('div.panel', h('div.panel-body', viz.el)), destroy: () => viz.destroy() };
}

// ---------- Терминал, папки, GitHub ----------

function workspace(lesson, step, onSolved) {
  const p = step.practice;
  const key = `${lesson.id}/${worldName(step)}`;
  let world = prepareWorld(lesson, step, store.world(key), store.isDone(lesson.id, step.id));
  let ws;
  let solved = false;
  const reached = new Set();
  const list = h('ul.goals');
  const host = h('div.panel-host');

  const evaluate = () => {
    if (p.final) reached.clear(); // в экзаменационной задаче важно итоговое состояние
    p.goals.forEach((g, i) => {
      // after: цель засчитывается только после всех предыдущих.
      if (!reached.has(i) && (!g.after || reached.size >= i) && world.check(g)) reached.add(i);
    });
    if (!list.children.length) add(list, p.goals.map((g, i) => h('li', { class: reached.has(i) ? 'ok old' : '' }, icon('check', 18), h('span', { html: inline(g.label) }))));
    [...list.children].forEach((li, i) => li.classList.toggle('ok', reached.has(i)));
    if (!solved && reached.size === p.goals.length) {
      solved = true;
      if (!world.done.includes(step.id)) world.done.push(step.id);
      onSolved();
    }
    store.saveWorld(key, world.snapshot());
  };
  const attach = () => {
    ws?.destroy();
    ws = new Workspace(world, { windows: p.windows, open: p.open, diagram: p.diagram });
    fill(host, ws.el);
    world.onChange(evaluate);
    world.onFail = (line, lines) => store.recordCommand(lesson.id, step.id, line, strip(lines.findLast((l) => l.startsWith('\u0001h')) ?? lines[0] ?? ''));
    evaluate();
  };
  attach();
  return {
    el: host,
    goals: list,
    solution: () => h('ol.solution', p.solution.map((a) => {
      const d = describe(a);
      return h('li', h('span.tag', d.place), d.text ? h('span', d.text) : null, d.code ? h('pre.mono', d.code.trimEnd()) : null);
    })),
    reset() {
      world = buildWorld(lesson, step);
      solved = false;
      reached.clear();
      attach();
    },
    destroy: () => ws.destroy(),
  };
}

// ---------- Программа на C# ----------

function code(lesson, step, onSolved) {
  const p = step.practice;
  const panel = new CSharpPanel({ practice: p, key: `${lesson.id}/${step.id}`, onSolved });
  return {
    el: panel.el,
    solution: () => {
      const text = joined(p.solution);
      const { program } = compile(text);
      const box = h('div', sideways(h('pre.mono.box', { html: highlight(text) })));
      if (program) box.append(h('details', h('summary', 'Блок-схема решения'), sideways(h('div.flow-figure', { html: flowToSvg(buildFlow(program, text)) }))));
      return box;
    },
    reset: () => panel.resetCode(),
    destroy: () => panel.destroy(),
  };
}

function flow(lesson, step, onSolved) {
  const p = step.practice;
  const editor = new FlowEditor({ practice: p, key: `${lesson.id}/${step.id}`, onSolved });
  return {
    el: editor.el,
    solution: () => {
      const text = joined(p.solutionCode);
      return sideways(h('div.flow-figure', { html: flowToSvg(buildFlow(compile(text).program, text)) }));
    },
    destroy: () => editor.destroy(),
  };
}

function trace(_lesson, step, onSolved) {
  const table = new TraceTable({ practice: step.practice, onSolved });
  return { el: table.el, solution: () => {
    table.solve();
    return h('p', 'Таблица заполнена. Пройди её сверху вниз и сверь с кодом, потом нажми «Проверить таблицу».');
  }, destroy() {} };
}

// ---------- Быстрые вопросы на закрепление ----------

function questions(lesson, step, onSolved) {
  const list = step.practice.questions.map((q) => instantiate(q));
  let at = 0;
  const box = h('div.panel-body.pad');
  const show = () => {
    const q = list[at];
    const foot = h('div.row.start');
    const card = questionCard(q, { title: list.length > 1 ? `Вопрос ${at + 1} из ${list.length}` : 'Проверь себя', onAnswer: (right, response) => {
      logAnswer(q, right, response);
      if (!right) fill(foot, button('Попробовать ещё раз', { icon: 'reset', onclick: show }));
      else if (at < list.length - 1) fill(foot, button('Следующий вопрос', { icon: 'next', kind: 'primary', onclick: () => {
        at++;
        show();
      } }));
      else onSolved();
    } });
    fill(box, card, foot);
  };
  show();
  return { el: h('div.panel', box), solution: () => sideways(h('pre.mono.box', answerText(list[at]))), destroy() {} };
}

export { dialog };
