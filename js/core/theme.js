// Светлая и тёмная тема.
import { store } from './store.js';

export function applyTheme() {
  const { theme } = store.settings;
  const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#12171b' : '#fbfbf9');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
