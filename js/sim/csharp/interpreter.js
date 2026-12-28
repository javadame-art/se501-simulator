// Выполнение проверенной программы. По желанию записывает каждый шаг для визуализатора.
import { CsError, NeedInput } from './errors.js';
import { Dec, INT_MAX, INT_MIN, LONG_MAX, LONG_MIN, convert, defaultOf, formatWith, innerTypes, itemLabels, itemTexts, itemsOf, netName, pairsOf, toDebug, toText, wrapLong } from './values.js';
import { elementOf, isMap, isStack, unwrap } from './checker.js';

const MAX_STEPS = 400000;
const MAX_TRACE = 3000;
const MAX_OUTPUT = 5000;
const MAX_DEPTH = 600; // вложенные вызовы методов
const MAX_ITEMS = 1000000;

/**
 * @param {object} program дерево после parse() и check()
 * @param {object} options { inputs: строки ввода, trace: записывать ли шаги, src: исходный код, seed: начало для Random }
 * @returns {{ pieces, error, needInput, pending, steps, truncated, final }}
 */
export function execute(program, { inputs = [], trace = false, src = '', maxSteps = MAX_STEPS, seed = 1 } = {}) {
  return new Machine(program, inputs, trace, src, maxSteps, seed).run();
}

class Machine {
  constructor(program, inputs, trace, src, maxSteps, seed) {
    this.seed = seed;
    this.depth = 0;
    this.last = []; // переменные на прошлом шаге этого же метода
    this.program = program;
    this.inputs = inputs;
    this.inputPos = 0;
    this.trace = trace;
    this.src = src;
    this.maxSteps = maxSteps;
    this.count = 0;
    this.vals = [];
    this.live = [];
    this.pieces = [];
    this.steps = [];
    this.iterations = new Map();
    this.current = null;
    this.truncated = false;
  }

  run() {
    let error = null;
    let needInput = false;
    try {
      this.step({ kind: 'start', node: 'start', line: this.program.line, note: 'Программа начинает работу с метода Main.' });
      this.block(this.program.body);
      this.step({ kind: 'end', node: 'end', line: this.program.endLine, note: 'Команды закончились. Программа завершает работу.' });
    } catch (e) {
      if (e instanceof NeedInput) needInput = true;
      else if (e instanceof CsError) error = e;
      else if (e instanceof RangeError && e.message === 'overflow') {
        error = this.runtime('Число получилось слишком большим для своего типа.', this.current, 'System.OverflowException');
      } else throw e;
    }
    const cur = this.current;
    return {
      pieces: this.pieces,
      error,
      needInput,
      usedInputs: this.inputPos,
      pending: cur && { line: cur.line, node: cur.flowId, range: [cur.pos, cur.end] },
      steps: this.steps,
      truncated: this.truncated,
      vars: this.snapshot(),
    };
  }

  runtime(message, node, code, hint = '') {
    return new CsError(message, { line: node?.line ?? 1, col: node?.col ?? 1, code, hint, kind: 'runtime' });
  }

  // ---------- Запись шагов ----------

  mark(node, flowId, range) {
    this.current = { line: node.line, col: node.col, flowId, pos: range?.[0] ?? node.pos, end: range?.[1] ?? node.end };
    if (++this.count > this.maxSteps) {
      throw this.runtime('Программа сделала слишком много шагов и была остановлена. Похоже на бесконечный цикл.', node, 'Бесконечный цикл', 'Проверь: меняется ли счётчик внутри цикла и может ли условие когда-нибудь стать ложным.');
    }
  }

  snapshot() {
    return this.live.map((info) => ({ name: info.name, type: info.type, slot: info.slot, text: toDebug(this.vals[info.slot], info.type), items: itemTexts(this.vals[info.slot], info.type), labels: itemLabels(this.vals[info.slot], info.type) }));
  }

  step(data) {
    if (!this.trace) return;
    if (this.steps.length >= MAX_TRACE) {
      this.truncated = true;
      return;
    }
    const before = this.last;
    const vars = this.snapshot();
    for (const v of vars) {
      const old = before.find((b) => b.slot === v.slot);
      v.changed = !old || old.text !== v.text;
      if (v.items && old?.items) {
        // Из очереди ушёл первый: остальные сдвинулись, но сами не изменились.
        const gone = /^Queue</.test(v.type) && v.items.length < old.items.length ? old.items.length - v.items.length : 0;
        v.changedItems = v.items.flatMap((x, i) => (x === old.items[i + gone] && (!v.labels || !isMap(v.type) || v.labels[i] === old.labels[i]) ? [] : [i]));
      }
    }
    this.last = vars;
    this.steps.push({ ...data, vars, out: this.pieces.length, method: this.method?.name });
  }

  text(node) {
    return this.src.slice(node.pos, node.end).replace(/\s+/g, ' ');
  }

  // Выражение, в котором вместо имён подставлены текущие значения: i <= n → 3 <= 5.
  shown(node) {
    const names = [];
    collectNames(node, names);
    names.sort((a, b) => a.pos - b.pos);
    let out = '';
    let at = node.pos;
    for (const n of names) {
      if (n.pos < at) continue;
      const text = this.peek(n);
      if (text === null) continue;
      out += this.src.slice(at, n.pos) + text;
      at = n.end;
    }
    return (out + this.src.slice(at, node.end)).replace(/\s+/g, ' ');
  }

  // Текущее значение имени, элемента a[i] или длины a.Length. Ничего не меняет в программе.
  peek(n) {
    if (/[\]>]$/.test(n.t ?? '')) return null;
    if (n.type === 'Name') return /[\]>]$|^Random$/.test(n.info.type) ? null : toDebug(this.vals[n.info.slot], n.info.type);
    if (!isQuiet(n)) return null;
    try {
      return toDebug(this.eval(n), n.t);
    } catch {
      return null; // номер за границами: об этом скажет само выполнение
    }
  }
  // Как назвать место записи в пояснении: sum или a[2].
  placeName(target) {
    if (target.type === 'Name') return target.info.name;
    return `${this.text(target.obj)}[${target.index.map((i) => this.peek(i) ?? this.shown(i)).join(', ')}]`;
  }

  // ---------- Операторы ----------

  block(list) {
    const depth = this.live.length;
    let signal;
    for (const s of list) {
      signal = this.exec(s);
      if (signal) break;
    }
    this.live.length = depth;
    return signal;
  }

  exec(s) {
    switch (s.type) {
      case 'Empty':
        this.mark(s, `${s.id}`);
        return undefined;
      case 'Block': return this.block(s.body);
      case 'VarDecl':
        this.simple(s, `${s.id}`);
        return undefined;
      case 'ExprStmt':
        this.simple(s, `${s.id}`);
        return undefined;
      case 'If': {
        const yes = this.condition(s.cond, s, `${s.id}:cond`, (v) =>
          v ? 'Условие верно, выполняем блок if.' : s.otherwise ? 'Условие неверно, идём в else.' : 'Условие неверно, пропускаем блок if.');
        if (yes) return this.block([s.then]);
        return s.otherwise ? this.block([s.otherwise]) : undefined;
      }
      case 'While': {
        this.iterations.set(s.id, 0);
        while (this.loopCondition(s)) {
          const signal = this.block([s.body]);
          if (signal === 'break') break;
          if (signal === 'return') return signal;
        }
        return undefined;
      }
      case 'DoWhile': {
        this.iterations.set(s.id, 0);
        do {
          const signal = this.block([s.body]);
          if (signal === 'break') break;
          if (signal === 'return') return signal;
        } while (this.loopCondition(s));
        return undefined;
      }
      case 'For': {
        const depth = this.live.length;
        this.iterations.set(s.id, 0);
        let signal;
        for (const init of s.init) this.simple(init, `${s.id}:init`);
        while (s.cond ? this.loopCondition(s) : this.endless(s)) {
          signal = this.block([s.body]);
          if (signal === 'break' || signal === 'return') break;
          for (const u of s.update) this.simple({ type: 'ExprStmt', expr: u, line: u.line, col: u.col, pos: u.pos, end: u.end }, `${s.id}:upd`);
        }
        this.live.length = depth;
        return signal === 'return' ? signal : undefined;
      }
      case 'Foreach': return this.foreach(s);
      case 'Switch': return this.switch(s);
      case 'Break':
        this.mark(s, `${s.id}`);
        this.step({ kind: 'jump', node: `${s.id}`, line: s.line, range: [s.pos, s.end], note: 'Команда `break`: сразу выходим.' });
        return 'break';
      case 'Continue':
        this.mark(s, `${s.id}`);
        this.step({ kind: 'jump', node: `${s.id}`, line: s.line, range: [s.pos, s.end], note: 'Команда `continue`: пропускаем остаток тела и переходим к следующему повтору.' });
        return 'continue';
      case 'Return':
        this.mark(s, `${s.id}`);
        {
          const shown = this.trace && s.value ? this.shown(s.value) : '';
          this.returned = s.value ? convert(this.eval(s.value), s.value.t, s.to) : undefined;
          this.mark(s, `${s.id}`);
          const text = s.value ? toDebug(this.returned, s.to) : '';
          this.step({ kind: 'jump', node: `${s.id}`, line: s.line, range: [s.pos, s.end], note: !this.method ? 'Команда `return`: программа заканчивается здесь.' : s.value ? `Метод \`${this.method.name}\` возвращает ${explainValue(shown, text)}.` : `Команда \`return\`: выходим из метода \`${this.method.name}\`.` });
        }
        return 'return';
      default: throw new Error(`Нет обработчика для ${s.type}`);
    }
  }

  condition(cond, s, flowId, explain, extra = {}) {
    this.mark({ ...cond, line: extra.line ?? cond.line }, flowId, [cond.pos, cond.end]);
    const shown = this.trace ? this.shown(cond) : '';
    const value = this.eval(cond);
    if (this.trace) {
      this.step({
        kind: 'cond',
        node: flowId,
        line: extra.line ?? cond.line,
        range: [cond.pos, cond.end],
        cond: { text: this.text(cond), shown, value },
        note: `Проверяем \`${this.text(cond)}\`: ${shown} → **${value}**. ${explain(value)}`,
        ...extra,
      });
    }
    return value;
  }

  loopCondition(s) {
    const n = this.iterations.get(s.id) + 1;
    this.iterations.set(s.id, n);
    const again = s.type === 'DoWhile' ? 'Условие верно, повторяем тело цикла.' : 'Условие верно, заходим в тело цикла.';
    return this.condition(s.cond, s, `${s.id}:cond`, (v) => (v ? again : 'Условие неверно, цикл закончен.'), { loop: s.id, iter: n });
  }

  endless(s) {
    this.mark(s, `${s.id}:cond`);
    return true;
  }

  foreach(s) {
    const flowId = `${s.id}:cond`;
    const head = { line: s.line, col: s.col, pos: s.pos, end: s.headEnd };
    this.mark(head, flowId);
    const source = this.eval(s.source);
    if (source === null) throw this.nothing(s.source);
    const items = typeof source === 'string' ? [...source] : itemsOf(source, s.source.t);
    const before = source.version;
    const byKey = isMap(s.source.t);
    const depth = this.live.length;
    const { info } = s.decl;
    const text = `${s.decl.name} in ${this.text(s.source)}`;
    this.iterations.set(s.id, 0);
    let signal;
    for (let i = 0; ; i++) {
      this.mark(head, flowId);
      if (source.version !== before) throw this.runtime('Набор изменился, пока foreach его перебирал.', head, 'System.InvalidOperationException', 'Внутри foreach нельзя добавлять и удалять элементы. Возьми цикл for.');
      while (byKey && i < items.length && !source.pairs.includes(items[i])) items.splice(i, 1); // запись удалили по ходу
      const more = i < items.length;
      if (more) {
        this.vals[info.slot] = convert(items[i], s.item, info.type);
        if (!i) this.live.push(info);
      }
      this.step({
        kind: 'cond', node: flowId, line: s.line, range: [s.pos, s.headEnd], loop: s.id, iter: i + 1,
        cond: { text, shown: more ? (source.items && !isStack(s.source.t) ? `элемент с номером ${i}` : `элемент ${i + 1} по счёту`) : 'элементов больше нет', value: more },
        note: more ? (/[\]]$|^List<|^string$/.test(s.source.t) ? `Берём следующий элемент: \`${s.decl.name}\` = ${toDebug(this.vals[info.slot], info.type)}, его номер ${i}.` : `Берём следующий элемент: \`${s.decl.name}\` = ${toDebug(this.vals[info.slot], info.type)}.`) : 'Элементы закончились, цикл закончен.',
      });
      if (!more) break;
      signal = this.block([s.body]);
      if (signal === 'break' || signal === 'return') break;
    }
    this.live.length = depth;
    return signal === 'return' ? signal : undefined;
  }

  nothing(node) {
    return this.runtime(`В \`${this.text(node)}\` лежит null, то есть ничего. Работать с ним нельзя.`.replace(/`/g, ''), node, 'System.NullReferenceException', 'Сначала дай переменной значение.');
  }

  // ---------- Свои методы ----------

  userCall(e) {
    const m = e.method;
    const values = m.params.map((p, i) => (e.args[i] ? convert(this.eval(e.args[i]), e.args[i].t, p.type) : convert(this.eval(p.init), p.init.t, p.type)));
    if (this.depth >= MAX_DEPTH) {
      throw this.runtime(`Метод ${m.name} вызывает сам себя без остановки.`, e, 'System.StackOverflowException', 'У рекурсии должно быть условие, при котором метод завершается без нового вызова.');
    }
    // Каждый вызов получает свои копии переменных, поэтому старые значения откладываем.
    const [from, to] = m.slots;
    const saved = { vals: this.vals.slice(from, to), live: this.live, last: this.last, iterations: this.iterations, method: this.method, current: this.current };
    this.live = [];
    this.last = [];
    this.iterations = new Map();
    this.method = m;
    this.depth++;
    m.params.forEach((p, i) => {
      this.vals[p.info.slot] = values[i];
      this.live.push(p.info);
    });
    this.mark(m, `${m.id}:start`);
    this.step({ kind: 'start', node: `${m.id}:start`, line: m.line, note: `Заходим в метод \`${m.name}\`${m.params.length ? `: ${m.params.map((p, i) => `\`${p.name}\` = ${toDebug(values[i], p.type)}`).join(', ')}` : ''}.` });
    this.returned = undefined;
    const signal = this.block(m.body.body);
    if (signal !== 'return') this.step({ kind: 'end', node: `${m.id}:end`, line: m.endLine, note: `Метод \`${m.name}\` закончился. Возвращаемся туда, где его вызвали.` });
    const result = this.returned;
    for (let i = from; i < to; i++) this.vals[i] = saved.vals[i - from];
    this.depth--;
    ({ live: this.live, last: this.last, iterations: this.iterations, method: this.method, current: this.current } = saved);
    return result;
  }

  switch(s) {
    this.mark(s, `${s.id}`, [s.expr.pos, s.expr.end]);
    const value = this.eval(s.expr);
    const type = s.expr.t;
    let chosen = null;
    let fallback = null;
    for (const section of s.sections) {
      if (section.labels.some((l) => !l.value)) fallback = section;
      const labels = section.labels.filter((l) => l.value);
      if (!labels.length) continue;
      const hit = labels.some((l) => equal(value, convert(this.eval(l.value), l.value.t, type), type));
      this.mark(section, `${section.id}:cond`);
      this.step({
        kind: 'cond',
        node: `${section.id}:cond`,
        line: section.line,
        cond: {
          text: `${this.text(s.expr)} == ${labels.map((l) => this.text(l.value)).join(' или ')}`,
          shown: `${toDebug(value, type)} == ${labels.map((l) => this.text(l.value)).join(' или ')}`,
          value: hit,
        },
        note: `Сравниваем значение ${toDebug(value, type)} с \`case ${labels.map((l) => this.text(l.value)).join('`, `case ')}\`: **${hit}**. ${hit ? 'Выполняем эту ветку.' : 'Не подходит, идём дальше.'}`,
      });
      if (hit) {
        chosen = section;
        break;
      }
    }
    chosen ??= fallback;
    if (!chosen) return undefined;
    const signal = this.block(chosen.body);
    return signal === 'break' ? undefined : signal;
  }

  // Простая команда: объявление, присваивание, вызов.
  simple(s, flowId) {
    this.mark(s, flowId);
    const range = [s.pos, s.end];
    if (s.type === 'VarDecl') {
      const notes = [];
      for (const d of s.decls) {
        const shown = this.trace && d.init ? this.shown(d.init) : '';
        const value = d.init ? convert(this.eval(d.init), d.init.t, d.info.type) : undefined;
        this.vals[d.info.slot] = value;
        this.live.push(d.info);
        if (this.trace) {
          const type = `\`${d.info.type}\``;
          if (!d.init) notes.push(`Создаём переменную \`${d.name}\` типа ${type}. Значения в ней пока нет.`);
          else if (d.init.fn === 'Console.ReadLine' || containsRead(d.init)) notes.push(`Читаем ввод и кладём его в новую переменную \`${d.name}\` типа ${type}: ${toDebug(value, d.info.type)}.`);
          else notes.push(`Создаём переменную \`${d.name}\` типа ${type} и кладём в неё ${explainValue(shown, toDebug(value, d.info.type))}.`);
        }
      }
      this.step({ kind: 'stmt', node: flowId, line: s.line, range, note: notes.join(' ') });
      return;
    }
    const e = s.expr;
    let note = '';
    if (!this.trace) {
      this.eval(e);
      return;
    }
    if (e.type === 'Assign') {
      const name = this.placeName(e.target);
      const left = this.text(e.target);
      const old = e.op === '=' ? '' : this.peek(e.target);
      const shown = this.shown(e.value);
      const now = toDebug(this.eval(e), e.target.t);
      if (containsRead(e.value)) note = `Читаем ввод и записываем в \`${name}\`: ${now}.`;
      else if (e.op === '=') note = `Записываем в \`${name}\` ${explainValue(shown, now)}.`;
      else note = `\`${this.text(e)}\` это то же, что \`${left} = ${left} ${e.op.slice(0, -1)} ${this.text(e.value)}\`: ${old} ${e.op.slice(0, -1)} ${shown} = ${now}.`;
    } else if (e.type === 'IncDec') {
      const name = this.placeName(e.target);
      const old = this.peek(e.target);
      this.eval(e);
      note = `${e.op === '++' ? 'Увеличиваем' : 'Уменьшаем'} \`${name}\` на 1: было ${old}, стало ${this.peek(e.target)}.`;
    } else if (e.fn === 'Console.ReadLine') {
      this.eval(e);
      note = 'Ждём, пока человек нажмёт Enter.';
    } else if (e.fn === 'Console.WriteLine' || e.fn === 'Console.Write') {
      const from = this.pieces.length;
      this.eval(e);
      const text = this.pieces.slice(from).filter((p) => p.k === 'out').map((p) => p.text).join('');
      const line = text.replace(/\n$/, '');
      if (!line) note = 'Выводим пустую строку.';
      else note = `Выводим на экран: «${line}»${e.fn === 'Console.WriteLine' ? ' и переходим на новую строку.' : '. Курсор остаётся на той же строке.'}`;
    } else {
      this.eval(e);
      note = `Выполняем \`${this.text(e)}\`.`;
    }
    this.step({ kind: 'stmt', node: flowId, line: s.line, range, note });
  }

  // ---------- Выражения ----------

  eval(e) {
    switch (e.type) {
      case 'Num': case 'Str': case 'Char': case 'Bool': return e.value;
      case 'Null': return null;
      case 'Paren': return this.eval(e.inner);
      case 'Name': return this.vals[e.info.slot];
      case 'Interp':
        return e.parts.map((p) => {
          if (!p.expr) return p.text;
          const v = this.eval(p.expr);
          const text = formatWith(v, p.expr.t, p.format);
          if (text === null) throw this.runtime(`Формат «${p.format}» симулятор не знает.`, e, 'System.FormatException', 'Можно использовать F2 (два знака после точки), N0, D2 и 0.00.');
          return text;
        }).join('');
      case 'Unary': {
        const v = this.eval(e.arg);
        if (e.op === '!') return !v;
        const n = convert(v, e.arg.t, e.t);
        if (e.op === '+') return n;
        if (n instanceof Dec) return n.neg();
        if (typeof n === 'bigint') return wrapLong(-n);
        return e.t === 'int' ? -n | 0 : -n;
      }
      case 'Binary': return this.binary(e);
      case 'Ternary': {
        const branch = this.eval(e.cond) ? e.a : e.b;
        return convert(this.eval(branch), branch.t, e.t);
      }
      case 'Cast': return this.guard(e, () => convert(this.eval(e.arg), e.arg.t, e.ctype));
      case 'Assign': return this.assign(e);
      case 'IncDec': {
        const place = this.place(e.target);
        const old = place.get();
        const { t } = e.target;
        const d = e.op === '++' ? 1 : -1;
        let now;
        if (t === 'int') now = (old + d) | 0;
        else if (t === 'long') now = wrapLong(old + BigInt(d));
        else if (t === 'decimal') now = old.add(new Dec(BigInt(d)));
        else if (t === 'char') now = String.fromCharCode((old.charCodeAt(0) + d) & 0xffff);
        else now = t === 'float' ? Math.fround(old + d) : old + d;
        place.set(now);
        return e.prefix ? now : old;
      }
      case 'Index': {
        if (e.obj.t !== 'string') return this.place(e).get();
        const text = this.eval(e.obj);
        if (text === null) throw this.nothing(e.obj);
        const i = this.eval(e.index[0]);
        const n = Number(convert(i, e.index[0].t, 'int'));
        if (n < 0 || n >= text.length) throw this.runtime(`В строке нет символа с номером ${n}. ${borders(text.length)}`, e, 'System.IndexOutOfRangeException');
        return text[n];
      }
      case 'NewArray': return this.newArray(e);
      case 'NewObj': {
        const args = e.args.map((a) => this.eval(a));
        if (e.ctype === 'Random') return randomFrom(args.length ? args[0] : (this.seed = (this.seed * 16807 + 11) % 2147483647));
        if (isMap(e.ctype)) return this.newMap(e);
        const item = elementOf(e.ctype);
        const items = args[0]?.items ? [...itemsOf(args[0], e.args[0].t)] : [];
        for (const x of e.init?.items ?? []) items.push(convert(this.eval(x), x.t, item));
        return { items };
      }
      case 'Member': {
        if (e.static) return this.staticMember(e.static);
        const value = this.eval(e.obj);
        if (value === null) throw this.nothing(e.obj);
        if (e.part) return value.pairs ? { items: pairsOf(value).map((p) => p[e.part]) } : value[e.part];
        if (value.pairs) return pairsOf(value).length;
        return typeof value === 'string' ? value.length : value.items.length;
      }
      case 'Call': return this.call(e);
      default: throw new Error(`Нет обработчика для ${e.type}`);
    }
  }

  staticMember({ kind, type, name }) {
    if (kind === 'pi') return Math.PI;
    if (kind === 'empty') return '';
    if (kind === 'clock') return ((now) => ({ Year: now.getFullYear(), Month: now.getMonth() + 1, Day: now.getDate(), Hour: now.getHours(), Minute: now.getMinutes(), Second: now.getSeconds() })[name])(new Date());
    const max = name === 'MaxValue';
    return {
      int: max ? INT_MAX : INT_MIN,
      long: max ? LONG_MAX : LONG_MIN,
      double: max ? Number.MAX_VALUE : -Number.MAX_VALUE,
      float: (max ? 1 : -1) * Math.fround(3.4028234663852886e38),
      decimal: new Dec((max ? 1n : -1n) * 79228162514264337593543950335n),
    }[type];
  }

  guard(node, fn) {
    try {
      return fn();
    } catch (err) {
      if (err instanceof RangeError && err.message === 'overflow') {
        throw this.runtime('Число не помещается в выбранный тип.', node, 'System.OverflowException', 'Возьми тип побольше, например long.');
      }
      throw err;
    }
  }

  // Место, куда можно записать значение: переменная или элемент массива.
  place(target) {
    if (target.type === 'Name') {
      const { slot } = target.info;
      return { get: () => this.vals[slot], set: (v) => (this.vals[slot] = v) };
    }
    const group = this.eval(target.obj);
    if (group === null) throw this.nothing(target.obj);
    if (group.pairs) return this.entry(target, group);
    const at = target.index.map((i) => Number(convert(this.eval(i), i.t, 'int')));
    const name = this.text(target.obj);
    const outside = (n, size, what) => this.runtime(`В ${name} нет элемента с номером ${n}. ${borders(size, what)}`, target, /^List/.test(target.obj.t) ? 'System.ArgumentOutOfRangeException' : 'System.IndexOutOfRangeException', n === size && size > 0 ? 'Проверь условие цикла: нужно строго меньше длины, i < Length.' : '');
    let n = at[0];
    if (group.cols !== undefined) {
      if (n < 0 || n >= group.rows) throw outside(n, group.rows, 'Строки');
      if (at[1] < 0 || at[1] >= group.cols) throw outside(at[1], group.cols, 'Столбцы');
      n = n * group.cols + at[1];
    } else if (n < 0 || n >= group.items.length) throw outside(n, group.items.length);
    const list = /^List/.test(target.obj.t);
    return { get: () => group.items[n], set: (v) => {
      group.items[n] = v;
      if (list) group.version = (group.version ?? 0) + 1;
    } };
  }

  // ---------- Словарь: { pairs: [{ key, value } или null], free: [освободившиеся места] } ----------

  newMap(e) {
    const map = { pairs: [], free: [], version: 0 };
    const [K, V] = innerTypes(e.ctype);
    for (const pair of e.init?.items ?? []) {
      const [key, value] = [convert(this.eval(pair.items[0]), pair.items[0].t, K), convert(this.eval(pair.items[1]), pair.items[1].t, V)];
      this.putPair(map, K, key, value, pair.pair ? null : pair);
    }
    return map;
  }
  findPair(map, K, key, node) {
    if (key === null) throw this.runtime('Ключ словаря не может быть null.', node, 'System.ArgumentNullException');
    return map.pairs.findIndex((p) => p && equal(p.key, key, K));
  }
  // unique: узел команды Add, которой повтор ключа запрещён. Без него старое значение заменяется.
  putPair(map, K, key, value, unique) {
    const at = this.findPair(map, K, key, unique ?? this.current);
    if (at >= 0) {
      if (unique) throw this.runtime(`Ключ ${toDebug(key, K)} в словаре уже есть, второй раз добавить его нельзя.`, unique, 'System.ArgumentException', 'Чтобы заменить значение, пиши через скобки: d[key] = value; А проверить ключ можно командой ContainsKey.');
      map.pairs[at].value = value;
      return;
    }
    if (map.pairs.length >= MAX_ITEMS) throw this.runtime('Словарь стал слишком большим для симулятора.', this.current, 'System.OutOfMemoryException');
    map.version++;
    map.pairs[map.free.length ? map.free.pop() : map.pairs.length] = { key, value };
  }
  entry(target, map) {
    const K = target.key;
    const key = convert(this.eval(target.index[0]), target.index[0].t, K);
    return {
      get: () => {
        const at = this.findPair(map, K, key, target);
        if (at < 0) throw this.runtime(`В словаре ${this.text(target.obj)} нет ключа ${toDebug(key, K)}.`, target, 'System.Collections.Generic.KeyNotFoundException', 'Сначала проверь: if (d.ContainsKey(key))');
        return map.pairs[at].value;
      },
      set: (v) => this.putPair(map, K, key, v, null),
    };
  }
  mapCommand(name, map, type, v, args, e) {
    const [K, V] = innerTypes(type);
    const key = v.length && convert(v[0], args[0].t, name === 'ContainsValue' ? V : K);
    switch (name) {
      case 'Add': return void this.putPair(map, K, key, convert(v[1], args[1].t, V), e);
      case 'ContainsKey': return this.findPair(map, K, key, e) >= 0;
      case 'ContainsValue': return pairsOf(map).some((p) => equal(p.value, key, V));
      case 'GetValueOrDefault': return map.pairs[this.findPair(map, K, key, e)]?.value ?? (v.length > 1 ? convert(v[1], args[1].t, V) : defaultOf(V));
      case 'Count': return pairsOf(map).length;
      case 'Clear': return void Object.assign(map, { pairs: [], free: [] });
      case 'Remove': {
        const at = this.findPair(map, K, key, e);
        if (at < 0) return false;
        map.pairs[at] = null;
        map.free.push(at);
        return true;
      }
      default: throw new Error(`Нет обработчика для ${name}`);
    }
  }
  // TryGetValue, TryPop, TryPeek, TryDequeue: ответ true или false, значение уходит в переменную после out.
  tryTake(e) {
    const self = this.eval(e.callee.obj);
    if (self === null) throw this.nothing(e.callee.obj);
    const name = e.fn.slice(2);
    let ok;
    let value;
    if (name === 'TryGetValue') {
      const K = innerTypes(e.objType)[0];
      const pair = self.pairs[this.findPair(self, K, convert(this.eval(e.args[0]), e.args[0].t, K), e)];
      ok = Boolean(pair);
      value = pair?.value;
    } else {
      ok = self.items.length > 0;
      if (ok) value = this.group(name.slice(3), self, e.objType, [], [], e);
    }
    this.store(e.args.at(-1), ok ? value : defaultOf(e.to));
    return ok;
  }
  // Записывает значение в переменную после слова out.
  store({ info, vtype }, value) {
    if (!info) return;
    this.vals[info.slot] = value;
    if (vtype && !this.live.includes(info)) this.live.push(info);
  }

  newArray(e) {
    const sizes = e.sizes.map((s) => Number(convert(this.eval(s), s.t, 'int')));
    if (sizes.some((n) => n < 0)) throw this.runtime('Размер массива не может быть отрицательным.', e, 'System.OverflowException');
    if (sizes.reduce((a, b) => a * b, 1) > MAX_ITEMS) throw this.runtime('Массив слишком большой для симулятора.', e, 'System.OutOfMemoryException');
    const read = (init) => init.items.flatMap((x) => (x.type === 'ArrayInit' ? read(x) : [convert(this.eval(x), x.t, e.etype)]));
    const [rows = e.init?.items.length, cols = e.init?.items[0]?.items?.length ?? 0] = sizes;
    const items = e.init ? read(e.init) : Array(e.rank === 2 ? rows * cols : rows).fill(defaultOf(e.etype));
    return e.rank === 2 ? { items, rows, cols } : { items };
  }

  assign(e) {
    const place = this.place(e.target);
    const type = e.target.t;
    const old = e.op === '=' ? undefined : place.get();
    const value = this.eval(e.value);
    let next;
    if (e.op === '=') next = convert(value, e.value.t, type);
    else {
      const a = convert(old, type, e.optype);
      const b = convert(value, e.value.t, e.optype);
      next = convert(this.arith(e.op.slice(0, -1), a, b, e.optype, e), e.opType, type);
    }
    place.set(next);
    return next;
  }

  binary(e) {
    if (e.op === '&&') return this.eval(e.left) && this.eval(e.right);
    if (e.op === '||') return this.eval(e.left) || this.eval(e.right);
    const a = convert(this.eval(e.left), e.left.t, e.optype);
    const b = convert(this.eval(e.right), e.right.t, e.optype);
    return this.arith(e.op, a, b, e.optype, e);
  }

  arith(op, a, b, type, node) {
    switch (op) {
      case '==': return equal(a, b, type);
      case '!=': return !equal(a, b, type);
      case '<': return type === 'decimal' ? a.cmp(b) < 0 : a < b;
      case '>': return type === 'decimal' ? a.cmp(b) > 0 : a > b;
      case '<=': return type === 'decimal' ? a.cmp(b) <= 0 : a <= b;
      case '>=': return type === 'decimal' ? a.cmp(b) >= 0 : a >= b;
      default:
    }
    if (type === 'string') return a + b;
    if (['&', '|', '^', '<<', '>>'].includes(op)) return bits(op, a, b, type);
    const byZero = () => this.runtime('Деление на ноль. Целое число на 0 делить нельзя.', node, 'System.DivideByZeroException', 'Перед делением проверь делитель: if (b != 0)');
    if (type === 'int') {
      if (op === '+') return (a + b) | 0;
      if (op === '-') return (a - b) | 0;
      if (op === '*') return Math.imul(a, b);
      if (b === 0) throw byZero();
      return op === '/' ? Math.trunc(a / b) | 0 : a % b | 0;
    }
    if (type === 'long') {
      if (op === '+') return wrapLong(a + b);
      if (op === '-') return wrapLong(a - b);
      if (op === '*') return wrapLong(a * b);
      if (b === 0n) throw byZero();
      return op === '/' ? wrapLong(a / b) : a % b;
    }
    if (type === 'decimal') {
      return this.guard(node, () => {
        if (op === '+') return a.add(b);
        if (op === '-') return a.sub(b);
        if (op === '*') return a.mul(b);
        if (b.m === 0n) throw byZero();
        return op === '/' ? a.div(b) : a.mod(b);
      });
    }
    const r = op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '/' ? a / b : a % b;
    return type === 'float' ? Math.fround(r) : r;
  }

  // ---------- Встроенные команды ----------

  write(text) {
    if (this.pieces.length > MAX_OUTPUT) {
      throw this.runtime('Программа напечатала слишком много строк и была остановлена. Похоже на бесконечный цикл.', this.current, 'Бесконечный цикл', 'Проверь, меняется ли счётчик и может ли условие стать ложным.');
    }
    this.pieces.push({ k: 'out', text });
  }

  readLine() {
    if (this.inputPos >= this.inputs.length) throw new NeedInput();
    const text = String(this.inputs[this.inputPos++]);
    this.pieces.push({ k: 'in', text: `${text}\n` });
    return text;
  }

  call(e) {
    const { fn, args } = e;
    if (fn === 'user') return this.userCall(e);
    if (fn === 'Console.WriteLine' || fn === 'Console.Write') {
      const end = fn === 'Console.WriteLine' ? '\n' : '';
      if (!args.length) return this.write(end);
      const first = this.eval(args[0]);
      if (args.length === 1) return this.write(toText(first, args[0].t) + end);
      const rest = args.slice(1).map((a) => [this.eval(a), a.t]);
      const text = first.replace(/\{(\d+)(?::([^}]+))?\}/g, (_, n, format) => {
        if (!rest[n]) throw this.runtime(`В тексте есть {${n}}, но значения с таким номером нет.`, e, 'System.FormatException', 'Нумерация начинается с {0}.');
        return formatWith(rest[n][0], rest[n][1], format) ?? toText(...rest[n]);
      });
      return this.write(text + end);
    }
    if (fn === 'Console.ReadLine') return this.readLine();
    if (fn === 'Console.Clear') return void this.pieces.push({ k: 'clear', text: '' });
    if (fn === 'Console.ReadKey' || fn === 'Console.Beep') return undefined;

    if (fn === 'TryParse') {
      const text = this.eval(args[0]);
      let value = defaultOf(e.to);
      let ok = true;
      try {
        value = this.parse(text, e.to, e, 'TryParse');
      } catch (err) {
        if (!(err instanceof CsError)) throw err;
        ok = false;
      }
      this.store(args[1], value);
      return ok;
    }
    if (/^g\.Try/.test(fn)) return this.tryTake(e);

    const v = args.map((a) => this.eval(a));
    if (fn === 'string.Join') return itemsOf(v[1], args[1].t).map((x) => toText(x, elementOf(args[1].t))).join(toText(v[0], args[0].t));
    if (fn.startsWith('Array.')) return this.group(fn.slice(6), v[0], args[0].t, v.slice(1), args.slice(1), e);
    if (fn === 'Parse') return this.parse(v[0], e.to, e, `${e.to}.Parse`);
    if (fn === 'Convert') return this.convertTo(v[0], args[0].t, e.to, e);
    if (fn.startsWith('Math.')) return this.math(fn.slice(5), v, args, e);
    if (fn === 'string.IsNullOrEmpty') return v[0] === null || v[0] === '';
    if (fn === 'string.IsNullOrWhiteSpace') return v[0] === null || v[0].trim() === '';

    const self = this.eval(e.callee.obj);
    if (self === null) throw this.nothing(e.callee.obj);
    if (fn.startsWith('g.')) return this.group(fn.slice(2), self, e.objType, v, args, e);
    if (fn === 'r.NextDouble') return self.next();
    if (fn === 'r.Next') {
      const [lo, hi] = v.length === 2 ? v : [0, v[0] ?? INT_MAX];
      if (lo > hi) throw this.runtime(`Random.Next: начало ${lo} больше конца ${hi}.`, e, 'System.ArgumentOutOfRangeException', 'Сначала пишут меньшее число: random.Next(1, 7).');
      return lo + Math.floor(self.next() * (hi - lo));
    }
    if (fn === 'ToString') {
      const text = formatWith(self, e.objType, args.length ? v[0] : '');
      if (text === null) throw this.runtime(`Формат «${v[0]}» симулятор не знает.`, e, 'System.FormatException');
      return text;
    }
    if (fn === 'GetType') return netName(e.objType);
    switch (fn) {
      case 's.ToUpper': return self.toUpperCase();
      case 's.ToLower': return self.toLowerCase();
      case 's.Trim': return self.trim();
      case 's.Contains': return self.includes(v[0]);
      case 's.StartsWith': return self.startsWith(v[0]);
      case 's.EndsWith': return self.endsWith(v[0]);
      case 's.IndexOf': return self.indexOf(v[0]);
      case 's.Replace': return self.split(toText(v[0])).join(toText(v[1]));
      case 's.ToCharArray': return { items: [...self] };
      case 's.Split': return { items: v.length ? self.split(toText(v[0], args[0].t)) : self.split(/\s/) };
      case 's.Substring':
        if (v[0] < 0 || v[0] > self.length || (v.length > 1 && v[0] + v[1] > self.length)) throw this.runtime('Substring вышел за границы строки.', e, 'System.ArgumentOutOfRangeException');
        return v.length > 1 ? self.substr(v[0], v[1]) : self.slice(v[0]);
      default: throw new Error(`Нет обработчика для ${fn}`);
    }
  }

  // Команды массивов и списков.
  group(name, self, type, v, args, e) {
    if (self === null) throw this.nothing(e);
    if (self.pairs) return this.mapCommand(name, self, type, v, args, e);
    const { items } = self;
    const stack = isStack(type);
    if (/^(Sort|Reverse|Add|Insert|Clear|RemoveAt|Push|Pop|Enqueue|Dequeue)$/.test(name)) self.version = (self.version ?? 0) + 1;
    const item = elementOf(type);
    const x = v.length ? convert(v.at(-1), args.at(-1).t, name === 'RemoveAt' || name === 'GetLength' ? 'int' : item) : undefined;
    const same = (a) => equal(a, x, item);
    const empty = () => this.runtime('В последовательности нет элементов, поэтому считать нечего.', e, 'System.InvalidOperationException', 'Сначала проверь, что элементы есть.');
    const sum = () => items.reduce((a, b) => this.arith('+', a, b, item, e), defaultOf(item));
    const best = (sign) => items.reduce((a, b) => (compare(b, a, item) * sign > 0 ? b : a));
    switch (name) {
      case 'GetLength': {
        const sizes = self.cols === undefined ? [items.length] : [self.rows, self.cols];
        if (sizes[x] === undefined) throw this.runtime(`У этого массива нет измерения ${x}.`, e, 'System.IndexOutOfRangeException', 'GetLength(0) это число строк, GetLength(1) число столбцов.');
        return sizes[x];
      }
      case 'Sort': return void items.sort((a, b) => compare(a, b, item));
      case 'Reverse': return void items.reverse();
      case 'IndexOf': return items.findIndex(same);
      case 'Contains': return items.some(same);
      case 'Count': return items.length;
      case 'Sum': return sum();
      case 'Max': case 'Min':
        if (!items.length) throw empty();
        return best(name === 'Max' ? 1 : -1);
      case 'Average':
        if (!items.length) throw empty();
        return this.arith('/', convert(sum(), item, e.t), convert(items.length, 'int', e.t), e.t, e);
      case 'Add':
        if (items.length >= MAX_ITEMS) throw this.runtime('Список стал слишком большим для симулятора.', e, 'System.OutOfMemoryException');
        return void items.push(x);
      case 'Clear': return void (items.length = 0);
      case 'ToArray': case 'ToList': return { items: [...itemsOf(self, type)] };
      case 'Push': case 'Enqueue':
        if (items.length >= MAX_ITEMS) throw this.runtime('Набор стал слишком большим для симулятора.', e, 'System.OutOfMemoryException');
        return void items.push(x);
      case 'Pop': case 'Dequeue': case 'Peek': {
        if (!items.length) throw this.runtime(stack ? 'Стек пустой: снимать или смотреть нечего.' : 'Очередь пустая: брать или смотреть нечего.', e, 'System.InvalidOperationException', 'Перед этим проверь: if (x.Count > 0)');
        if (name === 'Peek') return stack ? items.at(-1) : items[0];
        return stack ? items.pop() : items.shift();
      }
      case 'Remove': {
        const i = items.findIndex(same);
        if (i >= 0) {
          items.splice(i, 1);
          self.version = (self.version ?? 0) + 1;
        }
        return i >= 0;
      }
      case 'RemoveAt': case 'Insert': {
        const i = name === 'Insert' ? Number(convert(v[0], args[0].t, 'int')) : x;
        if (i < 0 || i > items.length - (name === 'Insert' ? 0 : 1)) throw this.runtime(`В списке нет места с номером ${i}. ${borders(items.length)}`, e, 'System.ArgumentOutOfRangeException');
        items.splice(i, ...(name === 'Insert' ? [0, x] : [1]));
        return undefined;
      }
      default: throw new Error(`Нет обработчика для ${name}`);
    }
  }

  parse(text, type, node, who) {
    const bad = (hint) => this.runtime(`${who} не может превратить текст "${text}" в ${type}.`, node, 'System.FormatException', hint);
    const big = () => this.runtime(`Число ${text.trim()} не помещается в ${type}.`, node, 'System.OverflowException', type === 'int' ? 'int хранит числа до 2147483647. Для больших чисел есть long.' : '');
    if (text === null) throw this.runtime('Нечего превращать в число: значение равно null.', node, 'System.ArgumentNullException');
    const clean = text.trim();
    if (type === 'int' || type === 'long') {
      if (!/^[+-]?\d+$/.test(clean)) {
        throw bad(clean === '' ? 'Введена пустая строка. Нужно ввести число.' : /^[+-]?\d+[.,]\d+$/.test(clean) ? 'Это дробное число, а нужно целое. Для дробных есть double.Parse(…).' : 'Введи целое число только цифрами, например 25.');
      }
      const n = BigInt(clean);
      if (type === 'int') {
        if (n > BigInt(INT_MAX) || n < BigInt(INT_MIN)) throw big();
        return Number(n);
      }
      if (n > LONG_MAX || n < LONG_MIN) throw big();
      return n;
    }
    if (type === 'bool') {
      if (/^true$/i.test(clean)) return true;
      if (/^false$/i.test(clean)) return false;
      throw bad('Подходят только слова true и false.');
    }
    if (type === 'char') {
      if (text.length !== 1) throw bad('Нужен ровно один символ.');
      return text;
    }
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(clean)) {
      throw bad(/^\S+,\S+$/.test(clean)
        ? 'В симуляторе дробная часть отделяется точкой: 2.5. На компьютере с русскими настройками Windows, наоборот, понадобится запятая.'
        : 'Введи число цифрами, например 2.5.');
    }
    if (type === 'decimal') return this.guard(node, () => Dec.parse(clean) ?? Dec.from(Number(clean)));
    return type === 'float' ? Math.fround(Number(clean)) : Number(clean);
  }

  convertTo(v, from, to, node) {
    if (from === 'string') {
      if (to === 'string') return v;
      if (v === null) return convert(0, 'int', to);
      return this.parse(v, to, node, `Convert.${node.callee.name}`);
    }
    if (to === 'string') return toText(v, from);
    if (from === 'bool') return to === 'bool' ? v : convert(v ? 1 : 0, 'int', to);
    if (to === 'bool') return v instanceof Dec ? v.m !== 0n : Number(v) !== 0;
    // Convert, в отличие от (int), округляет, причём половинку к чётному: 2.5 → 2, 3.5 → 4.
    if ((to === 'int' || to === 'long') && ['float', 'double', 'decimal'].includes(from)) {
      const rounded = v instanceof Dec ? v.round(0) : roundEven(v);
      const limit = to === 'int' ? 2147483648 : 9223372036854775808;
      const n = rounded instanceof Dec ? rounded.toNumber() : rounded;
      if (!(n >= -limit && n < limit)) throw this.runtime(`Число не помещается в ${to}.`, node, 'System.OverflowException');
      return convert(rounded, rounded instanceof Dec ? 'decimal' : 'double', to);
    }
    if (to === 'int' && from === 'long' && (v > BigInt(INT_MAX) || v < BigInt(INT_MIN))) {
      throw this.runtime(`Число ${v} не помещается в int.`, node, 'System.OverflowException');
    }
    return convert(v, from, to);
  }

  math(name, v, args, e) {
    const x = v.map((value, i) => (name === 'Round' && i === 1 ? value : convert(value, args[i].t, e.argType)));
    const [a, b] = x;
    switch (name) {
      case 'Max': return a instanceof Dec ? (a.cmp(b) >= 0 ? a : b) : a > b ? a : b;
      case 'Min': return a instanceof Dec ? (a.cmp(b) <= 0 ? a : b) : a < b ? a : b;
      case 'Abs': return a instanceof Dec ? (a.m < 0n ? a.neg() : a) : a < 0 ? -a : a;
      case 'Pow': return a ** b;
      case 'Sqrt': return Math.sqrt(a);
      case 'Round': {
        const digits = b === undefined ? 0 : Number(b);
        if (a instanceof Dec) return a.round(digits);
        return roundEven(a * 10 ** digits) / 10 ** digits;
      }
      case 'Floor': case 'Ceiling': case 'Truncate': {
        if (a instanceof Dec) {
          const t = new Dec(a.trunc());
          if (name === 'Floor' && t.cmp(a) > 0) return t.sub(new Dec(1n));
          if (name === 'Ceiling' && t.cmp(a) < 0) return t.add(new Dec(1n));
          return t;
        }
        return name === 'Floor' ? Math.floor(a) : name === 'Ceiling' ? Math.ceil(a) : Math.trunc(a);
      }
      default: throw new Error(name);
    }
  }
}

function roundEven(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

function equal(a, b, type) {
  return type === 'decimal' ? a.cmp(b) === 0 : a === b;
}

// Порядок для сортировки: числа по величине, строки по алфавиту.
function compare(a, b, type) {
  if (type === 'decimal') return a.cmp(b);
  if (type === 'string') return (a ?? '').localeCompare(b ?? '', 'ru');
  return a < b ? -1 : a > b ? 1 : 0;
}

const borders = (size, what = 'Номера') => (size ? `${what} идут от 0 до ${size - 1}.` : 'Он пустой.');

function randomFrom(seed) {
  let a = seed | 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

// Выражение можно вычислить лишний раз: оно ничего не меняет и не спрашивает.
function isQuiet(e) {
  if (!e || typeof e !== 'object') return true;
  if (Array.isArray(e)) return e.every(isQuiet);
  if (['Call', 'Assign', 'IncDec', 'NewArray', 'NewObj'].includes(e.type)) return false;
  return ['inner', 'arg', 'left', 'right', 'cond', 'a', 'b', 'obj', 'index'].every((k) => isQuiet(e[k]));
}

const explainValue = (shown, value) => (shown === value || /^["'$]/.test(shown) ? value : `результат \`${shown}\` = ${value}`);

function collectNames(e, out) {
  if (!e || typeof e !== 'object') return;
  if (Array.isArray(e)) {
    for (const x of e) collectNames(x, out);
    return;
  }
  if (e.type === 'Name' && e.info) {
    out.push(e);
    return;
  }
  if (e.type === 'Assign' || e.type === 'IncDec' || e.type === 'Out') return;
  if ((e.type === 'Index' || (e.type === 'Member' && !e.static && e.t)) && isQuiet(e) && !/[\]>]$/.test(e.t)) {
    out.push(e);
    return;
  }
  for (const key of ['inner', 'arg', 'left', 'right', 'cond', 'a', 'b', 'args', 'obj', 'index', 'callee', 'parts', 'expr', 'sizes']) {
    if (e[key]) collectNames(e[key], out);
  }
}

export function containsRead(e) {
  if (!e || typeof e !== 'object') return false;
  if (Array.isArray(e)) return e.some(containsRead);
  if (e.fn === 'Console.ReadLine') return true;
  return ['inner', 'arg', 'left', 'right', 'cond', 'a', 'b', 'args', 'obj', 'index', 'callee', 'parts', 'expr', 'value', 'items', 'init', 'sizes'].some((k) => containsRead(e[k]));
}

export { unwrap };

// Битовые операции: &, |, ^ и сдвиги. Для bool это те же «и», «или», «ровно одно из двух».
function bits(op, a, b, type) {
  if (type === 'bool') return op === '&' ? a && b : op === '|' ? a || b : a !== b;
  if (type === 'long') {
    const n = b & 63n;
    return wrapLong(op === '&' ? a & b : op === '|' ? a | b : op === '^' ? a ^ b : op === '<<' ? a << n : a >> n);
  }
  return op === '&' ? a & b : op === '|' ? a | b : op === '^' ? a ^ b : op === '<<' ? a << b : a >> b;
}
