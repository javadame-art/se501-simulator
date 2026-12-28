// Строит блок-схему по коду: дерево программы → координаты блоков и стрелок.
// Идентификаторы блоков совпадают с идентификаторами шагов интерпретатора,
// поэтому схема и код подсвечиваются синхронно.
import { t } from '../../core/i18n.js';
import { containsRead, unwrap } from './interpreter.js';

const CHAR = 7.85; // ширина символа моноширинного шрифта 13px
const LINE = 18;
const V = 28; // расстояние между блоками по вертикали
const H = 26; // отступ дорожек, по которым стрелки обходят блоки
const JOIN = 16;

/** @returns {{ nodes, edges, labels, width, height }} */
export function buildFlow(program, src) {
  const b = new Builder(src);
  // Main, а под ним отдельная схема для каждого своего метода.
  const charts = [
    { start: b.node('start', 'terminal', 'Начало'), body: b.sequence(program.body), end: b.node('end', 'terminal', 'Конец') },
    ...(program.methods ?? []).map((m) => {
      b.inMethod = true;
      return { method: true, start: b.node(`${m.id}:start`, 'terminal', `${m.cls && m.cls !== program.cls ? `${m.cls}.` : ''}${m.name}(${m.params.map((p) => p.name).join(', ')})`), body: b.sequence(m.body.body), end: b.node(`${m.id}:end`, 'terminal', 'Возврат') };
    }),
  ];
  const L = Math.max(...charts.flatMap((c) => [c.start.L, c.body.L, c.end.L])) + 14;
  const R = Math.max(...charts.flatMap((c) => [c.start.R, c.body.R, c.end.R])) + 14;
  let y = 10;
  charts.forEach((c, i) => {
    y = drawChart(b, c, L, i ? y + 46 : y);
  });
  return { ...b.out, width: Math.ceil(L + R), height: Math.ceil(y + 10) };
}

function drawChart(b, { start, body, end, method }, x, y) {
  start.draw(x, y, {}, true);
  y += start.h;
  b.line([x, y], [x, y + V]);
  y += V;
  body.draw(x, y, {});
  y += body.h;
  if (body.h > 0) {
    if (body.falls) b.line([x, y], [x, y + V]);
    y += V;
  }
  // Метод, который всегда выходит через return, до конечного блока не доходит.
  if (!body.falls && method) return y - V;
  end.draw(x, y, {}, !body.falls);
  return y + end.h;
}

export function wrapText(text, max) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && (line + ' ' + word).length > max) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  lines.push(line);
  return lines.flatMap((l) => (l.length > max + 8 ? l.match(new RegExp(`.{1,${max + 4}}`, 'g')) : [l]));
}

/** Размер блока под его текст. Общий для схем из кода и для редактора. */
export function measure(shape, text) {
  const lines = wrapText(t(text), shape === 'decision' ? 18 : 24);
  const tw = Math.max(...lines.map((l) => l.length)) * CHAR;
  const th = lines.length * LINE;
  if (shape === 'decision') {
    const h = Math.max(58, th * 2 + 18);
    return { lines, w: Math.max(104, Math.round(tw / (1 - th / h)) + 10), h };
  }
  if (shape === 'io') return { lines, w: Math.max(112, Math.round(tw) + 52), h: th + 20 };
  if (shape === 'terminal') return { lines, w: Math.max(104, Math.round(tw) + 44), h: th + 18 };
  return { lines, w: Math.max(96, Math.round(tw) + 30), h: th + 20 };
}

class Builder {
  constructor(src) {
    this.src = src;
    this.out = { nodes: [], edges: [], labels: [] };
  }
  text(n) {
    return this.src.slice(n.pos, n.end).replace(/\s+/g, ' ').trim();
  }
  line(...pts) {
    this.out.edges.push({ pts, arrow: false });
  }
  arrow(...pts) {
    this.out.edges.push({ pts, arrow: true });
  }
  label(x, y, text) {
    this.out.labels.push({ x, y, text });
  }

  node(id, shape, text) {
    const { lines, w, h } = measure(shape, text);
    return {
      L: w / 2, R: w / 2, w, h, falls: true,
      draw: (x, y, _ctx, noArrow = false) => {
        this.out.nodes.push({ id, shape, x: x - w / 2, y, w, h, lines });
        if (!noArrow) this.out.edges.push({ pts: [[x, y - 6], [x, y]], arrow: true });
      },
    };
  }
  jump(id, type, text) {
    const n = this.node(id, type === 'Return' ? 'terminal' : 'process', text ?? type.toLowerCase());
    return {
      ...n,
      falls: false,
      draw: (x, y, ctx) => {
        n.draw(x, y, ctx);
        if (type === 'Break') ctx.onBreak?.(x + n.w / 2, y + n.h / 2);
        if (type === 'Continue') ctx.onContinue?.(x - n.w / 2, y + n.h / 2);
      },
    };
  }

  sequence(list) {
    const items = [];
    const add = (statements) => {
      for (const s of statements) {
        if (items.length && !items.at(-1).falls) return; // дальше выполнение не дойдёт
        if (s.type === 'Block') add(s.body);
        else {
          const item = this.statement(s);
          if (item) items.push(item);
        }
      }
    };
    add(list);
    if (!items.length) return { L: 0, R: 0, h: 0, falls: true, empty: true, draw() {} };
    return {
      L: Math.max(...items.map((i) => i.L)),
      R: Math.max(...items.map((i) => i.R)),
      h: items.reduce((sum, i) => sum + i.h, 0) + V * (items.length - 1),
      falls: items.at(-1).falls,
      draw: (x, y, ctx) => {
        items.forEach((item, n) => {
          if (n) {
            this.line([x, y], [x, y + V]);
            y += V;
          }
          item.draw(x, y, ctx);
          y += item.h;
        });
      },
    };
  }

  statement(s) {
    switch (s.type) {
      case 'Empty': return null;
      case 'VarDecl': return this.simple(`${s.id}`, s);
      case 'ExprStmt': return this.simple(`${s.id}`, s);
      case 'If': return this.branch(s);
      case 'While': return this.loop(s, this.sequence([s.body]), null);
      case 'For': {
        const update = s.update.length ? this.node(`${s.id}:upd`, 'process', s.update.map((u) => this.text(u)).join(', ')) : null;
        const loop = this.loop(s, this.sequence([s.body]), update);
        if (!s.init.length) return loop;
        const init = this.simple(`${s.id}:init`, s.init[0], s.init);
        return {
          L: Math.max(init.L, loop.L),
          R: Math.max(init.R, loop.R),
          h: init.h + V + loop.h,
          falls: loop.falls,
          draw: (x, y, ctx) => {
            init.draw(x, y, ctx);
            this.line([x, y + init.h], [x, y + init.h + V]);
            loop.draw(x, y + init.h + V, ctx);
          },
        };
      }
      case 'Foreach': return this.loop(s, this.sequence([s.body]), null, `Есть ещё ${s.decl.name} в ${this.text(s.source)}?`);
      case 'DoWhile': return this.doWhile(s);
      case 'Switch': return this.switch(s);
      case 'Return': return this.jump(`${s.id}`, s.type, s.value ? `Вернуть ${this.text(s.value)}` : this.inMethod ? 'Возврат' : 'Конец');
      default: return this.jump(`${s.id}`, s.type);
    }
  }

  // Прямоугольник (действие) или параллелограмм (ввод и вывод).
  simple(id, s, all = [s]) {
    const e = s.type === 'VarDecl' ? null : s.expr;
    if (s.type === 'VarDecl') {
      const reads = s.decls.filter((d) => containsRead(d.init));
      if (reads.length) return this.node(id, 'io', `Ввод ${reads.map((d) => d.name).join(', ')}`);
      return this.node(id, 'process', s.decls.map((d) => (d.init ? `${d.name} = ${this.text(d.init)}` : `${s.vtype} ${d.name}`)).join(', '));
    }
    if (e.type === 'Assign' && containsRead(e.value)) return this.node(id, 'io', `Ввод ${this.text(e.target)}`);
    if (e.type === 'Call') {
      if (e.fn === 'Console.WriteLine' || e.fn === 'Console.Write') {
        const what = e.args.map((a) => (unwrap(a).type === 'Interp' ? this.text(a).replace(/^\$/, '') : this.text(a))).join(', ');
        return this.node(id, 'io', `Вывод ${what || 'пустой строки'}`);
      }
      if (e.fn === 'Console.ReadLine' || e.fn === 'Console.ReadKey') return this.node(id, 'io', 'Ждать Enter');
    }
    return this.node(id, 'process', all.map((i) => this.text(i).replace(/;$/, '')).join(', '));
  }

  loop(s, body, update, label = s.cond ? this.text(s.cond) : 'true') {
    const cond = this.node(`${s.id}:cond`, 'decision', label);
    const inner = body.h + (update ? (body.empty ? 0 : V) + update.h : 0);
    const L = Math.max(cond.L, body.L, update?.L ?? 0) + H;
    const R = Math.max(cond.R, body.R, update?.R ?? 0) + H;
    const h = JOIN + cond.h + V + inner + V + V * 0.6;
    return {
      L, R, h, falls: true,
      draw: (x, y) => {
        const left = x - L;
        const right = x + R;
        const top = y + JOIN;
        const exit = y + h;
        this.line([x, y], [x, top]);
        cond.draw(x, top, {});
        let at = top + cond.h;
        this.label(x + 8, at + 14, 'да');
        this.line([x, at], [x, at + V]);
        at += V;
        const updateY = at + body.h + (body.empty ? 0 : V);
        const ctx = {
          onBreak: (bx, by) => this.line([bx, by], [right, by]),
          onContinue: (bx, by) => {
            if (update) this.arrow([bx, by], [left + 12, by], [left + 12, updateY - V / 2], [x, updateY - V / 2]);
            else this.line([bx, by], [left, by]);
          },
        };
        body.draw(x, at, ctx);
        let falls = body.falls;
        if (update) {
          if (!body.empty) this.line([x, body.falls ? at + body.h : updateY - V / 2], [x, updateY]);
          update.draw(x, updateY, {});
          falls = true;
        }
        const bottom = at + inner;
        if (falls) this.arrow([x, bottom], [x, bottom + JOIN], [left, bottom + JOIN], [left, y], [x, y]);
        else this.arrow([left, bottom], [left, y], [x, y]);
        const midY = top + cond.h / 2;
        this.label(x + cond.w / 2 + 4, midY - 6, 'нет');
        this.line([x + cond.w / 2, midY], [right, midY], [right, exit - 4], [x, exit - 4], [x, exit]);
      },
    };
  }

  doWhile(s) {
    const body = this.sequence([s.body]);
    const cond = this.node(`${s.id}:cond`, 'decision', this.text(s.cond));
    const L = Math.max(cond.L, body.L) + H;
    const R = Math.max(cond.R, body.R) + H;
    const h = JOIN + body.h + V + cond.h + V * 0.8;
    return {
      L, R, h, falls: true,
      draw: (x, y) => {
        const left = x - L;
        const right = x + R;
        const top = y + JOIN;
        const condY = top + body.h + V;
        const exit = y + h;
        this.line([x, y], [x, top]);
        body.draw(x, top, {
          onBreak: (bx, by) => this.line([bx, by], [right, by], [right, exit - 4], [x, exit - 4]),
          onContinue: (bx, by) => this.arrow([bx, by], [left + 12, by], [left + 12, condY - V / 2], [x, condY - V / 2]),
        });
        if (body.falls) this.line([x, top + body.h], [x, condY]);
        cond.draw(x, condY, {});
        const midY = condY + cond.h / 2;
        this.label(x - cond.w / 2 - 20, midY - 6, 'да');
        this.arrow([x - cond.w / 2, midY], [left, midY], [left, y], [x, y]);
        this.label(x + 8, condY + cond.h + 14, 'нет');
        this.line([x, condY + cond.h], [x, exit]);
      },
    };
  }

  branch(s) {
    const cond = this.node(`${s.id}:cond`, 'decision', this.text(s.cond));
    const then = this.sequence([s.then]);
    if (!s.otherwise) {
      const L = Math.max(cond.L, then.L);
      const R = Math.max(cond.R, then.R) + H;
      const h = cond.h + V + then.h + V * 0.8;
      return {
        L, R, h, falls: true,
        draw: (x, y, ctx) => {
          cond.draw(x, y, ctx);
          const midY = y + cond.h / 2;
          const exit = y + h;
          this.label(x + 8, y + cond.h + 14, 'да');
          this.line([x, y + cond.h], [x, y + cond.h + V]);
          then.draw(x, y + cond.h + V, ctx);
          if (then.falls) this.line([x, y + cond.h + V + then.h], [x, exit]);
          this.label(x + cond.w / 2 + 4, midY - 6, 'нет');
          this.line([x + cond.w / 2, midY], [x + R, midY], [x + R, exit - 6], [x, exit - 6], [x, exit]);
        },
      };
    }
    if (s.otherwise.type === 'If') {
      const rows = [];
      let cur = s;
      while (cur?.type === 'If') {
        rows.push({ cond: this.node(`${cur.id}:cond`, 'decision', this.text(cur.cond)), body: this.sequence([cur.then]) });
        cur = cur.otherwise;
      }
      return this.ladder(rows, cur ? this.sequence([cur]) : null);
    }
    const other = this.sequence([s.otherwise]);
    const dl = Math.max(then.R + H / 2, cond.w / 2 + 14);
    const dr = Math.max(other.L + H / 2, cond.w / 2 + 14);
    const drop = cond.h / 2 + V;
    const inner = Math.max(then.h, other.h);
    const h = cond.h / 2 + drop + inner + V;
    const falls = then.falls || other.falls;
    return {
      L: Math.max(dl + then.L, cond.L), R: Math.max(dr + other.R, cond.R), h, falls,
      draw: (x, y, ctx) => {
        cond.draw(x, y, ctx);
        const midY = y + cond.h / 2;
        const top = midY + drop;
        const exit = y + h;
        this.label(x - cond.w / 2 - 20, midY - 6, 'да');
        this.label(x + cond.w / 2 + 4, midY - 6, 'нет');
        this.line([x - cond.w / 2, midY], [x - dl, midY], [x - dl, top]);
        this.line([x + cond.w / 2, midY], [x + dr, midY], [x + dr, top]);
        then.draw(x - dl, top, ctx);
        other.draw(x + dr, top, ctx);
        const joinY = exit - V / 2;
        if (then.falls) this.line([x - dl, top + then.h], [x - dl, joinY], [x, joinY], [x, exit]);
        if (other.falls) this.line([x + dr, top + other.h], [x + dr, joinY], [x, joinY], [x, exit]);
      },
    };
  }

  switch(s) {
    const subject = this.text(s.expr);
    const rows = [];
    let fallback = null;
    for (const section of s.sections) {
      // Последний break ветки на схеме не нужен: он и означает выход из switch.
      const body = section.body.filter((st, i) => !(st.type === 'Break' && i === section.body.length - 1));
      const seq = this.sequence(body);
      const labels = section.labels.filter((l) => l.value);
      if (section.labels.some((l) => !l.value)) fallback = seq;
      if (labels.length) rows.push({ cond: this.node(`${section.id}:cond`, 'decision', labels.map((l) => `${subject} == ${this.text(l.value)}`).join(` ${t('или')} `)), body: seq });
    }
    if (!rows.length) return fallback;
    return this.ladder(rows, fallback, true);
  }

  // Лестница условий: «нет» ведёт вниз к следующему ромбу, «да» вправо к своему действию.
  ladder(rows, last, isSwitch = false) {
    const half = Math.max(...rows.map((r) => r.cond.w / 2));
    const bodyL = Math.max(...rows.map((r) => r.body.L));
    const bodyR = Math.max(...rows.map((r) => r.body.R));
    const dx = Math.max(half + H + bodyL, (last?.R ?? 0) + H);
    const lane = dx + bodyR + H * 0.8;
    const heights = rows.map((r) => Math.max(r.cond.h, r.cond.h / 2 + JOIN + r.body.h + 12));
    const h = heights.reduce((a, b) => a + b, 0) + V * rows.length + (last ? last.h + V : 0);
    return {
      L: Math.max(half, last?.L ?? 0),
      R: lane,
      h,
      falls: true,
      draw: (x, y, outer) => {
        const exit = y + h;
        const joinY = exit - V / 3;
        const ctx = isSwitch ? { ...outer, onBreak: (bx, by) => this.line([bx, by], [x + lane, by]) } : outer;
        let at = y;
        rows.forEach((row, i) => {
          row.cond.draw(x, at, ctx, false);
          const midY = at + row.cond.h / 2;
          this.label(x + row.cond.w / 2 + 4, midY - 6, 'да');
          this.line([x + row.cond.w / 2, midY], [x + dx, midY], [x + dx, midY + JOIN]);
          row.body.draw(x + dx, midY + JOIN, ctx);
          if (row.body.falls) {
            const by = midY + JOIN + row.body.h;
            this.line([x + dx, by], [x + dx, by + 8], [x + lane, by + 8], [x + lane, joinY], [x, joinY]);
          }
          const next = at + heights[i] + V;
          this.label(x + 8, at + row.cond.h + 14, 'нет');
          this.line([x, at + row.cond.h], [x, next]);
          at = next;
        });
        if (last) {
          last.draw(x, at, ctx);
          if (last.falls) this.line([x, at + last.h], [x, exit]);
        }
      },
    };
  }
}
