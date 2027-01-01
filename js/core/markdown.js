// Разбор текста урока: облегчённый Markdown → список блоков. Работает и в браузере, и в Node (для проверки).
//
// Особые возможности:
//   [[термин]] или [[id|слово]]     ссылка на глоссарий с подсказкой
//   > [!life] …, [!tip], [!warn], [!rule], [!task]   выноски
//   ```csharp flow in=2;5 | что сказать голосом   код C# (flow: сразу показать блок-схему, err: пример с ошибкой)
//   ```flow            только блок-схема по коду
//   ```terminal        команды и вывод терминала
//   ```pipeline        цепочка «шаг -> шаг»
//   ```shapes          фигуры блок-схем
//   ```tree            дерево папок

import { t } from './i18n.js';

export function parseMarkdown(source) {
  const lines = Array.isArray(source) ? source : String(source ?? '').split('\n');
  const blocks = [];
  let i = 0;
  const isList = (l) => /^\s*([-*]|\d+[.)])\s+/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^```(\w*)([^|]*)(?:\|(.*))?$/.exec(line);
    if (fence) {
      const code = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++]);
      i++;
      const flags = fence[2].trim().split(/\s+/).filter(Boolean);
      const input = flags.find((f) => f.startsWith('in='));
      blocks.push({
        type: 'code', lang: fence[1] || 'text', flags: flags.filter((f) => !f.startsWith('in=')),
        inputs: input ? input.slice(3).split(';') : [], say: fence[3]?.trim() ?? '', code: code.join('\n'),
      });
      continue;
    }
    const head = /^(#{2,4})\s+(.*)$/.exec(line);
    if (head) {
      blocks.push({ type: 'h', level: head[1].length, text: head[2] });
      i++;
      continue;
    }
    if (line.startsWith('>')) {
      const text = [];
      while (i < lines.length && lines[i].startsWith('>')) text.push(lines[i++].replace(/^>\s?/, ''));
      const kind = /^\[!(\w+)\]\s*/.exec(text[0]);
      if (kind) text[0] = text[0].slice(kind[0].length);
      blocks.push({ type: 'note', kind: kind?.[1] ?? 'tip', text: text.join(' ') });
      continue;
    }
    if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(cells(lines[i++]));
      const hasHead = rows[1]?.every((c) => /^:?-+:?$/.test(c));
      blocks.push({ type: 'table', head: hasHead ? rows[0] : null, rows: hasHead ? rows.slice(2) : rows });
      continue;
    }
    if (isList(line)) {
      const ordered = /^\s*\d/.test(line);
      const items = [];
      while (i < lines.length && lines[i].trim()) {
        if (isList(lines[i])) items.push(lines[i].replace(/^\s*([-*]|\d+[.)])\s+/, ''));
        else if (/^\s+/.test(lines[i])) items[items.length - 1] += ` ${lines[i].trim()}`;
        else break;
        i++;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    const text = [];
    while (i < lines.length && lines[i].trim() && !/^(```|#{2,4}\s|>|\|)/.test(lines[i]) && !isList(lines[i])) text.push(lines[i++].trim());
    blocks.push({ type: 'p', text: text.join(' ') });
  }
  return blocks;
}

// Знак | внутри `кода` и внутри [[термин|слово]] ячейку не разделяет.
function cells(line) {
  const text = line.trim().replace(/^\||\|$/g, '');
  const out = [''];
  let code = false;
  let link = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '`') code = !code;
    if (!code && text.startsWith('[[', i)) link = true;
    if (!code && text.startsWith(']]', i)) link = false;
    if (ch === '|' && !code && !link) out.push('');
    else out[out.length - 1] += ch;
  }
  return out.map((c) => c.trim());
}

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Код внутри текста. Если строки не хватает, он переносится целыми кусками: после / \ ( , : _ и перед .Имя, а не посреди слова.
 * Короткая команда не рвётся никогда, а очень длинный кусок без разделителей браузер перенесёт сам.
 */
function pieces(word) {
  if (word.length <= 14) return [word];
  const out = [];
  for (const p of word.match(/https?:\/\/|[^/\\(,:_]*[/\\(,:_]+|[^/\\(,:_]+/g)) for (const q of p.split(/(?=\.[A-ZА-ЯЁ])/)) {
    // Огрызки вроде «))» или «_» отдельной строкой не уходят.
    if (out.length && (out.at(-1).length < 4 || /^[)\]}>;,."']+$/.test(q))) out.push(out.pop() + q);
    else out.push(q);
  }
  return out;
}
function codeHtml(code) {
  const words = code.split(/(\s+)/).map((w) => (/^\s*$/.test(w) ? [w] : pieces(w)));
  const keep = (p) => p.length <= 26 && /\S/.test(p);
  if (code.length <= 16 || (words.length === 1 && words[0].length === 1 && keep(code))) return `<code class="w">${escape(code)}</code>`;
  return `<code>${words.map((list) => list.map((p) => (keep(p) ? `<span class="w">${escape(p)}</span>` : escape(p))).join('<wbr>')).join('')}</code>`;
}

/** Разметка внутри строки → HTML. */
export function inline(text) {
  // Код на время прячем, чтобы звёздочки в нём не считались разметкой, а жирный текст мог содержать код.
  const codes = [];
  return escape(t(String(text)).replace(/`([^`]+)`/g, (_, code) => `\uE000${codes.push(code) - 1}\uE001`))
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, id, label) => `<button type="button" class="term" data-term="${id}">${label ?? id}</button>`)
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+|#[^)\s]*)\)/g, (_, label, url) => `<a href="${url}"${url.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${label}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(«])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\uE000(\d+)\uE001/g, (_, n) => codeHtml(codes[n]));
}

/** Все термины, на которые ссылается текст. */
export function termsIn(source) {
  const text = Array.isArray(source) ? source.join('\n') : String(source ?? '');
  return [...text.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)].map((m) => m[1]);
}

/** Строка без разметки. */
export const plain = (text) => String(text)
  .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/\*\*?/g, '');
