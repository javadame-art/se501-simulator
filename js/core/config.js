// Адрес службы курса на Cloudflare (папка server): напоминания и аккаунты. Пока он пустой, их в приложении не видно.
const SERVICE = '';

// На своём компьютере службу можно подставить для проверки: http://localhost:8000/?service=http://localhost:8787
const local = typeof location !== 'undefined' && /^(localhost|127\.)/.test(location.hostname);
export const service = (local && new URLSearchParams(location.search).get('service')) || SERVICE;
