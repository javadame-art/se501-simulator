// Карточка одного вопроса. Все типы вопросов рисуются здесь, проверка живёт в core/questions.js.
import { add, button, fill, h, shuffle } from '../core/dom.js';
import { sideways } from '../core/sideways.js';
import { icon } from '../core/icons.js';
import { inline } from '../core/markdown.js';
import { highlight } from '../core/highlight.js';
import { QUESTION_TITLES, answerText, isRight, shellWorld } from '../core/questions.js';
import { store } from '../core/store.js';
import { strip } from '../sim/shell.js';
import { CSharpPanel } from './csharp-panel.js';
import { Workspace } from './workspace.js';

const rich = (tag, text) => h(tag, { html: inline(text) });
const codeOf = (c) => [].concat(c).join('\n');

/**
 * @param q вопрос из файла урока
 * @param options { exam: без разбора сразу, onAnswer(правильно, ответ), number }
 */
export function questionCard(q, { exam = false, onAnswer, title = QUESTION_TITLES[q.type] } = {}) {
  const el = h('article.question', { class: `q-${q.type}` });
  const verdict = h('div.q-verdict', { role: 'status' });
  let getter = () => null;
  let lock = () => {};
  let done = false;

  const submit = (response) => {
    if (done || response === null) return;
    const right = isRight(q, response);
    done = true;
    lock(response, right);
    go.hidden = true;
    if (!exam) showVerdict(verdict, q, right);
    else fill(verdict, h('p.muted', 'Ответ записан.'));
    onAnswer?.(right, response);
  };
  const go = button('Ответить', { kind: 'primary', onclick: () => submit(getter()) });

  const bodies = {
    choice() {
      const many = Array.isArray(q.answer);
      const order = q.keepOrder ? q.options.map((_, i) => i) : shuffle(q.options.map((_, i) => i));
      const picked = new Set();
      const buttons = new Map();
      go.hidden = !many;
      const list = h('div.options', { role: many ? 'group' : 'radiogroup' }, order.map((i) => {
        const b = h('button.option-btn', { type: 'button', html: inline(q.options[i]), onclick: () => {
          if (done) return;
          if (!many) submit([i]);
          else {
            if (picked.has(i)) picked.delete(i);
            else picked.add(i);
            b.setAttribute('aria-pressed', String(picked.has(i)));
          }
        } });
        buttons.set(i, b);
        return b;
      }));
      getter = () => (picked.size ? [...picked] : null);
      lock = (resp) => {
        for (const [i, b] of buttons) {
          b.disabled = true;
          if (exam) b.classList.toggle('picked', resp.includes(i));
          else if ([].concat(q.answer).includes(i)) b.classList.add('ok');
          else if (resp.includes(i)) b.classList.add('bad');
        }
      };
      return [many ? h('p.muted', 'Здесь несколько правильных ответов.') : null, list];
    },
    input: () => textAnswer(1, q.placeholder ?? 'git …'),
    output: () => textAnswer(Math.min(6, Math.max(2, codeOf(q.code).split('Console.Write').length)), 'Напиши точно то, что появится на экране'),
    count: () => textAnswer(1, 'число'),
    order() {
      const items = shuffle(q.items);
      if (items.every((x, i) => x === q.items[i])) items.push(items.shift());
      const list = h('ol.sortable');
      const draw = () => fill(list, items.map((text, i) => h('li', { draggable: !done, dataset: { i }, ondragstart: (e) => {
        e.dataTransfer.setData('text/plain', i);
        e.dataTransfer.effectAllowed = 'move';
      }, ondragover: (e) => e.preventDefault(), ondrop: (e) => {
        e.preventDefault();
        const from = Number(e.dataTransfer.getData('text/plain'));
        items.splice(i, 0, ...items.splice(from, 1));
        draw();
      } }, rich('span', text), done ? null : h('span.row', button('', { icon: 'up', kind: 'small quiet', title: `Выше: ${text}`, disabled: i === 0, onclick: () => swap(i, i - 1) }), button('', { icon: 'down', kind: 'small quiet', title: `Ниже: ${text}`, disabled: i === items.length - 1, onclick: () => swap(i, i + 1) })))));
      const swap = (a, b) => {
        [items[a], items[b]] = [items[b], items[a]];
        draw();
        list.children[b].querySelectorAll('button')[b > a ? 1 : 0]?.focus();
      };
      draw();
      getter = () => [...items];
      lock = () => {
        done = true;
        draw();
        if (!exam) [...list.children].forEach((li, i) => li.classList.add(items[i] === q.items[i] ? 'ok' : 'bad'));
      };
      return list;
    },
    bug() {
      const lines = codeOf(q.code).split('\n');
      go.hidden = true;
      const box = h('div.bug-code', lines.map((l, i) => h('button', { type: 'button', 'aria-label': `Строка ${i + 1}: ${l.trim()}`, onclick: () => submit(i + 1) }, h('i', i + 1), h('code', { html: highlight(l) || ' ' }))));
      lock = (resp) => [...box.children].forEach((b, i) => {
        b.disabled = true;
        if (exam) b.classList.toggle('picked', resp === i + 1);
        else if (i + 1 === q.line) b.classList.add('ok');
        else if (i + 1 === resp) b.classList.add('bad');
      });
      return [h('p.muted', 'Нажми на строку, где ошибка.'), sideways(box)];
    },
    match() {
      const left = q.pairs.map((p) => p[0]);
      const right = shuffle(q.pairs.map((p) => p[1]));
      const answer = {};
      let active = left[0];
      const L = h('div.match-col');
      const Rr = h('div.match-col');
      const draw = () => {
        fill(L, left.map((t, i) => h('button', { type: 'button', disabled: done, 'aria-pressed': String(active === t), class: done && !exam ? (answer[t] === q.pairs[i][1] ? 'ok' : 'bad') : '', onclick: () => {
          active = t;
          draw();
        } }, h('i', answer[t] ? right.indexOf(answer[t]) + 1 : '?'), rich('span', t))));
        fill(Rr, right.map((t, i) => h('button', { type: 'button', disabled: done, class: Object.values(answer).includes(t) ? 'used' : '', onclick: () => {
          for (const k of Object.keys(answer)) if (answer[k] === t) delete answer[k];
          answer[active] = t;
          active = left.find((x) => !answer[x]) ?? active;
          draw();
        } }, h('i', i + 1), rich('span', t))));
      };
      draw();
      getter = () => (left.every((t) => answer[t]) ? answer : null);
      lock = draw;
      return [h('p.muted', 'Выбери слово, потом его объяснение.'), h('div.match', L, Rr)];
    },
    status() {
      const states = ['untracked', 'modified', 'staged', 'committed', ...(q.files.includes('.gitignore') || q.commands.some((c) => c.includes('.gitignore')) ? ['ignored'] : [])];
      const answer = q.files.map(() => null);
      const rows = q.files.map((f, i) => {
        const seg = h('div.seg', { role: 'group', 'aria-label': f }, states.map((s) => h('button', { type: 'button', onclick: () => {
          answer[i] = s;
          for (const b of seg.children) b.setAttribute('aria-pressed', String(b.textContent === s));
        } }, s)));
        return h('div.status-row', h('code', f), seg);
      });
      getter = () => (answer.every(Boolean) ? answer : null);
      lock = () => rows.forEach((r) => r.querySelectorAll('button').forEach((b) => {
        b.disabled = true;
      }));
      return [sideways(h('pre.mono.box.shell', q.commands.map((c) => h('div', h('b', '$ '), c)))), h('p', 'В каком состоянии теперь каждый файл?'), rows];
    },
    shell() {
      const world = shellWorld(q);
      const ws = new Workspace(world, { windows: q.windows ?? ['terminal', 'explorer'], open: q.open, exam });
      let list = null;
      world.onFail = (line, lines) => q.lesson && store.recordCommand(q.lesson, 'test', line, strip(lines.findLast((l) => l.startsWith('\u0001h')) ?? lines[0] ?? ''));
      getter = () => ({ ok: q.goals.every((g) => world.check(g)), commands: world.log.map((c) => c.line) });
      lock = () => ws.el.setAttribute('inert', '');
      if (!exam) {
        // В тренировке видно, что уже сделано, в тесте этого нет.
        list = h('ul.goals');
        add(list, q.goals.map((g) => h('li', icon('check', 18), h('span', { html: inline(g.label) }))));
        const draw = () => [...list.children].forEach((li, i) => li.classList.toggle('ok', world.check(q.goals[i])));
        world.onChange(draw);
        draw();
      }
      return [list, ws.el, h('p.muted', 'Сделай всё, что просят, и нажми «Ответить».')];
    },
    code() {
      if (exam) {
        // На тесте можно запускать программу, но проверка на примерах скрыта до конца.
        const panel = new CSharpPanel({ practice: { starter: q.starter } });
        getter = () => panel.editor.value;
        lock = () => panel.el.setAttribute('inert', '');
        return [panel.el, h('p.muted', 'Запускай программу сколько нужно. Когда будешь уверен, нажми «Ответить».')];
      }
      go.hidden = true;
      const panel = new CSharpPanel({ practice: q, onSolved: () => {
        if (!done) submit(panel.editor.value);
      } });
      return [panel.el, h('div.row.start', button('Сдаться и посмотреть решение', { kind: 'small quiet', onclick: () => {
        if (done) return;
        done = true;
        showVerdict(verdict, q, false);
        onAnswer?.(false, panel.editor.value);
      } }))];
    },
  };

  function textAnswer(rows, placeholder) {
    const field = rows === 1
      ? h('input.field.mono', { type: 'text', placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Ответ' })
      : h('textarea.field.mono', { rows, placeholder, autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Ответ' });
    if (rows === 1) field.addEventListener('keydown', (e) => e.key === 'Enter' && submit(getter()));
    getter = () => (field.value.trim() ? field.value : null);
    lock = (_, right) => {
      field.readOnly = true;
      if (!exam) field.classList.add(right ? 'ok' : 'bad');
    };
    return field;
  }

  const showCode = q.code && !['bug', 'code', 'shell'].includes(q.type);
  fill(el, h('p.q-kind', title), rich('h3', q.q),
    showCode ? sideways(h('pre.mono.box', { html: highlight(codeOf(q.code)) })) : null,
    q.input?.length && showCode ? h('p.muted', `Пользователь вводит: ${q.input.join(', ')}`) : null,
    bodies[q.type](), h('div.row.start', go), verdict);
  return el;
}

export function showVerdict(box, q, right) {
  fill(box, h('p.verdict', { class: right ? 'ok' : 'bad' }, icon(right ? 'check' : 'close', 22), right ? 'Верно' : 'Неверно'),
    right ? null : h('div.right-answer', h('b', 'Правильный ответ'), /\n/.test(answerText(q)) || ['code', 'shell'].includes(q.type) ? h('pre.mono', answerText(q)) : h('p', { html: inline(['input', 'output', 'count'].includes(q.type) ? `\`${answerText(q)}\`` : answerText(q)) })),
    q.explain ? h('p', { html: inline(q.explain) }) : null);
}
