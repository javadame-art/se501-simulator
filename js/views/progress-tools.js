// Отчёт, перенос и сброс прогресса. Кнопки стоят в настройках.
import { button, copyText, dialog, fill, h, saveFile, toast } from '../core/dom.js';
import { buildReport, reportFile, reportText, restoreFrom } from '../core/report.js';
import { go } from '../core/router.js';
import { store } from '../core/store.js';
import { applyTheme } from '../core/theme.js';

export const progressTools = () => h('div.row.start',
  button('Отчёт для разбора', { icon: 'file', kind: 'glass small', onclick: makeReport }),
  button('Загрузить прогресс', { icon: 'up', kind: 'glass small', onclick: loadProgress }),
  button('Сбросить прогресс', { icon: 'reset', kind: 'quiet small', onclick: resetProgress }));

function makeReport() {
  const report = buildReport();
  const text = reportText(report);
  const file = () => saveFile('progress-report.json', reportFile(report), 'application/json');
  const phone = matchMedia('(pointer:coarse)').matches && Boolean(navigator.canShare);
  if (!phone) file();
  copyText(text);
  dialog({ title: 'Отчёт готов', wide: true, body: [
    h('p', phone ? 'Нажми «Сохранить файл» и выбери «Сохранить в Файлы»: из этого файла можно вернуть весь прогресс. А текст отчёта уже скопирован, его можно вставить в чат.' : 'Файл progress-report.json скачивается, а этот текст уже в буфере обмена. Вставь его в чат сочетанием Ctrl+V.'),
    h('textarea.field.mono', { rows: 14, readOnly: true, 'aria-label': 'Текст отчёта', value: text }),
  ], actions: [{ label: phone ? 'Сохранить файл' : 'Скачать ещё раз', onclick: () => (file(), false) }, { label: 'Скопировать ещё раз', onclick: () => (copyText(text), false) }, { label: 'Готово', kind: 'primary' }] });
}

function loadProgress() {
  const input = h('input', { type: 'file', accept: '.json,application/json' });
  const note = h('p', { role: 'status' });
  const close = dialog({ title: 'Загрузить прогресс', body: [
    h('p', 'Выбери файл progress-report.json с другого устройства. Прогресс на этом устройстве заменится тем, что в файле.'),
    h('label.drop', input, h('span', 'Выбрать файл')), note,
  ], actions: [{ label: 'Отмена' }] });
  input.addEventListener('change', async () => {
    try {
      restoreFrom(await input.files[0].text());
      close();
      applyTheme();
      toast('Прогресс восстановлен', 'ok');
      go('home');
      dispatchEvent(new Event('app:refresh'));
    } catch (e) {
      note.className = 'bad-text';
      fill(note, e.message);
    }
  });
}

function resetProgress() {
  dialog({ title: 'Сбросить прогресс?', body: h('p', 'Пройденные шаги, результаты тестов и твой код удалятся на этом устройстве. Вернуть их можно только из файла отчёта, поэтому сначала скачай его.'), actions: [
    { label: 'Отмена' },
    { label: 'Сбросить всё', kind: 'danger', onclick: () => {
      store.reset();
      toast('Прогресс сброшен');
      dispatchEvent(new Event('app:refresh'));
    } },
  ] });
}
