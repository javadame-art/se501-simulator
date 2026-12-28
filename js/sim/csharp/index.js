// Точка входа симулятора C#: разбор, проверка и запуск.
import { CsError } from './errors.js';
import { filesOf, joinFiles, parse } from './parser.js';
import { check } from './checker.js';
import { execute } from './interpreter.js';

/**
 * Собирает программу. Возвращает { program } или { error }.
 * input: текст одного файла или список файлов проекта [{ name, text }].
 */
export function compile(input) {
  const src = joinFiles(input);
  try {
    if (!src.trim()) throw new CsError('Код пустой. Напиши программу и запусти её.');
    return { program: check(parse(input)), src };
  } catch (error) {
    if (error instanceof CsError) return { error: inFile(error, input), src };
    throw error;
  }
}

// Строки всех файлов пронумерованы подряд. Возвращает ошибке номер строки в её файле и имя этого файла.
function inFile(error, input) {
  let { line } = error;
  for (const f of filesOf(input)) {
    const n = f.text.split('\n').length;
    if (line <= n) return Object.assign(error, { line, file: f.name });
    line -= n;
  }
  return error;
}

/** Собирает и выполняет программу. inputs: строки, которые «введёт» пользователь. */
export function run(input, options = {}) {
  const { program, error, src } = compile(input);
  if (error) return { pieces: [], steps: [], vars: [], warnings: [], error, needInput: false };
  const result = execute(program, { ...options, src });
  if (result.error) inFile(result.error, input);
  return { ...result, program, warnings: program.warnings };
}

/** Весь вывод программы одной строкой, без введённых данных. */
export function outputOf(result) {
  let text = '';
  for (const p of result.pieces) {
    if (p.k === 'clear') text = '';
    else if (p.k === 'out') text += p.text;
  }
  return text;
}
