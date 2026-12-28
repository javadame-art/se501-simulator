// Значения C#: decimal, 32- и 64-битные целые, печать дробных чисел как в .NET.

const pow10 = (n) => 10n ** BigInt(n);
const abs = (n) => (n < 0n ? -n : n);
const MAX_DECIMAL = 79228162514264337593543950335n;

/** decimal: целая мантисса и количество знаков после точки. */
export class Dec {
  constructor(m, s = 0) {
    this.m = m;
    this.s = s;
  }
  static parse(text) {
    const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text.trim());
    if (!match || (!match[2] && !match[3])) return null;
    const frac = match[3] ?? '';
    const m = BigInt((match[2] || '0') + frac);
    return new Dec(match[1] === '-' ? -m : m, frac.length).fit();
  }
  static from(num) {
    if (typeof num === 'bigint') return new Dec(num, 0);
    if (Number.isInteger(num)) return new Dec(BigInt(num), 0);
    return Dec.parse(Number(num.toPrecision(15)).toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }));
  }
  fit() {
    let { m, s } = this;
    while (s > 28 || (abs(m) > MAX_DECIMAL && s > 0)) {
      m = roundDiv(m, 10n);
      s--;
    }
    if (abs(m) > MAX_DECIMAL) throw new RangeError('overflow');
    return new Dec(m, s);
  }
  align(o) {
    const s = Math.max(this.s, o.s);
    return [this.m * pow10(s - this.s), o.m * pow10(s - o.s), s];
  }
  add(o) {
    const [a, b, s] = this.align(o);
    return new Dec(a + b, s).fit();
  }
  sub(o) {
    const [a, b, s] = this.align(o);
    return new Dec(a - b, s).fit();
  }
  mul(o) {
    return new Dec(this.m * o.m, this.s + o.s).fit();
  }
  div(o) {
    // Считаем с запасом точности, затем убираем лишние нули.
    const extra = 29;
    let m = roundDiv(this.m * pow10(extra + o.s), o.m);
    let s = extra + this.s;
    while (s > 28 || abs(m) > MAX_DECIMAL) {
      m = roundDiv(m, 10n);
      s--;
    }
    while (s > 0 && m % 10n === 0n) {
      m /= 10n;
      s--;
    }
    return new Dec(m, s);
  }
  mod(o) {
    const [a, b, s] = this.align(o);
    return new Dec(a % b, s);
  }
  neg() {
    return new Dec(-this.m, this.s);
  }
  cmp(o) {
    const [a, b] = this.align(o);
    return a < b ? -1 : a > b ? 1 : 0;
  }
  trunc() {
    return this.m / pow10(this.s);
  }
  toNumber() {
    return Number(this.toString());
  }
  round(digits) {
    if (digits >= this.s) return this;
    return new Dec(roundDivEven(this.m, pow10(this.s - digits)), digits);
  }
  toString() {
    const sign = this.m < 0n ? '-' : '';
    let d = abs(this.m).toString();
    if (this.s === 0) return sign + d;
    d = d.padStart(this.s + 1, '0');
    return `${sign}${d.slice(0, -this.s)}.${d.slice(-this.s)}`;
  }
}

function roundDiv(a, b) {
  const neg = a < 0n !== b < 0n;
  const q = (abs(a) * 2n + abs(b)) / (abs(b) * 2n);
  return neg ? -q : q;
}
function roundDivEven(a, b) {
  const neg = a < 0n;
  let q = abs(a) / b;
  const twice = (abs(a) % b) * 2n;
  if (twice > b || (twice === b && q % 2n === 1n)) q++;
  return neg ? -q : q;
}

/** Печать double и float по правилам современного .NET: 0.1 + 0.2 → 0.30000000000000004, 1e15 → 1E+15. */
export function formatReal(value, type = 'double') {
  if (Number.isNaN(value)) return 'NaN';
  if (value === Infinity) return '∞';
  if (value === -Infinity) return '-∞';
  if (value === 0) return Object.is(value, -0) ? '-0' : '0';
  let text = String(Math.abs(value));
  if (type === 'float') {
    for (let p = 1; p <= 9; p++) {
      text = Math.abs(value).toPrecision(p);
      if (Math.fround(Number(text)) === Math.abs(value)) break;
    }
  }
  const [, int, frac = '', exp = '0'] = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(text);
  let digits = int + frac;
  let point = int.length + Number(exp);
  const lead = digits.length - digits.replace(/^0+/, '').length;
  digits = digits.slice(lead).replace(/0+$/, '') || '0';
  point -= lead;
  const sign = value < 0 ? '-' : '';
  const limit = Math.max(digits.length, type === 'float' ? 7 : 15);
  if (point > limit || point < -3) {
    const e = point - 1;
    const mant = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return `${sign}${mant}E${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(2, '0')}`;
  }
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (digits.length <= point) return sign + digits.padEnd(point, '0');
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** Типы внутри угловых скобок: Dictionary<string,List<int>> → [string, List<int>]. */
export function innerTypes(t) {
  const list = [''];
  let depth = 0;
  for (const ch of t.slice(t.indexOf('<') + 1, -1)) {
    if (ch === '<') depth++;
    if (ch === '>') depth--;
    if (ch === ',' && !depth) list.push('');
    else list[list.length - 1] += ch;
  }
  return list;
}

const NET_NAMES = { int: 'Int32', long: 'Int64', float: 'Single', double: 'Double', decimal: 'Decimal', bool: 'Boolean', char: 'Char', string: 'String' };
/** Полное имя типа в .NET: int[] → System.Int32[]. */
export function netName(type) {
  if (type === 'Random') return 'System.Random';
  const kind = /^(\w+)</.exec(type)?.[1];
  if (kind) {
    const inner = innerTypes(type);
    return `System.Collections.Generic.${kind}\`${inner.length}[${inner.map(netName).join()}]`;
  }
  return `System.${NET_NAMES[type.replace(/\[.*/, '')]}${type.replace(/^[^[]*/, '')}`;
}
const isGroup = (type) => /[\]>]$/.test(type) && !isPair(type);
const isPair = (type) => /^KeyValuePair</.test(type);
const itemType = (type) => (type.endsWith('>') ? innerTypes(type)[0] : type.replace(/\[,?\]$/, ''));

/** Значение, с которого начинает каждый элемент нового массива. */
export const defaultOf = (type) => ({ int: 0, long: 0n, float: 0, double: 0, decimal: new Dec(0n), bool: false, char: '\0' }[type] ?? null);

/** Элементы массива, списка, стека, очереди или словаря для таблицы переменных. */
export function itemTexts(value, type) {
  if (!value || !isGroup(type) || value.cols) return null;
  if (value.pairs) return pairsOf(value).map((p) => toDebug(p.value, innerTypes(type)[1]));
  return value.items.map((x) => toDebug(x, itemType(type)));
}
/** Подписи под элементами вместо номеров: у словаря ключи, у стека вершина, у очереди начало и конец. */
export function itemLabels(value, type) {
  if (!value || !isGroup(type) || value.cols) return null;
  if (value.pairs) return pairsOf(value).map((p) => toDebug(p.key, innerTypes(type)[0]));
  const last = value.items.length - 1;
  if (/^Stack</.test(type)) return value.items.map((_, i) => (i === last ? 'верх' : ''));
  if (/^Queue</.test(type)) return value.items.map((_, i) => (i === 0 ? 'первый' : i === last ? 'последний' : ''));
  return null;
}

/** Записи словаря по порядку. Место удалённой записи занимает следующая новая, как в .NET. */
export const pairsOf = (map) => map.pairs.filter(Boolean);
/** Элементы набора в том порядке, в котором их перебирает foreach. */
export function itemsOf(value, type) {
  if (value.pairs) return pairsOf(value);
  return /^Stack</.test(type) ? [...value.items].reverse() : value.items;
}

/** Текст значения, как его напечатает Console.WriteLine. */
export function toText(value, type) {
  if (value === null || value === undefined) return '';
  if (isPair(type)) return `[${toText(value.key, innerTypes(type)[0])}, ${toText(value.value, innerTypes(type)[1])}]`;
  if (isGroup(type) || type === 'Random') return netName(type);
  if (type === 'bool') return value ? 'True' : 'False';
  if (type === 'double' || type === 'float') return formatReal(value, type);
  return String(value);
}

/** Текст значения для таблицы переменных: со строками в кавычках, как в отладчике. */
export function toDebug(value, type) {
  if (value === null) return 'null';
  if (value === undefined) return '—';
  if (type === 'string') return `"${value}"`;
  if (type === 'char') return value === '\0' ? "'\\0'" : `'${value}'`;
  if (type === 'Random') return 'датчик случайных чисел';
  if (isPair(type)) return `[${toDebug(value.key, innerTypes(type)[0])}, ${toDebug(value.value, innerTypes(type)[1])}]`;
  if (isGroup(type)) {
    const texts = value.pairs ? pairsOf(value).map((p) => toDebug(p, `KeyValuePair<${innerTypes(type).join()}>`)) : value.items.map((x) => toDebug(x, itemType(type)));
    const row = (list) => (list.length ? `{ ${list.slice(0, 20).join(', ')}${list.length > 20 ? ', …' : ''} }` : '{ }');
    if (!value.cols) return row(texts);
    return row(Array.from({ length: value.rows }, (_, i) => row(texts.slice(i * value.cols, (i + 1) * value.cols))));
  }
  if (type === 'bool') return value ? 'true' : 'false';
  return toText(value, type);
}

/** Формат вида F2, N0, D3, 0.00. Возвращает null, если формат не поддерживается. */
export function formatWith(value, type, format) {
  if (!format) return toText(value, type);
  let digits = null;
  let group = false;
  const std = /^([FfNnDdCc])(\d*)$/.exec(format.trim());
  const custom = /^0(?:\.(0+))?$/.exec(format.trim());
  if (std) {
    const kind = std[1].toUpperCase();
    if (kind === 'C') return null;
    if (kind === 'D') {
      if (type !== 'int' && type !== 'long') return null;
      const text = String(value);
      return text.startsWith('-') ? `-${text.slice(1).padStart(Number(std[2] || 0), '0')}` : text.padStart(Number(std[2] || 0), '0');
    }
    digits = std[2] === '' ? 2 : Number(std[2]);
    group = kind === 'N';
  } else if (custom) digits = custom[1]?.length ?? 0;
  else return null;
  if (!['int', 'long', 'float', 'double', 'decimal'].includes(type)) return toText(value, type);
  let text;
  if (type === 'decimal') {
    let d = value;
    if (digits < d.s) d = new Dec(roundDiv(d.m, pow10(d.s - digits)), digits);
    else d = new Dec(d.m * pow10(digits - d.s), digits);
    text = d.toString();
  } else if (type === 'long') text = digits ? `${value}.${'0'.repeat(digits)}` : String(value);
  else text = Number(value).toFixed(digits);
  if (group) text = text.replace(/^(-?)(\d+)/, (_, s, d) => s + d.replace(/\B(?=(\d{3})+$)/g, ','));
  return text;
}

export const INT_MIN = -2147483648;
export const INT_MAX = 2147483647;
export const LONG_MIN = -9223372036854775808n;
export const LONG_MAX = 9223372036854775807n;
export const wrapLong = (n) => BigInt.asIntN(64, n);

/** Преобразование значения из одного типа в другой (совместимость уже проверена раньше). */
export function convert(value, from, to) {
  if (from === to || value === null || from === 'null') return value;
  if (to === 'string') return toText(value, from);
  if (to === 'bool') return value;
  // Сначала получаем число.
  let num = value;
  if (from === 'char') num = value.charCodeAt(0);
  switch (to) {
    case 'int':
      if (typeof num === 'bigint') return Number(BigInt.asIntN(32, num));
      if (num instanceof Dec) return decimalToInt(num, 'int');
      if (!Number.isFinite(num) || num >= 2147483648 || num < -2147483649) return INT_MIN;
      return Math.trunc(num) | 0;
    case 'long':
      if (num instanceof Dec) return decimalToInt(num, 'long');
      if (typeof num === 'bigint') return num;
      if (!Number.isFinite(num) || Math.abs(num) >= 9223372036854775808) return LONG_MIN;
      return BigInt(Math.trunc(num));
    case 'float':
      return Math.fround(num instanceof Dec ? num.toNumber() : Number(num));
    case 'double':
      return num instanceof Dec ? num.toNumber() : Number(num);
    case 'decimal':
      return Dec.from(num);
    case 'char':
      return String.fromCharCode(Number(num instanceof Dec ? num.trunc() : num) & 0xffff);
    default:
      return value;
  }
}

function decimalToInt(dec, type) {
  const n = dec.trunc();
  const [lo, hi] = type === 'int' ? [BigInt(INT_MIN), BigInt(INT_MAX)] : [LONG_MIN, LONG_MAX];
  if (n < lo || n > hi) throw new RangeError('overflow');
  return type === 'int' ? Number(n) : n;
}
