// Кирпичики окна настроек: раздел со значком и строка с переключателем.
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';

export const group = (name, title, ...content) => h('section.group-card', h('h3', h('span', icon(name, 20)), title), content);
export const setting = (label, note, checked, onchange) => h('label.setting', h('span', h('b', label), note ? h('small', note) : null), h('input.switch', { type: 'checkbox', role: 'switch', checked, onchange: (e) => onchange(e.target.checked) }));
