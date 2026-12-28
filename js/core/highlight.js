// Подсветка кода: C# и терминал. Возвращает HTML с сохранением всех символов.
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const CS = new RegExp([
  '(?<com>//[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$))',
  '(?<str>\\$?@?"(?:\\\\.|[^"\\\\\\n])*"?|\'(?:\\\\.|[^\'\\\\\\n])*\'?)',
  '(?<num>\\b\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?[LlFfDdMm]?\\b)',
  '(?<type>\\b(?:int|long|float|double|decimal|bool|char|string|var|void|object|byte|short)\\b)',
  '(?<kw>\\b(?:using|namespace|class|static|public|private|if|else|switch|case|default|for|foreach|in|out|while|do|break|continue|return|new|true|false|null|const)\\b)',
  '(?<cls>\\b(?:Console|Convert|Math|Program|System|Random|Array|List|Stack|Queue|Dictionary|KeyValuePair|DateTime)\\b)',
  '(?<fn>\\b[A-Za-z_]\\w*(?=\\s*\\())',
].join('|'), 'g');

export function highlight(code) {
  let out = '';
  let at = 0;
  for (const m of code.matchAll(CS)) {
    out += esc(code.slice(at, m.index));
    const kind = Object.keys(m.groups).find((k) => m.groups[k] !== undefined);
    out += `<span class="t-${kind}">${esc(m[0])}</span>`;
    at = m.index + m[0].length;
  }
  return out + esc(code.slice(at));
}

/** Цветной вывод терминала: метки \u0001класс\u0002текст\u0003. */
export function paintTerminal(line) {
  return esc(line).replace(/\u0001(\w+)\u0002/g, '<span class="a-$1">').replace(/\u0003/g, '</span>');
}
