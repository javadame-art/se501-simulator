// Рисует блоки урока: текст, примеры кода, терминал, схемы, таблицы.
import { leave } from './motion.js';
import { button, dialog, h } from './dom.js';
import { icon } from './icons.js';
import { inline, parseMarkdown } from './markdown.js';
import { highlight } from './highlight.js';
import { course, lessonById, loadLessons } from './content.js';
import { sideways } from './sideways.js';
import { compile } from '../sim/csharp/index.js';
import { buildFlow, measure } from '../sim/csharp/flow.js';
import { flowToSvg, nodeSvg } from '../panels/flow-shapes.js';
import { Visualizer } from '../panels/visualizer.js';

const NOTES = { life: 'Пример из жизни', tip: 'Полезно знать', warn: 'Осторожно', rule: 'Запомни', task: 'Условие преподавателя' };

export function renderMarkdown(source) {
  return parseMarkdown(source).map(renderBlock);
}

/** Таблица. Если на узком экране она не помещается, строки становятся карточками: подпись колонки слева, значение справа. */
function tableOf({ head, rows }) {
  const table = h('table.data', head ? h('thead', h('tr', head.map((c) => h('th', { html: inline(c) })))) : null,
    h('tbody', rows.map((r) => h('tr', r.map((c, i) => h('td', head?.[i] && (i || /^\d+$/.test(c)) ? h('span.col', { html: inline(head[i]), 'aria-hidden': 'true' }) : null, h('div', { html: inline(c) })))))));
  const box = h('div.scroll-x', table);
  let width = 0;
  new ResizeObserver(() => {
    if (!box.clientWidth || box.clientWidth === width) return;
    width = box.clientWidth;
    box.classList.remove('cards');
    box.classList.toggle('cards', Boolean(head) && innerWidth <= 640 && table.offsetWidth > width + 1);
  }).observe(box);
  return sideways(box);
}

export function renderBlock(b) {
  switch (b.type) {
    case 'h': return h(`h${b.level}`, { html: inline(b.text) });
    case 'list': return h(b.ordered ? 'ol' : 'ul', b.items.map((t) => h('li', { html: inline(t) })));
    case 'note': return h('aside.note', { class: b.kind }, h('b', NOTES[b.kind] ?? NOTES.tip), h('p', { html: inline(b.text) }));
    case 'table': return tableOf(b);
    case 'code': return (CODE[b.lang] ?? CODE.text)(b);
    default: return h('p', { html: inline(b.text) });
  }
}

const CODE = {
  text: (b) => sideways(h('pre.mono.box', b.code)),
  tree: (b) => sideways(h('pre.mono.box.tree', b.code)),
  xml: (b) => sideways(h('pre.mono.box', b.code)),
  csharp(b) {
    const { program, error } = compile(b.code);
    const card = h('figure.code-card', { class: b.flags.includes('err') ? 'err' : '' }, sideways(h('pre.mono', { html: highlight(b.code) })));
    if (b.flags.includes('err')) {
      if (error) card.append(h('figcaption', `Строка ${error.line}: ${error.message}`));
      return card;
    }
    if (error || b.flags.includes('plain')) return card;
    const flowBox = h('div.code-flow', { hidden: !b.flags.includes('flow') });
    const draw = () => {
      if (!flowBox.firstChild) flowBox.innerHTML = flowToSvg(buildFlow(program, b.code));
    };
    if (!flowBox.hidden) draw();
    const flowBtn = button('Блок-схема', { icon: 'flow', kind: 'small', 'aria-pressed': String(!flowBox.hidden), onclick: () => {
      draw();
      flowBox.hidden = !flowBox.hidden;
      flowBtn.setAttribute('aria-pressed', String(!flowBox.hidden));
    } });
    card.append(h('div.code-tools', button('По шагам', { icon: 'steps', kind: 'small', onclick: () => {
      const viz = new Visualizer({ code: b.code, inputs: b.inputs });
      dialog({ title: 'Выполнение по шагам', body: viz.el, full: true, onclose: () => viz.destroy() });
    } }), flowBtn), sideways(flowBox));
    return card;
  },
  flow(b) {
    const { program } = compile(b.code);
    const el = h('figure.flow-figure');
    if (program) el.innerHTML = flowToSvg(buildFlow(program, b.code));
    return sideways(el);
  },
  terminal(b) {
    const color = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\{([rgycb]):([^}]*)\}/g, '<span class="a-$1">$2</span>');
    return sideways(h('pre.mono.box.shell', b.code.split('\n').map((l) => (l.startsWith('$ ') ? h('div', h('b', '$ '), l.slice(2)) : h('div', { html: color(l) || '&nbsp;' })))));
  },
  pipeline(b) {
    const items = b.code.split('->').map((s) => s.trim().split('|').map((x) => x.trim()));
    return h('ol.pipeline', items.map(([title, note]) => h('li', h('b', { html: inline(title) }), note ? h('span', { html: inline(note) }) : null)));
  },
  shapes() {
    const rows = [['terminal', 'Начало', 'Начало и конец алгоритма'], ['io', 'Ввод n', 'Ввод и вывод данных'], ['process', 'sum = 0', 'Действие: вычислить, запомнить'], ['decision', 'n > 0', 'Условие. Две стрелки: «да» и «нет»']];
    return h('ul.shapes', rows.map(([shape, text, note]) => {
      const m = measure(shape, text);
      const li = h('li', h('span', note));
      li.insertAdjacentHTML('afterbegin', `<svg class="flow" viewBox="-2 -2 ${m.w + 4} ${m.h + 4}" width="${m.w + 4}" height="${m.h + 4}" aria-hidden="true">${nodeSvg({ id: shape, shape, x: 0, y: 0, ...m })}</svg>`);
      return li;
    }));
  },
};

/** Подсказка по нажатию на термин. Подключается один раз на всю страницу. */
export function setupTermPopovers() {
  let pop = null;
  const close = () => {
    if (pop) leave(pop, { to: { opacity: 0, transform: 'scale(.96)' }, duration: 110 });
    pop = null;
  };
  document.addEventListener('click', async (e) => {
    const link = e.target.closest('.term');
    if (!link) {
      if (pop && !pop.contains(e.target)) close();
      return;
    }
    e.preventDefault();
    const same = pop?.dataset.for === link.dataset.term;
    close();
    if (same) return;
    let t = course.terms.get(link.dataset.term);
    if (t && t.text === undefined) {
      // Термин из урока, который ещё не открывали: в оглавлении есть только слово.
      await loadLessons([lessonById(t.lesson)]).catch(() => {});
      t = course.terms.get(t.id);
    }
    if (!t?.text || !link.isConnected) return;
    close();
    pop = h('div.popover', { role: 'dialog', dataset: { for: t.id } }, h('b', t.term), t.en ? h('small', t.en) : null, h('p', { html: inline(t.text) }), t.example ? h('p.muted', { html: inline(t.example) }) : null);
    (link.closest('dialog') ?? document.body).append(pop);
    const r = link.getBoundingClientRect();
    const box = pop.getBoundingClientRect();
    // Подсказка вырастает из слова, на которое нажали.
    const above = r.bottom + box.height + 14 > innerHeight;
    pop.style.left = `${Math.max(12, Math.min(r.left, innerWidth - box.width - 12))}px`;
    pop.style.top = `${above ? Math.max(12, r.top - box.height - 8) : r.bottom + 8}px`;
    pop.style.transformOrigin = `${r.left + r.width / 2 - parseFloat(pop.style.left)}px ${above ? '100%' : '0'}`;
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  addEventListener('scroll', close, { passive: true });
  addEventListener('hashchange', close);
}
export { icon };
