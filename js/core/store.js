// Прогресс и настройки. Всё лежит в localStorage этого браузера, а с аккаунтом ещё и в базе курса (account.js).
import { mergeProgress, sameProgress } from './merge.js';

const KEY = 'se501.progress.v1';

const blank = () => ({
  steps: {}, // 'урок/шаг': время
  skipped: {}, // 'урок/шаг': время. Пропущенное задание не считается сделанным
  quiz: {}, // урок: { best, last, passed }
  tests: {}, // отдельный тест урока: { best, last, passed, attempts: [{ at, percent, right, total }] }
  exams: {}, // экзамен: { best, last, passed }
  code: {}, // 'урок/шаг': последний код студента
  worlds: {}, // 'урок/мир': снимок учебного компьютера
  terms: {}, // термин: { box, due, right, wrong }
  mistakes: {}, // вопрос: { lesson, topic, q, given, right, times, fixed }
  commands: [], // неудачные команды терминала: { lesson, step, line, say, times }
  help: {}, // 'урок/шаг': { hints, solution }
  last: null, // { lesson, step }
  places: {}, // урок: шаг, на котором остановились
  days: [], // дни, когда было что-то сделано: '2026-12-27'
  at: {}, // когда менялись код и место в уроке: по этому времени объединяется прогресс с двух устройств
  epoch: 0, // когда прогресс сбросили или загрузили из файла
});
const defaults = { theme: 'auto', rate: 1, voice: 'svetlana', autoVoice: false, shell: 'bash', explain: true, lang: 'ru', admin: false };

let data = blank();
let settings = { ...defaults };
// Учебный компьютер и код у каждого языка свои: в файлах и коммитах разный текст.
const own = (key) => (settings.lang === 'ru' ? key : `${settings.lang}:${key}`);

export function loadStore() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (saved) {
      data = { ...blank(), ...saved.data };
      settings = { ...defaults, ...saved.settings };
    }
  } catch {
    // Повреждённые данные не должны мешать учиться: начинаем с чистого прогресса.
  }
}

const dayOf = (time) => {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
function markToday() {
  const today = dayOf(Date.now());
  if (!data.days.includes(today)) data.days = [...data.days, today].slice(-400);
}

let timer = 0;
function save() {
  clearTimeout(timer);
  timer = setTimeout(flush, 150);
}
const watchers = new Set();
/** Прогресс изменился. Настройки сюда не входят: на каждом устройстве они свои. */
function changed() {
  save();
  watchers.forEach((fn) => fn());
}
const mark = (name) => { data.at[name] = Date.now(); };
/** Всё, кроме снимков учебного компьютера: они большие и восстанавливаются сами. */
const portableBlank = () => {
  const { worlds, ...rest } = blank();
  return rest;
};
const portable = () => {
  const { worlds, ...rest } = data;
  return rest;
};
export function flush() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ data, settings }));
  } catch {
    // Хранилище переполнено или запрещено: убираем самое тяжёлое и пробуем ещё раз.
    data.worlds = {};
    try {
      localStorage.setItem(KEY, JSON.stringify({ data, settings }));
    } catch {
      /* прогресс останется только до закрытия вкладки */
    }
  }
}
addEventListener('pagehide', flush);

export const store = {
  get settings() {
    return settings;
  },
  set(key, value) {
    settings[key] = value;
    save();
  },

  isDone: (lesson, step) => Boolean(data.steps[`${lesson}/${step}`]),
  markDone(lesson, step) {
    if (data.steps[`${lesson}/${step}`]) return;
    data.steps[`${lesson}/${step}`] = Date.now();
    delete data.skipped[`${lesson}/${step}`];
    markToday();
    changed();
  },
  isSkipped: (lesson, step) => Boolean(data.skipped[`${lesson}/${step}`]),
  markSkipped(lesson, step) {
    data.skipped[`${lesson}/${step}`] = Date.now();
    changed();
  },
  get last() {
    return data.last;
  },
  setLast(lesson, step) {
    if (data.last?.lesson === lesson && data.last.step === step && data.places[lesson] === step) return;
    data.last = { lesson, step };
    data.places[lesson] = step;
    mark('last:');
    mark(`place:${lesson}`);
    changed();
  },
  position: (lesson) => data.places[lesson] ?? null,
  /** Сколько дней подряд идут занятия. Сегодняшний день ещё не прошёл, поэтому серия не обрывается, если сегодня ничего не сделано. */
  get streak() {
    const days = new Set([...data.days, ...Object.values(data.steps).map(dayOf)]);
    const at = new Date();
    const today = days.has(dayOf(at));
    if (!today) at.setDate(at.getDate() - 1);
    let count = 0;
    for (; days.has(dayOf(at)); at.setDate(at.getDate() - 1)) count++;
    return { count, today };
  },

  /** Последний день, когда было что-то сделано: '2026-12-27' или null. */
  get lastDay() {
    return [...data.days, ...Object.values(data.steps).map(dayOf)].sort().at(-1) ?? null;
  },

  quiz: (lesson) => data.quiz[lesson] ?? null,
  exam: (id) => data.exams[id] ?? null,
  test: (lesson) => data.tests[lesson] ?? null,
  /** kind: quiz, tests или exams. Лучший результат и все попытки сохраняются. */
  saveScore(kind, id, percent, pass, right = 0, total = 0) {
    const old = data[kind][id];
    data[kind][id] = { best: Math.max(old?.best ?? 0, percent), last: percent, passed: Boolean(old?.passed) || percent >= pass, attempts: [...(old?.attempts ?? []), { at: Date.now(), percent, right, total }].slice(-50) };
    markToday();
    changed();
  },

  code: (key) => data.code[own(key)] ?? null,
  saveCode(key, text) {
    data.code[own(key)] = text;
    mark(`code:${own(key)}`);
    changed();
  },
  dropCode(key) {
    delete data.code[own(key)];
    changed();
  },

  world: (key) => data.worlds[own(key)] ?? null,
  saveWorld(key, snapshot) {
    data.worlds[own(key)] = snapshot;
    save();
  },

  term: (id) => data.terms[id] ?? null,
  get terms() {
    return data.terms;
  },
  /** Коробки Лейтнера: ошибка возвращает термин в начало, верный ответ отодвигает повторение. */
  recordTerms(ids, right) {
    const minute = 60000;
    const pauses = [0, 10 * minute, 24 * 60 * minute, 3 * 24 * 60 * minute, 7 * 24 * 60 * minute, 21 * 24 * 60 * minute];
    for (const id of ids ?? []) {
      const t = data.terms[id] ?? { box: 0, right: 0, wrong: 0, due: 0 };
      t.box = right ? Math.min(t.box + 1, pauses.length - 1) : 0;
      t[right ? 'right' : 'wrong']++;
      t.due = Date.now() + pauses[t.box];
      data.terms[id] = t;
    }
    changed();
  },

  // ---------- Записи для отчёта ----------

  /** note: { id, lesson, topic, q, given, right } */
  recordMistake(note) {
    const old = data.mistakes[note.id];
    const { id, ...rest } = note;
    data.mistakes[id] = { ...rest, times: (old?.times ?? 0) + 1, fixed: false };
    changed();
  },
  fixMistake(id) {
    if (!data.mistakes[id]) return;
    data.mistakes[id].fixed = true;
    changed();
  },
  recordCommand(lesson, step, line, say) {
    const old = data.commands.find((c) => c.lesson === lesson && c.step === step && c.line === line);
    if (old) old.times++;
    else data.commands.push({ lesson, step, line, say, times: 1 });
    if (data.commands.length > 300) data.commands.shift();
    changed();
  },
  recordHelp(lesson, step, kind) {
    const h = (data.help[`${lesson}/${step}`] ??= { hints: 0, solution: false });
    if (kind === 'solution') h.solution = true;
    else h.hints++;
    changed();
  },
  get mistakes() {
    return data.mistakes;
  },
  get commands() {
    return data.commands;
  },
  get help() {
    return data.help;
  },

  /** Всё, что нужно для переноса на другое устройство. Снимки учебного компьютера восстановятся сами. */
  export: () => structuredClone({ data: portable(), settings }),
  import(saved) {
    if (!saved?.data || typeof saved.data !== 'object') throw new Error('В файле нет сохранённого прогресса.');
    data = { ...blank(), ...structuredClone(saved.data), worlds: {}, epoch: Date.now() };
    settings = { ...defaults, ...saved.settings };
    changed();
    flush();
  },
  reset() {
    data = { ...blank(), epoch: Date.now() };
    changed();
    flush();
  },

  // ---------- Для аккаунта ----------
  onChange: (fn) => watchers.add(fn),
  progress: portable,
  /** Добавляет прогресс с другого устройства. here: что-то изменилось здесь, there: в базе не хватает того, что есть здесь. */
  merge(remote) {
    const mine = portable();
    const all = { ...blank(), ...mergeProgress(mine, remote) };
    delete all.worlds;
    const result = { here: !sameProgress(all, mine), there: !sameProgress(all, { ...portableBlank(), ...remote }) };
    if (result.here) {
      data = { ...all, worlds: all.epoch === mine.epoch ? data.worlds : {} };
      flush();
    }
    return result;
  },
  /** Прогресс без хозяина становится прогрессом того, кто вошёл. */
  adopt(epoch = 0) {
    data.epoch = epoch;
  },
  /** После выхода на устройстве не остаётся чужого прогресса. Язык и тема остаются. */
  clear() {
    data = blank();
    settings.admin = false;
    flush();
  },
};
