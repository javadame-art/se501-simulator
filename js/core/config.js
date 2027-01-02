// Адрес службы курса на Cloudflare (папка server): напоминания и аккаунты. Если его убрать, их в приложении не видно.
const SERVICE = 'https://software-engineering-reminders.javadame.workers.dev';

// На своём компьютере служба выключена. Подставить её для проверки можно в адресе: http://localhost:8000/?service=http://localhost:8787
const page = typeof location === 'undefined' ? null : location; // в тестах страницы нет
const local = !page || /^(localhost|127\.)/.test(page.hostname);
export const service = local ? new URLSearchParams(page?.search).get('service') ?? '' : SERVICE;
