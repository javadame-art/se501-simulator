// Язык сайта. Исходный язык русский: в коде и уроках лежат русские строки.
// Перевод хранится в content/<язык>/*.json как словарь «русская строка»: «перевод».
// Строки с подстановкой записаны с номерами: "Шаг {0} из {1}": "Addım {0} / {1}".
// Если перевода нет, остаётся русский текст, поэтому новый урок работает и без словаря.

export const LANGUAGES = { ru: 'Русский', az: 'Azərbaycanca' };

const CYRILLIC = /[А-Яа-яЁё]/;
// Пробелы и цвет терминала по краям строки в словарь не входят.
const EDGES = /^((?:\s|\u0001\w+\u0002)*)([\s\S]*?)((?:\s|\u0003)*)$/;

let current = 'ru';
let exact = null;
let patterns = [];
const cache = new Map();

export const lang = () => current;
/** Для дат: «27 декабря» или «27 dekabr». */
export const locale = () => (current === 'az' ? 'az-AZ' : 'ru-RU');

export function setLanguage(code, dictionary = null) {
  current = code;
  exact = dictionary && new Map();
  patterns = [];
  cache.clear();
  if (dictionary) addWords(dictionary);
}

/** Добавляет словарь урока. Что уже переведено, не меняется. */
export function addWords(dictionary) {
  const fresh = Object.entries(dictionary).filter(([from]) => !exact.has(from));
  // Те же строки без обратных кавычек: в сообщениях об ошибках код пишут просто текстом.
  const plain = fresh.filter(([from]) => from.includes('`')).map((pair) => pair.map((s) => s.replaceAll('`', '')));
  for (const [from, to] of [...fresh, ...plain]) {
    if (exact.has(from)) continue;
    exact.set(from, to);
    if (!/\{\d\}/.test(from)) continue;
    const order = [];
    const re = from.split(/\{(\d)\}/).map((part, i) => {
      if (i % 2 === 0) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      order.push(part);
      return '([\\s\\S]*?)';
    }).join('');
    patterns.push({ re: new RegExp(`^${re}$`), order, to, weight: from.replace(/\{\d\}/g, '').length });
  }
  patterns.sort((a, b) => b.weight - a.weight); // сначала самые точные
  cache.clear();
}

/** Перевод одной строки интерфейса. */
export function t(text) {
  if (!exact || typeof text !== 'string' || !CYRILLIC.test(text)) return text;
  const [, before, core, after] = EDGES.exec(text);
  if (!cache.has(core)) {
    if (cache.size > 5000) cache.clear();
    cache.set(core, find(core));
  }
  return before + cache.get(core) + after;
}

function find(core) {
  const ready = exact.get(core);
  if (ready !== undefined) return ready;
  const sentences = split(core, /((?<=[.!?])\s+)/);
  if (sentences && !CYRILLIC.test(sentences)) return sentences;
  for (const p of patterns) {
    const m = p.re.exec(core);
    if (m) return p.to.replace(/\{(\d)\}/g, (_, n) => t(m[p.order.indexOf(n) + 1] ?? ''));
  }
  // Несколько строк или предложений, склеенных вместе.
  return split(core, /(\n+)/) ?? split(core, /((?<=[.!?:;])\s+)/) ?? core;
}
function split(core, cut) {
  const parts = core.split(cut);
  return parts.length > 1 ? parts.map((p, i) => (i % 2 ? p : t(p))).join('') : null;
}

/** То же для целого объекта: заготовки песочницы, начальные тексты. */
export const tAll = (value) => (Array.isArray(value) ? value.map(tAll) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, tAll(v)])) : t(value));

/** Перевод урока: проходит по всем строкам файла. Чего нет в словаре, остаётся как было. */
export function localize(value, dictionary) {
  if (typeof value === 'string') return dictionary[value] ?? value;
  if (Array.isArray(value)) return value.map((v) => localize(v, dictionary));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [dictionary[k] ?? k, localize(v, dictionary)]));
  return value;
}
