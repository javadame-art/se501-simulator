// Логика вопросов: подготовка ответа, проверка, формулировка. Без интерфейса, поэтому её проверяют автотесты.
import { outputOf, run } from '../sim/csharp/index.js';
import { World, describe } from '../sim/world.js';
import { fileState } from '../sim/git.js';
import { checkCode } from './code-check.js';

export const STATES = { untracked: 'untracked', modified: 'modified', staged: 'staged', committed: 'committed', ignored: 'ignored' };
const joined = (v) => (Array.isArray(v) ? v.join('\n') : v ?? '');

/** Строки таблицы трассировки для одного цикла. */
export function traceRows(code, inputs, counter, sums, loopIndex = 0) {
  const r = run(joined(code), { inputs, trace: true });
  if (r.error) throw new Error(`Пример не работает: ${r.error.message}`);
  const loops = [...new Set(r.steps.filter((s) => s.loop !== undefined).map((s) => s.loop))];
  const checks = r.steps.filter((s) => s.loop === loops[loopIndex]);
  const value = (step, name) => step.vars.find((v) => v.name === name)?.text ?? '';
  const rows = checks.map((s, i) => ({
    n: i + 1,
    counter: value(s, counter),
    cond: s.cond.value,
    condText: s.cond.shown,
    sums: sums.map((name) => value(checks[i + 1] ?? s, name)),
  }));
  return { rows, cond: checks[0]?.cond.text ?? '' };
}

/** Сколько раз выполнится тело цикла. */
export function countIterations(code, inputs, loopIndex = 0) {
  const src = joined(code);
  const r = run(src, { inputs, trace: true });
  if (r.error) throw new Error(`Пример не работает: ${r.error.message}`);
  const loops = [...new Set(r.steps.filter((s) => s.loop !== undefined).map((s) => s.loop))];
  const checks = r.steps.filter((s) => s.loop === loops[loopIndex]);
  return /\bdo\b/.test(src) ? checks.length : checks.filter((s) => s.cond.value).length;
}

/** Правильный ответ. Для output, count и status он вычисляется симулятором, а не пишется руками. */
export function answerOf(q) {
  switch (q.type) {
    case 'output': {
      const r = run(joined(q.code), { inputs: q.input ?? [] });
      if (r.error) throw new Error(`Код вопроса не работает: ${r.error.message}`);
      return outputOf(r).trim();
    }
    case 'count': return String(countIterations(q.code, q.input ?? [], q.loop));
    case 'status': {
      const w = new World();
      w.run(q.setup ?? []);
      w.run(q.commands);
      const { repo, work } = w.repoAt(w.cwd);
      return q.files.map((f) => fileState(repo, work, f));
    }
    case 'choice': return [].concat(q.answer);
    case 'input': return [].concat(q.answer)[0];
    case 'order': return q.items;
    case 'bug': return q.line;
    case 'match': return q.pairs;
    default: return null;
  }
}

/** Компьютер для задачи в терминале. */
export function shellWorld(q) {
  const world = new World();
  world.run(q.setup ?? []);
  world.log = [];
  world.screen = [];
  return world;
}

export const normalizeCommand = (s) => s.trim().replace(/^\$\s*/, '').replace(/[“”«»]/g, '"').replace(/'/g, '"').replace(/\s+/g, ' ');

export function isRight(q, response) {
  switch (q.type) {
    case 'choice': {
      const want = [].concat(q.answer);
      return response.length === want.length && want.every((i) => response.includes(i));
    }
    case 'input': {
      const text = normalizeCommand(response);
      if (q.pattern && new RegExp(`^(?:${q.pattern})$`, 'i').test(text)) return true;
      return [].concat(q.answer).some((a) => normalizeCommand(a) === text || (!q.strict && normalizeCommand(a).toLowerCase() === text.toLowerCase()));
    }
    case 'order': return response.every((item, i) => item === q.items[i]);
    case 'bug': return response === q.line;
    case 'match': return q.pairs.every(([l, r]) => response[l] === r);
    case 'status': return answerOf(q).every((s, i) => s === response[i]);
    case 'output': case 'count': {
      const norm = (t) => t.split('\n').map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean).join('\n');
      return norm(response) === norm(answerOf(q));
    }
    case 'code': return checkCode(response, q).ok;
    case 'shell': return response.ok;
    default: return false;
  }
}

/** Правильный ответ словами: для разбора после ответа. */
export function answerText(q) {
  switch (q.type) {
    case 'choice': return [].concat(q.answer).map((i) => q.options[i]).join('; ');
    case 'order': return q.items.map((t, i) => `${i + 1}. ${t}`).join('\n');
    case 'bug': return `Строка ${q.line}: ${[].concat(q.code)[q.line - 1]?.trim() ?? ''}`;
    case 'match': return q.pairs.map(([l, r]) => `${l}: ${r}`).join('\n');
    case 'status': return answerOf(q).map((s, i) => `${q.files[i]}: ${s}`).join('\n');
    case 'code': return joined(q.solution);
    case 'shell': return q.solution.map((a) => {
      const d = describe(a);
      return d.text ? `${d.place}: ${d.text}${d.code ? `:\n${d.code.trimEnd()}` : ''}` : d.code;
    }).join('\n');
    default: return String(answerOf(q));
  }
}

/** Ответ студента словами: для отчёта. */
export function responseText(q, r) {
  switch (q.type) {
    case 'choice': return r.map((i) => q.options[i]).join('; ');
    case 'order': return r.map((t, i) => `${i + 1}. ${t}`).join('; ');
    case 'bug': return `строка ${r}`;
    case 'match': return Object.entries(r).map(([a, b]) => `${a}: ${b}`).join('; ');
    case 'status': return q.files.map((f, i) => `${f}: ${r[i]}`).join('; ');
    case 'shell': return r.commands.length ? r.commands.join('\n') : 'команды не вводились';
    default: return String(r).trim();
  }
}

export const QUESTION_TITLES = {
  choice: 'Выбери ответ', input: 'Впиши', order: 'Расставь по порядку', bug: 'Найди ошибку', match: 'Соедини пары',
  status: 'Что покажет git status', output: 'Что выведет программа', count: 'Сколько повторов', code: 'Напиши программу', shell: 'Задача в терминале',
};

/**
 * Подставляет случайные значения вместо {{имя}} во все тексты вопроса, поэтому вопрос каждый раз немного другой.
 * vars: { n: [2, 9], step: [2, 10, 2], file: ['plan.txt', 'todo.txt'] }
 *   два-три числа: диапазон от, до, шаг; список слов: одно случайное слово; { from: [1, 5, 9] }: одно из значений.
 */
export function instantiate(q, random = Math.random) {
  if (!q.vars) return q;
  const values = {};
  for (const [name, v] of Object.entries(q.vars)) {
    const list = Array.isArray(v) ? v : v.from;
    if (Array.isArray(v) && v.every((x) => typeof x === 'number')) {
      const [lo, hi, step = 1] = v;
      values[name] = lo + Math.floor(random() * (Math.floor((hi - lo) / step) + 1)) * step;
    } else values[name] = list[Math.floor(random() * list.length)];
  }
  const put = (x) => {
    if (typeof x === 'string') return x.replace(/\{\{(\w+)\}\}/g, (all, n) => values[n] ?? all);
    if (Array.isArray(x)) return x.map(put);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, val]) => [k, put(val)]));
    return x;
  };
  const { vars, ...rest } = q;
  return put(rest);
}
