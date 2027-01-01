// Отчёт для разбора: файл progress-report.json и короткий текст для чата.
import { course, lessonById, stepById } from './content.js';
import { answerText, responseText } from './questions.js';
import { plain } from './markdown.js';
import { locale, t } from './i18n.js';
import { store } from './store.js';
import { STATUS, courseProgress, lessonProgress } from './progress.js';

/** Записывает ответ на вопрос: повторение терминов и, если ошибка, строку для отчёта. */
export function logAnswer(q, right, response) {
  store.recordTerms(q.terms, right);
  if (!q.id) return;
  if (right) {
    store.fixMistake(q.id);
    return;
  }
  const clean = (s) => String(s).replace(/`/g, '');
  store.recordMistake({
    id: q.id, lesson: q.lesson ?? '',
    topic: (q.terms ?? []).map((id) => course.terms.get(id)?.term).filter(Boolean).join(', '),
    q: clean(plain(q.q)) + (q.code ? `\n${[].concat(q.code).join('\n')}` : '') + (q.commands ? `\n${q.commands.join('\n')}` : ''),
    given: clean(responseText(q, response)), right: clean(answerText(q)),
  });
}

const lessonName = (id) => {
  const l = lessonById(id);
  return l ? `Урок ${l.number}. ${l.title}` : 'Тренажёр';
};
const stepName = (lesson, step) => stepById(lessonById(lesson), step)?.title ?? 'Тест';

const date = (at) => new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const testLine = (score) => (score ? `${score.passed ? 'пройден' : 'не пройден'}, лучший результат ${score.best}%, попыток ${score.attempts.length}` : 'не сдавался');

export function buildReport(now = new Date()) {
  const total = courseProgress();
  return {
    'Отчёт': 'Software Engineering',
    'Дата': now.toLocaleString(locale(), { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
    'Пройдено': `${total.done} из ${total.total} уроков (${total.percent}%)`,
    'Уроки': course.lessons.map((l) => {
      const p = lessonProgress(l);
      return {
        'Урок': `${l.number}. ${l.title}`,
        'Статус': p.status === 'none' ? 'не начат' : STATUS[p.status],
        'Сделано': `${p.percent}%`,
        'Шаги': `${p.doneSteps} из ${p.steps}`,
        'Пропущенные задания': p.skipped.map((s) => s.title),
        'Проверь себя': p.quiz ? `${p.quiz.last}%, лучший результат ${p.quiz.best}%` : 'не проходил',
        'Тест урока': testLine(store.test(l.id)),
        'Все попытки теста': (store.test(l.id)?.attempts ?? []).map((a) => `${date(a.at)}: ${a.percent}% (верно ${a.right} из ${a.total})`),
      };
    }),
    'Экзамены': course.exams.map((e) => ({ 'Экзамен': e.title, 'Результат': store.exam(e.id) ? `${store.exam(e.id).last}%, лучший ${store.exam(e.id).best}%` : 'не сдавался' })),
    'Ошибки в вопросах': Object.values(store.mistakes).map((m) => ({
      'Урок': lessonName(m.lesson), 'Тема': m.topic || 'общая', 'Вопрос': m.q, 'Ответ студента': m.given, 'Правильный ответ': m.right,
      'Сколько раз ошибся': m.times, 'Потом ответил верно': m.fixed ? 'да' : 'нет',
    })),
    'Команды, которые не получились с первой попытки': store.commands.map((c) => ({
      'Урок': lessonName(c.lesson), 'Шаг': stepName(c.lesson, c.step), 'Команда': c.line, 'Что пошло не так': c.say, 'Сколько раз': c.times,
    })),
    'Задачи, где понадобилась помощь': Object.entries(store.help).map(([key, h]) => {
      const [lesson, step] = key.split('/');
      return { 'Урок': lessonName(lesson), 'Задача': stepName(lesson, step), 'Подсказок': h.hints, 'Смотрел решение': h.solution ? 'да' : 'нет' };
    }),
  };
}

/** Короткий текст для чата. */
export function reportText(r) {
  const out = [`Отчёт о прогрессе, курс Software Engineering`, `Дата: ${r['Дата']}`, `Пройдено: ${r['Пройдено']}`, '', 'УРОКИ'];
  for (const l of r['Уроки']) out.push(`${l['Урок']}: ${l['Статус']}${l['Статус'] === 'не начат' ? '' : `, сделано ${l['Сделано']}, шаги ${l['Шаги']}, вопросы урока ${l['Проверь себя']}`}. Тест урока: ${l['Тест урока']}`, ...(l['Пропущенные задания'].length ? [`   пропущены задания: ${l['Пропущенные задания'].join('; ')}`] : []), ...(l['Все попытки теста'].length > 1 ? l['Все попытки теста'].map((a) => `   попытка ${a}`) : []));
  const exams = r['Экзамены'].filter((e) => e['Результат'] !== 'не сдавался');
  if (exams.length) out.push('', 'ЭКЗАМЕНЫ', ...exams.map((e) => `${e['Экзамен']}: ${e['Результат']}`));
  const wrong = r['Ошибки в вопросах'];
  out.push('', `ОШИБКИ В ВОПРОСАХ: ${wrong.length || 'нет'}`);
  wrong.forEach((m, i) => out.push(
    `${i + 1}) ${m['Урок']}. Тема: ${m['Тема']}`, `   Вопрос: ${m['Вопрос'].replace(/\n/g, '\n      ')}`, `   Ответ студента: ${m['Ответ студента'].replace(/\n/g, '\n      ')}`,
    `   Правильный ответ: ${m['Правильный ответ'].replace(/\n/g, '\n      ')}`, ...(m['Потом ответил верно'] === 'да' ? ['   Потом ответил верно.'] : []),
  ));
  const cmds = r['Команды, которые не получились с первой попытки'];
  out.push('', `КОМАНДЫ, КОТОРЫЕ НЕ ПОЛУЧИЛИСЬ С ПЕРВОЙ ПОПЫТКИ: ${cmds.length || 'нет'}`);
  cmds.forEach((c) => out.push(`- ${c['Команда']} (${c['Урок']}, «${c['Шаг']}»). ${c['Что пошло не так']}`));
  const help = r['Задачи, где понадобилась помощь'];
  out.push('', `ЗАДАЧИ, ГДЕ ПОНАДОБИЛАСЬ ПОМОЩЬ: ${help.length || 'нет'}`);
  help.forEach((h) => out.push(`- ${h['Урок']}, «${h['Задача']}»: подсказок ${h['Подсказок']}, решение ${h['Смотрел решение'] === 'да' ? 'открывал' : 'не открывал'}`));
  return out.map(t).join('\n');
}

/** Содержимое файла: понятный отчёт, а в самом конце данные, чтобы «Загрузить прогресс» всё восстановил. */
export const reportFile = (r) => JSON.stringify({ ...r, 'Данные для восстановления': store.export() }, null, 2);

export function restoreFrom(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error('Это не файл отчёта. Выбери progress-report.json, который скачала кнопка «Отчёт для разбора».');
  }
  store.import(file['Данные для восстановления']);
}
