// Автотесты движков. Запуск: npm test (или node --test tests/run.mjs)
// Контент проверяет отдельная команда: npm run check
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { outputOf, run } from '../js/sim/csharp/index.js';
import { buildFlow } from '../js/sim/csharp/flow.js';
import { World } from '../js/sim/world.js';
import { diagramXml, readDiagram, realUrl } from '../js/sim/drawio.js';
import { checkFlow, runFlow } from '../js/sim/flow-run.js';
import { strip } from '../js/sim/shell.js';
import { groupOf, isWorkspace, prepareWorld } from '../js/sim/practice-world.js';
import { localize, setLanguage, t } from '../js/core/i18n.js';
import { checkCode } from '../js/core/code-check.js';
import { partsOf } from '../js/core/content.js';
import { inline, parseMarkdown } from '../js/core/markdown.js';
import { setPronunciation, speechOf } from '../js/core/speech.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Одинаковые строки хранятся один раз, поэтому урок переводят всеми словарями сразу.
const shared = (code) => Object.assign({}, ...['ui.json', 'common.json', ...json('content/index.json').lessons.map((f) => `lessons/${f}`)].map((f) => json(`content/${code}/${f}`)));
const json = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

// ---------- C# ----------

const lines = (code, inputs = []) => {
  const r = run(code, { inputs });
  assert.equal(r.error ?? null, null, `${code}\n${r.error?.message}`);
  return outputOf(r).trimEnd().split('\n');
};
const code = (src, inputs = []) => run(src, { inputs }).error?.code;
const print = (...list) => list.map((e) => `Console.WriteLine(${e});`).join('\n');

test('C#: числа печатаются как в .NET', () => {
  assert.deepEqual(lines(print('0.1 + 0.2', '0.1m + 0.2m', '10 / 4', '10 / 4.0', '-7 / 2', '-7 % 3', '1e15', '0.1f')),
    ['0.30000000000000004', '0.3', '2', '2.5', '-3', '-1', '1E+15', '0.1']);
});
test('C#: преобразования и переполнение', () => {
  assert.deepEqual(lines(`int x = int.MaxValue; x++; long y = int.MaxValue; y++;\n${print('x', 'y', '(int)3.99', 'Convert.ToInt32(3.99)', 'Convert.ToInt32(2.5)', "'A' + 1", '"A" + 1 + 2', '1 + 2 + "A"', '$"{3.14159:F2} {true}"')}`),
    ['-2147483648', '2147483648', '3', '4', '2', '66', 'A12', '3A', '3.14 True']);
});
test('C#: циклы, break, continue, switch', () => {
  assert.deepEqual(lines('int s = 0; for (int i = 1; i <= 5; i++) { if (i % 2 == 0) continue; s += i; } Console.WriteLine(s);'), ['9']);
  assert.deepEqual(lines('int s = 0; int i = 1; do { s += i; i++; } while (i <= 3); Console.WriteLine(s);'), ['6']);
  assert.deepEqual(lines('int d = 6; switch (d) { case 6: case 7: Console.WriteLine("выходной"); break; default: Console.WriteLine("будни"); break; }'), ['выходной']);
});
test('C#: битовые операции не путаются со сравнением', () => {
  assert.deepEqual(lines(print('5 & 3', '5 | 3', '5 ^ 3', '5 << 1', '5 >> 1', '1 << 3 > 5', 'true & false')), ['1', '7', '6', '10', '2', 'True', 'False']);
  assert.deepEqual(lines('int x = 5; x &= 3; x |= 6; x ^= 2; x <<= 3; x >>= 1; x %= 7; Console.WriteLine(x);'), ['6']);
  assert.ok(code('double d = 2.5; Console.WriteLine(d & 1);'));
});
test('C#: ввод и полная программа', () => {
  const src = 'using System;\nnamespace A\n{\n    class Program\n    {\n        static void Main(string[] args)\n        {\n            int n = int.Parse(Console.ReadLine());\n            Console.WriteLine(n * 2);\n        }\n    }\n}';
  assert.deepEqual(lines(src, ['21']), ['42']);
});
test('C#: ошибки новичка дают настоящие коды компилятора', () => {
  const cases = [
    ['int a = 5', 'CS1002'], ['int a = 3.5;', 'CS0266'], ['string s = 5;', 'CS0029'], ['int a = "5";', 'CS0029'],
    ['int a; Console.WriteLine(a);', 'CS0165'], ['Console.Writeline(1);', 'CS0117'], ['int a = 1; int a = 2;', 'CS0128'],
    ['decimal d = 1.5;', 'CS0664'], ['int x = 1; if (x = 2) { }', 'CS0029'],
  ];
  for (const [src, want] of cases) assert.equal(code(src), want, src);
});
test('C#: ошибки во время работы и бесконечный цикл', () => {
  for (const [src, input] of [['int a = 0; Console.WriteLine(5 / a);', []], ['int n = int.Parse(Console.ReadLine());', ['abc']], ['while (true) { }', []]]) {
    const { error } = run(src, { inputs: input });
    assert.ok(error?.message && error.hint, src);
  }
});

test('C#: массивы', () => {
  assert.deepEqual(lines('int[] a = { 5, 2, 8 }; int max = a[0]; for (int i = 1; i < a.Length; i++) if (a[i] > max) max = a[i]; Console.WriteLine(max);'), ['8']);
  assert.deepEqual(lines('int[] a = new int[3]; a[1] = 4; a[1] += 3; a[2]++; Console.WriteLine(string.Join(" ", a)); Console.WriteLine(a);'), ['0 7 1', 'System.Int32[]']);
  assert.deepEqual(lines('string[] w = "б а в".Split(\' \'); Array.Sort(w); foreach (string s in w) Console.Write(s); Console.WriteLine(); foreach (var c in "ab") Console.WriteLine(c);'), ['абв', 'a', 'b']);
  assert.deepEqual(lines('int[,] m = { { 1, 2 }, { 3, 4 } }; int s = 0; for (int i = 0; i < m.GetLength(0); i++) for (int j = 0; j < m.GetLength(1); j++) s += m[i, j]; Console.WriteLine(s); Console.WriteLine(m.Length);'), ['10', '4']);
  assert.deepEqual(lines('double[] d = { 1, 2.5 }; decimal[] z = new decimal[2]; var v = new[] { 3, 1 }; Console.WriteLine(d.Sum()); Console.WriteLine(z[0]); Console.WriteLine(v.Average()); Console.WriteLine(v.Max()); int[] q = [7, 8]; Console.WriteLine(q[1]);'), ['3.5', '0', '2', '3', '8']);
});
test('C#: массив передаётся в метод по ссылке, число копией', () => {
  assert.deepEqual(lines('void F(int[] a, int n) { a[0] = 9; n = 9; } int[] x = { 1 }; int k = 1; F(x, k); Console.WriteLine(x[0] + " " + k);'), ['9 1']);
});
test('C#: методы, рекурсия, перегрузка, значения по умолчанию', () => {
  const src = 'using System;\nclass Program\n{\n    static int Max(int a, int b)\n    {\n        if (a > b) return a;\n        return b;\n    }\n    static double Max(double a, double b) => a > b ? a : b;\n    static void Hello(string name, int times = 2)\n    {\n        for (int i = 0; i < times; i++) Console.Write(name);\n        Console.WriteLine();\n    }\n    static void Main()\n    {\n        Console.WriteLine(Max(3, 7));\n        Console.WriteLine(Max(3, 7.5));\n        Hello("я");\n        Hello("я", 3);\n    }\n}';
  assert.deepEqual(lines(src), ['7', '7.5', 'яя', 'яяя']);
  assert.deepEqual(lines('long F(int n) { if (n <= 1) return 1; return n * F(n - 1); } Console.WriteLine(F(20));'), ['2432902008176640000']);
  assert.deepEqual(lines('int Fib(int n) => n < 2 ? n : Fib(n - 1) + Fib(n - 2); Console.WriteLine(Fib(15)); int S(int n) { if (n == 0) return 0; return n + S(n - 1); } Console.WriteLine(S(500));'), ['610', '125250']);
});
test('C#: список, Random, TryParse', () => {
  assert.deepEqual(lines('using System.Collections.Generic; List<int> l = new List<int>(); l.Add(3); l.Add(1); l.Insert(0, 7); l.Remove(3); l.Sort(); foreach (int x in l) Console.Write(x + ";"); Console.WriteLine(l.Count); var n = new List<string> { "a" }; Console.WriteLine(n[0] + n.Contains("b"));'), ['1;7;2', 'aFalse']);
  const dice = lines('Random r = new Random(); for (int i = 0; i < 50; i++) Console.WriteLine(r.Next(1, 7));').map(Number);
  assert.ok(dice.every((x) => x >= 1 && x <= 6) && new Set(dice).size > 3);
  assert.deepEqual(lines('if (int.TryParse(Console.ReadLine(), out int n)) Console.WriteLine(n + 1); else Console.WriteLine("не число"); bool ok = int.TryParse("x", out n); Console.WriteLine(ok + " " + n);', ['41']), ['42', 'False 0']);
});
test('C#: ошибки с массивами и методами', () => {
  const inClass = (methods, main) => `class Program { ${methods} static void Main() { ${main} } }`;
  const cases = [
    ['int[] a = new int[2]; string s = a[0];', 'CS0029'], ['int[] a = { 1, "2" };', 'CS0029'], ['int[] a = { 1 }; int x = a;', 'CS0029'], ['int x = 5; x[0] = 1;', 'CS0021'],
    ['string s = "abc"; s[0] = \'x\';', 'CS0200'], ['int[] a; a[0] = 1;', 'CS0165'], ['foreach (int x in 5) { }', 'CS1579'], ['int[] a = { 1 }; foreach (int x in a) x = 2;', 'CS1656'],
    ['int[] a = { 1 }; Console.WriteLine(a.Count);', 'CS1061'], ['int[5] a;', 'CS0270'],
    [inClass('static int F(int a) { if (a > 0) return 1; }', 'F(1);'), 'CS0161'], [inClass('static void F() { return 1; }', 'F();'), 'CS0127'], [inClass('static int F() { return "a"; }', 'F();'), 'CS0029'],
    [inClass('static int F(int a) { return a; }', 'F();'), 'CS7036'], [inClass('static int F(int a) { return a; }', 'F("1");'), 'CS1503'], [inClass('static void F() { Console.WriteLine(n); }', 'int n = 1; F();'), 'CS0103'],
    [inClass('int F() { return 1; }', 'F();'), 'CS0120'], ['G(1);', 'CS0103'], [inClass('static void F() { }', 'int x = F();'), 'CS0029'],
  ];
  for (const [src, want] of cases) assert.equal(code(src), want, src);
  assert.equal(code('int[] a = new int[3]; for (int i = 0; i <= a.Length; i++) a[i] = i;'), 'System.IndexOutOfRangeException');
  assert.equal(code('int F(int n) { return F(n + 1); } F(1);'), 'System.StackOverflowException');
  assert.equal(code('string[] a = new string[2]; Console.WriteLine(a[0].Length);'), 'System.NullReferenceException');
});
test('C#: стек, очередь и словарь ведут себя как в .NET', () => {
  assert.deepEqual(lines('var s = new Stack<int>(); s.Push(1); s.Push(2); s.Push(3); Console.WriteLine(s.Peek()); Console.WriteLine(s.Pop()); Console.WriteLine(string.Join(",", s)); Console.WriteLine(s.Count);'), ['3', '3', '2,1', '2']);
  assert.deepEqual(lines('var q = new Queue<string>(); q.Enqueue("a"); q.Enqueue("b"); Console.WriteLine(q.Dequeue() + q.Peek() + q.Count); foreach (var x in q) Console.WriteLine(x); Console.WriteLine(q.TryPeek(out string y) + y);'), ['ab1', 'b', 'Trueb']);
  assert.deepEqual(lines('var d = new Dictionary<string, int> { { "x", 1 } }; d["y"] = 2; d["x"] += 5; d["y"]++; foreach (var p in d) Console.WriteLine(p.Key + p.Value); Console.WriteLine(d.Count); Console.WriteLine(d.ContainsKey("z")); Console.WriteLine(string.Join(" ", d.Keys));'), ['x6', 'y3', '2', 'False', 'x y']);
  // Место удалённой записи занимает следующая новая: так устроен настоящий Dictionary.
  assert.deepEqual(lines('var d = new Dictionary<int, int>(); for (int i = 0; i < 5; i++) d[i] = i; d.Remove(1); d.Remove(3); d[7] = 7; Console.WriteLine(string.Join(" ", d.Keys));'), ['0 2 7 4']);
  const cases = [
    ['var s = new Stack<int>(); s.Pop();', 'System.InvalidOperationException'], ['var q = new Queue<int>(); q.Dequeue();', 'System.InvalidOperationException'],
    ['var d = new Dictionary<string, int>(); Console.WriteLine(d["a"]);', 'System.Collections.Generic.KeyNotFoundException'], ['var d = new Dictionary<string, int>(); d.Add("a", 1); d.Add("a", 2);', 'System.ArgumentException'],
    ['var l = new List<int> { 1, 2 }; foreach (int x in l) l.Add(x);', 'System.InvalidOperationException'],
    ['var s = new Stack<int>(); Console.WriteLine(s[0]);', 'CS0021'], ['var s = new Stack<int>(); s.Add(1);', 'CS1061'], ['var d = new Dictionary<string, int>(); d[5] = 1;', 'CS1503'],
    ['var d = new Dictionary<string, int>(); foreach (var p in d) p.Value = 5;', 'CS0200'], ['Dictionary<string> d = new();', 'CS0305'],
  ];
  for (const [src, want] of cases) assert.equal(code(src), want, src);
});
const MODULE = 'namespace Mekteb.Aletler;\npublic static class Riyaziyyat\n{\n    public static int Topla(int a, int b)\n        => a + b;\n    public static int Vur(int a, int b) { return Gizli(a) * b; }\n    private static int Gizli(int x) => x;\n}';
const project = (main, ...files) => run([{ name: 'Program.cs', text: main }, ...files.map(([name, text]) => ({ name, text }))]);
test('C#: несколько файлов, namespace, using, public и private', () => {
  assert.equal(outputOf(project('using Mekteb.Aletler;\nConsole.WriteLine(Riyaziyyat.Topla(2, 3));\nConsole.WriteLine(Riyaziyyat.Vur(4, 5));', ['Riyaziyyat.cs', MODULE])), '5\n20\n');
  assert.equal(outputOf(project('Console.WriteLine(Mekteb.Aletler.Riyaziyyat.Topla(2, 3));', ['Riyaziyyat.cs', MODULE])), '5\n');
  assert.deepEqual(lines('Console.WriteLine(A.F(2));\nstatic class A { public static int F(int x) => B.G(x) + 1; }\nstatic class B { public static int G(int x) { return x * 10; } }'), ['21']);
  const cases = [
    ['Console.WriteLine(Riyaziyyat.Topla(2, 3));', 'CS0103', 1], ['using Mekteb.Aletler;\nConsole.WriteLine(Riyaziyyat.Gizli(2));', 'CS0122', 2], ['using Mekteb.Aletler;\nConsole.WriteLine(Topla(2, 3));', 'CS0103', 2],
    ['using Mekteb.Aletler;\nConsole.WriteLine(Riyaziyyat.Bol(2, 3));', 'CS0117', 2], ['using Mekteb.Alet;\nConsole.WriteLine(1);', 'CS0234', 1],
  ];
  for (const [src, want, line] of cases) {
    const { error } = project(src, ['Riyaziyyat.cs', MODULE]);
    assert.deepEqual([error.code, error.file, error.line], [want, 'Program.cs', line], src);
  }
  assert.equal(code('static class A { }\nConsole.WriteLine(1);'), 'CS8803');
  assert.equal(code('int k = 5;\nConsole.WriteLine(A.F());\nstatic class A { public static int F() => k; }'), 'CS8801');
  // Ошибка показывает строку в том файле, где она случилась.
  const crash = project('Console.WriteLine(1);\nConsole.WriteLine(A.F(0));', ['A.cs', 'static class A\n{\n    public static int F(int x)\n    {\n        return 5 / x;\n    }\n}']);
  assert.deepEqual([crash.error.file, crash.error.line, crash.error.code], ['A.cs', 5, 'System.DivideByZeroException']);
});
test('Визуализатор: шаги внутри метода и массив в таблице переменных', () => {
  const src = 'int Sum(int[] a)\n{\n    int s = 0;\n    foreach (int x in a) s += x;\n    return s;\n}\nint[] n = { 4, 6 };\nint r = Sum(n);\nn[1] = 0;';
  const r = run(src, { trace: true });
  assert.equal(r.error, null);
  const inside = r.steps.filter((s) => s.method === 'Sum');
  assert.match(inside[0].note, /Заходим в метод/);
  assert.match(inside.at(-1).note, /возвращает.*10/);
  assert.deepEqual(inside.at(-1).vars.map((v) => v.name), ['a', 's']);
  const last = r.steps.at(-2);
  assert.deepEqual(last.vars.find((v) => v.name === 'n').items, ['4', '0']);
  assert.deepEqual(last.vars.find((v) => v.name === 'n').changedItems, [1]);
  assert.match(last.note, /n\[1\]/);
  const ids = new Set(buildFlow(r.program, src).nodes.map((n) => n.id));
  for (const s of r.steps) assert.ok(ids.has(s.node), `${s.node}: ${s.note}`);
});

// ---------- Терминал, Git, GitHub ----------

const session = (world, ...commands) => {
  let last = [];
  for (const c of commands) last = world.act(c).lines.map(strip);
  return last.join('\n');
};

test('Git: от init до push', () => {
  const w = new World();
  session(w, 'git config --global user.name "Аня"', 'git config --global user.email "a@example.com"', 'mkdir homework', 'cd homework');
  assert.match(session(w, 'git status'), /not a git repository/);
  session(w, 'git init', 'echo "Привет" > notes.txt');
  assert.match(session(w, 'git status'), /Untracked files/);
  session(w, 'git add notes.txt');
  assert.match(session(w, 'git status'), /Changes to be committed/);
  session(w, 'git commit -m "Первый"');
  assert.match(session(w, 'git status'), /nothing to commit, working tree clean/);
  session(w, { do: 'repo', name: 'homework' }, 'git remote add origin https://github.com/student/homework.git');
  assert.match(session(w, 'git push'), /no upstream branch/);
  assert.match(session(w, 'git push -u origin main'), /main -> main/);
});
test('Git: конфликт слияния и его решение', () => {
  const w = new World();
  session(w, 'git config --global user.name "Аня"', 'git config --global user.email "a@example.com"', 'mkdir p', 'cd p', 'git init', 'echo "1" > a.txt', 'git add .', 'git commit -m "1"',
    'git switch -c x', 'echo "X" > a.txt', 'git commit -am "x"', 'git switch main', 'echo "Y" > a.txt', 'git commit -am "y"');
  assert.match(session(w, 'git merge x'), /CONFLICT/);
  assert.match(session(w, 'cat a.txt'), /<<<<<<< HEAD[\s\S]*=======[\s\S]*>>>>>>> x/);
  session(w, 'echo "XY" > a.txt', 'git add a.txt', 'git commit -m "Решил конфликт"');
  assert.match(session(w, 'git status'), /working tree clean/);
  assert.match(session(w, 'git log --oneline'), /Решил конфликт/);
});
// Репозиторий с одним коммитом и копией на учебном GitHub.
const onHub = (...more) => {
  const w = new World();
  session(w, { do: 'config', name: 'Аня', email: 'a@example.com' }, 'mkdir p', 'cd p', 'git init', 'echo "1" > a.txt', 'git add .', 'git commit -m "Первый"',
    { do: 'repo', name: 'p' }, 'git remote add origin https://github.com/student/p.git', 'git push -u origin main', ...more);
  return w;
};
test('Git: stash прячет и возвращает изменения', () => {
  const w = onHub('echo "2" >> a.txt');
  session(w, 'git stash');
  assert.match(session(w, 'git status'), /working tree clean/);
  assert.match(session(w, 'git stash list'), /stash@\{0\}/);
  session(w, 'git stash pop');
  assert.match(session(w, 'cat a.txt'), /1\n2/);
  assert.match(session(w, 'git stash list'), /Ничего не отложено/);
});
test('Git: amend меняет последний коммит, revert добавляет новый', () => {
  const w = onHub('echo "2" > a.txt', 'git commit -am "Опичатка"', 'git commit --amend -m "Опечатка"');
  assert.equal(session(w, 'git log --oneline').split('\n').length, 2);
  assert.doesNotMatch(session(w, 'git log --oneline'), /Опичатка/);
  session(w, 'git revert HEAD');
  assert.equal(session(w, 'git log --oneline').split('\n').length, 3);
  assert.equal(session(w, 'cat a.txt').trim(), '1');
});
test('Git: cherry-pick берёт один коммит, log --graph рисует ветки', () => {
  const w = onHub('git switch -c x', 'echo "б" > b.txt', 'git add .', 'git commit -m "б"', 'echo "в" > c.txt', 'git add .', 'git commit -m "в"', 'git switch main', 'git cherry-pick x~1');
  assert.match(session(w, 'ls'), /b\.txt/);
  assert.doesNotMatch(session(w, 'ls'), /c\.txt/);
  session(w, 'git merge x');
  assert.match(session(w, 'git log --oneline --graph'), /\|\\/);
});
test('GitHub: Squash оставляет один коммит, Fixes #1 закрывает задачу', () => {
  const w = onHub({ do: 'issue', repo: 'student/p', title: 'Поиск' }, 'git switch -c f', 'echo "1" > f.txt', 'git add .', 'git commit -m "раз"', 'echo "2" > f.txt', 'git commit -am "два"', 'git push -u origin f',
    { do: 'pull', repo: 'student/p', head: 'f', title: 'Поиск', body: 'Fixes #1' }, { do: 'merge', repo: 'student/p', method: 'squash' }, 'git switch main', 'git pull');
  assert.equal(session(w, 'git log --oneline').split('\n').length, 2);
  assert.ok(w.check({ check: 'issue', repo: 'p', open: false }));
  assert.ok(w.check({ check: 'pull', repo: 'p', state: 'merged', method: 'squash' }));
});
test('GitHub: вход по SSH-ключу и команда gh', () => {
  const w = onHub();
  assert.match(session(w, 'ssh -T git@github.com'), /denied/i);
  session(w, 'ssh-keygen -t ed25519 -C "a@example.com"', { do: 'sshkey', path: '~/.ssh/id_ed25519.pub', title: 'Ноутбук' });
  assert.match(session(w, 'ssh -T git@github.com'), /successfully authenticated/);
  assert.match(session(w, 'gh repo create demo --public'), /gh auth login/);
  session(w, 'gh auth login', 'gh repo create demo --public');
  assert.ok(w.check({ check: 'ghRepo', repo: 'demo', private: false }));
});
test('Терминал: опечатка в команде получает подсказку', () => {
  assert.match(session(new World(), 'gti status'), /git/);
});
test('Терминал: Tab дописывает команду', () => {
  const w = new World();
  session(w, 'mkdir homework');
  assert.match(JSON.stringify(w.shell.complete('cd homew')), /homework/);
});

test('Пропуск: возврат к пропущенному шагу не засчитывает его сам', () => {
  const lesson = json('content/lessons/02-git.json');
  lesson.steps = lesson.sections.flatMap((s) => s.steps);
  let checked = 0;
  for (const step of lesson.steps.filter(isWorkspace)) {
    const next = groupOf(lesson, step)[groupOf(lesson, step).indexOf(step) + 1];
    if (!next) continue;
    const saved = prepareWorld(lesson, next, null).snapshot(); // перешли дальше, решение шага проиграно
    assert.ok(saved.done.includes(step.id));
    const back = prepareWorld(lesson, step, structuredClone(saved));
    assert.ok(!step.practice.goals.every((g) => back.check(g)), step.id);
    checked++;
  }
  assert.ok(checked > 10);
});

// ---------- draw.io ----------

const SUM = {
  nodes: ['n1 terminal Başla', 'n2 io OXU N', 'n3 process S = 0; i = 1', 'n4 decision i ≤ N ?', 'n5 process S ← S + i', 'n6 process i ← i + 1', 'n7 io YAZ S @450,380', 'n8 terminal Son @450,465'],
  edges: ['n1>n2', 'n2>n3', 'n3>n4', 'n4>n5:Bəli', 'n5>n6', 'n6>n4', 'n4>n7:Xeyr:right', 'n7>n8'],
};
test('draw.io: схема со словами преподавателя считает верно', () => {
  const w = new World();
  session(w, { do: 'draw', ...SUM });
  assert.deepEqual(runFlow(w.diagram.graph, ['4']).output, ['10']);
  assert.ok(w.check({ check: 'drawn', tests: [{ input: [10], numbers: [55] }], need: { decision: 1 } }));
  assert.ok(!w.check({ check: 'drawn', tests: [{ input: [10], numbers: [54] }] }));
  assert.ok(!checkFlow({ ...w.diagram.graph, edges: w.diagram.graph.edges.map((e) => ({ ...e, label: '' })) }, { tests: [{ input: [4], numbers: [10] }] }).ok, 'без подписей ромб не проходит');
});
test('draw.io: файл .drawio записывается, читается и открывается по ссылке', () => {
  const w = new World();
  session(w, 'mkdir ~/schemes', { do: 'draw', ...SUM });
  const { graph } = w.diagram;
  const xml = diagramXml(graph, 'сумма');
  const back = readDiagram(xml);
  assert.deepEqual(back.nodes.map((n) => [n.shape, n.text]), graph.nodes.map((n) => [n.shape, n.text]));
  assert.deepEqual(back.edges.map((e) => [e.label, e.exit]), graph.edges.map((e) => [e.label, e.exit]));
  assert.deepEqual(runFlow(back, ['4']).output, ['10']);
  assert.match(realUrl(xml), /^https:\/\/app\.diagrams\.net\//);
  assert.ok(!w.check({ check: 'diagram', path: '~/schemes/sum.drawio' }), 'пока не сохранено');
  session(w, { do: 'saveDiagram', path: '~/schemes/sum.drawio' }, { do: 'exportDiagram', path: '~/schemes/sum.png' });
  assert.ok(w.check({ check: 'diagram', path: '~/schemes/sum.drawio', tests: [{ input: [4], numbers: [10] }] }));
  assert.ok(w.check({ check: 'file', path: '~/schemes/sum.png', contains: 'image' }));
  const again = new World(structuredClone(w.snapshot()));
  assert.ok(again.check({ check: 'drawn', tests: [{ input: [4], numbers: [10] }] }), 'лист не теряется после перезагрузки');
});

// ---------- Озвучка ----------

for (const code of ['ru', 'az']) test(`Озвучка (${code}): браузер и generate_audio.py готовят один и тот же текст`, (t) => {
  const python = ['python3', 'python'].find((name) => spawnSync(name, ['--version']).status === 0);
  if (!python) return t.skip('Python не установлен');
  const r = spawnSync(python, ['tools/generate_audio.py', '--print-texts', '--lang', code], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(r.status, 0, r.stderr);
  const fromPython = JSON.parse(r.stdout);
  setLanguage(code);
  setPronunciation(json(code === 'ru' ? 'content/pronunciation.json' : `content/${code}/pronunciation.json`));
  for (const file of json('content/index.json').lessons) {
    const lesson = localize(json(`content/lessons/${file}`), code === 'ru' ? {} : shared(code));
    for (const step of lesson.sections.flatMap((s) => s.steps)) {
      const text = step.voice ?? [`${step.title}.`, ...parseMarkdown(step.text).map(speechOf)].filter(Boolean).join('\n');
      assert.equal([].concat(text).join('\n'), fromPython[`${lesson.id}/${step.id}`], `${lesson.id}/${step.id}`);
    }
  }
  setLanguage('ru');
  setPronunciation(json('content/pronunciation.json'));
});

// ---------- Вопросы без подсказок в самих вариантах ----------

test('Тест: ответ не угадывается по длине варианта и по номеру строки', () => {
  const words = {};
  for (const f of ['ui.json', 'common.json', ...json('content/index.json').lessons.map((f) => `lessons/${f}`)]) Object.assign(words, json(`content/az/${f}`));
  const found = [];
  const walk = (x) => {
    if (x && typeof x === 'object') {
      if (x.type === 'choice' || x.type === 'bug') found.push(x);
      Object.values(x).forEach(walk);
    }
  };
  json('content/index.json').lessons.forEach((f) => walk(json(`content/lessons/${f}`)));
  for (const tr of [(s) => s, (s) => words[s] ?? s]) {
    const list = found.filter((q) => q.type === 'choice');
    for (const [name, best] of [['самый длинный', Math.max], ['самый короткий', Math.min]]) {
      const hit = list.reduce((sum, q) => {
        const sizes = q.options.map((o) => tr(o).replace(/[`*]/g, '').length);
        const pick = sizes.flatMap((n, i) => (n === best(...sizes) ? [i] : []));
        return sum + (pick.includes(q.answer) ? 1 / pick.length : 0);
      }, 0);
      assert.ok(hit / list.length < 0.33, `${name}: ${Math.round((hit / list.length) * 100)}%`);
    }
  }
  const bugs = found.filter((q) => q.type === 'bug').map((q) => q.line);
  assert.ok(Math.max(...bugs.map((n) => bugs.filter((m) => m === n).length)) / bugs.length < 0.4);
});
test('Проверка кода: верный ответ с лишним текстом получает понятное пояснение', () => {
  const practice = { tests: [{ input: ['4'], output: 'чётное' }] };
  const src = (text) => `${text}\nint n = int.Parse(Console.ReadLine());\nif (n % 2 == 0) Console.WriteLine("чётное"); else Console.WriteLine("нечётное");`;
  assert.equal(checkCode(src(''), practice).ok, true);
  const r = checkCode(src('Console.WriteLine("Введи число:");'), practice);
  assert.equal(r.ok, false);
  assert.match(r.results[0].say, /лишний текст/);
});
test('GitHub: Pull Request засчитывается, только если старые строки файла на месте', () => {
  const make = (command) => {
    const w = new World();
    w.run([{ do: 'repo', owner: 'teacher', name: 'list', files: { 'names.txt': ['Мурад', 'Лейла'] }, message: 'Список' }, { do: 'fork', repo: 'teacher/list' }, 'git clone https://github.com/student/list.git', 'cd list', 'git switch -c me', command, 'git add .', 'git commit -m "Имя"', 'git push -u origin me', { do: 'pull', repo: 'teacher/list', head: 'student:me', title: 'Имя' }]);
    return w.check({ check: 'pullFile', repo: 'teacher/list', file: 'names.txt', contains: ['Мурад', 'Лейла'] });
  };
  assert.equal(make('echo "Анна" >> names.txt'), true);
  assert.equal(make('echo "Анна" > names.txt'), false);
});

// ---------- Дорожка курса ----------

test('Части урока: не больше пяти шагов, ни один шаг не потерян, порядок прежний', () => {
  for (const f of json('content/index.json').lessons) {
    const lesson = json(`content/lessons/${f}`);
    const parts = partsOf(lesson);
    assert.ok(parts.every((p) => p.steps.length >= 1 && p.steps.length <= 5), f);
    assert.deepEqual(parts.flatMap((p) => p.steps.map((x) => x.id)), lesson.sections.flatMap((x) => x.steps.map((y) => y.id)));
    assert.ok(lesson.sections.every((x) => x.steps.every((y) => !/^part-\d+$/.test(y.id) && y.id !== 'quiz')), 'эти имена заняты экранами урока');
  }
});

// ---------- Перевод ----------

test('Уроки открываются по порядку, пройденный не закрывается, режим админа открывает все', async () => {
  globalThis.addEventListener ??= () => {};
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const { assemble, course } = await import('../js/core/content.js');
  const { gate, openLessons, trail } = await import('../js/core/progress.js');
  const { store } = await import('../js/core/store.js');
  const before = { ...course };
  const lesson = (id) => ({ id, title: id, sections: [{ title: 'a', steps: [{ id: 's1' }, { id: 's2' }] }], quiz: {} });
  Object.assign(course, assemble(['a', 'b', 'c'].map(lesson)));
  const open = () => [...openLessons()].map((l) => l.id).join('');
  const finish = (id) => {
    store.markDone(id, 's1');
    store.markDone(id, 's2');
    store.saveScore('quiz', id, 100, 70);
  };
  try {
    assert.equal(open(), 'a');
    store.markDone('a', 's1');
    store.markSkipped('a', 's2');
    store.saveScore('quiz', 'a', 100, 70);
    assert.equal(open(), 'a', 'пропущенное задание не открывает следующий урок');
    assert.equal(trail().now.lesson.id, 'a', 'дорожка ведёт к пропущенному, а не в закрытый урок');
    finish('a');
    assert.equal(open(), 'ab');
    finish('c');
    assert.equal(open(), 'abc', 'пройденный урок остаётся открытым');
    assert.equal(gate().id, 'b');
    store.reset();
    store.set('admin', true);
    assert.equal(open(), 'abc');
  } finally {
    store.set('admin', false);
    store.reset();
    Object.assign(course, before);
  }
});

test('Перевод: строки интерфейса с подстановкой, цвет терминала и склеенные предложения', () => {
  setLanguage('az', { 'Шаг {0} из {1}': 'Addım {0} / {1}', 'Готово': 'Hazırdır', 'Осталось вопросов: {0}': 'Qalan sual: {0}', 'Нет ветки {0}.{1}': '{0} branch-ı yoxdur.{1}', 'Возможно, нужна {0}.': 'Yəqin ki, {0} lazımdır.' });
  assert.equal(t('Шаг 2 из 20'), 'Addım 2 / 20');
  assert.equal(t(' Готово '), ' Hazırdır ');
  assert.equal(t('\u0001h\u0002Готово\u0003'), '\u0001h\u0002Hazırdır\u0003');
  assert.equal(t('Нет ветки main. Возможно, нужна master.'), 'main branch-ı yoxdur. Yəqin ki, master lazımdır.');
  assert.equal(t('Готово. Готово'), 'Готово. Hazırdır', 'чего нет в словаре, остаётся на русском');
  assert.equal(inline('Готово'), 'Hazırdır');
  setLanguage('ru');
  assert.equal(t('Готово'), 'Готово');
});
test('Перевод: в словарях совпадают подстановки, термины и столбцы таблиц', () => {
  const files = ['ui.json', 'common.json', ...json('content/index.json').lessons.map((f) => `lessons/${f}`)];
  const marks = (s) => [...(s.match(/\{\{\w+\}\}|\{\d\}/g) ?? []), ...[...s.matchAll(/\[\[([^\]|]+)/g)].map((m) => m[1])].sort();
  for (const f of files) {
    for (const [from, to] of Object.entries(json(`content/az/${f}`))) {
      assert.deepEqual(marks(to), marks(from), `${f}: ${from}`);
      if (from.startsWith('| ')) assert.equal(to.split('|').length, from.split('|').length, `${f}: ${from}`);
    }
  }
});

// ---------- Документация ----------

test('README: пример урока совпадает с шаблоном', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8').replace(/\r/g, '');
  const example = /<summary><b>Показать весь файл<\/b><\/summary>\s*```json\n([\s\S]*?)\n```\n\n<\/details>/.exec(readme)?.[1];
  assert.deepEqual(JSON.parse(example), json('content/lessons/_template.json'));
});
test('Текст урока: код внутри жирного и звёздочки внутри кода', () => {
  const plain = (text) => inline(text).replaceAll(' class="w"', '');
  assert.equal(plain('**Условие `n > 0`**: и `**важно**`'), '<strong>Условие <code>n &gt; 0</code></strong>: и <code>**важно**</code>');
  assert.equal(plain('*курсив* и `*.log`, `a * b * c`'), '<em>курсив</em> и <code>*.log</code>, <code>a * b * c</code>');
});

test('Код в тексте: одна команда или один путь это всегда одна рамка', () => {
  assert.equal(inline('`../photos/sea.jpg`'), '<code class="w">../photos/sea.jpg</code>');
  assert.equal(inline('`git clone https://github.com/student/homework.git`'), '<code>git clone https://github.com/student/homework.git</code>');
});

// ---------- Прогресс с двух устройств ----------
const { mergeProgress, sameProgress } = await import('../js/core/merge.js');
const score = (best, at, passed = best >= 70) => ({ best, last: best, passed, attempts: [{ at, percent: best, right: 1, total: 2 }] });
const phone = {
  steps: { 'git/a': 10, 'git/b': 20 }, skipped: { 'git/c': 5 }, quiz: { git: score(40, 1) }, tests: {}, exams: {}, code: { 'x/1': 'старый', 'x/2': 'только здесь' }, places: { git: 'b' }, last: { lesson: 'git', step: 'b' },
  terms: { commit: { box: 2, right: 3, wrong: 1, due: 9 } }, mistakes: { q1: { times: 2, fixed: false } }, commands: [{ lesson: 'git', step: 'a', line: 'gti', times: 1 }], help: { 'git/a': { hints: 2, solution: false } }, days: ['2027-01-01'], at: { 'code:x/1': 1, 'last:': 5, 'place:git': 5 }, epoch: 0,
};
const mac = {
  steps: { 'git/a': 30, 'git/c': 40 }, skipped: {}, quiz: { git: score(90, 2) }, tests: { git: score(80, 3) }, exams: {}, code: { 'x/1': 'новый' }, places: { git: 'c' }, last: { lesson: 'git', step: 'c' },
  terms: { commit: { box: 0, right: 1, wrong: 1, due: 3 } }, mistakes: { q1: { times: 2, fixed: true } }, commands: [{ lesson: 'git', step: 'a', line: 'gti', times: 4 }], help: { 'git/a': { hints: 0, solution: true } }, days: ['2027-01-02'], at: { 'code:x/1': 7, 'last:': 9, 'place:git': 9 }, epoch: 0,
};
test('Прогресс с двух устройств: ничего не пропадает', () => {
  const all = mergeProgress(phone, mac);
  assert.deepEqual(all.steps, { 'git/a': 10, 'git/b': 20, 'git/c': 40 });
  assert.deepEqual(all.skipped, {}); // пропущенное на телефоне сделано на компьютере
  assert.equal(all.quiz.git.best, 90);
  assert.equal(all.quiz.git.passed, true);
  assert.equal(all.quiz.git.attempts.length, 2);
  assert.deepEqual(all.code, { 'x/1': 'новый', 'x/2': 'только здесь' });
  assert.deepEqual(all.last, { lesson: 'git', step: 'c' });
  assert.equal(all.terms.commit.right, 3);
  assert.equal(all.mistakes.q1.fixed, true);
  assert.deepEqual(all.commands.map((c) => c.times), [4]);
  assert.deepEqual(all.help['git/a'], { hints: 2, solution: true });
  assert.deepEqual(all.days, ['2027-01-01', '2027-01-02']);
});
test('Прогресс с двух устройств: порядок не важен, повтор ничего не меняет', () => {
  const all = mergeProgress(phone, mac);
  assert.ok(sameProgress(all, mergeProgress(mac, phone)));
  assert.ok(sameProgress(all, mergeProgress(all, phone)));
  assert.ok(sameProgress(all, mergeProgress(mac, all)));
  assert.ok(!sameProgress(all, phone));
});
test('Прогресс с двух устройств: сброшенное не возвращается', () => {
  const clean = { steps: {}, epoch: 100 };
  assert.deepEqual(mergeProgress(phone, clean).steps, {});
  assert.deepEqual(mergeProgress(clean, phone).steps, {});
});
