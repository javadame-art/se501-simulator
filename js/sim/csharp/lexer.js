import { CsError } from './errors.js';

export const KEYWORDS = new Set([
  'int', 'long', 'float', 'double', 'decimal', 'bool', 'char', 'string', 'var', 'object', 'const',
  'byte', 'sbyte', 'short', 'ushort', 'uint', 'ulong',
  'if', 'else', 'switch', 'case', 'default', 'for', 'foreach', 'while', 'do', 'break', 'continue', 'return', 'goto',
  'true', 'false', 'null', 'using', 'namespace', 'class', 'static', 'void', 'public', 'private', 'internal', 'protected',
  'new', 'in', 'out', 'ref', 'is', 'as', 'try', 'catch', 'finally', 'throw', 'struct', 'enum', 'interface', 'params',
]);

const OPS = [
  '<<=', '>>=', '=>', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '??', '<<', '>>',
  '+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', '~', '?', ':', ';', ',', '.', '(', ')', '{', '}', '[', ']',
];

const ESCAPES = { n: '\n', t: '\t', r: '\r', '0': '\0', '\\': '\\', '"': '"', "'": "'", a: '\x07', b: '\b', f: '\f', v: '\v' };

const isLetter = (ch) => /[\p{L}_]/u.test(ch);
const isDigit = (ch) => ch >= '0' && ch <= '9';

/**
 * Разбивает текст программы на лексемы.
 * Лексема: { t: тип, v: значение, pos, end, line, col }.
 * Типы: id, kw, num, str, char, interp, op, eof.
 */
export function tokenize(src, base = { pos: 0, line: 1, col: 1 }) {
  const tokens = [];
  let i = 0;
  let line = base.line;
  let lineStart = -(base.col - 1);

  const at = () => ({ line, col: i - lineStart + 1 });
  const fail = (msg, extra = {}) => {
    throw new CsError(msg, { ...at(), ...extra });
  };
  const push = (t, v, start, place, extra = {}) =>
    tokens.push({ t, v, pos: base.pos + start, end: base.pos + i, ...place, ...extra });
  const newline = () => {
    line++;
    lineStart = i + 1;
  };

  function readEscape() {
    // src[i] === '\\'
    const ch = src[i + 1];
    if (ch === 'u') {
      const hex = src.slice(i + 2, i + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('Неправильный код символа после \\u.', { code: 'CS1009' });
      i += 6;
      return String.fromCharCode(parseInt(hex, 16));
    }
    if (!(ch in ESCAPES)) {
      fail(`Неизвестная последовательность \\${ch ?? ''} в тексте.`, {
        code: 'CS1009',
        hint: 'Чтобы напечатать саму обратную косую черту, напиши её дважды: \\\\',
      });
    }
    i += 2;
    return ESCAPES[ch];
  }

  const unclosed = () =>
    fail('Текст в кавычках не закрыт: не хватает второй кавычки ".', {
      code: 'CS1010',
      hint: 'Открывающая и закрывающая кавычки должны стоять на одной строке.',
    });

  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n') {
      newline();
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (src.startsWith('//', i)) {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (src.startsWith('/*', i)) {
      const close = src.indexOf('*/', i + 2);
      if (close < 0) fail('Комментарий начат с /*, но не закрыт. Не хватает */.', { code: 'CS1035' });
      while (i < close + 2) {
        if (src[i] === '\n') newline();
        i++;
      }
      continue;
    }

    const start = i;
    const place = at();

    if (isLetter(ch)) {
      while (i < src.length && (isLetter(src[i]) || isDigit(src[i]))) i++;
      const word = src.slice(start, i);
      push(KEYWORDS.has(word) ? 'kw' : 'id', word, start, place);
      continue;
    }

    if (isDigit(ch) || (ch === '.' && isDigit(src[i + 1] ?? ''))) {
      while (i < src.length && (isDigit(src[i]) || src[i] === '_')) i++;
      let real = false;
      if (src[i] === '.' && isDigit(src[i + 1] ?? '')) {
        real = true;
        i++;
        while (i < src.length && (isDigit(src[i]) || src[i] === '_')) i++;
      }
      if (/[eE]/.test(src[i] ?? '') && /[0-9+-]/.test(src[i + 1] ?? '')) {
        real = true;
        i += 2;
        while (i < src.length && isDigit(src[i])) i++;
      }
      const digits = src.slice(start, i).replace(/_/g, '');
      const suffix = (src[i] ?? '').toLowerCase();
      let type = real ? 'double' : 'int';
      if ('lfdm'.includes(suffix) && suffix) {
        type = { l: 'long', f: 'float', d: 'double', m: 'decimal' }[suffix];
        i++;
      }
      if (i < src.length && isLetter(src[i])) {
        let j = i;
        while (j < src.length && (isLetter(src[j]) || isDigit(src[j]))) j++;
        fail(`Имя «${src.slice(start, j)}» начинается с цифры. Имя переменной должно начинаться с буквы или знака _.`, {
          ...place,
          code: 'CS1002',
        });
      }
      push('num', digits, start, place, { ntype: type });
      continue;
    }

    if (ch === '"' || src.startsWith('@"', i)) {
      const verbatim = ch === '@';
      i += verbatim ? 2 : 1;
      let text = '';
      for (;;) {
        if (i >= src.length) unclosed();
        if (verbatim) {
          if (src[i] === '"' && src[i + 1] === '"') {
            text += '"';
            i += 2;
            continue;
          }
          if (src[i] === '"') break;
          if (src[i] === '\n') newline();
          text += src[i++];
          continue;
        }
        if (src[i] === '\n') unclosed();
        if (src[i] === '"') break;
        if (src[i] === '\\') text += readEscape();
        else text += src[i++];
      }
      i++;
      push('str', text, start, place);
      continue;
    }

    if (src.startsWith('$"', i)) {
      i += 2;
      const parts = [];
      let text = '';
      for (;;) {
        if (i >= src.length || src[i] === '\n') unclosed();
        if (src[i] === '"') break;
        if (src.startsWith('{{', i) || src.startsWith('}}', i)) {
          text += src[i];
          i += 2;
          continue;
        }
        if (src[i] === '}') fail('Лишняя закрывающая скобка } внутри текста с $.', { code: 'CS8086' });
        if (src[i] === '{') {
          if (text) parts.push({ text });
          text = '';
          i++;
          const from = i;
          const place2 = at();
          let depth = 0;
          let quote = false;
          let colon = -1;
          while (i < src.length && src[i] !== '\n') {
            const c = src[i];
            if (quote) {
              if (c === '"') quote = false;
            } else if (c === '"') quote = true;
            else if (c === '(' || c === '[') depth++;
            else if (c === ')' || c === ']') depth--;
            else if (c === ':' && depth === 0 && colon < 0) colon = i;
            else if (c === '}' && depth === 0) break;
            i++;
          }
          if (src[i] !== '}') fail('Внутри текста с $ открыта фигурная скобка {, но нет закрывающей }.', { ...place2, code: 'CS8076' });
          const code = src.slice(from, colon >= 0 ? colon : i);
          if (!code.trim()) fail('Между { и } внутри текста пусто. Впиши туда имя переменной.', { ...place2, code: 'CS1733' });
          parts.push({
            tokens: tokenize(code, { pos: base.pos + from, ...place2 }),
            format: colon >= 0 ? src.slice(colon + 1, i) : '',
          });
          i++;
          continue;
        }
        if (src[i] === '\\') text += readEscape();
        else text += src[i++];
      }
      if (text) parts.push({ text });
      i++;
      push('interp', parts, start, place);
      continue;
    }

    if (ch === "'") {
      i++;
      if (src[i] === "'") fail("Между одинарными кавычками пусто. Нужен ровно один символ, например 'A'.", { code: 'CS1011' });
      let value;
      if (src[i] === '\\') value = readEscape();
      else if (src[i] === undefined || src[i] === '\n') fail("Символ не закрыт одинарной кавычкой '.", { code: 'CS1010' });
      else value = src[i++];
      if (src[i] !== "'") {
        fail('В одинарных кавычках может быть только один символ.', {
          ...place,
          code: 'CS1012',
          hint: 'Для текста нужны двойные кавычки: "привет".',
        });
      }
      i++;
      push('char', value, start, place);
      continue;
    }

    if ('“”«»„'.includes(ch)) {
      fail(`Символ ${ch} не подходит. В коде нужны прямые кавычки ".`, {
        code: 'CS1056',
        hint: 'Такие «красивые» кавычки появляются, когда копируешь код из Word или мессенджера.',
      });
    }

    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) {
      fail(`Непонятный символ «${ch}».`, { code: 'CS1056', hint: 'Проверь раскладку клавиатуры и удали этот символ.' });
    }
    i += op.length;
    push('op', op, start, place);
  }
  tokens.push({ t: 'eof', v: '', pos: base.pos + src.length, end: base.pos + src.length, ...at() });
  return tokens;
}
