// Ошибка C# с понятным русским текстом.
// kind: 'compile' (программа не собралась) или 'runtime' (упала во время работы).
export class CsError extends Error {
  constructor(message, { line = 1, col = 1, code = '', hint = '', kind = 'compile' } = {}) {
    super(message);
    this.name = 'CsError';
    this.line = line;
    this.col = col;
    this.code = code;
    this.hint = hint;
    this.kind = kind;
  }
}

// Сигнал: программа дошла до Console.ReadLine(), а ввода ещё нет.
export class NeedInput extends Error {
  constructor() {
    super('need-input');
    this.name = 'NeedInput';
  }
}

// Похожее слово для подсказок «может, ты имел в виду…».
export function closest(word, list, max = 2) {
  let best = null;
  let bestScore = max + 1;
  for (const item of list) {
    const d = distance(word.toLowerCase(), item.toLowerCase());
    if (d < bestScore) {
      best = item;
      bestScore = d;
    }
  }
  // Для имён из одной-двух букв догадка была бы случайной, поэтому молчим.
  const limit = word.length < 3 ? 0 : Math.min(max, Math.floor(word.length / 2));
  return bestScore <= limit ? best : null;
}

function distance(a, b) {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
      }
    }
  }
  return rows[a.length][b.length];
}
