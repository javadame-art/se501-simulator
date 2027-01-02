// Объединяет прогресс с двух устройств так, чтобы ничего из сделанного не пропало.

const keysOf = (a = {}, b = {}) => [...new Set([...Object.keys(a), ...Object.keys(b)])];
/** Соединяет два словаря. Если ключ есть в обоих, решает pick. */
const both = (a = {}, b = {}, pick) => Object.fromEntries(keysOf(a, b).map((k) => [k, k in a && k in b ? pick(a[k], b[k], k) : k in a ? a[k] : b[k]]));

const first = (x, y) => Math.min(x, y);
const last = (x, y) => Math.max(x, y);

function scores(a, b) {
  const attempts = [...new Map([...(a.attempts ?? []), ...(b.attempts ?? [])].map((x) => [x.at, x])).values()].sort((x, y) => x.at - y.at).slice(-50);
  return { best: Math.max(a.best, b.best), last: attempts.at(-1)?.percent ?? a.last, passed: a.passed || b.passed, attempts };
}
const weight = (x) => x.right + x.wrong;

export function mergeProgress(a, b) {
  // После сброса или загрузки из файла старый прогресс с другого устройства не должен вернуться.
  const [ea, eb] = [a.epoch ?? 0, b.epoch ?? 0];
  if (ea !== eb) return structuredClone(ea > eb ? a : b);

  const steps = both(a.steps, b.steps, first);
  /** Код и место в уроке: берём то, что менялось позже. */
  const at = both(a.at, b.at, last);
  const newer = (name) => (x, y, k) => ((a.at?.[`${name}:${k}`] ?? 0) >= (b.at?.[`${name}:${k}`] ?? 0) ? x : y);
  const commands = new Map();
  for (const c of [...(a.commands ?? []), ...(b.commands ?? [])]) {
    const key = JSON.stringify([c.lesson, c.step, c.line]);
    const old = commands.get(key);
    commands.set(key, old && old.times >= c.times ? old : c);
  }
  return structuredClone({
    ...b,
    ...a,
    steps,
    skipped: Object.fromEntries(Object.entries(both(a.skipped, b.skipped, last)).filter(([k]) => !(k in steps))),
    quiz: both(a.quiz, b.quiz, scores),
    tests: both(a.tests, b.tests, scores),
    exams: both(a.exams, b.exams, scores),
    code: both(a.code, b.code, newer('code')),
    places: both(a.places, b.places, newer('place')),
    last: a.last && b.last ? newer('last')(a.last, b.last, '') : a.last ?? b.last ?? null,
    terms: both(a.terms, b.terms, (x, y) => (weight(x) > weight(y) || (weight(x) === weight(y) && x.due >= y.due) ? x : y)),
    mistakes: both(a.mistakes, b.mistakes, (x, y) => (x.times === y.times ? { ...x, fixed: x.fixed || y.fixed } : x.times > y.times ? x : y)),
    help: both(a.help, b.help, (x, y) => ({ hints: Math.max(x.hints, y.hints), solution: x.solution || y.solution })),
    commands: [...commands.values()].slice(-300),
    days: [...new Set([...(a.days ?? []), ...(b.days ?? [])])].sort().slice(-400),
    at,
  });
}

/** Одинаков ли прогресс. Порядок ключей не важен. */
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
export const sameProgress = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
