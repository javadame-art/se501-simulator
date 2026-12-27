// Автопроверка программ студента на наборах входных данных.
import { compile, outputOf, run } from '../sim/csharp/index.js';

/** Числа из текста по порядку: «Сумма: 14» → [14]. */
export function numbersIn(text) {
  return [...text.matchAll(/\d+(?:\.\d+)?/g)].map((m) => {
    const before = text.slice(Math.max(0, m.index - 2), m.index);
    return /(^|[^\p{L}\d)])-$/u.test(before) || before === '-' ? -Number(m[0]) : Number(m[0]);
  });
}
const clean = (text) => text.split('\n').map((l) => l.trimEnd()).join('\n').trim();
const asText = (v) => (Array.isArray(v) ? v.join('\n') : String(v));
const lastNumbers = (text, want) => {
  const got = numbersIn(text).slice(-want.length);
  return got.length === want.length && got.every((n, i) => Math.abs(n - want[i]) < 1e-6);
};

export function matchOutput(test, output) {
  if (test.output !== undefined) return clean(output) === clean(asText(test.output));
  if (test.numbers) return lastNumbers(output, test.numbers);
  if (test.contains) return [].concat(test.contains).every((c) => output.toLowerCase().includes(String(c).toLowerCase()));
  return true;
}
/** Ответ верный, но рядом выведено что-то ещё, например вопрос «Введи число:». */
const hasExtra = (test, output) => test.output !== undefined && output.trim() !== '' && `\n${clean(output)}`.endsWith(`\n${clean(asText(test.output))}`);
export function expectedText(test) {
  if (test.output !== undefined) return asText(test.output);
  if (test.numbers) return test.numbers.join(', ');
  return [].concat(test.contains ?? []).join(', ');
}

/**
 * practice: { tests: [...], rules: { must: [{ re, say }], mustNot: [{ re, say }] } }
 * Возвращает { ok, error, rules: [тексты нарушений], results: [{ input, expected, actual, ok, say }] }.
 */
export function checkCode(src, practice) {
  const { error } = compile(src);
  if (error) return { ok: false, error, rules: [], results: [] };
  const bare = src.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
  const rules = [
    ...(practice.rules?.must ?? []).filter((r) => !new RegExp(r.re, r.raw ? 'm' : '').test(r.raw ? src : bare)),
    ...(practice.rules?.mustNot ?? []).filter((r) => new RegExp(r.re).test(bare)),
  ].map((r) => r.say);
  const results = (practice.tests ?? []).map((raw) => {
    const test = withExpectation(raw, practice);
    const r = run(src, { inputs: test.input ?? [] });
    const actual = outputOf(r);
    if (r.error) return { ...base(test), actual, ok: false, error: r.error };
    if (r.needInput) return { ...base(test), actual, ok: false, say: `Программа ждёт больше значений, чем есть в условии. По условию вводится: ${(test.input ?? []).length}.` };
    const ok = matchOutput(test, actual);
    if (ok && (test.input ?? []).length > r.usedInputs) return { ...base(test), actual, ok: false, say: 'Программа прочитала не все данные. Проверь, сколько раз вызван Console.ReadLine().' };
    const slip = ok ? null : (test.mistakes ?? []).find((m) => matchOutput(m, actual));
    return { ...base(test), actual, ok, say: slip?.say ?? (ok ? '' : hasExtra(test, actual) ? 'Ответ верный, но перед ним на экран вышел лишний текст. Оставь только то, что просят в условии.' : actual.trim() ? '' : 'Программа ничего не вывела. Добавь Console.WriteLine(…).') };
  });
  return { ok: !rules.length && results.every((r) => r.ok), rules, results };
}
// Если в тесте записан только ввод, ожидаемый результат считает программа-решение.
function withExpectation(test, practice) {
  if (test.output !== undefined || test.numbers || test.contains) return test;
  const last = outputOf(run(asText(practice.solution), { inputs: test.input ?? [] })).trim().split('\n').at(-1);
  const numbers = numbersIn(last);
  return numbers.length ? { ...test, numbers } : { ...test, contains: [last] };
}
const base = (t) => ({ input: t.input ?? [], expected: expectedText(t), title: t.title ?? '' });
