// Проверка контента. Запуск: node tools/check-content.mjs
// Перевод на азербайджанский: node tools/check-content.mjs --lang az
// Проигрывает решения всех заданий, считает ответы на все вопросы и ищет термины без вопросов.
// Ошибки (✖) нужно исправить, предупреждения (▲) показывают, что стоит дополнить.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemble } from '../js/core/content.js';
import { localize } from '../js/core/i18n.js';
import { parseMarkdown, termsIn } from '../js/core/markdown.js';
import { checkCode } from '../js/core/code-check.js';
import { answerOf, answerText, instantiate, isRight, shellWorld, traceRows } from '../js/core/questions.js';
import { buildWorld, isWorkspace } from '../js/sim/practice-world.js';
import { describe } from '../js/sim/world.js';
import { compile } from '../js/sim/csharp/index.js';
import { buildFlow } from '../js/sim/csharp/flow.js';
import { checkFlow } from '../js/sim/flow-run.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content');
const errors = [];
const warnings = [];
const ci = Boolean(process.env.GITHUB_ACTIONS);
const err = (where, text) => errors.push(`${where}: ${text}`);
const warn = (text) => warnings.push(text);
const attempt = (where, fn) => {
  try {
    return fn();
  } catch (e) {
    err(where, e.message);
    return null;
  }
};
const read = (file) => {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) {
    err(file, 'файл не найден. Проверь имя в content/index.json');
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (e) {
    err(file, `ошибка записи JSON: ${e.message}`);
    return null;
  }
};

// ---------- Перевод ----------
// С ключом --lang az те же проверки проходит переведённый курс: решения, ответы и примеры тоже переведены.
const code = process.argv.includes('--lang') ? process.argv[process.argv.indexOf('--lang') + 1] : null;
let words = {};
const russian = /[А-Яа-яЁё]/;
const missing = new Set();
const seen = new Set();
const source = read;
const common = code ? { ...source(`${code}/ui.json`), ...source(`${code}/common.json`) } : {};
const collect = (value) => {
  if (typeof value === 'string' && russian.test(value)) (value in words ? seen : missing).add(value);
  else if (value && typeof value === 'object') Object.values(value).forEach(collect);
};
const translated = (file) => {
  const data = source(file);
  if (!code || !data) return data;
  // Сайт загружает урок вместе с его словарём, поэтому всё нужное должно лежать в нём или в общих словарях.
  const own = `${code}/${file}`;
  words = { ...common, ...(file.startsWith('lessons/') && fs.existsSync(path.join(root, own)) ? source(own) : {}) };
  collect(data);
  return localize(data, words);
};

const index = translated('index.json');
const lessons = index.lessons.map((f) => translated(`lessons/${f}`)).filter(Boolean);
for (const f of fs.readdirSync(path.join(root, 'lessons'))) {
  if (f.endsWith('.json') && !f.startsWith('_') && !index.lessons.includes(f)) warn(`Файл lessons/${f} лежит в папке, но не записан в content/index.json: на сайте его не видно.`);
}
const extra = translated('glossary.json')?.terms ?? [];
const { terms, questions } = assemble(lessons, extra);
const ids = new Set();
const stats = { steps: 0, practices: 0, questions: 0, tests: 0 };

// ---------- Вопросы ----------
const TYPES = ['choice', 'input', 'order', 'bug', 'match', 'status', 'output', 'count', 'code', 'shell'];
function checkQuestion(where, q0, lesson) {
  if (!TYPES.includes(q0.type)) return err(where, `неизвестный тип вопроса «${q0.type}»`);
  if (!q0.q) err(where, 'нет текста вопроса (поле q)');
  if (q0.step && !lesson.steps.some((s) => s.id === q0.step)) err(where, `шага ${q0.step} в уроке нет`);
  for (const t of q0.terms ?? []) if (!terms.has(t)) err(where, `термина «${t}» нет в глоссарии`);
  // Вопрос со случайными значениями проверяем несколько раз.
  for (let i = 0; i < (q0.vars ? 6 : 1); i++) {
    const q = instantiate(q0);
    if (/\{\{\w+\}\}/.test(JSON.stringify(q))) return err(where, 'осталась незаполненная подстановка {{…}}');
    attempt(where, () => {
      answerText(q);
      switch (q.type) {
        case 'choice':
          if (new Set(q.options).size !== q.options.length) err(where, `одинаковые варианты ответа: ${q.options.join(' / ')}`);
          for (const a of [].concat(q.answer)) if (!q.options[a]) err(where, `правильный ответ ${a} не попадает в список вариантов`);
          break;
        case 'input': if (!isRight(q, [].concat(q.answer)[0])) err(where, 'правильный ответ не проходит проверку'); break;
        case 'order': if (new Set(q.items).size !== q.items.length) err(where, 'в списке для порядка есть одинаковые строки'); break;
        case 'bug': if (!(q.line >= 1 && q.line <= [].concat(q.code).length)) err(where, 'строки с ошибкой нет в коде'); break;
        case 'match': if (new Set(q.pairs.map((p) => p[1])).size !== q.pairs.length) err(where, 'объяснения в парах повторяются'); break;
        case 'status': if (answerOf(q).includes('none')) err(where, `файл не найден: ${answerOf(q).join(', ')}`); break;
        case 'output': case 'count': if (!isRight(q, answerOf(q))) err(where, 'ответ не проходит проверку'); break;
        case 'code': checkSolution(where, q); break;
        case 'shell': {
          const w = shellWorld(q);
          if (q.goals.every((g) => w.check(g))) err(where, 'задача выполнена ещё до начала');
          w.run(q.solution);
          q.goals.forEach((g) => w.check(g) || err(where, `решение не выполняет цель «${g.label}»`));
          break;
        }
        default:
      }
    });
    if (errors.length > 60) return undefined;
  }
  return undefined;
}
function checkSolution(where, p) {
  const code = [].concat(p.solution).join('\n');
  const r = checkCode(code, p);
  if (r.error) err(where, `решение не собирается, строка ${r.error.line}: ${r.error.message}`);
  r.rules.forEach((t) => err(where, `решение нарушает правило: ${t}`));
  r.results.filter((t) => !t.ok).forEach((t) => err(where, `решение на входе [${t.input}] вывело «${t.actual.trim()}», ожидалось «${t.expected}». ${t.error?.message ?? t.say}`));
  if (p.starter && checkCode([].concat(p.starter).join('\n'), p).ok) err(where, 'начальный код уже проходит проверку');
}

// ---------- Уроки ----------
for (const lesson of lessons) {
  const L = `Урок ${lesson.number} (${lesson.id})`;
  for (const key of ['id', 'number', 'title', 'summary', 'sections', 'quiz']) if (lesson[key] === undefined) err(L, `нет поля ${key}`);
  if (!/^[a-z0-9-]+$/.test(lesson.id) || lesson.id.includes('--')) err(L, 'id может состоять только из маленьких английских букв, цифр и дефисов');
  if (ids.has(lesson.id)) err(L, 'такой id уже есть у другого урока');
  ids.add(lesson.id);
  const seen = new Set();
  for (const step of lesson.steps) {
    const W = `${L}, шаг ${step.id}`;
    stats.steps++;
    if (seen.has(step.id)) err(W, 'id шага повторяется');
    seen.add(step.id);
    if (!/^[a-z0-9-]+$/.test(step.id) || step.id.includes('--') || step.id === 'quiz') err(W, 'неподходящий id шага');
    for (const src of [step.text, step.practice?.task, step.practice?.review].filter(Boolean)) {
      for (const t of termsIn(src)) if (!terms.has(t)) err(W, `ссылка на термин [[${t}]], которого нет в глоссарии`);
      for (const b of parseMarkdown(src)) {
        if (b.type !== 'code' || !['csharp', 'flow'].includes(b.lang)) continue;
        const { program, error } = compile(b.code);
        if (b.flags.includes('err')) {
          if (!error) err(W, 'пример помечен err, но собирается без ошибок');
        } else if (error && !b.flags.includes('plain')) err(W, `пример кода не собирается, строка ${error.line}: ${error.message}`);
        else if (program) attempt(W, () => buildFlow(program, b.code));
      }
    }
    if (step.demo) {
      const { error } = compile([].concat(step.demo.code).join('\n'));
      if (error) err(W, `код демонстрации не собирается: ${error.message}`);
    }
    const p = step.practice;
    if (!p) continue;
    stats.practices++;
    switch (p.type) {
      case 'workspace':
        attempt(W, () => {
          const world = buildWorld(lesson, step);
          if (p.goals.every((g) => world.check(g))) err(W, 'задание выполнено ещё до начала');
          else if (!p.final) p.goals.forEach((g) => !g.after && world.check(g) && warn(`${W}: цель «${g.label}» выполнена ещё до начала. Добавь "after": true, чтобы она ждала предыдущие.`));
          for (const a of p.solution) {
            describe(a);
            const r = world.act(a);
            if (!r.ok) throw new Error(`команда решения «${a}» не сработала: ${r.lines.join(' / ')}`);
            // Промежуточные цели засчитываются по ходу дела, как на сайте.
            p.goals.forEach((g, i) => {
              g.met ||= !p.final && (!g.after || p.goals.slice(0, i).every((x) => x.met)) && world.check(g);
            });
          }
          p.goals.forEach((g) => {
            if (!g.met && (!p.final || !world.check(g))) err(W, `решение не выполняет цель «${g.label}»`);
            delete g.met;
          });
        });
        break;
      case 'code': attempt(W, () => checkSolution(W, p)); break;
      case 'flow':
        attempt(W, () => {
          const r = checkFlow(p.solution, p);
          r.issues.forEach((i) => err(W, i.text));
          r.results.filter((t) => !t.ok).forEach((t) => err(W, `схема-решение на входе [${t.input}]: ${t.error?.message ?? t.actual}, ожидалось ${t.expected}`));
          const { error } = compile([].concat(p.solutionCode).join('\n'));
          if (error) err(W, `solutionCode не собирается: ${error.message}`);
        });
        break;
      case 'trace': attempt(W, () => {
        const { rows } = traceRows(p.code, p.input ?? [], p.counter, p.sums ?? ['sum'], p.loop ?? 0);
        if (!rows.length || rows.some((r) => r.counter === '' || r.sums.includes(''))) err(W, 'таблица не заполняется: проверь имена counter и sums');
      }); break;
      case 'questions': p.questions.forEach((q, i) => checkQuestion(`${W}, вопрос ${i + 1}`, q, lesson)); break;
      default: err(W, `неизвестный тип практики «${p.type}»`);
    }
  }
  for (const hw of lesson.homework ?? []) if (!lesson.steps.some((s) => s.id === hw.step)) err(L, `домашнее задание «${hw.title}» ссылается на шаг ${hw.step}, которого нет`);
  for (const t of lesson.glossary ?? []) if (t.step && !lesson.steps.some((s) => s.id === t.step)) err(L, `термин ${t.id} ссылается на шаг ${t.step}, которого нет`);
  (lesson.quiz?.questions ?? []).forEach((q, i) => {
    stats.questions++;
    checkQuestion(`${L}, вопрос урока ${i + 1}`, q, lesson);
  });
  if (!lesson.test) warn(`${L}: нет отдельного теста (поле test).`);
  else {
    const { size = 8, questions: bank } = lesson.test;
    bank.forEach((q, i) => {
      stats.tests++;
      checkQuestion(`${L}, тест, вопрос ${i + 1}`, q, lesson);
      if (!q.step) warn(`${L}, тест, вопрос ${i + 1}: не указан шаг урока (step), ссылка в разборе поведёт в начало.`);
    });
    if (bank.length < size * 2) warn(`${L}: в банке теста ${bank.length} вопросов на ${size} в одном тесте. Нужно минимум ${size * 2}.`);
  }
}

// ---------- Тренажёр, экзамены, шпаргалка ----------
const trainer = translated('trainer.json') ?? { templates: [], tasks: [] };
for (const q of [...trainer.templates, ...trainer.tasks.map((t) => ({ ...t, type: 'code' }))]) {
  const lesson = lessons.find((l) => l.id === q.lesson);
  if (!lesson) err(`Тренажёр, ${q.id}`, `урока ${q.lesson} нет`);
  else checkQuestion(`Тренажёр, ${q.id}`, q, lesson);
}
for (const q of trainer.oral ?? []) if (!ids.has(q.lesson) || !q.q || !q.a) err(`Тренажёр, «${q.q}»`, 'нужны поля lesson, q и a');
for (const e of translated('exams.json')?.exams ?? []) {
  for (const id of e.lessons) if (!ids.has(id)) err(`Экзамен ${e.id}`, `урока ${id} нет`);
  for (const p of e.practice ?? []) if (!lessons.find((l) => l.id === p.lesson)?.steps.some((s) => s.id === p.step)) err(`Экзамен ${e.id}`, `шага ${p.step} нет`);
}
translated('cheatsheet.json');
source(code ? `${code}/pronunciation.json` : 'pronunciation.json');

// ---------- Можно ли угадать ответ, не зная урока ----------
const plain = (s) => String(s).replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/[`*]/g, '');
const all = lessons.flatMap((l) => [['вопрос урока', l.quiz?.questions], ['тест, вопрос', l.test?.questions], ...l.steps.map((s) => [`шаг «${s.title}», вопрос`, s.practice?.questions])].flatMap(([kind, list]) => (list ?? []).map((q, i) => ({ q, where: `Урок ${l.number}, ${kind} ${i + 1}` }))));
const choices = all.filter(({ q }) => q.type === 'choice' && !Array.isArray(q.answer));
let byLength = 0;
for (const { q, where } of choices) {
  const sizes = q.options.map((o) => plain(o).length);
  const own = sizes[q.answer];
  const rest = Math.max(...sizes.filter((_, i) => i !== q.answer));
  if (own >= rest) byLength += 1 / sizes.filter((n) => n === own).length;
  if (own - rest >= 6 && own > rest * 1.25) warn(`${where}: правильный ответ заметно длиннее остальных, его видно без знаний. «${plain(q.options[q.answer]).slice(0, 50)}»`);
}
const share = Math.round((byLength / Math.max(1, choices.length)) * 100);
if (choices.length > 40 && share > 35) warn(`Если всегда выбирать самый длинный вариант, угадывается ${share}% вопросов. Должно быть около 25%.`);
const bugs = all.filter(({ q }) => q.type === 'bug').map(({ q }) => q.line);
for (const line of new Set(bugs)) {
  const n = bugs.filter((x) => x === line).length;
  if (bugs.length > 10 && n / bugs.length > 0.4) warn(`Ошибка слишком часто стоит в строке ${line}: ${n} из ${bugs.length} вопросов.`);
}

// ---------- Термины без вопросов ----------
const asked = new Set([...questions, ...lessons.flatMap((l) => [...(l.test?.questions ?? []), ...l.steps.flatMap((s) => s.practice?.questions ?? [])])].flatMap((q) => q.terms ?? []));
const silent = [...terms.values()].filter((t) => !asked.has(t.id));
if (silent.length) warn(`Термины без вопросов (${silent.length}): ${silent.map((t) => `${t.term} [${t.id}]`).join(', ')}`);
for (const t of terms.values()) if (t.lesson && !t.step) warn(`Термин ${t.id}: не указан шаг, где он объясняется.`);

// Перевод: чего не хватает и что осталось от старых уроков.
if (code) {
  if (missing.size) warn(`Без перевода осталось строк: ${missing.size}. Они покажутся на русском. Например: ${[...missing].slice(0, 5).map((m) => `«${m.slice(0, 60)}»`).join(', ')}`);
  for (const f of ['common.json', ...index.lessons.map((n) => `lessons/${n}`)]) {
    const old = Object.keys(source(`${code}/${f}`)).filter((k) => !seen.has(k));
    if (old.length) warn(`${code}/${f}: ${old.length} строк больше не встречаются в уроках, их можно удалить. Например: «${old[0].slice(0, 60)}»`);
  }
}

for (const w of warnings) console.log(ci ? `::warning::${w}` : `▲ ${w}`);
for (const e of errors) console.log(ci ? `::error::${e}` : `✖ ${e}`);
console.log(`\nУроков: ${lessons.length}, шагов: ${stats.steps}, практик: ${stats.practices}, терминов: ${terms.size}, вопросов в уроках: ${stats.questions}, вопросов в тестах: ${stats.tests}.`);
console.log(errors.length ? `Ошибок: ${errors.length}.` : 'Ошибок нет, все решения проходят проверку.');
process.exitCode = errors.length ? 1 : 0;
