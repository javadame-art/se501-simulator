// Точка входа симулятора C#: разбор, проверка и запуск.
import { CsError } from './errors.js';
import { parse } from './parser.js';
import { check } from './checker.js';
import { execute } from './interpreter.js';

/** Собирает программу. Возвращает { program } или { error }. */
export function compile(src) {
  try {
    if (!src.trim()) throw new CsError('Код пустой. Напиши программу и запусти её.');
    return { program: check(parse(src)), src };
  } catch (error) {
    if (error instanceof CsError) return { error, src };
    throw error;
  }
}

/** Собирает и выполняет программу. inputs: строки, которые «введёт» пользователь. */
export function run(src, options = {}) {
  const { program, error } = compile(src);
  if (error) return { pieces: [], steps: [], vars: [], warnings: [], error, needInput: false };
  return { ...execute(program, { ...options, src }), program, warnings: program.warnings };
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
