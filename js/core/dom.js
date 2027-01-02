// Маленькие помощники для сборки интерфейса без фреймворка.
import { lang, t } from './i18n.js';
import { icon } from './icons.js';
import { dragDown, leave, leaveDialog } from './motion.js';

const SPOKEN = ['title', 'aria-label', 'placeholder', 'alt', 'label'];

/** h('button.primary', { onclick }, 'Текст') создаёт элемент. */
export function h(spec, props, ...children) {
  if (props instanceof Node || typeof props !== 'object' || Array.isArray(props)) {
    children.unshift(props);
    props = null;
  }
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'html') el.innerHTML = value;
    else if (key === 'class') el.className = `${el.className} ${value}`.trim();
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key in el && !['list', 'form', 'role'].includes(key) && typeof value !== 'string') el[key] = value;
    else if (key === 'value') el.value = value;
    else el.setAttribute(key, value === true ? '' : SPOKEN.includes(key) ? t(value) : value);
  }
  add(el, children);
  return el;
}

export function add(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(t(String(c))));
  }
  return el;
}

export function fill(el, ...children) {
  el.replaceChildren();
  return add(el, children);
}

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Кнопка с иконкой. */
export function button(label, { icon: name, kind = '', onclick, title, disabled, type = 'button', ...rest } = {}) {
  return h(`button.btn${kind ? `.${kind.split(' ').join('.')}` : ''}`, { type, onclick, title, disabled, 'aria-label': label ? undefined : title, ...rest }, name && icon(name), label && h('span', label));
}

/** Короткое сообщение внизу экрана. */
export function toast(text, kind = '', action = null) {
  let box = document.querySelector('.toasts');
  if (!box) {
    box = h('div.toasts', { role: 'status', 'aria-live': 'polite', popover: 'manual' });
    document.body.append(box);
  }
  // popover держит сообщение поверх открытых окон.
  if (box.showPopover) {
    if (box.matches(':popover-open')) box.hidePopover();
    box.showPopover();
  }
  while (box.children.length > 1) box.firstChild.remove();
  const el = h('div.toast', { class: `${kind} ${action ? 'act' : ''}` }, h('span', text), action);
  box.append(el);
  setTimeout(() => {
    leave(el, { to: { opacity: 0, transform: 'translateY(14px) scale(.96)' }, duration: 240 });
  }, action ? 12000 : 2600);
}

/** Окно поверх страницы. Возвращает функцию закрытия. */
export function dialog({ title, head, foot, kind = '', hue, body, actions = [], wide = false, full = false, onclose }) {
  const el = h('dialog.dialog', { class: `${kind} ${wide ? 'wide' : ''} ${full ? 'full' : ''}`, 'aria-label': title, style: hue === undefined ? null : `--hue:${hue}` });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    onclose?.();
    leaveDialog(el, () => el.close());
  };
  el.addEventListener('close', () => {
    el.remove();
    if (!closed) onclose?.(); // окно закрыли переходом на другую страницу
    closed = true;
  });
  add(el, [
    // Внимание сразу на заголовке, а не на крестике: вокруг него телефон рисовал синий круг.
    h('header', head ?? h('h2', { tabindex: '-1', autofocus: true }, title), button('', { icon: 'close', kind: 'quiet round', title: 'Закрыть', onclick: close })),
    h('div.dialog-body', body),
    foot ? h('footer', foot) : actions.length ? h('footer', actions.map((a) => button(a.label, { kind: a.kind, onclick: () => (a.onclick?.() === false ? null : close()) }))) : null,
  ]);
  el.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  el.addEventListener('mousedown', (e) => {
    if (e.target === el) close();
  });
  if (kind.includes('sheet')) dragDown(el, el.firstChild, close);
  document.body.append(el);
  el.showModal();
  return close;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Скопировано', 'ok');
  } catch {
    toast('Браузер не дал скопировать. Выдели текст и нажми Ctrl+C.', 'bad');
  }
}

/** Отдать человеку файл. На телефоне через «Поделиться»: там есть «Сохранить в Файлы». */
export function saveFile(name, data, type) {
  const file = new File([data], name, { type });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] }).catch((e) => e.name !== 'AbortError' && toast('Телефон не дал сохранить файл. Попробуй ещё раз.', 'bad'));
    return;
  }
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const plural = (n, one, few, many) => {
  if (lang() !== 'ru') return `${n} ${t(one)}`; // в азербайджанском после числа слово не меняется
  const [a, b] = [Math.abs(n) % 10, Math.abs(n) % 100];
  return `${n} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
};

export function shuffle(list, random = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
