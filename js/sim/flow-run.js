// Выполняет блок-схему, которую студент собрал сам: идёт по стрелкам от «Начало» до «Конец».
import { parseExpression } from './csharp/parser.js';
import { CsError } from './csharp/errors.js';

const MAX = 5000;

class FlowError extends Error {
  constructor(message, node) {
    super(message);
    this.node = node;
  }
}

/** Подпись стрелки: принимаем и русские, и азербайджанские, и английские слова. */
export function branch(label = '') {
  const t = label.trim().toLowerCase();
  if (/^(да|bəli|beli|hə|yes|true|\+)$/.test(t)) return 'да';
  return /^(нет|xeyr|yox|no|false|-|−)$/.test(t) ? 'нет' : t;
}

/** Проверка устройства схемы: начало, конец, стрелки, подписи. Возвращает список замечаний. */
export function inspectFlow({ nodes, edges }) {
  const issues = [];
  const out = (id) => edges.filter((e) => e.from === id);
  const starts = nodes.filter((n) => isStart(n));
  const ends = nodes.filter((n) => n.shape === 'terminal' && !isStart(n));
  if (starts.length !== 1) issues.push({ text: starts.length ? 'Блок «Начало» должен быть один.' : 'Нет блока «Начало».' });
  if (!ends.length) issues.push({ text: 'Нет блока «Конец».' });
  for (const n of nodes) {
    const list = out(n.id);
    const name = `«${n.text || 'пустой блок'}»`;
    if (!n.text.trim()) issues.push({ node: n.id, text: 'В одном из блоков нет текста.' });
    if (n.shape === 'decision') {
      const labels = list.map((e) => branch(e.label));
      if (list.length !== 2 || !labels.includes('да') || !labels.includes('нет')) issues.push({ node: n.id, text: `Из ромба ${name} должны выходить две стрелки: «да» и «нет».` });
    } else if (ends.includes(n)) {
      if (list.length) issues.push({ node: n.id, text: 'Из блока «Конец» стрелки не выходят.' });
    } else if (list.length !== 1) issues.push({ node: n.id, text: list.length ? `Из блока ${name} должна выходить одна стрелка.` : `Из блока ${name} не выходит стрелка.` });
  }
  if (starts.length === 1) {
    const seen = new Set();
    const stack = [starts[0].id];
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      stack.push(...out(id).map((e) => e.to));
    }
    for (const n of nodes) if (!seen.has(n.id)) issues.push({ node: n.id, text: `До блока «${n.text || 'без текста'}» не доходит ни одна стрелка от начала.` });
  }
  return issues;
}
export const isStart = (n) => n.shape === 'terminal' && /^\s*(начало|старт|start|begin|başla)/iu.test(n.text);

/** @returns {{ output: string[], error, needInput, trace: [{ node, vars, note }] }} */
export function runFlow({ nodes, edges }, inputs = []) {
  const vars = {};
  const output = [];
  const trace = [];
  let used = 0;
  let node = nodes.find(isStart);
  const step = (note) => trace.push({ node: node.id, vars: { ...vars }, out: output.length, note });
  try {
    if (!node) throw new FlowError('Нет блока «Начало».');
    for (let n = 0; ; n++) {
      if (n > MAX) throw new FlowError('Схема не доходит до конца: похоже на бесконечный цикл. Проверь, меняется ли счётчик.', node.id);
      let label = null;
      const text = normalize(node.text);
      if (node.shape === 'terminal') {
        step(isStart(node) ? 'Начинаем.' : 'Конец алгоритма.');
        if (!isStart(node)) return { output, trace, vars, used };
      } else if (node.shape === 'decision') {
        const value = evaluate(text.replace(/\?\s*$/, '').replace(/(^|[^=!<>])=(?!=)/g, '$1=='), vars, node);
        if (typeof value !== 'boolean') throw new FlowError(`В ромбе «${node.text}» должно быть условие: сравнение, на которое отвечают «да» или «нет».`, node.id);
        label = value ? 'да' : 'нет';
        step(`Проверяем: ${node.text} → ${label}.`);
      } else {
        const read = /^(?:ввод|ввести|вводим|прочитать|oxu|dax[iİ]l et)\s*:?\s*(.+)$/iu.exec(text) ?? /^(\w+)\s*=\s*(?:int\.Parse|Convert\.\w+)?\(?\s*Console\.ReadLine\(\)\)?$/.exec(text);
        const write = /^(?:вывод|вывести|выводим|печать|напечатать|yaz|çap et)\s*:?\s*(.+)$/iu.exec(text) ?? /^Console\.Write(?:Line)?\((.+)\)$/.exec(text);
        if (read) {
          for (const name of read[1].split(/[,;\s]+/).filter(Boolean)) {
            if (!/^[\p{L}_][\p{L}\w]*$/u.test(name)) throw new FlowError(`После слова «Ввод» должно стоять имя переменной, а не «${name}».`, node.id);
            if (used >= inputs.length) return { output, trace, vars, used, needInput: true };
            const raw = String(inputs[used++]).trim();
            vars[name] = raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : raw;
          }
          step(`Вводим: ${read[1]}.`);
        } else if (write) {
          const value = write[1].split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((p) => show(evaluate(p.trim(), vars, node))).join(' ');
          output.push(value);
          step(`Выводим: ${value}.`);
        } else {
          if (node.shape === 'io') throw new FlowError(`В параллелограмме пиши «Ввод имя» или «Вывод имя». Сейчас там «${node.text}».`, node.id);
          for (const part of text.split(/[;\n]|,(?![^(]*\))/).map((p) => p.trim()).filter(Boolean)) assign(part, vars, node);
          step(`Выполняем: ${node.text}.`);
        }
      }
      const next = edges.find((e) => e.from === node.id && (label === null || branch(e.label) === label));
      if (!next) throw new FlowError(label ? `Из ромба «${node.text}» нет стрелки «${label}».` : `Из блока «${node.text}» некуда идти: не хватает стрелки.`, node.id);
      node = nodes.find((x) => x.id === next.to);
    }
  } catch (e) {
    if (e instanceof FlowError) return { output, trace, vars, used, error: { message: e.message, node: e.node } };
    throw e;
  }
}

const normalize = (t) => t.trim().replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/≠/g, '!=').replace(/:=|←/g, '=').replace(/[×·]/g, '*').replace(/\s(?:или|or|və ya)\s/gi, ' || ').replace(/\s(?:и|and|və)\s/gi, ' && ')
  .replace(/^(?:int|long|double|decimal|string|var)\s+(?=\w+\s*(=|$))/, '').replace(/;$/, '');

function assign(text, vars, node) {
  const inc = /^([\p{L}_][\p{L}\w]*)\s*(\+\+|--)$/u.exec(text);
  if (inc) {
    read(inc[1], vars, node);
    vars[inc[1]] += inc[2] === '++' ? 1 : -1;
    return;
  }
  const m = /^([\p{L}_][\p{L}\w]*)\s*([-+*/%]?)=(?!=)\s*(.+)$/u.exec(text);
  if (!m) throw new FlowError(`Не понимаю действие «${text}». Пиши присваивание, например sum = sum + i.`, node.id);
  const value = evaluate(m[3], vars, node);
  vars[m[1]] = m[2] ? calc(m[2], read(m[1], vars, node), value, node) : value;
}
function read(name, vars, node) {
  if (!Object.hasOwn(vars, name)) throw new FlowError(`Переменная ${name} ещё не получила значения. Блок с её начальным значением должен стоять раньше.`, node.id);
  return vars[name];
}
function evaluate(text, vars, node) {
  let tree;
  try {
    tree = parseExpression(text);
  } catch (e) {
    if (e instanceof CsError) throw new FlowError(`Не получается прочитать «${text}». ${e.message}`, node.id);
    throw e;
  }
  const ev = (e) => {
    switch (e.type) {
      case 'Num': return Number(e.raw);
      case 'Str': case 'Char': case 'Bool': return e.value;
      case 'Paren': return ev(e.inner);
      case 'Name': return read(e.name, vars, node);
      case 'Unary': return e.op === '!' ? !ev(e.arg) : e.op === '-' ? -ev(e.arg) : ev(e.arg);
      case 'Binary':
        if (e.op === '&&') return ev(e.left) && ev(e.right);
        if (e.op === '||') return ev(e.left) || ev(e.right);
        return calc(e.op, ev(e.left), ev(e.right), node);
      default: throw new FlowError(`Выражение «${text}» слишком сложное для схемы.`, node.id);
    }
  };
  return ev(tree);
}
function calc(op, a, b, node) {
  if ('/%'.includes(op) && b === 0) throw new FlowError('Деление на ноль.', node.id);
  switch (op) {
    case '+': return typeof a === 'string' || typeof b === 'string' ? show(a) + show(b) : a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return Number.isInteger(a) && Number.isInteger(b) ? Math.trunc(a / b) : a / b;
    case '%': return a % b;
    case '==': return a === b;
    case '!=': return a !== b;
    case '<': return a < b;
    case '>': return a > b;
    case '<=': return a <= b;
    default: return a >= b;
  }
}
const show = (v) => (v === true ? 'True' : v === false ? 'False' : String(v));

/** Проверка задания: устройство схемы и результат на примерах. */
export function checkFlow(graph, practice) {
  const issues = inspectFlow(graph);
  for (const [shape, n] of Object.entries(practice.need ?? {})) {
    if (graph.nodes.filter((x) => x.shape === shape).length < n) {
      issues.push({ text: { decision: 'В этой задаче нужен ромб с условием.', io: `Нужны блоки ввода и вывода, минимум ${n}.`, process: 'Не хватает прямоугольника с действием.' }[shape] });
    }
  }
  if (issues.length) return { ok: false, issues, results: [] };
  const results = (practice.tests ?? []).map((t) => {
    const r = runFlow(graph, t.input ?? []);
    const actual = r.output.join('\n');
    const nums = (actual.match(/-?\d+(\.\d+)?/g) ?? []).map(Number).slice(-(t.numbers?.length ?? 1));
    const said = (list) => list.some((x) => x.toLowerCase() === actual.trim().toLowerCase());
    const ok = !r.error && !r.needInput && (t.any ? said(t.any) : t.numbers ? nums.length === t.numbers.length && nums.every((x, i) => x === t.numbers[i]) : [].concat(t.contains ?? []).every((c) => actual.toLowerCase().includes(c.toLowerCase())));
    return { input: t.input ?? [], expected: t.any?.[0] ?? t.numbers?.join(', ') ?? [].concat(t.contains ?? []).join(', '), actual, ok, error: r.error, say: r.needInput ? 'Схема просит ввести больше значений, чем есть в условии.' : '' };
  });
  return { ok: results.every((r) => r.ok), issues, results };
}
