// Запускай после любых изменений: npm run files. Делает три списка:
// 1) content/outline.json и content/<язык>/outline.json: оглавление курса, с ним сайт открывается быстро;
// 2) files.json: все файлы сайта с отпечатками, по нему телефон узнаёт, что докачать.
// 3) программы для index.html: браузер загружает их все сразу, а не по цепочке.
// Ключ --check ничего не пишет, только говорит, свежие ли списки.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemble } from '../js/core/content.js';
import { LANGUAGES, localize } from '../js/core/i18n.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const FOLDERS = ['css', 'js', 'content', 'assets/fonts', 'assets/icons'];
const SINGLE = ['index.html', 'manifest.webmanifest', 'audio/manifest.json'];
const LIMIT = 500; // МБ: половина от предела GitHub Pages

const hash = (data) => createHash('sha256').update(data).digest('hex').slice(0, 16);
const walk = (dir) => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
const all = (dir) => readdirSync(join(root, dir), { withFileTypes: true }).filter((e) => !['.git', 'node_modules'].includes(e.name)).flatMap((e) => (e.isDirectory() ? all(join(dir, e.name)) : [join(dir, e.name)]));

const read = (path) => JSON.parse(readFileSync(join(root, 'content', path), 'utf8'));
/** Оглавление: названия уроков, шагов, заданий и терминов без самих текстов. */
function makeOutline(code) {
  const { lessons: names, ...index } = read('index.json');
  const own = code === 'ru' ? '' : `${code}/`;
  const words = (file) => (own && existsSync(join(root, 'content', own, file)) ? read(own + file) : {});
  const common = { ...words('ui.json'), ...words('common.json') };
  const lessons = names.map((file) => localize(read(`lessons/${file}`), { ...common, ...words(`lessons/${file}`) }));
  const { terms } = assemble(lessons);
  return `${JSON.stringify({
    ...localize(index, common),
    lessons: lessons.map(({ id, number, title, summary, sections, homework, glossary, quiz, test }, i) => ({
      file: names[i], id, number, title, summary,
      sections: sections.map((s) => ({ title: s.title, steps: s.steps.map((x) => ({ id: x.id, title: x.title })) })),
      homework, glossary: glossary?.map((g) => ({ id: g.id, term: g.term, step: terms.get(g.id).step })), quiz: quiz && {}, test: test && {},
    })),
  }, null, 1)}\n`;
}

/** index.html со списком всех программ, которые подключает js/app.js. */
function makePage() {
  const found = new Set();
  const visit = (path) => {
    if (found.has(path)) return;
    found.add(path);
    for (const [, next] of readFileSync(join(root, path), 'utf8').matchAll(/^(?:import|export)\b[^;]*?from\s+'(\.[^']+)'/gm)) visit(posix.join(posix.dirname(path), next));
  };
  visit('js/app.js');
  const links = [...found].slice(1).sort().map((p) => `<link rel="modulepreload" href="${p}">\n`).join('');
  return readFileSync(join(root, 'index.html'), 'utf8').replace(/(<!-- modules -->\n)[\s\S]*?(<!-- \/modules -->)/, (_, a, b) => a + links + b);
}

/** Текст files.json и вес всего сайта в байтах. */
export function makeFiles() {
  const files = {};
  for (const path of [...SINGLE, ...FOLDERS.flatMap(walk)].filter((p) => !/\/[_.][^/]*$|\.txt$/.test(p)).sort()) {
    const data = readFileSync(join(root, path));
    files[path] = [hash(data), data.length];
  }
  const text = `{\n  "version": "${hash(JSON.stringify(files))}",\n  "files": {\n${Object.entries(files).map(([p, v]) => `    "${p}": ${JSON.stringify(v)}`).join(',\n')}\n  }\n}\n`;
  return { text, total: all('.').reduce((a, p) => a + readFileSync(join(root, p)).length, 0) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const put = (path, text) => {
    if (existsSync(join(root, path)) && readFileSync(join(root, path), 'utf8') === text) return;
    if (!check) return writeFileSync(join(root, path), text);
    console.error(`${path} устарел: на сайте изменения не появятся. Выполни npm run files и сделай commit.`);
    process.exitCode = 1;
  };
  for (const code of Object.keys(LANGUAGES)) put(`content/${code === 'ru' ? '' : `${code}/`}outline.json`, makeOutline(code));
  put('index.html', makePage());
  const { text, total } = makeFiles();
  put('files.json', text);
  const mb = total / 1e6;
  console.log(`Весь сайт: ${mb.toFixed(1)} МБ из 1000 возможных на GitHub Pages.`);
  if (mb > LIMIT) {
    console.error(`Сайт тяжелее ${LIMIT} МБ. Пора вынести озвучку или видео в отдельный репозиторий.`);
    process.exitCode = 1;
  }
}
