/* Builds boards. Same seed + level => same board, so the daily one needs no server. */
(function (root) {
  'use strict';
  const GM = (root.GM = root.GM || {});

  // All difficulty tuning lives here. Every board is measured with GM.grade and must fit:
  //   start - at least this many squares can be found right away
  //   stuck - how many times no square follows directly and pairs have to be compared
  //   pairs - at most this many fitting pairs to compare at such a moment
  // At every stuck moment exactly one pair survives, so no level ever needs a blind guess.
  // The medium board of the game this replaces measures: start 4, stuck 1, pairs 1.
  // Numbers stay at two digits so they can be drawn large.
  GM.LEVELS = {
    easy:   { name: 'קל',     cols: 7, rows: 7,  eqs: [5, 6],   blanks: [6, 7],   max: 20, ops: '++--',     start: 2, stuck: [0, 0], pairs: 0 },
    medium: { name: 'בינוני', cols: 9, rows: 9,  eqs: [8, 9],   blanks: [9, 11],  max: 50, ops: '+++---*/', start: 3, stuck: [1, 1], pairs: 3 },
    hard:   { name: 'קשה',    cols: 9, rows: 11, eqs: [11, 12], blanks: [13, 16], max: 99, ops: '++--**//', start: 2, stuck: [2, 3], pairs: 5 },
    expert: { name: 'מומחה',  cols: 9, rows: 11, eqs: [13, 14], blanks: [18, 21], max: 99, ops: '++--**//', start: 1, stuck: [4, 6], pairs: 8 },
    master: { name: 'אלוף',   cols: 9, rows: 11, eqs: [14, 15], blanks: [20, 21], max: 99, ops: '++--**//', start: 1, stuck: [7, 9], pairs: 12 },
  };

  /** Seeded random numbers (xorshift32). Every step stays inside 32-bit integers. */
  GM.rng = function (seed) {
    let h = -2128831035;
    for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    h = h || 1;
    const next = function () {
      h ^= h << 13;
      h ^= h >>> 17;
      h ^= h << 5;
      return (Math.imul(h, -1640531535) >>> 0) / 4294967296;
    };
    for (let i = 0; i < 8; i++) next(); // similar seeds drift apart
    return next;
  };

  const int = (rand, lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  function shuffle(rand, list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = int(rand, 0, i);
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  /** Completes [a,b,c] (null = free) so that a op b = c, with 1..max and no trivial x1 or /1. */
  function complete(rand, op, known, max) {
    for (let t = 0; t < 12; t++) {
      const v = known.slice();
      const open = shuffle(rand, [0, 1, 2].filter((k) => v[k] === null));
      while (open.length > 1) {
        const k = open.pop();
        const small = (op === '*' && k !== 2) || (op === '/' && k !== 0);
        v[k] = small ? int(rand, 2, Math.min(12, max >> 1)) : int(rand, 1, max);
      }
      if (open.length) v[open[0]] = GM.missing(op, v, open[0]);
      if (v.some((x) => x === null || x > max) || !GM.holds(op, v[0], v[1], v[2])) continue;
      if (op === '*' && (v[0] < 2 || v[1] < 2)) continue;
      if (op === '/' && (v[1] < 2 || v[2] < 2)) continue;
      return v;
    }
    return null;
  }

  // Numbers sit on even rows/columns; an equation covers three neighbouring number spots.
  function layout(rand, L) {
    const R = (L.rows + 1) / 2, C = (L.cols + 1) / 2;
    const value = new Map(); // "r,c" -> number
    const used = { h: new Set(), v: new Set() };
    const eqs = [];
    const spots = (s) => [0, 1, 2].map((k) => (s.dir === 'h' ? [s.r, s.c + k] : [s.r + k, s.c]).join());
    const slots = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (c + 2 < C) slots.push({ dir: 'h', r, c });
      if (r + 2 < R) slots.push({ dir: 'v', r, c });
    }
    const target = int(rand, L.eqs[0], L.eqs[1]);
    for (let fails = 0; eqs.length < target && fails < 60; fails++) {
      const open = slots.filter((s) => {
        const p = spots(s);
        return !p.some((x) => used[s.dir].has(x)) && (!eqs.length || p.some((x) => value.has(x)));
      });
      if (!open.length) return null;
      // Prefer slots that cross more of what exists: it makes a tighter board.
      const score = (s) => spots(s).filter((x) => value.has(x)).length + rand() * 1.6;
      const slot = open.map((s) => [score(s), s]).sort((a, b) => b[0] - a[0])[0][1];
      const p = spots(slot);
      const known = p.map((x) => (value.has(x) ? value.get(x) : null));
      for (const op of shuffle(rand, [...L.ops])) {
        const v = complete(rand, op, known, L.max);
        if (!v) continue;
        p.forEach((x, k) => { value.set(x, v[k]); used[slot.dir].add(x); });
        eqs.push({ dir: slot.dir, op, spots: p });
        break;
      }
    }
    return eqs.length === target ? { value, eqs } : null;
  }

  function build(rand, level) {
    const L = GM.LEVELS[level];
    const plan = layout(rand, L);
    if (!plan) return null;
    const keys = [...plan.value.keys()];
    const at = keys.map((k) => k.split(',').map((n) => n * 2));
    const minR = Math.min(...at.map((p) => p[0])), minC = Math.min(...at.map((p) => p[1]));
    const cells = keys.map((k, i) => ({ r: at[i][0] - minR, c: at[i][1] - minC, v: plan.value.get(k), blank: false }));
    const eqs = plan.eqs.map((e) => ({ dir: e.dir, op: e.op, cells: e.spots.map((s) => keys.indexOf(s)) }));

    const target = int(rand, L.blanks[0], L.blanks[1]);
    const values = cells.map((c) => c.v);
    const bank = [];
    const solution = values.slice();
    const measure = () => GM.grade(eqs, solution, cells.map((c, i) => (c.blank ? i : -1)).filter((i) => i >= 0), bank);
    const allowed = (g) => g.stuck.length <= L.stuck[1] && g.stuck.every((s) => s.left === 1 && s.pairs <= L.pairs);
    for (const i of shuffle(rand, cells.map((_, k) => k))) {
      if (bank.length === target) break;
      values[i] = null;
      bank.push(cells[i].v);
      cells[i].blank = true;
      if (GM.countSolutions(eqs, values, bank, 400) !== 1 || !allowed(measure())) {
        cells[i].blank = false;
        values[i] = cells[i].v;
        bank.pop();
      }
    }
    const g = measure();
    if (bank.length < L.blanks[0] || g.start < L.start || g.stuck.length < L.stuck[0]) return null;
    return {
      level, cells, eqs,
      rows: Math.max(...cells.map((c) => c.r)) + 1,
      cols: Math.max(...cells.map((c) => c.c)) + 1,
      bank: shuffle(rand, bank),
    };
  }

  GM.generate = function (level, seed) {
    const rand = GM.rng(level + '|' + seed);
    for (;;) {
      const p = build(rand, level);
      if (p) return p;
    }
  };
})(globalThis);
