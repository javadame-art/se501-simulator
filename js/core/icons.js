// Иконки одного стиля: линия 1.8, сетка 24.
const PATHS = {
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  up: 'M12 19V6M6 11l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  menu: 'M4 7h16M4 12h16M4 17h16',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 010 6M18 6.5a8 8 0 010 11',
  pause: 'M9 5.5v13M15 5.5v13',
  play: 'M8 5.5l10 6.5-10 6.5z',
  stop: 'M7 7h10v10H7z',
  hint: 'M9.5 17.5h5M10.5 20.5h3M12 3.5a6 6 0 00-3.4 10.9c.6.5.9 1.1.9 1.8h5c0-.7.3-1.3.9-1.8A6 6 0 0012 3.5z',
  key: 'M14.5 9.5a4.5 4.5 0 10-3.2 4.3L13 15.5h2v2h2v2h3v-3l-5.6-5.6a4.5 4.5 0 00.1-1.4zM8.5 8.5h.01',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2.5v2M12 19.5v2M4.2 4.2l1.5 1.5M18.3 18.3l1.5 1.5M2.5 12h2M19.5 12h2M4.2 19.8l1.5-1.5M18.3 5.7l1.5-1.5',
  moon: 'M19.5 14A8 8 0 019.9 4.5a8 8 0 109.6 9.5z',
  gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19 12a7 7 0 00-.1-1.3l2-1.5-2-3.4-2.3.9a7 7 0 00-2.2-1.3L14 3h-4l-.4 2.4a7 7 0 00-2.2 1.3l-2.3-.9-2 3.4 2 1.5a7 7 0 000 2.6l-2 1.5 2 3.4 2.3-.9a7 7 0 002.2 1.3L10 21h4l.4-2.4a7 7 0 002.2-1.3l2.3.9 2-3.4-2-1.5c.1-.4.1-.900.1-1.3z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  terminal: 'M4 5h16v14H4zM7.5 9.5l3 2.5-3 2.5M12.5 15h4',
  folder: 'M3.5 6.5h6l2 2.5h9v10h-17z',
  file: 'M6 3.5h8l4 4v13H6zM14 3.5v4h4',
  branch: 'M7 4v16M7 14c5 0 9-1 9-6M7 6.5a2 2 0 100-4 2 2 0 000 4zM7 21.5a2 2 0 100-4 2 2 0 000 4zM16 8.5a2 2 0 100-4 2 2 0 000 4z',
  code: 'M8.5 7L4 12l4.5 5M15.5 7l4.5 5-4.5 5',
  flow: 'M8 3.5h8v4H8zM12 7.5V11M12 11l4 3.5-4 3.5-4-3.5zM12 18v3',
  steps: 'M4 19h4v-4h4v-4h4V7h4',
  reset: 'M5 12a7 7 0 107-7 7.5 7.5 0 00-5.5 2.5M6 3.5v4h4',
  search: 'M11 5a6 6 0 100 12 6 6 0 000-12zM15.5 15.5L20 20',
  plus: 'M12 5v14M5 12h14',
  copy: 'M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4',
  star: 'M12 4l2.5 5.2 5.7.8-4.1 4 1 5.7L12 17l-5.1 2.7 1-5.7-4.1-4 5.7-.8z',
  fork: 'M7 6.5v2.5c0 1.5 1 2.5 2.5 2.5h5c1.5 0 2.5-1 2.5-2.5V6.5M12 11.5V17M7 6.5a2 2 0 100-4 2 2 0 000 4zM17 6.5a2 2 0 100-4 2 2 0 000 4zM12 21a2 2 0 100-4 2 2 0 000 4z',
  pull: 'M7 7v10M17 17V9.5a3 3 0 00-3-3h-3M13 4l-2.5 2.5L13 9M7 7a2 2 0 100-4 2 2 0 000 4zM7 21a2 2 0 100-4 2 2 0 000 4zM17 21a2 2 0 100-4 2 2 0 000 4z',
  issue: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8.5v4M12 15.5h.01',
  tag: 'M4 4h7.5l8.5 8.5-7.5 7.5L4 11.5zM8 8h.01',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3',
  trash: 'M5 7h14M9.5 7V4.5h5V7M7 7l1 13h8l1-13',
  edit: 'M5 19l1-4L16.5 4.5l3 3L9 18z',
  bell: 'M6.5 16.5V11a5.5 5.5 0 0111 0v5.5l1.5 2H5zM10.5 21h3',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  book: 'M5 4.5h11a3 3 0 013 3V20H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h11',
  home: 'M4 11l8-7 8 7v9h-5.5v-5.5h-5V20H4z',
  link: 'M10 14l4-4M8.5 11.5L6 14a3 3 0 004 4l2.5-2.5M15.5 12.5L18 10a3 3 0 00-4-4l-2.5 2.5',
  zoomin: 'M12 6v12M6 12h12',
  zoomout: 'M6 12h12',
};

export function icon(name, size = 20) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, class: `icon icon-${name}`, 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name] ?? '');
  svg.append(path);
  return svg;
}
