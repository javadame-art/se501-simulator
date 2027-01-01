// Адреса страниц: #home, #lesson-git--first-commit, #glossary.
// Только буквы, цифры и дефисы: такие адреса работают на любом хостинге.
let handler = () => {};
let current = null;

export const go = (name, ...parts) => {
  location.hash = parts.length ? `${name}-${parts.join('--')}` : name;
};
export const href = (name, ...parts) => `#${parts.length ? `${name}-${parts.join('--')}` : name}`;

export function parse(hash) {
  const text = decodeURIComponent(hash.replace(/^#/, '')) || 'home';
  const m = /^(lesson|test|glossary)-(.+)$/.exec(text);
  if (!m) return { name: text, parts: [] };
  return { name: m[1], parts: m[2].split('--') };
}

export function startRouter(fn) {
  handler = fn;
  addEventListener('hashchange', () => route());
  route();
}
export function route(force = false) {
  const next = location.hash;
  if (!force && next === current) return;
  current = next;
  // Кнопка «Назад» в браузере не должна оставлять открытое окно поверх новой страницы.
  for (const d of document.querySelectorAll('dialog[open]:not(.leaving)')) d.close();
  handler(parse(next));
}
