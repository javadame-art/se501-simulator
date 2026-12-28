// Проверка программы до запуска: типы, имена, области видимости, «переменной не дали значения».
// Повторяет поведение настоящего компилятора C# для конструкций курса.
import { CsError, closest } from './errors.js';
import { Dec, INT_MAX, INT_MIN, LONG_MAX, LONG_MIN, innerTypes } from './values.js';

const NUMERIC = ['char', 'int', 'long', 'float', 'double', 'decimal'];
const WIDER = {
  char: ['int', 'long', 'float', 'double', 'decimal'],
  int: ['long', 'float', 'double', 'decimal'],
  long: ['float', 'double', 'decimal'],
  float: ['double'],
};
const isNumeric = (t) => NUMERIC.includes(t);
const isText = (t) => t === 'string';
export const isArray = (t) => /\[,?\]$/.test(t);
export const isList = (t) => /^List</.test(t);
const isGroup = (t) => /[\]>]$/.test(t) && !/^KeyValuePair</.test(t);
export const isMap = (t) => /^Dictionary</.test(t);
export const isStack = (t) => /^Stack</.test(t);
const isQueue = (t) => /^Queue</.test(t);
/** Тип одного элемента: int[] → int, List<string> → string, string → char, Dictionary<string,int> → пара. */
export const elementOf = (t) => {
  if (isArray(t)) return t.replace(/\[,?\]$/, '');
  if (t === 'string') return 'char';
  if (!isGroup(t)) return null;
  return isMap(t) ? `KeyValuePair<${innerTypes(t).join()}>` : innerTypes(t)[0];
};
// Как назвать набор в сообщении: [у кого, что это].
const groupName = (t) => (isList(t) ? 'списка' : isStack(t) ? 'стека' : isQueue(t) ? 'очереди' : isMap(t) ? 'словаря' : isArray(t) ? 'массива' : 'этого набора');
const isReference = (t) => isText(t) || isGroup(t) || t === 'Random';

export const canImplicit = (from, to) => from === to || (from === 'null' && isReference(to)) || (WIDER[from]?.includes(to) ?? false);
const canExplicit = (from, to) => from === to || (isNumeric(from) && isNumeric(to));

const CONSOLE = ['WriteLine', 'Write', 'ReadLine', 'ReadKey', 'Clear', 'Beep'];
const CONVERT = { ToInt32: 'int', ToInt64: 'long', ToDouble: 'double', ToSingle: 'float', ToDecimal: 'decimal', ToString: 'string', ToBoolean: 'bool', ToChar: 'char' };
const MATH = ['Max', 'Min', 'Abs', 'Pow', 'Sqrt', 'Round', 'Floor', 'Ceiling', 'Truncate'];
const STRING_METHODS = { ToUpper: 'string', ToLower: 'string', Trim: 'string', Contains: 'bool', StartsWith: 'bool', EndsWith: 'bool', Replace: 'string', Substring: 'string', IndexOf: 'int', Split: 'string[]', ToCharArray: 'char[]' };
// Команды массивов и списков. T означает тип элемента, число: сколько значений в скобках.
const ARRAY_METHODS = { GetLength: ['int', 1] };
const LIST_METHODS = { Add: ['void', 1, 'T'], Insert: ['void', 2], Remove: ['bool', 1, 'T'], RemoveAt: ['void', 1, 'int'], Clear: ['void', 0], IndexOf: ['int', 1, 'T'], Sort: ['void', 0], Reverse: ['void', 0], ToArray: ['T[]', 0] };
const STACK_METHODS = { Push: ['void', 1, 'T'], Pop: ['T', 0], Peek: ['T', 0], Clear: ['void', 0], ToArray: ['T[]', 0] };
const QUEUE_METHODS = { Enqueue: ['void', 1, 'T'], Dequeue: ['T', 0], Peek: ['T', 0], Clear: ['void', 0], ToArray: ['T[]', 0] };
// У словаря K это тип ключа, V тип значения.
const MAP_METHODS = { Add: ['void', 2, 'KV'], ContainsKey: ['bool', 1, 'K'], ContainsValue: ['bool', 1, 'V'], Remove: ['bool', 1, 'K'], GetValueOrDefault: ['V', 1, 'K'], Clear: ['void', 0], Count: ['int', 0] };
// Команды с out: что лежит в переменной после вызова.
const OUT_METHODS = { TryGetValue: 'V', TryPop: 'T', TryPeek: 'T', TryDequeue: 'T' };
const GROUP_METHODS = { Contains: ['bool', 1, 'T'], Sum: ['T', 0], Max: ['T', 0], Min: ['T', 0], Average: ['double', 0], Count: ['int', 0], ToList: ['List<T>', 0], ToArray: ['T[]', 0] };
const KNOWN_SPACES = /^(System|Microsoft)(\.|$)/;
const CLOCK = ['Year', 'Month', 'Day', 'Hour', 'Minute', 'Second'];
const ARRAY_STATIC = { Sort: 'void', Reverse: 'void', IndexOf: 'int' };
const RANDOM_METHODS = { Next: 'int', NextDouble: 'double' };

export function check(program) {
  new Checker(program).run();
  return program;
}
const BITS = ['&', '|', '^', '<<', '>>'];

class Checker {
  constructor(program) {
    this.program = program;
    this.scopes = [];
    this.slots = 0;
    this.assigned = new Set(); // null значит «сюда выполнение не доходит»
    this.loops = [];
    this.base = 0; // с какой области видимости начинается текущий метод
    this.fn = { name: 'Main', type: program.returns, cls: program.cls, unit: program.unit };
    this.names = new Map(); // имя переменной → в каком методе объявлена
  }

  fail(message, node, extra = {}) {
    throw new CsError(message, { line: node.line, col: node.col, ...extra });
  }

  run() {
    this.classNames();
    this.signatures();
    this.scopes.push(new Map());
    this.statements(this.program.body);
    this.finish(this.program.endLine);
    // Метод внутри Main видит переменные Main, метод класса видит только свои.
    const outer = this.program.wrapped ? [] : [...this.scopes];
    this.scopes.pop();
    for (const m of this.program.methods) this.method(m, m.cls === null ? outer : []);
  }

  // Имена классов и строки using.
  classNames() {
    const { classes, methods } = this.program;
    for (const c of classes) {
      const same = classes.find((x) => x !== c && x.name === c.name && x.unit.ns === c.unit.ns);
      if (same && same.line < c.line) this.fail(`Класс ${c.name} уже есть, второй с таким же именем не нужен.`, c, { code: 'CS0101', hint: 'Дай классу другое имя.' });
    }
    for (const unit of new Set([this.program.unit, ...classes.map((c) => c.unit), ...methods.map((m) => m.unit)])) {
      for (const u of unit.usings) {
        if (KNOWN_SPACES.test(u) || classes.some((c) => c.unit.ns === u || c.unit.ns.startsWith(`${u}.`))) continue;
        const guess = closest(u, classes.map((c) => c.unit.ns).filter(Boolean), 3);
        this.fail(`Пространство имён ${u} не найдено.`, { line: 1, col: 1 }, { code: classes.some((c) => c.unit.ns && u.startsWith(`${c.unit.ns.split('.')[0]}.`)) ? 'CS0234' : 'CS0246', hint: guess ? `Возможно, нужно ${guess}.` : 'После using пишут то же имя, что стоит в строке namespace другого файла.' });
      }
    }
  }

  // Класс с таким именем: { found } или { hidden }, если для него не хватает using.
  findClass(node) {
    const path = dotted(node);
    if (!path) return {};
    const { ns, usings } = this.fn.unit;
    const short = this.program.classes.filter((c) => c.name === path);
    const found = short.find((c) => c.unit.ns === ns) ?? short.find((c) => !c.unit.ns || usings.includes(c.unit.ns) || ns.startsWith(`${c.unit.ns}.`))
      ?? this.program.classes.find((c) => c.unit.ns && `${c.unit.ns}.${c.name}` === path);
    return found ? { found } : { hidden: short[0] };
  }

  signatures() {
    for (const m of this.program.methods) {
      const same = this.program.methods.find((x) => x !== m && x.cls === m.cls && x.unit.ns === m.unit.ns && x.name === m.name && x.params.map((p) => p.type).join() === m.params.map((p) => p.type).join());
      if (same && same.line < m.line) this.fail(`Метод ${m.name} с такими же параметрами уже есть в строке ${same.line}.`, m, { code: 'CS0111', hint: 'Дай второму методу другое имя.' });
      let optional = false;
      for (const p of m.params) {
        if (p.type === 'var') this.fail('У параметра должен быть точный тип, слово var здесь не подходит.', p, { code: 'CS0825' });
        if (optional && !p.init) this.fail('Параметры со значением по умолчанию пишут последними.', p, { code: 'CS1737' });
        if (p.init) {
          optional = true;
          this.requireImplicit(p.init, this.expr(p.init), p.type);
          if (this.constant(p.init) === undefined) this.fail('Значение по умолчанию должно быть готовым числом или текстом.', p, { code: 'CS1736' });
        }
      }
    }
  }

  method(m, outer) {
    this.fn = m;
    this.base = outer.length;
    this.loops = [];
    const from = this.slots;
    const params = new Map();
    this.scopes = [...outer, params];
    // Переменные Main к моменту вызова могут быть любыми: считаем, что значение у них уже есть.
    this.assigned = new Set(Array.from({ length: from }, (_, i) => i));
    for (const p of m.params) {
      if (params.has(p.name)) this.fail(`Два параметра с одним именем ${p.name}.`, p, { code: 'CS0100' });
      p.info = { name: p.name, type: p.type, slot: this.slots++, line: p.line };
      params.set(p.name, p.info);
      this.names.set(p.name, m.name);
      this.assigned.add(p.info.slot);
    }
    this.statements(m.body.body);
    this.finish(m.endLine);
    m.slots = [from, this.slots];
  }

  finish(line) {
    if (this.fn.type === 'void' || this.assigned === null) return;
    this.fail(`Метод ${this.fn.name} обещает вернуть ${this.fn.type}, но есть путь, где return не выполнится.`, { line, col: 1 }, {
      code: 'CS0161',
      hint: 'Добавь return со значением в конце метода. Проверь и случай, когда условие if неверно.',
    });
  }

  // ---------- Операторы ----------

  statements(list) {
    for (const s of list) this.statement(s);
  }
  scoped(fn) {
    this.scopes.push(new Map());
    fn();
    this.scopes.pop();
  }

  statement(s) {
    switch (s.type) {
      case 'Empty': break;
      case 'Block': this.scoped(() => this.statements(s.body)); break;
      case 'VarDecl': this.declare(s); break;
      case 'ExprStmt': this.expr(s.expr); break;
      case 'If': {
        this.condition(s.cond, 'if');
        const [onTrue, onFalse] = this.split(s.cond);
        this.assigned = onTrue;
        this.scoped(() => this.statement(s.then));
        const afterThen = this.assigned;
        this.assigned = onFalse;
        if (s.otherwise) this.scoped(() => this.statement(s.otherwise));
        this.assigned = join(afterThen, this.assigned);
        break;
      }
      case 'While': {
        this.condition(s.cond, 'while');
        const [onTrue, onFalse] = this.split(s.cond);
        this.assigned = onTrue;
        const loop = this.loop(() => this.scoped(() => this.statement(s.body)));
        this.assigned = loop.breaks.reduce(join, onFalse);
        break;
      }
      case 'DoWhile': {
        const loop = this.loop(() => this.scoped(() => this.statement(s.body)));
        this.assigned = loop.continues.reduce(join, this.assigned);
        const reachable = this.assigned;
        this.assigned = reachable ?? new Set();
        this.condition(s.cond, 'while');
        const [, onFalse] = this.split(s.cond);
        this.assigned = loop.breaks.reduce(join, reachable ? onFalse : null);
        break;
      }
      case 'For':
        this.scoped(() => {
          this.statements(s.init);
          let onTrue = this.assigned;
          let onFalse = null;
          if (s.cond) {
            this.condition(s.cond, 'for');
            [onTrue, onFalse] = this.split(s.cond);
          }
          this.assigned = onTrue;
          const loop = this.loop(() => this.scoped(() => this.statement(s.body)));
          this.assigned = loop.continues.reduce(join, this.assigned) ?? new Set(onTrue ?? []);
          for (const u of s.update) this.expr(u);
          this.assigned = loop.breaks.reduce(join, onFalse);
        });
        break;
      case 'Foreach': this.foreachStatement(s); break;
      case 'Switch': this.switchStatement(s); break;
      case 'Break': {
        const target = this.loops.at(-1);
        if (!target) this.fail('Команда break работает только внутри цикла или switch.', s, { code: 'CS0139' });
        target.breaks.push(this.assigned);
        this.assigned = null;
        break;
      }
      case 'Continue': {
        const target = this.loops.findLast((l) => !l.isSwitch);
        if (!target) this.fail('Команда continue работает только внутри цикла.', s, { code: 'CS0139' });
        target.continues.push(this.assigned);
        this.assigned = null;
        break;
      }
      case 'Return': this.returnStatement(s); break;
      default: this.fail(`Неизвестная конструкция ${s.type}.`, s);
    }
  }

  returnStatement(s) {
    const { name, type } = this.fn;
    if (type === 'void' && s.value) {
      this.fail(`Метод ${name} объявлен как void, он ничего не возвращает. Пиши просто return; без значения.`, s, { code: 'CS0127', hint: name === 'Main' ? '' : 'Если результат нужен, поставь перед именем метода тип вместо void.' });
    }
    if (type !== 'void') {
      if (!s.value) this.fail(`После return нужно значение типа ${type}.`, s, { code: 'CS0126' });
      this.requireImplicit(s.value, this.expr(s.value), type);
      s.to = type;
    }
    this.assigned = null;
  }

  foreachStatement(s) {
    const from = this.expr(s.source);
    const item = elementOf(from);
    if (!item) {
      this.fail(`foreach перебирает набор значений: массив, список, словарь или строку, а здесь ${from}.`, s.source, { code: 'CS1579', hint: isNumeric(from) ? 'Чтобы повторить команды нужное число раз, возьми цикл for.' : '' });
    }
    const type = s.vtype === 'var' ? item : s.vtype;
    if (!canExplicit(item, type)) this.fail(`Элементы здесь типа ${item}, а переменная ${s.decl.name} объявлена как ${type}.`, s.decl, { code: 'CS0030' });
    s.item = item;
    const before = this.assigned;
    this.assigned = before && new Set(before);
    this.scoped(() => {
      this.introduce(s.decl, type, { loop: true });
      const loop = this.loop(() => this.scoped(() => this.statement(s.body)));
      this.assigned = loop.breaks.reduce(join, before);
    });
  }

  loop(fn, isSwitch = false) {
    const info = { breaks: [], continues: [], isSwitch };
    this.loops.push(info);
    fn();
    this.loops.pop();
    return info;
  }

  switchStatement(s) {
    const type = this.expr(s.expr);
    if (!['int', 'long', 'char', 'string', 'bool'].includes(type)) {
      this.fail(`switch не работает со значением типа ${type}. Возьми if / else if.`, s.expr);
    }
    const seen = new Set();
    const before = this.assigned;
    let hasDefault = false;
    const loop = this.loop(() => {
      this.scoped(() => {
        for (const section of s.sections) {
          for (const label of section.labels) {
            if (!label.value) {
              hasDefault = true;
              continue;
            }
            const t = this.expr(label.value);
            const v = this.constant(label.value);
            if (v === undefined) this.fail('После case должно стоять готовое значение, а не переменная.', label, { col: 1, code: 'CS0150' });
            this.requireImplicit(label.value, t, type);
            const key = `${typeof v}:${v}`;
            if (seen.has(key)) this.fail(`Значение case ${v} встречается дважды.`, label, { col: 1, code: 'CS0152' });
            seen.add(key);
          }
          this.assigned = before && new Set(before);
          this.statements(section.body);
          if (this.assigned !== null) {
            const label = section.labels.at(-1);
            this.fail(`В конце ветки ${label.value ? 'case' : 'default'} не хватает break;`, label, {
              col: 1,
              code: 'CS0163',
              hint: 'Каждая ветка switch заканчивается командой break;',
            });
          }
        }
      });
    }, true);
    this.assigned = loop.breaks.reduce(join, hasDefault ? null : before);
  }

  condition(cond, word) {
    const type = this.expr(cond);
    if (type === 'bool') return;
    const inner = unwrap(cond);
    if (inner.type === 'Assign' && inner.op === '=') {
      this.fail(`В условии ${word} стоит один знак =. Это присваивание, а для сравнения нужно ==.`, inner, { code: 'CS0029' });
    }
    this.fail(`Условие ${word} должно давать true или false, а здесь значение типа ${type}.`, cond, {
      code: 'CS0029',
      hint: 'Добавь сравнение, например x > 0 или x == 5.',
    });
  }

  // Какие переменные точно получили значение, если условие истинно и если ложно.
  split(cond) {
    const value = this.constant(cond);
    const now = this.assigned;
    const copy = () => now && new Set(now);
    if (value === true) return [copy(), null];
    if (value === false) return [null, copy()];
    return [copy(), copy()];
  }

  declare(s) {
    for (const d of s.decls) {
      let type = s.vtype;
      let initType = null;
      if (d.init?.type === 'ArrayInit') {
        if (type === 'var') this.fail('С var список значений нужно писать после new: var a = new[] { 1, 2, 3 };', d, { code: 'CS0820' });
        if (!isArray(type) && !(isList(type) && d.init.square) && isGroup(type)) this.fail(`Сначала создай набор: ${type} ${d.name} = new ${type}();`, d, { code: 'CS0622' });
        if (!isGroup(type)) this.fail(`Список значений можно записать только в массив. Нужен тип ${type}[].`, d, { code: 'CS0622' });
        const { line, col, pos, end } = d.init;
        d.init = isList(type)
          ? { type: 'NewObj', ctype: type, args: [], init: d.init, line, col, pos, end }
          : { type: 'NewArray', etype: elementOf(type), rank: type.endsWith('[,]') ? 2 : 1, sizes: [], init: d.init, line, col, pos, end };
      }
      if (d.init?.type === 'NewObj') d.init.ctype ??= type === 'var' ? null : type;
      if (d.init) {
        // В C# имя уже видно внутри своего же начального значения, но читать его там нельзя.
        initType = this.expr(d.init);
      }
      if (type === 'var') {
        if (!d.init) this.fail('С var нужно сразу дать значение, иначе тип не определить.', d, { code: 'CS0818', hint: `Например: var ${d.name} = 10;` });
        if (initType === 'null' || initType === 'void') this.fail('По этому значению нельзя определить тип для var.', d, { code: 'CS0815' });
        type = initType;
      }
      if (s.isConst && !d.init) this.fail('Константе нужно сразу дать значение.', d, { code: 'CS0145' });
      if (d.init) this.requireImplicit(d.init, initType, type);
      this.introduce(d, type, { isConst: s.isConst, constant: s.isConst ? this.constant(d.init) : undefined, assigned: Boolean(d.init) });
      d.initType = initType;
    }
  }

  // Новая переменная в текущей области видимости.
  introduce(d, type, { isConst = false, constant, loop = false, assigned = true } = {}) {
    const own = this.scopes.at(-1).get(d.name);
    if (own) {
      this.fail(`Переменная ${d.name} уже объявлена в строке ${own.line}.`, d, {
        code: 'CS0128',
        hint: `Чтобы поменять значение, пиши без типа: ${d.name} = …;`,
      });
    }
    if (this.scopes.slice(this.base).some((x) => x.has(d.name))) {
      this.fail(`Имя ${d.name} уже занято переменной снаружи этого блока.`, d, { code: 'CS0136', hint: 'Дай внутренней переменной другое имя.' });
    }
    const info = { name: d.name, type, slot: this.slots++, line: d.line, isConst, constant, loop };
    this.scopes.at(-1).set(d.name, info);
    this.names.set(d.name, this.fn.name);
    d.info = info;
    if (assigned) this.assigned?.add(info.slot);
    return info;
  }

  lookup(name) {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const info = this.scopes[i].get(name);
      if (info) return info;
    }
    return null;
  }

  // ---------- Выражения ----------

  expr(e) {
    e.t = this.typeOf(e);
    return e.t;
  }

  requireImplicit(node, from, to) {
    if (canImplicit(from, to)) return;
    const c = this.constant(node);
    if (from === 'void') this.fail('Эта команда ничего не возвращает, поэтому её результат некуда записать.', node, { code: 'CS0029' });
    if (isGroup(from) || isGroup(to)) {
      const hint = isGroup(from) && elementOf(from) === to ? 'Нужен один элемент? Укажи его номер: a[0].'
        : isGroup(from) && to === 'string' ? 'Собери элементы в одну строку: string.Join(" ", a).'
          : from === 'string' && to === 'string[]' ? 'Раздели строку на части: text.Split(\' \').' : '';
      this.fail(`Нельзя записать значение типа ${from} в переменную типа ${to}.`, node, { code: 'CS0029', hint });
    }
    if (from === 'double' && (to === 'decimal' || to === 'float') && unwrap(node).type === 'Num') {
      const letter = to === 'decimal' ? 'm' : 'f';
      this.fail(`Дробное число без буквы на конце имеет тип double. Для ${to} добавь букву ${letter}.`, node, {
        code: 'CS0664',
        hint: `Например: ${unwrap(node).raw}${letter}`,
      });
    }
    if (from === 'string') {
      const how = { int: 'int.Parse(…) или Convert.ToInt32(…)', char: "одинарные кавычки: 'A'", bool: 'bool.Parse(…)' }[to] ?? `${to}.Parse(…)`;
      this.fail(`Текст (string) нельзя просто записать в переменную типа ${to}.`, node, { code: 'CS0029', hint: `Используй ${how}.` });
    }
    if (to === 'string') {
      this.fail(`Значение типа ${from} нельзя просто записать в string.`, node, {
        code: 'CS0029',
        hint: 'Если это текст, возьми его в двойные кавычки. Если число, добавь .ToString().',
      });
    }
    if (from === 'null') this.fail(`В переменную типа ${to} нельзя записать null.`, node, { code: 'CS0037' });
    if (canExplicit(from, to)) {
      if (from === 'long' && c !== undefined && to === 'int') {
        this.fail(`Число ${c} не помещается в int. Самое большое значение int равно 2147483647.`, node, { code: 'CS0266', hint: 'Возьми тип long.' });
      }
      this.fail(`Нельзя неявно превратить ${from} в ${to}: часть данных может потеряться.`, node, {
        code: 'CS0266',
        hint: `Если так и задумано, напиши явно: (${to})значение`,
      });
    }
    this.fail(`Нельзя записать значение типа ${from} в переменную типа ${to}.`, node, { code: 'CS0029' });
  }

  read(node) {
    const info = this.lookup(node.name);
    if (!info) this.unknownName(node);
    node.info = info;
    if (this.assigned && !this.assigned.has(info.slot)) {
      this.fail(`Переменной ${node.name} ещё не дали значения.`, node, {
        code: 'CS0165',
        hint: `Задай начальное значение, например: ${node.name} = ${isNumeric(info.type) ? '0' : info.type === 'bool' ? 'false' : isArray(info.type) ? `new ${elementOf(info.type)}[5]` : isText(info.type) ? '""' : `new ${info.type}()`};`,
      });
    }
    return info.type;
  }

  unknownName(node) {
    const { name } = node;
    const names = this.scopes.flatMap((s) => [...s.keys()]);
    if (/[а-яё]/i.test(name) && /[a-z]/i.test(name)) {
      this.fail(`В имени «${name}» смешаны русские и английские буквы.`, node, { code: 'CS0103', hint: 'Набери слово заново в английской раскладке.' });
    }
    if (this.program.methods.some((m) => m.name === name)) {
      this.fail(`${name} это метод. Чтобы вызвать его, нужны круглые скобки: ${name}(…).`, node, { code: 'CS0119' });
    }
    if (this.names.has(name) && this.names.get(name) !== this.fn.name) {
      this.fail(`Метод ${this.fn.name} не видит переменную ${name}: она живёт внутри ${this.names.get(name)}.`, node, { code: this.program.cls === null && this.names.get(name) === 'Main' ? 'CS8801' : 'CS0103', hint: 'Передай её значение через параметр метода.' });
    }
    const same = names.find((n) => n.toLowerCase() === name.toLowerCase());
    const { hidden } = this.findClass(node);
    if (hidden) this.fail(`Класс ${name} лежит в другом пространстве имён, и этот файл его не видит.`, node, { code: 'CS0103', hint: `Добавь в начало файла: using ${hidden.unit.ns};` });
    const guess = same ?? closest(name, [...names, ...this.program.classes.map((c) => c.name), 'Console', 'Convert', 'Math', 'Array', 'Random'], 2);
    this.fail(`Имя ${name} не найдено: такой переменной здесь нет.`, node, {
      code: 'CS0103',
      hint: guess
        ? `Возможно, ты имел в виду ${guess}. C# различает большие и маленькие буквы.`
        : 'Проверь написание. Если это текст, возьми его в двойные кавычки. Если переменная, её нужно сначала объявить.',
    });
  }

  typeOf(e) {
    switch (e.type) {
      case 'Num': {
        if (e.ntype === 'int' || e.ntype === 'long') {
          const n = BigInt(e.raw);
          if (n > LONG_MAX && !(e.negated && n === -LONG_MIN)) this.fail(`Число ${e.raw} слишком большое даже для long.`, e, { code: 'CS1021' });
          if (e.ntype === 'long') {
            e.value = n;
            return 'long';
          }
          if (n > BigInt(INT_MAX) && !(e.negated && n === BigInt(-INT_MIN))) {
            e.value = n;
            return 'long';
          }
          e.value = Number(n);
          return 'int';
        }
        if (e.ntype === 'decimal') {
          e.value = Dec.parse(e.raw);
          return 'decimal';
        }
        e.value = e.ntype === 'float' ? Math.fround(Number(e.raw)) : Number(e.raw);
        return e.ntype;
      }
      case 'Str': return 'string';
      case 'Char': return 'char';
      case 'Bool': return 'bool';
      case 'Null': return 'null';
      case 'Paren': return this.expr(e.inner);
      case 'Interp':
        for (const p of e.parts) {
          if (p.expr && this.expr(p.expr) === 'void') this.fail('Эта команда не возвращает значения, её нельзя вставить в текст.', p.expr);
        }
        return 'string';
      case 'Name': return this.read(e);
      case 'TypeName': return this.fail(`Одного слова ${e.name} здесь мало.`, e, { code: 'CS1525' });
      case 'Unary': return this.unary(e);
      case 'Binary': return this.binary(e);
      case 'Ternary': {
        const t = this.expr(e.cond);
        if (t !== 'bool') this.fail('Перед знаком ? должно стоять условие.', e.cond, { code: 'CS0029' });
        const a = this.expr(e.a);
        const b = this.expr(e.b);
        if (canImplicit(a, b)) return b;
        if (canImplicit(b, a)) return a;
        return this.fail(`Варианты после ? и после : разных типов: ${a} и ${b}.`, e, { code: 'CS0173' });
      }
      case 'Cast': {
        const from = this.expr(e.arg);
        if (from === e.ctype) return e.ctype;
        if (!canExplicit(from, e.ctype)) {
          const hint = from === 'string' ? `Текст превращают в число через ${e.ctype === 'int' ? 'int.Parse(…) или Convert.ToInt32(…)' : `${e.ctype}.Parse(…)`}.` : '';
          this.fail(`Нельзя превратить ${from} в ${e.ctype} с помощью (${e.ctype}).`, e, { code: 'CS0030', hint });
        }
        const c = this.constant(e.arg);
        if (e.ctype === 'int' && c !== undefined && (typeof c === 'bigint' || typeof c === 'number') && (c > INT_MAX || c < INT_MIN)) {
          this.fail(`Число ${c} не помещается в int.`, e, { code: 'CS0221' });
        }
        return e.ctype;
      }
      case 'Assign': return this.assign(e);
      case 'IncDec': {
        const type = this.expr(e.target);
        this.writable(e.target, e);
        if (!isNumeric(type)) this.fail(`Знак ${e.op} работает с числами, а ${e.target.name ?? 'этот элемент'} имеет тип ${type}.`, e, { code: 'CS0023' });
        return type;
      }
      case 'Index': {
        const t = this.expr(e.obj);
        if (isMap(t)) {
          const [key, value] = innerTypes(t);
          if (e.index.length !== 1) this.fail('Здесь нужен один ключ.', e, { code: 'CS1501' });
          const got = this.expr(e.index[0]);
          if (!canImplicit(got, key)) this.fail(`Ключи этого словаря имеют тип ${key}, а здесь ${got}.`, e.index[0], { code: 'CS1503' });
          e.key = key;
          return value;
        }
        if (isStack(t)) this.fail('У стека нет номеров: доступен только верхний элемент.', e, { code: 'CS0021', hint: 'Посмотреть верхний: Peek(). Снять его: Pop().' });
        if (isQueue(t)) this.fail('У очереди нет номеров: доступен только первый элемент.', e, { code: 'CS0021', hint: 'Посмотреть первый: Peek(). Забрать его: Dequeue().' });
        const item = elementOf(t);
        if (!item) this.fail(`Квадратные скобки работают с массивом, списком или строкой, а здесь ${t}.`, e, { code: 'CS0021' });
        const need = t.endsWith('[,]') ? 2 : 1;
        if (e.index.length !== need) this.fail(need === 2 ? 'У двумерного массива два номера: строка и столбец, например m[0, 1].' : 'Здесь нужен один номер.', e, { code: 'CS0022' });
        for (const i of e.index) {
          if (!canImplicit(this.expr(i), 'int')) this.fail('Номер элемента должен быть целым числом типа int.', i, { code: 'CS0266' });
          const c = this.constant(i);
          if (typeof c === 'number' && c < 0) this.fail('Номер элемента не бывает отрицательным. Отсчёт идёт с нуля.', i, { code: 'CS0251' });
        }
        return item;
      }
      case 'NewArray': return this.newArray(e);
      case 'NewObj': return this.newObject(e);
      case 'ArrayInit': return this.fail('Список значений пишут при объявлении массива: int[] a = { 1, 2, 3 };', e, { code: 'CS1525' });
      case 'Out': return this.fail('Слово out здесь не нужно. Оно работает в int.TryParse(text, out int number).', e, { code: 'CS1615' });
      case 'Member': return this.member(e);
      case 'Call': return this.call(e);
      default: return this.fail('Непонятное выражение.', e);
    }
  }

  // Можно ли записывать в это место.
  writable(target, e) {
    if (target.type === 'Index') {
      if (target.obj.t === 'string') this.fail('Менять отдельные символы строки нельзя: строка в C# неизменяемая.', e, { code: 'CS0200', hint: 'Собери новую строку: через Replace или по символам в цикле.' });
      return;
    }
    if (target.info.isConst) this.fail(`${target.name} это константа, её нельзя менять.`, e, { code: 'CS0131' });
    if (target.info.loop) this.fail(`Переменную ${target.name} внутри foreach менять нельзя.`, e, { code: 'CS1656', hint: 'Чтобы изменить элементы массива, возьми цикл for и пиши a[i] = …' });
  }

  newArray(e) {
    for (const s of e.sizes) {
      if (!canImplicit(this.expr(s), 'int')) this.fail('Размер массива это целое число.', s, { code: 'CS0266' });
      const c = this.constant(s);
      if (typeof c === 'number' && c < 0) this.fail('Размер массива не может быть отрицательным.', s, { code: 'CS0248' });
    }
    if (e.init) {
      if (e.etype === null) {
        const types = e.init.items.map((i) => this.expr(i));
        e.etype = types.find((t) => types.every((x) => canImplicit(x, t)));
        if (!e.etype || e.etype === 'null') this.fail('По этим значениям не понять тип массива. Напиши его явно: new int[] { … }', e, { code: 'CS0826' });
      }
      this.arrayItems(e.init, e.etype, e.rank);
      e.sizes.forEach((s, i) => {
        const c = this.constant(s);
        const real = i === 0 ? e.init.items.length : e.init.items[0]?.items.length ?? 0;
        if (typeof c !== 'number') this.fail('Если значения перечислены сразу, размер должен быть готовым числом или пустым.', s, { code: 'CS0150' });
        if (c !== real) this.fail(`Размер массива ${c}, а значений ${real}.`, e.init, { code: 'CS0847', hint: 'Размер можно не писать: new int[] { … }' });
      });
    }
    return e.rank === 2 ? `${e.etype}[,]` : `${e.etype}[]`;
  }
  arrayItems(init, type, rank) {
    for (const item of init.items) {
      if (rank === 2) {
        if (item.type !== 'ArrayInit') this.fail('В двумерном массиве каждая строка берётся в свои скобки: { { 1, 2 }, { 3, 4 } }', item, { code: 'CS0846' });
        if (item.items.length !== init.items[0].items.length) this.fail('Во всех строках двумерного массива должно быть одинаковое число значений.', item, { code: 'CS0847' });
        this.arrayItems(item, type, 1);
      } else {
        if (item.type === 'ArrayInit') this.fail('Лишние фигурные скобки: это обычный массив, а не двумерный.', item, { code: 'CS0623' });
        this.requireImplicit(item, this.expr(item), type);
      }
    }
  }

  newObject(e) {
    if (!e.ctype) this.fail('Запись new() работает, только если тип указан слева: Random r = new();', e, { code: 'CS8754' });
    const types = e.args.map((a) => this.expr(a));
    if (e.ctype === 'Random') {
      if (types.length > 1 || (types[0] && !canImplicit(types[0], 'int'))) this.fail('В скобках new Random() либо пусто, либо одно целое число.', e, { code: 'CS1729' });
      return e.ctype;
    }
    if (isMap(e.ctype)) {
      const [key, value] = innerTypes(e.ctype);
      if (types.length) this.fail(`Скобки new ${e.ctype}() обычно пустые.`, e, { code: 'CS1729' });
      for (const pair of e.init?.items ?? []) {
        if (pair.type !== 'ArrayInit' || pair.items.length !== 2) this.fail('В словаре каждая запись это пара: { ключ, значение }.', pair, { code: 'CS7036', hint: 'Например: { "Анар", 90 }' });
        if (pair.pair !== e.init.items[0].pair) this.fail('Выбери один способ записи пар: { ключ, значение } или [ключ] = значение.', pair, { code: 'CS0747' });
        this.requireImplicit(pair.items[0], this.expr(pair.items[0]), key);
        this.requireImplicit(pair.items[1], this.expr(pair.items[1]), value);
      }
      return e.ctype;
    }
    if ((isStack(e.ctype) || isQueue(e.ctype)) && e.init) {
      this.fail(`У ${groupName(e.ctype)} нет команды Add, поэтому список значений в скобках { } не подходит.`, e, { code: 'CS1061', hint: isStack(e.ctype) ? 'Клади по одному: s.Push(5);' : 'Ставь по одному: q.Enqueue(5);' });
    }
    if (!/^(List|Stack|Queue)</.test(e.ctype)) this.fail(`Для типа ${e.ctype} запись new() не подходит.`, e, { code: 'CS1729', hint: isArray(e.ctype) ? `Укажи размер: new ${elementOf(e.ctype)}[5]` : '' });
    const item = elementOf(e.ctype);
    if (types.length > 1 || (types[0] && types[0] !== 'int' && !(isGroup(types[0]) && elementOf(types[0]) === item))) this.fail(`Скобки new ${e.ctype}() обычно пустые.`, e, { code: 'CS1729' });
    if (e.init) this.arrayItems(e.init, item, 1);
    return e.ctype;
  }

  assign(e) {
    if (e.target.type === 'Index') {
      const type = this.expr(e.target);
      this.writable(e.target, e);
      const from = this.expr(e.value);
      if (e.op === '=') {
        this.requireImplicit(e.value, from, type);
        return type;
      }
      e.opType = this.operation(e.op.slice(0, -1), type, from, e);
      if (!canImplicit(e.opType, type) && (!canImplicit(from, type) || !canExplicit(e.opType, type))) this.requireImplicit(e.value, e.opType, type);
      return type;
    }
    const info = this.lookup(e.target.name);
    if (!info) this.unknownName(e.target);
    e.target.info = info;
    e.target.t = info.type;
    this.writable(e.target, e);
    if (e.value.type === 'NewObj') e.value.ctype ??= info.type;
    if (e.op === '=') {
      const from = this.expr(e.value);
      this.requireImplicit(e.value, from, info.type);
      this.assigned?.add(info.slot);
      return info.type;
    }
    this.read(e.target);
    const from = this.expr(e.value);
    const op = e.op.slice(0, -1);
    e.opType = this.operation(op, info.type, from, e);
    if (!canImplicit(e.opType, info.type)) {
      if (!canImplicit(from, info.type) || !canExplicit(e.opType, info.type)) this.requireImplicit(e.value, e.opType, info.type);
    }
    return info.type;
  }

  unary(e) {
    if (e.op === '-' && e.arg.type === 'Num') e.arg.negated = true;
    const t = this.expr(e.arg);
    if (e.op === '!') {
      if (t !== 'bool') this.fail(`Знак ! переворачивает true и false, а здесь ${t}.`, e, { code: 'CS0023' });
      return 'bool';
    }
    if (!isNumeric(t)) this.fail(`Знак ${e.op} нельзя поставить перед значением типа ${t}.`, e, { code: 'CS0023' });
    return t === 'char' ? 'int' : t;
  }

  binary(e) {
    const a = this.expr(e.left);
    const b = this.expr(e.right);
    const type = this.operation(e.op, a, b, e);
    const isInt = e.optype === 'int' || e.optype === 'long';
    if (isInt && '/%'.includes(e.op)) {
      const c = this.constant(e.right);
      if (c === 0 || c === 0n) this.fail('Деление на ноль: на 0 делить нельзя.', e, { code: 'CS0020' });
    }
    if (type === 'int' && '+-*'.includes(e.op)) this.constant(e, true);
    return type;
  }

  // Тип результата операции. В e.optype кладём тип, в котором идёт вычисление.
  operation(op, a, b, e) {
    const bad = (hint = '') => this.fail(`Операцию ${op} нельзя применить к ${a} и ${b}.`, e, { code: 'CS0019', hint });
    if (a === 'void' || b === 'void') bad('Одна из команд не возвращает значения.');
    if (op === '&&' || op === '||') {
      if (a !== 'bool' || b !== 'bool') bad(`Слева и справа от ${op} должны стоять условия. Например: x > 0 ${op} x < 10`);
      e.optype = 'bool';
      return 'bool';
    }
    if (['&', '|', '^'].includes(op) && a === 'bool' && b === 'bool') {
      e.optype = 'bool';
      return 'bool';
    }
    if (op === '+' && (isText(a) || isText(b))) {
      e.optype = 'string';
      return 'string';
    }
    if ((op === '==' || op === '!=') && a === b && ['bool', 'string', 'null'].includes(a)) {
      e.optype = a;
      return 'bool';
    }
    if ((op === '==' || op === '!=') && ((isReference(a) && b === 'null') || (a === 'null' && isReference(b)))) {
      e.optype = a === 'null' ? b : a;
      return 'bool';
    }
    if ((op === '==' || op === '!=') && a === b && isGroup(a)) {
      this.program.warnings.push({ line: e.line, message: 'Знак == не сравнивает элементы массивов, он проверяет, один ли это массив. Сравни элементы в цикле.' });
      e.optype = a;
      return 'bool';
    }
    if (isGroup(a) || isGroup(b)) bad(isArray(a) || isArray(b) || isList(a) || isList(b) ? 'Здесь массив целиком. Для вычислений бери один элемент: a[0].' : 'Здесь набор целиком. Для вычислений бери один элемент.');
    if (!isNumeric(a) || !isNumeric(b)) {
      if (isText(a) || isText(b)) {
        if ((a === 'char' || b === 'char') && (op === '==' || op === '!=')) bad('Текст в "двойных" кавычках и символ в \'одинарных\' сравнивать нельзя.');
        bad(a === b ? 'Строки так не сравнивают и не считают.' : 'Одно из значений это текст. Преврати его в число через int.Parse(…) или Convert.ToInt32(…).');
      }
      if ((a === 'bool' || b === 'bool') && '<=>='.includes(op)) bad('Двойное сравнение вроде 0 < x < 10 в C# не работает. Пиши 0 < x && x < 10.');
      bad();
    }
    if (BITS.includes(op) && ![a, b].every((t) => ['int', 'long', 'char'].includes(t))) bad('Битовые операции работают с целыми числами.');
    const has = (t) => a === t || b === t;
    let type = 'int';
    if (has('decimal')) {
      if (has('double') || has('float')) bad('decimal и double не смешиваются. Добавь букву m к дробному числу или приведи тип явно.');
      type = 'decimal';
    } else if (has('double')) type = 'double';
    else if (has('float')) type = 'float';
    else if (has('long')) type = 'long';
    if (op === '<<' || op === '>>') type = a === 'long' ? 'long' : 'int';
    e.optype = type;
    return ['==', '!=', '<', '>', '<=', '>='].includes(op) ? 'bool' : type;
  }

  // Значение, известное ещё до запуска: числа, true/false, простая арифметика.
  constant(e, checkOverflow = false) {
    switch (e.type) {
      case 'Num': case 'Str': case 'Char': case 'Bool': return e.value;
      case 'Paren': return this.constant(e.inner, checkOverflow);
      case 'Name': return e.info?.constant;
      case 'Unary': {
        const v = this.constant(e.arg);
        if (v === undefined || v instanceof Dec) return undefined;
        return e.op === '-' ? -v : e.op === '!' ? !v : v;
      }
      case 'Binary': {
        const a = this.constant(e.left);
        const b = this.constant(e.right);
        if (typeof a !== 'number' || typeof b !== 'number' || e.optype !== 'int') return undefined;
        let r;
        if (e.op === '+') r = a + b;
        else if (e.op === '-') r = a - b;
        else if (e.op === '*') r = a * b;
        else if (e.op === '/' && b !== 0) r = Math.trunc(a / b);
        else if (e.op === '%' && b !== 0) r = a % b;
        else if (e.op === '<') return a < b;
        else if (e.op === '>') return a > b;
        else if (e.op === '<=') return a <= b;
        else if (e.op === '>=') return a >= b;
        else if (e.op === '==') return a === b;
        else if (e.op === '!=') return a !== b;
        else return undefined;
        if (r > INT_MAX || r < INT_MIN) {
          if (checkOverflow) this.fail('Результат не помещается в int.', e, { code: 'CS0220', hint: 'Добавь букву L к одному из чисел, например 1000000L, и сохрани результат в long.' });
          return undefined;
        }
        return r;
      }
      default: return undefined;
    }
  }

  member(e) {
    const { obj, name } = e;
    if (obj.type === 'Name' && obj.name === 'System' && !this.lookup('System')) {
      // System.Console → Console
      e.type = 'Name';
      e.name = name;
      return this.fail('После System.Console нужна команда, например .WriteLine(…).', e);
    }
    if (CLOCK.includes(name) && dotted(obj) === 'DateTime.Now' && !this.lookup('DateTime')) {
      e.static = { kind: 'clock', name };
      return 'int';
    }
    if (dotted(e)?.startsWith('DateTime.') && !this.lookup('DateTime')) this.fail('Из DateTime симулятор умеет только части текущего времени.', e, { hint: 'Например: DateTime.Now.Year или DateTime.Now.Hour.' });
    if (obj.type === 'TypeName') {
      if (name === 'MaxValue' || name === 'MinValue') {
        if (!['int', 'long', 'float', 'double', 'decimal'].includes(obj.name)) this.fail(`У типа ${obj.name} нет ${name}.`, e, { code: 'CS0117' });
        e.static = { kind: 'limit', type: obj.name, name };
        return obj.name;
      }
      if (obj.name === 'string' && name === 'Empty') {
        e.static = { kind: 'empty' };
        return 'string';
      }
      return this.fail(`У типа ${obj.name} нет «${name}».`, e, { code: 'CS0117', hint: suggest(name, ['MaxValue', 'MinValue', 'Parse']) });
    }
    if (obj.type === 'Name' && !this.lookup(obj.name)) {
      if (obj.name === 'Math' && name === 'PI') {
        e.static = { kind: 'pi' };
        return 'double';
      }
      if (obj.name === 'Console') {
        const known = closest(name, CONSOLE, 2);
        this.fail(known ? `После Console.${name} нужны круглые скобки.` : `У Console нет «${name}».`, e, { code: known ? 'CS0201' : 'CS0117' });
      }
      const { found } = this.findClass(obj);
      if (found) {
        if (this.program.methods.some((m) => m.cls === found.name && m.name === name)) this.fail(`${name} это метод. Чтобы вызвать его, нужны круглые скобки: ${found.name}.${name}(…).`, e, { code: 'CS0119' });
        this.fail(`В классе ${found.name} нет «${name}».`, e, { code: 'CS0117' });
      }
      this.unknownName(obj);
    }
    const t = this.expr(obj);
    if ((t === 'string' || isArray(t)) && name === 'Length') return 'int';
    if (isGroup(t) && !isArray(t) && name === 'Count') return 'int';
    if (isMap(t) && (name === 'Keys' || name === 'Values')) {
      e.part = name === 'Keys' ? 'key' : 'value';
      return name === 'Keys' ? `KeyCollection<${innerTypes(t)[0]}>` : `ValueCollection<${innerTypes(t)[1]}>`;
    }
    if (/^KeyValuePair</.test(t)) {
      if (name === 'Key' || name === 'Value') {
        e.part = name.toLowerCase();
        return innerTypes(t)[name === 'Key' ? 0 : 1];
      }
      this.fail(`У пары из словаря нет «${name}».`, e.nameTok ?? e, { code: 'CS1061', hint: 'У пары есть Key (ключ) и Value (значение).' });
    }
    if (isGroup(t) && /^(length|count|size)$/i.test(name)) {
      const right = isArray(t) ? 'Length' : 'Count';
      this.fail(`У ${groupName(t)} количество элементов показывает ${right}.`, e.nameTok ?? e, { code: 'CS1061', hint: `Пиши .${right} без скобок.` });
    }
    return this.fail(`У значения типа ${t} нет «${name}».`, e, { code: 'CS1061', hint: t === 'string' ? suggest(name, ['Length', ...Object.keys(STRING_METHODS)]) : '' });
  }

  // Вызов своего метода: ищем метод с таким именем и подходящими параметрами.
  // Без имени класса видны только методы своего класса, с именем: любые public.
  userCall(e, owner = null) {
    const { callee: { name }, args } = e;
    const node = owner ? e.callee.nameTok : e.callee;
    const cls = owner ? owner.name : this.fn.cls;
    const mine = this.program.methods.filter((m) => m.cls === cls);
    const named = mine.filter((m) => m.name === name);
    const all = cls === this.fn.cls ? named : named.filter((m) => m.access === 'public');
    if (!all.length && named.length) {
      this.fail(`Метод ${name} закрыт словом private: его может вызвать только сам класс ${cls}.`, node, { code: 'CS0122', hint: `Если метод нужен снаружи, напиши перед ним public.` });
    }
    if (!all.length) {
      const other = !owner && this.program.methods.find((m) => m.cls && m.cls !== cls && m.name === name);
      if (other) this.fail(`Метод ${name} описан в классе ${other.cls}, отсюда его одним именем не вызвать.`, node, { code: 'CS0103', hint: `Напиши имя класса и точку: ${other.cls}.${name}(…)` });
      const names = mine.map((m) => m.name);
      if (owner) this.fail(`В классе ${cls} нет метода ${name}.`, node, { code: 'CS0117', hint: suggest(name, names) });
      const same = names.find((n) => n.toLowerCase() === name.toLowerCase()) ?? closest(name, names, 2);
      this.fail(`Метод ${name}(…) не найден.`, node, { code: 'CS0103', hint: same ? `Возможно, ты имел в виду ${same}. C# различает большие и маленькие буквы.` : 'Проверь написание. Свой метод нужно сначала описать рядом с Main.' });
    }
    const types = args.map((a) => this.expr(a));
    const fits = (m, test) => types.length <= m.params.length && m.params.every((p, i) => (i < types.length ? test(types[i], p.type) : p.init));
    const m = all.find((x) => fits(x, (a, b) => a === b)) ?? all.find((x) => fits(x, canImplicit));
    if (!m) {
      const best = all.find((x) => x.params.length === args.length) ?? all[0];
      const sign = `${name}(${best.params.map((p) => `${p.type} ${p.name}`).join(', ')})`;
      if (args.length > best.params.length || (args.length < best.params.length && !best.params[args.length].init)) {
        this.fail(`Методу ${name} нужно значений: ${best.params.length}, а передано ${args.length}.`, e, { code: args.length < best.params.length ? 'CS7036' : 'CS1501', hint: `Метод описан так: ${sign}` });
      }
      const i = types.findIndex((t, n) => !canImplicit(t, best.params[n].type));
      this.fail(`Метод ${name} ждёт для ${best.params[i].name} тип ${best.params[i].type}, а передан ${types[i]}.`, args[i], { code: 'CS1503', hint: `Метод описан так: ${sign}` });
    }
    e.fn = 'user';
    e.method = m;
    return m.type;
  }

  // int.TryParse(text, out int number): true, если текст похож на число.
  tryParse(e, obj) {
    const [text, out] = e.args;
    const sample = `${obj.name}.TryParse(text, out ${obj.name} number)`;
    if (obj.name === 'string') this.fail('У string нет TryParse: текст уже текст.', e, { code: 'CS0117' });
    if (e.args.length !== 2 || out.type !== 'Out') this.fail(`TryParse пишут так: ${sample}`, e, { code: 'CS1620' });
    if (this.expr(text) !== 'string') this.fail(`TryParse проверяет текст, а здесь ${text.t}.`, text, { code: 'CS1503' });
    this.outVariable(out, obj.name, sample);
    e.fn = 'TryParse';
    e.to = obj.name;
    return 'bool';
  }

  // scores.TryGetValue("Анар", out int grade), stack.TryPop(out int top)
  tryTake(e, t) {
    const { name } = e.callee;
    const sample = name === 'TryGetValue' ? 'TryGetValue(key, out int value)' : `${name}(out int value)`;
    const out = e.args.at(-1);
    if (e.args.length !== (name === 'TryGetValue' ? 2 : 1) || out.type !== 'Out') this.fail(`${name} пишут так: ${sample}`, e, { code: 'CS1620' });
    if (name === 'TryGetValue') this.requireImplicit(e.args[0], this.expr(e.args[0]), innerTypes(t)[0]);
    e.to = innerTypes(t).at(-1);
    this.outVariable(out, e.to, sample);
    e.fn = `g.${name}`;
    return 'bool';
  }

  outVariable(out, type, sample) {
    if (out.vtype) {
      if (out.vtype !== 'var' && out.vtype !== type) this.fail(`Здесь нужен тип ${type}: ${sample}`, out, { code: 'CS1503' });
      out.info = this.introduce(out.target, type);
    } else if (out.name !== '_') {
      const info = this.lookup(out.name);
      if (!info) this.unknownName(out.target);
      out.target.info = info;
      this.writable(out.target, out);
      if (info.type !== type) this.fail(`Переменная ${info.name} должна быть типа ${type}.`, out, { code: 'CS1503' });
      out.info = info;
      this.assigned?.add(info.slot);
    }
    out.t = type;
  }

  call(e) {
    const { callee, args } = e;
    if (callee.type === 'Name') {
      if (CONSOLE.some((c) => c.toLowerCase() === callee.name.toLowerCase())) {
        const right = CONSOLE.find((c) => c.toLowerCase() === callee.name.toLowerCase());
        this.fail(`Перед ${callee.name} не хватает Console и точки.`, callee, { code: 'CS0103', hint: `Нужно: Console.${right}(…)` });
      }
      return this.userCall(e);
    }
    if (callee.type !== 'Member') this.fail('Здесь скобки не нужны.', e, { code: 'CS0149' });
    let { obj } = callee;
    const { name } = callee;
    if (obj.type === 'Member' && obj.obj.type === 'Name' && obj.obj.name === 'System') obj = { ...obj, type: 'Name', name: obj.name };
    if (obj.type === 'TypeName' && name === 'TryParse') return this.tryParse(e, obj);
    const isVariable = obj.type === 'Name' && this.lookup(obj.name);
    const { found } = isVariable ? {} : this.findClass(obj);
    if (found) return this.userCall(e, found);
    if (OUT_METHODS[name] && args.some((a) => a.type === 'Out')) {
      const t = this.expr(obj);
      e.objType = t;
      if (name === 'TryGetValue' ? isMap(t) : (isStack(t) && name !== 'TryDequeue') || (isQueue(t) && name !== 'TryPop')) return this.tryTake(e, t);
      this.fail(`У ${isGroup(t) ? groupName(t) : `типа ${t}`} нет команды «${name}».`, callee.nameTok, { code: 'CS1061' });
    }
    const argTypes = args.map((a) => this.expr(a));
    args.forEach((a, i) => {
      if (argTypes[i] === 'void') this.fail('Эта команда ничего не возвращает, её нельзя использовать как значение.', a, { code: 'CS1503' });
    });
    const exact = (list, owner) => {
      if (list.includes(name)) return;
      const same = list.find((n) => n.toLowerCase() === name.toLowerCase());
      this.fail(`У ${owner} нет команды «${name}».`, callee.nameTok, { code: 'CS0117', hint: same ? `Правильно: ${owner}.${same}. Большие и маленькие буквы важны.` : suggest(name, list) });
    };
    const count = (min, max = min) => {
      if (args.length < min || args.length > max) {
        const need = max === 0 ? 'скобки должны быть пустыми' : min === max ? `нужно значений в скобках: ${min}` : `в скобках должно быть от ${min} до ${max} значений`;
        this.fail(`${name}: ${need}.`, e, { code: 'CS1501' });
      }
    };

    if (obj.type === 'Name' && !this.lookup(obj.name)) {
      switch (obj.name) {
        case 'Console':
          exact(CONSOLE, 'Console');
          e.fn = `Console.${name}`;
          if (name === 'ReadLine') {
            if (args.length) this.fail('В скобках ReadLine ничего не пишут. Вопрос выведи отдельно через Console.WriteLine(…).', e, { code: 'CS1501' });
            return 'string';
          }
          if (name === 'Write') count(1, 9);
          if (args.length > 1 && argTypes[0] !== 'string') {
            this.fail('Через запятую значения не склеиваются.', e, { code: 'CS1503', hint: 'Соединяй знаком +: Console.WriteLine(a + " " + b);' });
          }
          if (args.length > 1 && args[0].type === 'Str' && !/\{\d/.test(args[0].value)) {
            this.program.warnings.push({ line: e.line, message: 'Значение после запятой не появится на экране: в тексте нет места {0}. Соединяй знаком + или пиши $"… {имя}".' });
          }
          if (args.length === 1 && isGroup(argTypes[0])) {
            this.program.warnings.push({ line: e.line, message: `Так на экран попадёт название типа, а не элементы. Выведи их в цикле или через string.Join(" ", ${args[0].name ?? 'a'}).` });
          }
          return 'void';
        case 'Array': {
          exact(Object.keys(ARRAY_STATIC), 'Array');
          count(name === 'IndexOf' ? 2 : 1);
          if (!isArray(argTypes[0]) || argTypes[0].endsWith('[,]')) this.fail(`Array.${name} работает с массивом, а здесь ${argTypes[0]}.`, args[0], { code: 'CS1503', hint: isList(argTypes[0]) ? `У списка есть своя команда: ${args[0].name ?? 'list'}.${name}(…)` : '' });
          if (name === 'IndexOf') this.requireImplicit(args[1], argTypes[1], elementOf(argTypes[0]));
          e.fn = `Array.${name}`;
          return ARRAY_STATIC[name];
        }
        case 'Convert':
          exact(Object.keys(CONVERT), 'Convert');
          count(1);
          e.fn = 'Convert';
          e.to = CONVERT[name];
          if (e.to === 'char' && !['string', 'char', 'int'].includes(argTypes[0])) this.fail(`Convert.ToChar не умеет превращать ${argTypes[0]}.`, e);
          if (e.to === 'bool' && argTypes[0] === 'char') this.fail('Convert.ToBoolean не умеет превращать char.', e);
          return e.to;
        case 'Math': {
          exact(MATH, 'Math');
          e.fn = `Math.${name}`;
          count(name === 'Max' || name === 'Min' || name === 'Pow' ? 2 : 1, ['Max', 'Min', 'Pow', 'Round'].includes(name) ? 2 : 1);
          argTypes.forEach((t, i) => {
            if (!isNumeric(t)) this.fail(`Math.${name} работает с числами, а здесь ${t}.`, args[i], { code: 'CS1503' });
          });
          if (name === 'Pow' || name === 'Sqrt') {
            argTypes.forEach((t, i) => this.requireImplicit(args[i], t, 'double'));
            e.argType = 'double';
            return 'double';
          }
          if (name === 'Max' || name === 'Min') {
            const type = this.operation('+', argTypes[0], argTypes[1], e);
            e.argType = type;
            return type;
          }
          e.argType = argTypes[0] === 'char' ? 'int' : argTypes[0];
          if (name !== 'Abs' && ['int', 'long', 'float'].includes(e.argType)) e.argType = 'double';
          return e.argType;
        }
        default:
          if (/^(int32|int64|string|double|boolean)$/i.test(obj.name)) this.fail(`Пиши имя типа как в курсе: ${{ int32: 'int', int64: 'long', boolean: 'bool' }[obj.name.toLowerCase()] ?? obj.name.toLowerCase()}.`, obj);
          this.unknownName(obj);
      }
    }

    if (obj.type === 'TypeName') {
      if (obj.name === 'string' && ['IsNullOrEmpty', 'IsNullOrWhiteSpace'].includes(name)) {
        count(1);
        e.fn = `string.${name}`;
        return 'bool';
      }
      if (obj.name === 'string' && name === 'Join') {
        count(2);
        if (!isGroup(argTypes[1])) this.fail(`string.Join соединяет элементы массива или списка, а здесь ${argTypes[1]}.`, args[1], { code: 'CS1503' });
        e.fn = 'string.Join';
        return 'string';
      }
      if (name !== 'Parse' || obj.name === 'string') this.fail(`У типа ${obj.name} нет команды «${name}».`, callee.nameTok, { code: 'CS0117', hint: suggest(name, ['Parse']) });
      count(1);
      if (argTypes[0] !== 'string') this.fail(`${obj.name}.Parse превращает текст в число, а здесь уже ${argTypes[0]}.`, args[0], { code: 'CS1503' });
      e.fn = 'Parse';
      e.to = obj.name;
      return obj.name;
    }

    const t = this.expr(obj);
    e.objType = t;
    if (t === 'Random') {
      if (!RANDOM_METHODS[name]) this.fail(`У Random нет команды «${name}».`, callee.nameTok, { code: 'CS1061', hint: suggest(name, Object.keys(RANDOM_METHODS)) });
      count(0, name === 'Next' ? 2 : 0);
      argTypes.forEach((x, i) => this.requireImplicit(args[i], x, 'int'));
      e.fn = `r.${name}`;
      return RANDOM_METHODS[name];
    }
    if (isGroup(t)) {
      const item = elementOf(t);
      const special = isList(t) ? LIST_METHODS : isArray(t) ? ARRAY_METHODS : isStack(t) ? STACK_METHODS : isQueue(t) ? QUEUE_METHODS : isMap(t) ? MAP_METHODS : {};
      const own = isMap(t) ? special : { ...GROUP_METHODS, ...special };
      const about = own[name];
      if (about) {
        const [result, n, want] = about;
        count(n, name === 'GetValueOrDefault' ? 2 : n);
        if (isMap(t)) {
          const [K, V] = innerTypes(t);
          const wants = name === 'GetValueOrDefault' ? 'KV' : want ?? '';
          argTypes.forEach((x, i) => this.requireImplicit(args[i], x, wants[i] === 'K' ? K : V));
          e.fn = `g.${name}`;
          return result === 'V' ? V : result;
        }
        if (want) argTypes.forEach((x, i) => this.requireImplicit(args[i], x, want === 'T' ? item : want));
        if (name === 'GetLength') this.requireImplicit(args[0], argTypes[0], 'int');
        if (name === 'Insert') {
          this.requireImplicit(args[0], argTypes[0], 'int');
          this.requireImplicit(args[1], argTypes[1], item);
        }
        if (['Sum', 'Average'].includes(name) && (!isNumeric(item) || item === 'char')) this.fail(`${name} считает числа, а здесь элементы типа ${item}.`, e, { code: 'CS1929' });
        e.fn = `g.${name}`;
        if (name === 'Average' && ['decimal', 'float'].includes(item)) return item;
        return result.replace('T', item);
      }
      if (name === 'Length') this.fail('После Length скобки не нужны.', callee.nameTok, { code: 'CS1955' });
      if (!['ToString', 'GetType'].includes(name)) {
        const other = { Push: 'Push есть у стека, Stack<…>.', Pop: 'Pop есть у стека, Stack<…>.', Enqueue: 'Enqueue есть у очереди, Queue<…>.', Dequeue: 'Dequeue есть у очереди, Queue<…>.', Add: isStack(t) ? 'В стек кладут командой Push(…).' : isQueue(t) ? 'В очередь ставят командой Enqueue(…).' : '' }[name];
        this.fail(`У ${groupName(t)} нет команды «${name}».`, callee.nameTok, { code: 'CS1061', hint: !isArray(t) && other ? other : isArray(t) && LIST_METHODS[name] ? (ARRAY_STATIC[name] ? `Для массива пиши Array.${name}(…).` : 'У массива размер постоянный. Если нужно добавлять элементы, возьми List<…>.') : suggest(name, Object.keys(own)) });
      }
    }
    if (name === 'ToString') {
      count(0, 1);
      e.fn = 'ToString';
      return 'string';
    }
    if (name === 'GetType') {
      count(0);
      e.fn = 'GetType';
      return 'string';
    }
    if (t === 'string') {
      if (name === 'Length') this.fail('После Length скобки не нужны.', callee.nameTok, { code: 'CS1955' });
      if (STRING_METHODS[name]) {
        const n = { Replace: 2, ToUpper: 0, ToLower: 0, Trim: 0, ToCharArray: 0, Split: 0 }[name] ?? 1;
        count(n, { Substring: 2, Split: 1 }[name] ?? n);
        e.fn = `s.${name}`;
        return STRING_METHODS[name];
      }
    }
    return this.fail(`У значения типа ${t} нет команды «${name}».`, callee.nameTok, {
      code: 'CS1061',
      hint: suggest(name, ['ToString', ...(t === 'string' ? Object.keys(STRING_METHODS) : [])]),
    });
  }
}

const suggest = (name, list) => {
  const best = closest(name, list, 3);
  return best ? `Возможно, нужно ${best}.` : '';
};
export const unwrap = (e) => (e.type === 'Paren' ? unwrap(e.inner) : e);
// Имя через точки: Mekteb.Aletler.Statistika. Для других выражений null.
const dotted = (e) => {
  if (e.type === 'Name') return e.name;
  const left = e.type === 'Member' && dotted(e.obj);
  return left ? `${left}.${e.name}` : null;
};

// Пересечение двух наборов «точно присвоенных» переменных.
function join(a, b) {
  if (a === null) return b;
  if (b === null) return a;
  return new Set([...a].filter((x) => b.has(x)));
}
