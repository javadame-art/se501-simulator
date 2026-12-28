import { CsError, closest } from './errors.js';
import { tokenize } from './lexer.js';

export const TYPES = ['int', 'long', 'float', 'double', 'decimal', 'bool', 'char', 'string'];
const OTHER_TYPES = ['byte', 'sbyte', 'short', 'ushort', 'uint', 'ulong', 'object'];
const MODIFIERS = ['public', 'private', 'internal', 'protected', 'static'];
const GENERIC = ['List', 'Stack', 'Queue', 'Dictionary', 'KeyValuePair'];
const PLACES = ['Name', 'Index']; // то, куда можно записать значение

const BINARY = [
  ['||'],
  ['&&'],
  ['|'],
  ['^'],
  ['&'],
  ['==', '!='],
  ['<', '>', '<=', '>='],
  ['<<', '>>'],
  ['+', '-'],
  ['*', '/', '%'],
];
const ASSIGN_OPS = ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='];

/**
 * Разбирает программу и возвращает дерево: { body: [операторы], methods, classes, wrapped, warnings }.
 * Файлов может быть несколько: [{ name, text }]. Их строки нумеруются подряд, а joinFiles склеивает тексты так же.
 */
export function parse(input) {
  const files = filesOf(input);
  const program = { type: 'Program', methods: [], classes: [], warnings: [] };
  const mains = [];
  let base = { pos: 0, line: 0, id: 1 };
  let lost = null; // где показать ошибку «нет метода Main»
  for (const file of files) {
    const p = new Parser(file.text, base);
    const main = p.program();
    program.methods.push(...p.methods);
    program.classes.push(...p.classes);
    program.warnings.push(...p.warnings);
    if (main) mains.push(main);
    if (!main || files.length === 1) lost ??= p.lastClass ?? p.cur;
    base = { pos: base.pos + file.text.length + 1, line: base.line + file.text.split('\n').length, id: p.nextId };
  }
  if (!mains.length) {
    throw new CsError(files.length > 1 ? 'Ни в одном файле нет команд, с которых начинается программа.' : 'В классе нет метода Main. Программа не знает, с чего начать.', {
      line: lost.line, col: lost.col, code: 'CS5001', hint: files.length > 1 ? 'Команды пишут в файле Program.cs.' : 'Добавь: static void Main(string[] args) { … }',
    });
  }
  if (mains.length > 1) throw new CsError('Программа начинается сразу в двух местах, а начало должно быть одно.', { line: mains[1].line, col: 1, code: mains.some((m) => m.wrapped) ? 'CS0017' : 'CS8802', hint: 'Оставь команды только в Program.cs, а в других файлах пиши классы.' });
  return { ...program, ...mains[0] };
}
export const filesOf = (input) => (typeof input === 'string' ? [{ name: 'Program.cs', text: input }] : input);
export const joinFiles = (input) => filesOf(input).map((f) => f.text).join('\n');

/** Разбирает одно выражение (нужно редактору блок-схем). */
export function parseExpression(src) {
  const p = new Parser(src);
  const expr = p.expression();
  if (p.cur.t !== 'eof') p.fail(`Лишнее в конце выражения: «${p.cur.v}».`);
  return expr;
}

class Parser {
  constructor(src, { pos = 0, line = 0, id = 1 } = {}) {
    this.src = src;
    try {
      this.toks = tokenize(src);
    } catch (e) {
      if (e instanceof CsError) e.line += line;
      throw e;
    }
    if (pos) shift(this.toks, pos, line);
    this.i = 0;
    this.nextId = id;
    this.warnings = [];
    this.methods = [];
    this.classes = [];
    this.unit = { ns: '', usings: [] }; // пространство имён файла и его строки using
    this.cls = null;
    this.lastClass = null;
  }

  get cur() {
    return this.toks[this.i];
  }
  get prev() {
    return this.toks[Math.max(0, this.i - 1)];
  }
  peek(n = 1) {
    return this.toks[Math.min(this.i + n, this.toks.length - 1)];
  }
  is(v, tok = this.cur) {
    return (tok.t === 'op' || tok.t === 'kw') && tok.v === v;
  }
  isIdent(v, tok = this.cur) {
    return tok.t === 'id' && (v === undefined || tok.v === v);
  }
  eat(v) {
    if (this.is(v)) return this.toks[this.i++];
    return null;
  }
  fail(message, extra = {}, tok = this.cur) {
    throw new CsError(message, { line: tok.line, col: tok.col, ...extra });
  }
  // Ошибка «чего-то не хватает» показывается там, где закончилась предыдущая лексема.
  failAfter(message, extra = {}) {
    const t = this.prev;
    throw new CsError(message, { line: t.line, col: t.col + (t.end - t.pos), ...extra });
  }
  node(type, start, extra) {
    return { type, id: this.nextId++, line: start.line, col: start.col, pos: start.pos, end: this.prev.end, ...extra };
  }

  expectSemicolon(what = 'команды') {
    if (this.eat(';')) return;
    this.failAfter(`Пропущена точка с запятой (;) в конце ${what}.`, {
      code: 'CS1002',
      hint: 'В C# каждая команда заканчивается знаком ;',
    });
  }
  expectParen(v, where) {
    if (this.eat(v)) return;
    const name = v === '(' ? 'открывающая скобка (' : 'закрывающая скобка )';
    this.failAfter(`Не хватает: ${name} ${where}.`, { code: v === '(' ? 'CS1003' : 'CS1026' });
  }

  // ---------- Программа целиком ----------

  program() {
    while (this.is('using')) {
      const start = this.cur;
      this.i++;
      if (!this.isIdent()) this.fail('После using нужно имя пространства имён, например: using System;', { code: 'CS1001' });
      this.unit.usings.push(this.dottedName());
      this.expectSemicolon('строки using');
      this.usingLine ??= start.line;
    }

    if (this.is('namespace')) return this.declarations();
    const save = this.i;
    this.modifiers();
    if (this.isIdent() && /^class$/i.test(this.cur.v)) {
      this.fail(`Слово class пишется маленькими буквами, а у тебя «${this.cur.v}».`, { code: 'CS0246' });
    }
    const isClass = this.is('class');
    this.i = save;
    return isClass ? this.declarations() : this.topLevel();
  }

  // Дальше начинается описание класса: public static class Имя
  atClass() {
    let n = 0;
    while (MODIFIERS.some((m) => this.is(m, this.peek(n)))) n++;
    return this.is('class', this.peek(n)) || (n === 0 && this.is('namespace'));
  }

  // Классы до конца файла, по желанию внутри namespace. Возвращает Main, если он нашёлся.
  declarations() {
    let main = null;
    let open = false;
    if (this.is('namespace')) {
      this.i++;
      if (!this.isIdent()) this.fail('После namespace нужно имя, например: namespace HelloApp', { code: 'CS1001' });
      this.unit.ns = this.dottedName();
      if (!this.eat(';')) {
        this.openBrace('после namespace');
        open = true;
      }
    }
    do {
      this.modifiers();
      if (!this.is('class')) {
        if (this.isIdent() && /^class$/i.test(this.cur.v)) {
          this.fail(`Слово class пишется маленькими буквами, а у тебя «${this.cur.v}».`, { code: 'CS0246' });
        }
        this.fail('Внутри namespace должен быть класс: class Program { … }', { code: 'CS0116' });
      }
      const found = this.classDecl();
      if (found && main) this.fail('Метод Main уже есть в другом классе. Начало у программы одно.', { code: 'CS0017' }, { line: found.line, col: 1 });
      main ??= found;
    } while (this.atClass() && !this.is('namespace'));
    if (open) this.closeBrace('namespace');
    if (this.cur.t !== 'eof') {
      if (this.is('}')) this.fail('Лишняя закрывающая скобка }.', { code: 'CS1022' });
      if (this.unit.ns) this.fail('После закрывающей скобки класса не должно быть кода.', { code: 'CS1022' });
      this.commandAfterClass();
    }
    return main;
  }

  classDecl() {
    this.i++;
    if (!this.isIdent()) this.fail('После class нужно имя класса, например: class Program', { code: 'CS1001' });
    const name = this.toks[this.i++];
    this.classes.push({ name: name.v, line: name.line, col: name.col, unit: this.unit });
    this.cls = name.v;
    this.openBrace('после имени класса');
    const main = this.classBody();
    if (!main) this.lastClass ??= this.cur;
    this.closeBrace('класса');
    this.cls = null;
    return main && { wrapped: true, body: main.body, line: main.line, endLine: main.endLine, returns: main.returns, cls: name.v, unit: this.unit };
  }

  dottedName() {
    let name = this.toks[this.i++].v;
    while (this.eat('.')) {
      if (!this.isIdent()) this.fail('После точки нужно имя.', { code: 'CS1001' });
      name += `.${this.toks[this.i++].v}`;
    }
    return name;
  }
  openBrace(where) {
    if (this.eat('{')) return;
    this.failAfter(`Не хватает открывающей фигурной скобки { ${where}.`, { code: 'CS1514' });
  }
  closeBrace(what) {
    if (this.eat('}')) return;
    this.failAfter(`Не хватает закрывающей фигурной скобки } у ${what}.`, {
      code: 'CS1513',
      hint: 'Сколько скобок { открыто, столько } должно быть закрыто.',
    });
  }
  modifiers() {
    const list = [];
    while (MODIFIERS.some((m) => this.is(m))) list.push(this.toks[this.i++].v);
    return list;
  }

  classBody() {
    let main = null;
    while (!this.is('}') && this.cur.t !== 'eof') {
      const start = this.cur;
      const mods = this.modifiers();
      const isType = this.is('void') || [...TYPES, ...OTHER_TYPES].some((t) => this.is(t)) || this.isIdent();
      if (!isType) {
        this.fail('Команды нельзя писать прямо в классе. Их место внутри метода Main, между его скобками { и }.', { code: 'CS1519' });
      }
      const typeTok = this.cur;
      const type = this.isTypeStart() || this.is('void') ? this.typeName(true) : this.toks[this.i++].v;
      if (typeTok.t === 'id' && !this.isIdent()) {
        if (typeTok.v === 'Main') this.fail('Перед Main нужно слово void: static void Main(string[] args)', { code: 'CS1520' }, typeTok);
        this.fail('Команды нельзя писать прямо в классе. Их место внутри метода Main, между его скобками { и }.', { code: 'CS1519' }, typeTok);
      }
      if (!this.isIdent()) this.fail('Здесь ожидалось имя метода, например Main.', { code: 'CS1001' });
      const name = this.toks[this.i++];
      if (!this.is('(')) {
        this.fail('В этом курсе переменные объявляем внутри метода, а не прямо в классе.', { hint: 'Перенеси строку внутрь скобок метода Main.' }, start);
      }
      if (name.v !== 'Main') {
        if (name.v.toLowerCase() === 'main') {
          this.fail(`Метод должен называться Main с большой буквы, а у тебя «${name.v}».`, { code: 'CS5001' }, name);
        }
        if (!mods.includes('static')) {
          this.fail(`Перед методом ${name.v} не хватает слова static, поэтому Main не сможет его вызвать.`, { code: 'CS0120', hint: `static ${type} ${name.v}(…)` }, start);
        }
        this.method(type, name, mods.some((m) => m === 'public' || m === 'internal') ? 'public' : 'private');
        continue;
      }
      if (!mods.includes('static')) {
        this.fail('Перед Main не хватает слова static: static void Main(string[] args)', { code: 'CS5001' }, start);
      }
      this.i++;
      while (!this.is(')')) {
        if (this.cur.t === 'eof' || this.is('{')) this.failAfter('Не хватает закрывающей скобки ) после параметров Main.', { code: 'CS1026' });
        this.i++;
      }
      this.i++;
      if (this.is(';')) this.fail('После Main(...) точка с запятой не нужна: дальше сразу идёт тело метода в скобках { }.', { code: 'CS0501' });
      const block = this.block('метода Main');
      main = { body: block.body, line: name.line, endLine: block.endLine, returns: type === 'int' ? 'int' : 'void' };
    }
    return main;
  }

  topLevel() {
    const body = [];
    const { line } = this.cur;
    while (this.cur.t !== 'eof') {
      if (this.is('}')) this.fail('Лишняя закрывающая скобка }.', { code: 'CS1022' });
      if (this.atClass()) {
        // Сначала команды программы, потом классы: так требует C#.
        const end = this.prev.line;
        this.classesAfter();
        return body.length ? { ...this.topProgram(body, line), endLine: end } : null;
      }
      if (this.is('public') || (this.is('static') && this.isMain())) {
        this.fail('Метод Main должен лежать внутри класса: class Program { static void Main(string[] args) { … } }', { code: 'CS8801' });
      }
      body.push(this.statement());
    }
    return body.length ? this.topProgram(body, line) : null;
  }
  topProgram(body, line) {
    return { wrapped: false, body, line, endLine: this.prev.line, returns: 'void', cls: null, unit: this.unit };
  }
  classesAfter() {
    while (this.atClass()) {
      if (this.is('namespace')) this.fail('Строку namespace пишут в начале файла, до команд.', { code: 'CS8956' });
      this.modifiers();
      this.classDecl();
    }
    if (this.is('}')) this.fail('Лишняя закрывающая скобка }.', { code: 'CS1022' });
    if (this.cur.t !== 'eof') this.commandAfterClass();
  }
  commandAfterClass() {
    this.fail('Команды программы пишут до классов, а здесь команда стоит после класса.', { code: 'CS8803', hint: 'Перенеси её выше класса.' });
  }
  isMain() {
    for (let n = 1; n < 5; n++) if (this.isIdent('Main', this.peek(n))) return true;
    return false;
  }

  // ---------- Типы и методы ----------

  isTypeStart() {
    const t = this.cur;
    if (t.t === 'kw') return (TYPES.includes(t.v) || t.v === 'var') && !this.is('.', this.peek());
    if (this.isIdent('Random')) return this.peek().t === 'id';
    return t.t === 'id' && GENERIC.includes(t.v) && this.is('<', this.peek());
  }

  // Закрывающая скобка типа. В Stack<List<int>> лексер видит один знак >>, делим его пополам.
  closeAngle(name) {
    if (this.is('>>')) {
      this.toks[this.i] = { ...this.cur, v: '>', pos: this.cur.pos + 1 };
      return;
    }
    if (!this.eat('>')) this.failAfter(`Не хватает знака > после типа элементов: ${name}.`, { code: 'CS1003' });
  }

  // int, int[], int[,], List<int>, Random. Возвращает имя типа строкой.
  typeName(allowVoid = false) {
    const t = this.cur;
    if (allowVoid && this.eat('void')) return 'void';
    if (this.isIdent('Random')) {
      this.i++;
      return 'Random';
    }
    if (t.t === 'id' && GENERIC.includes(t.v)) {
      this.i++;
      const two = t.v === 'Dictionary' || t.v === 'KeyValuePair';
      const sample = two ? `${t.v}<string, int>` : `${t.v}<int>`;
      if (!this.eat('<')) this.failAfter(two ? `После ${t.v} нужны два типа, ключа и значения: ${sample}.` : `После ${t.v} нужно указать тип элементов: ${sample}.`, { code: 'CS0305' });
      let inner = this.typeName();
      if (two) {
        if (!this.eat(',')) this.failAfter(`У словаря два типа: ключ и значение. Например: ${sample}.`, { code: 'CS0305' });
        inner += `,${this.typeName()}`;
      }
      this.closeAngle(sample);
      return `${t.v}<${inner}>`;
    }
    if (OTHER_TYPES.includes(t.v)) this.fail(`Тип ${t.v} существует в C#, но в этом курсе мы его не используем.`, { hint: 'Возьми int, long, double или decimal.' });
    if (t.t !== 'kw' || !(TYPES.includes(t.v) || t.v === 'var')) this.fail(`Здесь ожидался тип, например int, а стоит «${t.v}».`, { code: 'CS1031' });
    this.i++;
    if (!this.is('[')) return t.v;
    this.i++;
    let rank = 1;
    if (this.eat(',')) rank = 2;
    if (!this.eat(']')) this.fail('Слева квадратные скобки оставляют пустыми, а размер пишут справа.', { code: 'CS0270', hint: `Например: ${t.v}[] a = new ${t.v}[5];` });
    if (this.is('[')) this.fail('Массив из массивов симулятор не выполняет. Для таблицы возьми двумерный массив: int[,].');
    return rank === 2 ? `${t.v}[,]` : `${t.v}[]`;
  }

  // Имя уже прочитано, текущая лексема: открывающая скобка параметров.
  method(type, nameTok, access = 'private') {
    this.i++;
    const params = [];
    while (!this.is(')')) {
      if (this.is('ref') || this.is('out') || this.is('params')) this.fail(`Слово ${this.cur.v} в параметрах своих методов симулятор не поддерживает. Верни результат через return.`);
      if (this.isIdent() && !this.isTypeStart()) {
        this.fail(`У параметра «${this.cur.v}» не указан тип.`, { code: 'CS1001', hint: `Например: static ${type} ${nameTok.v}(int ${this.cur.v})` });
      }
      const ptype = this.typeName();
      if (!this.isIdent()) this.fail('После типа нужно имя параметра.', { code: 'CS1001', hint: `Например: ${ptype} a` });
      const p = this.toks[this.i++];
      const init = this.eat('=') ? this.expression() : null;
      params.push({ name: p.v, type: ptype, init, line: p.line, col: p.col, pos: p.pos, end: p.end });
      if (this.eat(',')) {
        if (this.is(')')) this.fail('После запятой не хватает ещё одного параметра.', { code: 'CS1031' });
      } else if (!this.is(')')) this.failAfter(`Не хватает закрывающей скобки ) после параметров метода ${nameTok.v}.`, { code: 'CS1026' });
    }
    this.i++;
    if (this.is(';')) this.fail(`После ${nameTok.v}(…) точка с запятой не нужна: дальше сразу идёт тело метода в скобках { }.`, { code: 'CS0501' });
    let block;
    const start = this.cur;
    if (this.eat('=>')) {
      const expr = this.expression();
      this.expectSemicolon('метода');
      const s = this.node(type === 'void' ? 'ExprStmt' : 'Return', start, type === 'void' ? { expr } : { value: expr });
      [s.pos, s.line, s.col] = [expr.pos, expr.line, expr.col];
      block = this.node('Block', start, { body: [s], endLine: this.prev.line });
    } else block = this.block(`метода ${nameTok.v}`);
    this.methods.push({ id: this.nextId++, name: nameTok.v, type, cls: this.cls, access, unit: this.unit, params, body: block, line: nameTok.line, col: nameTok.col, pos: nameTok.pos, end: nameTok.end, endLine: block.endLine });
  }

  // ---------- Операторы ----------

  block(what) {
    const start = this.cur;
    this.openBrace(`у ${what}`);
    const body = [];
    while (!this.is('}')) {
      if (this.cur.t === 'eof') {
        this.fail(`Не хватает закрывающей фигурной скобки }. Не закрыт блок, который открыт в строке ${start.line}.`, {
          code: 'CS1513',
          hint: 'Сколько скобок { открыто, столько } должно быть закрыто.',
        });
      }
      body.push(this.statement());
    }
    const endLine = this.cur.line;
    this.i++;
    return this.node('Block', start, { body, endLine });
  }

  statement() {
    const t = this.cur;
    if (this.is('{')) return this.block('блока');
    if (this.is(';')) {
      this.i++;
      return this.node('Empty', t, {});
    }
    if (t.t === 'kw') {
      switch (t.v) {
        case 'if': return this.ifStatement();
        case 'while': return this.whileStatement();
        case 'do': return this.doStatement();
        case 'for': return this.forStatement();
        case 'switch': return this.switchStatement();
        case 'break':
        case 'continue':
          this.i++;
          this.expectSemicolon(`команды ${t.v}`);
          return this.node(t.v === 'break' ? 'Break' : 'Continue', t, {});
        case 'return': {
          this.i++;
          const value = this.is(';') ? null : this.expression();
          this.expectSemicolon('команды return');
          return this.node('Return', t, { value });
        }
        case 'static':
        case 'void': {
          const start = this.i;
          this.modifiers();
          if (this.is('void') || this.isTypeStart()) {
            const type = this.typeName(true);
            if (this.isIdent() && this.is('(', this.peek())) {
              this.method(type, this.toks[this.i++]);
              return this.node('Empty', t, { silent: true });
            }
          }
          this.i = start;
          break;
        }
        case 'else':
          this.fail('Слово else стоит без своего if.', {
            code: 'CS8641',
            hint: 'Частая причина: точка с запятой после if (…) или две команды без фигурных скобок.',
          });
          break;
        case 'case':
        case 'default':
          this.fail(`Слово ${t.v} можно писать только внутри switch.`, { code: 'CS1003' });
          break;
        case 'foreach': return this.foreachStatement();
        case 'using': this.fail('Строки using пишут в самом начале файла, до остального кода.', { code: 'CS1529' }); break;
        case 'try': this.fail('Конструкцию try/catch симулятор пока не поддерживает.'); break;
        case 'const': {
          this.i++;
          return this.declaration(t, true);
        }
        default:
      }
      if (OTHER_TYPES.includes(t.v)) {
        this.fail(`Тип ${t.v} существует в C#, но в этом курсе мы его не используем.`, { hint: 'Возьми int, long, double или decimal.' });
      }
    }
    if (this.isTypeStart()) return this.declaration(t, false);

    // Частые опечатки в именах типов и ключевых слов: Int, String, If, For…
    if (t.t === 'id' && this.peek().t === 'id') {
      const fix = closest(t.v, [...TYPES, 'var', 'Random', 'List', 'Stack', 'Queue'], 1);
      this.fail(`Неизвестный тип «${t.v}».`, {
        code: 'CS0246',
        hint: fix ? `Возможно, ты имел в виду ${fix}. C# различает большие и маленькие буквы.` : 'Проверь, как написано имя типа.',
      });
    }
    if (t.t === 'id' && this.is('(', this.peek())) {
      const fix = ['if', 'for', 'while', 'switch'].find((k) => k === t.v.toLowerCase());
      if (fix) this.fail(`Слово ${fix} пишется маленькими буквами, а у тебя «${t.v}».`, { code: 'CS0103' });
    }
    // Настройки консоли на результат в симуляторе не влияют, поэтому просто пропускаем строку.
    if (this.isIdent('Console') && this.is('.', this.peek()) && /^(OutputEncoding|InputEncoding|Title|ForegroundColor|BackgroundColor)$/.test(this.peek(2).v)) {
      while (!this.is(';') && this.cur.t !== 'eof' && this.cur.line === t.line) this.i++;
      this.expectSemicolon();
      return this.node('Empty', t, { silent: true });
    }

    const expr = this.expression();
    if (!['Assign', 'IncDec', 'Call'].includes(expr.type)) {
      if (expr.type === 'Binary' && expr.op === '==') {
        this.fail('Здесь == только сравнивает и ничего не меняет. Чтобы записать значение, нужен один знак =.', { code: 'CS0201' }, t);
      }
      if (expr.type === 'Member' && /^(WriteLine|Write|ReadLine)$/.test(expr.name)) {
        this.failAfter(`После ${expr.name} нужны круглые скобки: Console.${expr.name}();`, { code: 'CS0201' });
      }
      this.fail('Эта строка ничего не делает: здесь просто значение, а не команда.', {
        code: 'CS0201',
        hint: 'Командой может быть присваивание (x = 5;), x++; или вызов вроде Console.WriteLine(x);',
      }, t);
    }
    this.expectSemicolon();
    return this.node('ExprStmt', t, { expr });
  }

  declaration(start, isConst, noSemicolon = false) {
    if (isConst && !this.isTypeStart()) this.fail('После const нужен тип, например: const int Max = 100;', { code: 'CS1031' });
    const vtype = this.typeName();
    if (this.isIdent() && this.is('(', this.peek())) {
      this.method(vtype, this.toks[this.i++]);
      return this.node('Empty', start, { silent: true });
    }
    const decls = [];
    do {
      if (this.cur.t === 'kw') {
        this.fail(`«${this.cur.v}» это служебное слово C#, так назвать переменную нельзя.`, { code: 'CS1001' });
      }
      if (!this.isIdent()) this.fail('После типа нужно имя переменной.', { code: 'CS1001', hint: `Например: ${/^(Random|[A-Z]\w*<)/.test(vtype) || vtype.includes('[') ? `${vtype} items` : `${vtype} age = 18`};` });
      const nameTok = this.toks[this.i++];
      let init = null;
      if (this.eat('=')) init = this.is('{') || this.is('[') ? this.arrayInit() : this.expression();
      else if (this.is('[')) this.fail(`Квадратные скобки ставят после типа, а не после имени: ${vtype}[] ${nameTok.v}`, { code: 'CS0650' });
      else if (this.is('==')) this.fail('Чтобы записать значение в переменную, нужен один знак =, а не два.', { code: 'CS1002' });
      decls.push({ name: nameTok.v, init, line: nameTok.line, col: nameTok.col, pos: nameTok.pos, end: nameTok.end });
      if (this.isIdent() && this.cur.line === nameTok.line && !init) {
        this.fail('В имени переменной не может быть пробелов.', { code: 'CS1002', hint: `Напиши слитно: ${nameTok.v}${this.cur.v[0].toUpperCase()}${this.cur.v.slice(1)}` });
      }
    } while (this.eat(','));
    if (!noSemicolon) this.expectSemicolon();
    return this.node('VarDecl', start, { vtype, isConst, decls });
  }

  condition(word) {
    this.expectParen('(', `после ${word}`);
    if (this.is(')')) this.fail(`В скобках после ${word} пусто. Там должно быть условие.`, { code: 'CS1525' });
    const expr = this.expression();
    this.expectParen(')', `в условии ${word}`);
    return expr;
  }

  bodyOf(word, allowEmpty = false) {
    if (this.is(';') && !allowEmpty) {
      this.warnings.push({
        line: this.prev.line,
        message: `После ${word} (…) стоит точка с запятой. Она закрывает ${word}, и блок ниже с ним уже не связан. Убери её.`,
      });
    }
    const s = this.statement();
    if (s.type === 'VarDecl') this.fail('Переменную нельзя объявить прямо здесь без фигурных скобок.', { code: 'CS1023', hint: 'Поставь { и } вокруг команд.' }, s);
    return s;
  }

  ifStatement() {
    const start = this.cur;
    this.i++;
    const cond = this.condition('if');
    const then = this.bodyOf('if');
    let otherwise = null;
    if (this.eat('else')) {
      if (this.is('(')) this.fail('У else не бывает условия. Если нужно ещё одно условие, напиши else if (…).', { code: 'CS1002' });
      otherwise = this.is('if') ? this.statement() : this.bodyOf('else');
    }
    return this.node('If', start, { cond, then, otherwise });
  }

  whileStatement() {
    const start = this.cur;
    this.i++;
    const cond = this.condition('while');
    const body = this.bodyOf('while');
    return this.node('While', start, { cond, body });
  }

  doStatement() {
    const start = this.cur;
    this.i++;
    const body = this.bodyOf('do');
    if (!this.is('while')) this.failAfter('После блока do должно идти while (условие);', { code: 'CS1003' });
    const condLine = this.cur.line;
    this.i++;
    const cond = this.condition('while');
    this.expectSemicolon('цикла do-while');
    return this.node('DoWhile', start, { cond, body, condLine });
  }

  forStatement() {
    const start = this.cur;
    this.i++;
    this.expectParen('(', 'после for');
    const comma = () => {
      if (this.is(',')) this.fail('Части цикла for разделяются точкой с запятой, а не запятой.', { code: 'CS1002', hint: 'for (int i = 0; i < 10; i++)' });
    };
    let init = [];
    if (!this.is(';')) {
      const t = this.cur;
      if (this.isTypeStart()) init = [this.declaration(t, false, true)];
      else init = this.exprList().map((expr) => ({ type: 'ExprStmt', id: this.nextId++, line: expr.line, col: expr.col, pos: expr.pos, end: expr.end, expr }));
    }
    const forSemicolon = () => {
      comma();
      if (!this.eat(';')) {
        this.failAfter('В скобках for должно быть три части через точку с запятой: начало; условие; шаг.', {
          code: 'CS1002',
          hint: 'for (int i = 0; i < 10; i++)',
        });
      }
    };
    forSemicolon();
    const cond = this.is(';') ? null : this.expression();
    forSemicolon();
    const update = this.is(')') ? [] : this.exprList();
    for (const u of update) {
      if (!['Assign', 'IncDec', 'Call'].includes(u.type)) this.fail('Шаг цикла должен менять счётчик, например i++ или i = i + 2.', { code: 'CS0201' }, u);
    }
    if (this.is(';')) this.fail('После шага цикла точка с запятой не нужна: for (int i = 0; i < 10; i++)', { code: 'CS1026' });
    this.expectParen(')', 'в заголовке for');
    const body = this.bodyOf('for');
    return this.node('For', start, { init, cond, update, body });
  }

  foreachStatement() {
    const start = this.cur;
    this.i++;
    this.expectParen('(', 'после foreach');
    if (!this.isTypeStart()) this.fail('В foreach сначала пишут тип и имя: foreach (int x in numbers)', { code: 'CS0230' });
    const vtype = this.typeName();
    if (!this.isIdent()) this.fail('После типа нужно имя переменной: foreach (int x in numbers)', { code: 'CS1001' });
    const nameTok = this.toks[this.i++];
    if (!this.eat('in')) this.failAfter('Не хватает слова in: foreach (int x in numbers)', { code: 'CS1515' });
    const source = this.expression();
    this.expectParen(')', 'в заголовке foreach');
    const headEnd = this.prev.end;
    const body = this.bodyOf('foreach');
    const decl = { name: nameTok.v, line: nameTok.line, col: nameTok.col, pos: nameTok.pos, end: nameTok.end };
    return this.node('Foreach', start, { vtype, decl, source, body, headEnd });
  }

  // { 1, 2, 3 } или [1, 2, 3]
  arrayInit() {
    const start = this.cur;
    const close = this.is('[') ? ']' : '}';
    this.i++;
    const items = [];
    while (!this.is(close)) {
      if (this.cur.t === 'eof' || this.is(';')) this.failAfter(`Не хватает закрывающей скобки ${close} у списка значений.`, { code: 'CS1513' });
      items.push(this.is('{') ? this.arrayInit() : close === '}' && this.is('[') ? this.keyedItem() : this.expression());
      if (!this.eat(',') && !this.is(close)) this.failAfter('Между значениями в списке нужна запятая.', { code: 'CS1003' });
    }
    this.i++;
    return this.node('ArrayInit', start, { items, square: close === ']' });
  }

  // ["Анар"] = 90 внутри скобок словаря. Дальше это такая же пара, как { "Анар", 90 }.
  keyedItem() {
    const start = this.cur;
    this.i++;
    const key = this.expression();
    if (!this.eat(']')) this.failAfter('Не хватает закрывающей скобки ] после ключа.', { code: 'CS1003' });
    if (!this.eat('=')) this.failAfter('После ключа нужен знак = и значение: ["Анар"] = 90', { code: 'CS1003' });
    return this.node('ArrayInit', start, { items: [key, this.expression()], pair: true });
  }

  newExpression() {
    const t = this.cur;
    this.i++;
    if (this.is('(')) {
      const args = this.args();
      return this.node('NewObj', t, { ctype: null, args, init: this.is('{') ? this.arrayInit() : null });
    }
    if (this.is('[')) {
      this.i++;
      if (!this.eat(']') || !this.is('{')) this.fail('После new [] нужен список значений: new[] { 1, 2, 3 }', { code: 'CS1003' });
      return this.node('NewArray', t, { etype: null, rank: 1, sizes: [], init: this.arrayInit() });
    }
    if (this.isIdent('Random') || (this.isIdent() && GENERIC.includes(this.cur.v) && !this.isIdent('KeyValuePair'))) {
      const ctype = this.typeName();
      const args = this.is('(') ? this.args() : null;
      const init = ctype !== 'Random' && this.is('{') ? this.arrayInit() : null;
      if (!args && !init) this.failAfter(`После new ${ctype} нужны круглые скобки: new ${ctype}()`, { code: 'CS1526' });
      return this.node('NewObj', t, { ctype, args: args ?? [], init });
    }
    if (this.isIdent()) this.fail(`Класс ${this.cur.v} симулятор не знает.`, { code: 'CS0246', hint: 'Из готовых классов здесь работают Random, List<…>, Stack<…>, Queue<…> и Dictionary<…, …>. Свой static метод вызывают без new: Имя.Метод(…).' });
    const etype = this.cur.v;
    if (!TYPES.includes(etype)) this.fail('После new нужен тип, например: new int[5]', { code: 'CS1526' });
    this.i++;
    if (!this.eat('[')) this.failAfter(`Для массива нужны квадратные скобки: new ${etype}[5]`, { code: 'CS1526' });
    const sizes = [];
    let rank = 1;
    if (this.eat(',')) rank = 2;
    else if (!this.is(']')) {
      sizes.push(this.expression());
      while (this.eat(',')) sizes.push(this.expression());
      rank = sizes.length;
    }
    if (!this.eat(']')) this.failAfter('Не хватает закрывающей скобки ] после размера массива.', { code: 'CS1003' });
    if (rank > 2) this.fail('Симулятор работает с обычными и двумерными массивами.', {}, t);
    const init = this.is('{') ? this.arrayInit() : null;
    if (!sizes.length && !init) this.failAfter('У нового массива должен быть размер или список значений.', { code: 'CS1586', hint: `Например: new ${etype}[5]` });
    return this.node('NewArray', t, { etype, rank, sizes, init });
  }

  exprList() {
    const list = [this.expression()];
    while (this.eat(',')) list.push(this.expression());
    return list;
  }

  switchStatement() {
    const start = this.cur;
    this.i++;
    const expr = this.condition('switch');
    this.openBrace('после switch (…)');
    const sections = [];
    while (!this.is('}')) {
      if (this.cur.t === 'eof') this.fail('Не хватает закрывающей фигурной скобки } у switch.', { code: 'CS1513' });
      const secStart = this.cur;
      const labels = [];
      while (this.is('case') || this.is('default')) {
        const labelTok = this.toks[this.i++];
        let value = null;
        if (labelTok.v === 'case') {
          if (this.cur.t === 'op' && ['>', '<', '>=', '<='].includes(this.cur.v)) {
            this.fail('После case здесь пишем конкретное значение. Для диапазонов удобнее if / else if.');
          }
          value = this.expression();
        }
        if (!this.eat(':')) {
          this.failAfter(`После ${labelTok.v === 'case' ? 'значения case' : 'default'} нужно двоеточие :`, { code: 'CS1003' });
        }
        labels.push({ value, line: labelTok.line });
      }
      if (!labels.length) this.fail('Внутри switch команды пишут только после case …: или default:', { code: 'CS1513' });
      const body = [];
      while (!this.is('case') && !this.is('default') && !this.is('}') && this.cur.t !== 'eof') body.push(this.statement());
      sections.push(this.node('Section', secStart, { labels, body }));
    }
    this.i++;
    return this.node('Switch', start, { expr, sections });
  }

  // ---------- Выражения ----------

  expression() {
    const start = this.cur;
    const left = this.ternary();
    if (this.cur.t === 'op' && ASSIGN_OPS.includes(this.cur.v)) {
      const op = this.toks[this.i++].v;
      if (op === '=' && (this.is('<') || this.is('>'))) {
        this.fail(`Знаки перепутаны местами: нужно ${this.cur.v}=, а не =${this.cur.v}.`, { code: 'CS1525' }, this.prev);
      }
      if (left.type === 'Member') this.fail(`${left.name} можно только прочитать, записать туда значение нельзя.`, { code: 'CS0200', hint: left.name === 'Value' ? 'Меняй словарь через ключ: d[pair.Key] = новое значение;' : '' }, left.nameTok);
      if (!PLACES.includes(left.type)) {
        this.fail('Слева от знака = должна стоять переменная.', { code: 'CS0131', hint: 'Пиши «имя = значение», а не наоборот.' }, start);
      }
      const value = this.expression();
      return this.node('Assign', start, { op, target: left, value });
    }
    if (this.is('=>')) this.fail('Здесь стоит =>. Для сравнения «больше или равно» пиши >=.', { code: 'CS1002' });
    return left;
  }

  ternary() {
    const start = this.cur;
    const cond = this.binary(0);
    if (!this.eat('?')) return cond;
    const a = this.expression();
    if (!this.eat(':')) this.failAfter('В записи «условие ? одно : другое» не хватает двоеточия.', { code: 'CS1003' });
    const b = this.expression();
    return this.node('Ternary', start, { cond, a, b });
  }

  binary(level) {
    if (level === BINARY.length) return this.unary();
    const start = this.cur;
    let left = this.binary(level + 1);
    while (this.cur.t === 'op' && BINARY[level].includes(this.cur.v)) {
      const opTok = this.toks[this.i++];
      const right = this.binary(level + 1);
      left = this.node('Binary', start, { op: opTok.v, left, right });
    }
    return left;
  }

  unary() {
    const t = this.cur;
    if (this.is('-') || this.is('+') || this.is('!')) {
      this.i++;
      const arg = this.unary();
      return this.node('Unary', t, { op: t.v, arg });
    }
    if (this.is('++') || this.is('--')) {
      this.i++;
      const target = this.unary();
      if (!PLACES.includes(target.type)) this.fail(`Знак ${t.v} работает только с переменной.`, { code: 'CS1059' }, t);
      return this.node('IncDec', t, { op: t.v, prefix: true, target });
    }
    if (this.is('(') && this.peek().t === 'kw' && TYPES.includes(this.peek().v) && this.is(')', this.peek(2))) {
      const ctype = this.peek().v;
      this.i += 3;
      const arg = this.unary();
      return this.node('Cast', t, { ctype, arg });
    }
    return this.postfix();
  }

  // Значения в круглых скобках. Текущая лексема: открывающая скобка.
  args() {
    this.i++;
    const args = [];
    while (!this.is(')')) {
      if (this.is('ref')) this.fail('Слово ref симулятор не поддерживает.');
      if (this.cur.t === 'eof' || this.is(';')) this.failAfter('Не хватает закрывающей скобки ).', { code: 'CS1026' });
      args.push(this.is('out') ? this.outArgument() : this.expression());
      if (this.eat(',')) {
        if (this.is(')')) this.fail('После запятой в скобках ничего нет.', { code: 'CS1525' });
      } else if (!this.is(')')) {
        if (this.is(';') || this.is('{') || this.is('}') || this.cur.line !== this.prev.line) {
          this.failAfter('Не хватает закрывающей скобки ).', { code: 'CS1026' });
        }
        this.fail('Между частями в скобках не хватает знака + или запятой.', { code: 'CS1003', hint: 'Например: Console.WriteLine("Сумма: " + sum);' });
      }
    }
    this.i++;
    return args;
  }
  // int.TryParse(text, out int number)
  outArgument() {
    const start = this.cur;
    this.i++;
    const vtype = this.isTypeStart() ? this.typeName() : null;
    if (!this.isIdent()) this.fail('После out нужна переменная: int.TryParse(text, out int number)', { code: 'CS1001' });
    const nameTok = this.toks[this.i++];
    return this.node('Out', start, { vtype, name: nameTok.v, target: { type: 'Name', id: this.nextId++, name: nameTok.v, line: nameTok.line, col: nameTok.col, pos: nameTok.pos, end: nameTok.end } });
  }

  postfix() {
    const start = this.cur;
    let expr = this.primary();
    for (;;) {
      if (this.is('.')) {
        this.i++;
        if (this.cur.t !== 'id') this.failAfter('После точки нужно имя, например Console.WriteLine.', { code: 'CS1001' });
        const nameTok = this.toks[this.i++];
        expr = this.node('Member', start, { obj: expr, name: nameTok.v, nameTok });
      } else if (this.is('(')) {
        const args = this.args();
        expr = this.node('Call', start, { callee: expr, args });
      } else if (this.is('[')) {
        this.i++;
        if (this.is(']')) this.fail('В квадратных скобках нужен номер элемента, например a[0].', { code: 'CS0443' });
        const index = this.exprList();
        if (!this.eat(']')) this.failAfter('Не хватает закрывающей скобки ].', { code: 'CS1003' });
        expr = this.node('Index', start, { obj: expr, index });
      } else if (this.is('++') || this.is('--')) {
        const op = this.toks[this.i++].v;
        if (!PLACES.includes(expr.type)) this.fail(`Знак ${op} работает только с переменной.`, { code: 'CS1059' }, start);
        expr = this.node('IncDec', start, { op, prefix: false, target: expr });
      } else return expr;
    }
  }

  primary() {
    const t = this.cur;
    switch (t.t) {
      case 'num':
        this.i++;
        return this.node('Num', t, { raw: t.v, ntype: t.ntype });
      case 'str':
        this.i++;
        return this.node('Str', t, { value: t.v });
      case 'char':
        this.i++;
        return this.node('Char', t, { value: t.v });
      case 'interp': {
        this.i++;
        const parts = t.v.map((p) => (p.tokens ? { expr: this.subExpression(p.tokens), format: p.format } : p));
        return this.node('Interp', t, { parts });
      }
      case 'id':
        this.i++;
        return this.node('Name', t, { name: t.v });
      default:
    }
    if (this.is('true') || this.is('false')) {
      this.i++;
      return this.node('Bool', t, { value: t.v === 'true' });
    }
    if (this.is('null')) {
      this.i++;
      return this.node('Null', t, {});
    }
    if (this.is('(')) {
      this.i++;
      const inner = this.expression();
      if (!this.eat(')')) this.failAfter('Не хватает закрывающей скобки ).', { code: 'CS1026' });
      return this.node('Paren', t, { inner });
    }
    if (t.t === 'kw' && TYPES.includes(t.v) && this.is('.', this.peek())) {
      this.i++;
      return this.node('TypeName', t, { name: t.v });
    }
    if (this.is('new')) return this.newExpression();
    if (this.is('{')) this.fail('Список значений в фигурных скобках можно писать сразу при объявлении массива или после new int[].', { code: 'CS1525' });
    if (t.t === 'eof') this.failAfter('Код неожиданно закончился. Чего-то не хватает.', { code: 'CS1733' });
    if (this.is(';') || this.is(')')) this.fail(`Перед «${t.v}» не хватает значения или переменной.`, { code: 'CS1525' });
    if (['*', '/', '%', '==', '!=', '<', '>', '<=', '>=', '&&', '||', '='].includes(t.v)) {
      if (this.is('<', this.prev) || this.is('>', this.prev)) this.fail(`Знаки сравнения пишутся слитно: ${this.prev.v}${t.v}, без пробела.`, { code: 'CS1525' });
      this.fail(`Слева или справа от «${t.v}» не хватает значения.`, { code: 'CS1525' });
    }
    return this.fail(`Здесь не должно быть «${t.v}».`, { code: 'CS1525' });
  }

  subExpression(tokens) {
    const saved = [this.toks, this.i];
    this.toks = tokens;
    this.i = 0;
    const expr = this.expression();
    if (this.cur.t !== 'eof') this.fail(`Внутри { } лишнее: «${this.cur.v}».`, { code: 'CS1003' });
    [this.toks, this.i] = saved;
    return expr;
  }
}

// Сдвигает лексемы файла: его текст стоит в общей программе после других файлов.
function shift(toks, pos, line) {
  for (const t of toks) {
    t.pos += pos;
    t.end += pos;
    t.line += line;
    if (t.t === 'interp') for (const p of t.v) if (p.tokens) shift(p.tokens, pos, line);
  }
}
