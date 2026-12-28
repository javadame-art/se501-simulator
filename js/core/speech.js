// Озвучка шага. Основной вариант: готовый mp3 из папки /audio (его создаёт tools/generate_audio.py).
// Если файла нет, читает лучший русский голос браузера (Web Speech API).
// Правила превращения урока в текст для голоса повторены в tools/generate_audio.py:
// меняешь здесь, поменяй и там (tests/run.mjs сверяет оба варианта).
import { lang } from './i18n.js';
import { plain } from './markdown.js';

// say: служебные слова голоса («затем», «точка»), у каждого языка свои.
let dict = { phrases: {}, words: {}, symbols: {}, say: {} };
export const setPronunciation = (d) => {
  dict = { phrases: {}, words: {}, symbols: {}, say: {}, ...d };
};
const say = (key) => dict.say[key] ?? '';

export const speechSupported = () => typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';

const VOICES = { ru: { svetlana: 'Светлана', dmitry: 'Дмитрий' }, az: { banu: 'Banu', babek: 'Babək' } };
export const recordedVoices = () => VOICES[lang()];

// audio/manifest.json: { "урок/шаг": { svetlana: "урок/шаг.mp3", dmitry: "урок/шаг.dmitry.mp3" } }
let manifest = {};
export async function loadAudioManifest() {
  try {
    const r = await fetch(new URL('../../audio/manifest.json', import.meta.url));
    if (r.ok) manifest = (await r.json()).files ?? {};
  } catch {
    // Аудио ещё не сгенерировано: останется голос браузера.
  }
}
/** Адрес mp3 для шага: выбранный голос, а если его нет, любой другой. */
export function audioFor(lesson, step, voice) {
  const entry = manifest[`${lang() === 'ru' ? '' : `${lang()}/`}${lesson}/${step}`];
  if (!entry || voice === 'browser') return null;
  const file = entry[voice] ?? Object.values(entry)[0];
  return file ? new URL(`../../audio/${file}`, import.meta.url).href : null;
}
export const hasAudio = () => Object.keys(manifest).some((key) => key.startsWith(`${lang()}/`) === (lang() !== 'ru'));

let voices = [];
const voiceListeners = new Set();
function refresh() {
  const all = speechSynthesis.getVoices();
  const of = (code) => all.filter((v) => v.lang.toLowerCase().startsWith(code));
  voices = of(lang());
  // Азербайджанский голос есть не везде. Турецкий читает похоже, если заменить три буквы.
  if (!voices.length && lang() === 'az') voices = of('tr');
  for (const fn of voiceListeners) fn();
}
export const reloadVoices = () => speechSupported() && refresh();
const turkish = (text) => text.replace(/[əƏxXqQ]/g, (c) => ({ ə: 'e', Ə: 'E', x: 'h', X: 'H', q: 'g', Q: 'G' })[c]);
if (speechSupported()) {
  refresh();
  speechSynthesis.addEventListener?.('voiceschanged', refresh);
}
export const onVoices = (fn) => {
  voiceListeners.add(fn);
  return () => voiceListeners.delete(fn);
};
// Нейросетевые голоса звучат естественнее, поэтому они в начале очереди.
export function bestVoice() {
  const rank = (v) => ['natural', 'neural', 'premium', 'enhanced', 'google', 'milena', 'yuri'].findIndex((w) => v.name.toLowerCase().includes(w));
  return [...voices].sort((a, b) => (rank(a) < 0 ? 99 : rank(a)) - (rank(b) < 0 ? 99 : rank(b)))[0] ?? null;
}

const WORD = /^[A-Za-zА-Яа-яЁёƏəĞğİıŞşÇçÖöÜü_]+/;

/** Код словами: git init → «гит инит», i % 2 == 0 → «ай, остаток от деления на, 2, равно, 0». */
export function codeToWords(code) {
  const key = code.trim().replace(/[;:]$/, '');
  if (key in dict.phrases) return ` ${dict.phrases[key]} `;
  if (/^(https?:|git@)/.test(key)) return ` ${say('address')} `;
  const isPath = /^[~\w.\\/:-]*[\w~.][\\/.][\w.\\/-]*$/.test(key) && !/^[\d.]+$/.test(key);
  const ops = Object.keys(dict.symbols).sort((x, y) => y.length - x.length || (x < y ? -1 : 1));
  let out = '';
  let i = 0;
  while (i < key.length) {
    const rest = key.slice(i);
    const word = WORD.exec(rest) ?? /^\d+([.,]\d+)?/.exec(rest);
    if (word) {
      out += ` ${wordToSpeech(word[0])}`;
      i += word[0].length;
      continue;
    }
    if (isPath) {
      if (rest.startsWith('..')) {
        out += ` ${say('dots')}`;
        i += 2;
        continue;
      }
      const sign = { '/': 'slash', '\\': 'slash', '.': 'dot', '~': 'tilde', ':': 'colon', '-': 'dash' }[rest[0]];
      if (sign) out += ` ${say(sign)}`;
      i++;
      continue;
    }
    const op = ops.find((o) => rest.startsWith(o));
    if (op) out += ` ${dict.symbols[op]}`;
    i += op ? op.length : 1;
  }
  return `${out} `;
}
function wordToSpeech(word) {
  const whole = dict.words[word.toLowerCase()];
  if (whole) return whole;
  const parts = word.match(/[A-ZƏĞİŞÇÖÜ]?[a-zəğışçöü]+|[A-ZƏĞİŞÇÖÜ]+(?![a-zəğışçöü])|[А-ЯЁа-яё]+|\d+(?:[.,]\d+)?/g) ?? [];
  return parts.map((p) => dict.words[p.toLowerCase()] ?? p).join(' ');
}

/** Обычный текст урока → текст для голоса. */
export function toSpeech(text) {
  return plain(String(text))
    .split(/(`[^`]+`)/)
    .map((part) => (/^`.+`$/.test(part) ? codeToWords(part.slice(1, -1)) : part.replace(/\.?[A-Za-zƏəĞğİıŞşÇçÖöÜü][A-Za-zƏəĞğİıŞşÇçÖöÜü#+.]*[A-Za-zƏəĞğİıŞşÇçÖöÜü#+]|[A-Za-z]/g, (w) => dict.words[w.toLowerCase()] ?? w)))
    .join('')
    .replace(/→|->/g, `, ${say('then')} `)
    .replace(/−/g, `${say('minus')} `)
    .replace(/×/g, ` ${say('times')} `)
    .replace(/[«»"]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?:;])/g, '$1')
    .replace(/,\s*(?=[,.!?:;])/g, '')
    .replace(/^[\s,]+/, '')
    .trim();
}
const bare = (text) => toSpeech(text).replace(/[;:,.]+$/, '');

/** Фразы для одного блока урока. */
export function speechOf(block) {
  switch (block.type) {
    // Условие преподавателя написано по-азербайджански: русский голос его не прочитает, перевод стоит ниже.
    case 'note': return block.kind === 'task' && lang() === 'ru' ? '' : toSpeech(block.text);
    case 'p': case 'h': return toSpeech(block.text);
    case 'list': return `${block.items.map((t, i) => (block.ordered ? `${i + 1}. ` : '') + bare(t)).join('. ')}.`;
    case 'table': return `${block.rows.map((r) => {
      const [first, ...rest] = r.map(bare).filter(Boolean);
      return rest.length ? `${first}: ${rest.join(', ')}` : first ?? '';
    }).filter(Boolean).join('. ')}.`;
    case 'code':
      if (block.say) return toSpeech(block.say);
      if (block.lang === 'flow') return say('flow');
      if (block.lang === 'pipeline') return `${block.code.split(/->|\n/).map((p) => bare(p.split('|')[0])).filter(Boolean).join(`, ${say('then')} `)}.`;
      return ['csharp', 'terminal', 'shapes'].includes(block.lang) ? say(block.lang) : '';
    default: return '';
  }
}

const chunks = (text) => {
  const out = [];
  for (const sentence of text.match(/[^.!?…]+[.!?…]*\s*/g) ?? [text]) {
    let rest = sentence.trim();
    while (rest.length > 180) {
      const cut = Math.max(rest.lastIndexOf(',', 180), rest.lastIndexOf(' ', 180), 60);
      out.push(rest.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
};

class Speaker {
  constructor() {
    this.state = 'idle'; // idle, playing, paused
    this.source = null; // audio или browser
    this.listeners = new Set();
    this.session = 0;
    this.queue = [];
    this.at = 0;
  }
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    const info = { state: this.state, source: this.source, block: this.block(), progress: this.progress() };
    for (const fn of this.listeners) fn(info);
  }
  set(state) {
    this.state = state;
    this.emit();
  }

  /**
   * items: [{ block: номер блока урока, text }], url: адрес mp3 или null, rate: скорость.
   */
  start(items, { url = null, rate = 1 } = {}) {
    this.stop();
    this.items = items;
    this.rate = rate;
    const total = items.reduce((n, i) => n + i.text.length, 0) || 1;
    let sum = 0;
    this.marks = items.map((i) => {
      const from = sum / total;
      sum += i.text.length;
      return { block: i.block, from };
    });
    if (url) this.startAudio(url);
    else this.startBrowser();
  }

  // ---------- mp3 ----------
  startAudio(url) {
    this.source = 'audio';
    this.audio ??= new Audio();
    const { audio } = this;
    const session = ++this.session;
    audio.src = url;
    audio.preservesPitch = true;
    audio.playbackRate = this.rate;
    audio.ontimeupdate = () => this.emit();
    audio.onended = () => this.set('idle');
    audio.onerror = () => {
      if (session === this.session && this.state !== 'idle') this.startBrowser();
    };
    this.state = 'playing';
    this.emit();
    audio.play().catch((e) => {
      // Браузер не разрешает звук без нажатия: ждём, пока человек сам нажмёт «Озвучить».
      if (session === this.session && e.name === 'NotAllowedError') this.set('idle');
    });
  }

  // ---------- Голос браузера ----------
  startBrowser() {
    this.source = 'browser';
    if (!speechSupported()) {
      this.source = 'none';
      this.set('idle');
      return;
    }
    this.queue = this.items.flatMap(({ block, text }) => chunks(text).map((t) => ({ block, text: t })));
    this.at = 0;
    if (!this.queue.length) return;
    this.state = 'playing';
    this.next(++this.session);
  }
  next(session) {
    if (session !== this.session || this.state !== 'playing') return;
    if (this.at >= this.queue.length) {
      this.set('idle');
      return;
    }
    this.emit();
    const u = new SpeechSynthesisUtterance();
    const voice = bestVoice();
    const { text } = this.queue[this.at];
    u.text = voice?.lang.startsWith('tr') ? turkish(text) : text;
    u.lang = voice?.lang ?? { ru: 'ru-RU', az: 'az-AZ' }[lang()];
    if (voice) u.voice = voice;
    u.rate = this.rate;
    const go = () => {
      if (session !== this.session || this.state !== 'playing') return;
      this.at++;
      this.next(session);
    };
    u.onend = go;
    u.onerror = (e) => {
      if (e.error === 'interrupted' || e.error === 'canceled') return;
      if (e.error === 'not-allowed') this.stop();
      else go();
    };
    this.utterance = u; // ссылка нужна, иначе браузер может выбросить фразу до окончания
    speechSynthesis.speak(u);
  }

  // ---------- Общее управление ----------
  block() {
    if (this.state === 'idle') return -1;
    if (this.source === 'browser') return this.queue[this.at]?.block ?? -1;
    const p = this.progress();
    return this.marks?.findLast((m) => m.from <= p)?.block ?? -1;
  }
  progress() {
    if (this.source === 'audio') return this.audio.duration ? this.audio.currentTime / this.audio.duration : 0;
    return this.queue.length ? this.at / this.queue.length : 0;
  }
  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    if (this.source === 'audio') this.audio.pause();
    else {
      this.session++;
      speechSynthesis.cancel();
    }
    this.emit();
  }
  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.emit();
    if (this.source === 'audio') this.audio.play().catch(() => this.set('idle'));
    else this.next(++this.session);
  }
  seek(part) {
    if (this.state === 'idle') return;
    if (this.source === 'audio') {
      if (this.audio.duration) this.audio.currentTime = part * this.audio.duration;
    } else {
      this.at = Math.min(this.queue.length - 1, Math.floor(part * this.queue.length));
      speechSynthesis.cancel();
      if (this.state === 'playing') this.next(++this.session);
    }
    this.emit();
  }
  setRate(rate) {
    this.rate = rate;
    if (this.source === 'audio' && this.audio) this.audio.playbackRate = rate;
    else if (this.state === 'playing') {
      speechSynthesis.cancel();
      this.next(++this.session);
    }
  }
  stop() {
    this.session++;
    this.state = 'idle';
    this.queue = [];
    this.audio?.pause();
    if (speechSupported()) speechSynthesis.cancel();
    this.emit();
  }
}
export const speaker = new Speaker();
