'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const f of ['solver', 'generator', 'game', 'storage']) require('../web/js/' + f + '.js');
const GM = globalThis.GM;

const settings = (o) => ({ ...GM.DEFAULTS, ...o });
const wrongTile = (g) => g.puzzle.bank.findIndex((n, t) => !g.tileUsed(t) && n !== g.puzzle.cells[g.selected].v);
const rightTile = (g) => g.puzzle.bank.findIndex((n, t) => !g.tileUsed(t) && n === g.puzzle.cells[g.selected].v);

// Independent of the real solver: plain backtracking over the blank cells, no shared shortcuts.
function bruteCount(p) {
  const vals = p.cells.map((c) => (c.blank ? null : c.v));
  const blanks = p.cells.map((c, i) => (c.blank ? i : -1)).filter((i) => i >= 0);
  const left = {};
  p.bank.forEach((n) => (left[n] = (left[n] || 0) + 1));
  let n = 0;
  (function go(k) {
    if (k === blanks.length) { n++; return; }
    for (const x of Object.keys(left)) {
      if (!left[x]) continue;
      vals[blanks[k]] = +x; left[x]--;
      if (p.eqs.every((e) => { const v = e.cells.map((i) => vals[i]); return v.includes(null) || GM.holds(e.op, ...v); })) go(k + 1);
      left[x]++; vals[blanks[k]] = null;
    }
  })(0);
  return n;
}

for (const [level, L] of Object.entries(GM.LEVELS)) {
  test('boards: ' + level, () => {
    const N = 200;
    let worst = 0, total = 0;
    for (let s = 0; s < N; s++) {
      const t = performance.now();
      const p = GM.generate(level, s);
      const ms = performance.now() - t;
      worst = Math.max(worst, ms); total += ms;
      assert.ok(p.cols <= L.cols && p.rows <= L.rows);
      assert.ok(p.eqs.length >= L.eqs[0]);
      assert.ok(p.bank.length >= L.blanks[0] && p.bank.length <= L.blanks[1]);
      const taken = new Set(p.cells.map((c) => c.r + ',' + c.c));
      assert.equal(taken.size, p.cells.length);
      for (const c of p.cells) assert.ok(Number.isInteger(c.v) && c.v > 0 && c.v <= L.max);
      for (const e of p.eqs) assert.ok(GM.holds(e.op, ...e.cells.map((i) => p.cells[i].v)));
      const blanks = p.cells.filter((c) => c.blank).map((c) => c.v).sort();
      assert.deepEqual(blanks, [...p.bank].sort());
      const values = p.cells.map((c) => (c.blank ? null : c.v));
      assert.equal(GM.countSolutions(p.eqs, values, p.bank, 1e5), 1);
      if (level === 'easy' || (level === 'medium' && s < 40)) assert.equal(bruteCount(p), 1);
      const blankAt = p.cells.map((c, i) => (c.blank ? i : -1)).filter((i) => i >= 0);
      const g = GM.grade(p.eqs, p.cells.map((c) => c.v), blankAt, p.bank);
      assert.ok(g.start >= L.start, 'there is somewhere to begin');
      assert.ok(g.stuck.length >= L.stuck[0] && g.stuck.length <= L.stuck[1]);
      assert.ok(g.stuck.every((x) => x.left === 1 && x.pairs <= L.pairs), 'never a blind guess');
    }
    console.log(`${level}: avg ${(total / N).toFixed(1)}ms, worst ${worst.toFixed(0)}ms`);
  });
}

test('solver notices two solutions', () => {
  assert.equal(GM.countSolutions([{ op: '+', cells: [0, 1, 2] }], [null, null, 5], [2, 3]), 2);
  assert.equal(GM.countSolutions([{ op: '-', cells: [0, 1, 2] }], [null, null, 1], [2, 3]), 1);
  assert.equal(GM.countSolutions([{ op: '+', cells: [0, 1, 2] }], [null, null, 9], [2, 3]), 0);
});

test('same day gives the same board', () => {
  assert.deepEqual(GM.generate('hard', '2026-12-25'), GM.generate('hard', '2026-12-25'));
  assert.notDeepEqual(GM.generate('hard', '2026-12-25'), GM.generate('hard', '2026-12-26'));
});

test('right numbers solve the board, in every mode', () => {
  for (const mistakes of ['gentle', 'instant', 'end', 'limit']) {
    const g = new GM.Game(GM.generate('medium', 7), settings({ mistakes }));
    let last;
    while (g.selected !== null) last = g.place(rightTile(g));
    assert.ok(last.solved && g.solved);
    assert.equal(g.place(0), null);
  }
});

test('mistake modes, switched in the middle of a board', () => {
  const s = settings({ mistakes: 'end' });
  const g = new GM.Game(GM.generate('easy', 3), s);
  while (g.selected !== null) g.place(g.blanks.length - Object.keys(g.slot).length > 2 ? rightTile(g) : (wrongTile(g) >= 0 ? wrongTile(g) : rightTile(g)));
  assert.ok(g.full && !g.solved);
  assert.ok(g.marks().cells.length > 0, 'end mode shows errors once full');
  g.tapCell(g.blanks[0]);
  assert.ok(!g.marks().eqs.some(Boolean) && !g.marks().cells.length, 'end mode hides everything before that');
  s.mistakes = 'gentle';
  assert.ok(g.marks().eqs.some(Boolean));
  for (const i of g.marks().cells) assert.ok(g.puzzle.eqs.some((e) => e.cells.includes(i) && g.equation(e) === 'wrong'));
  s.mistakes = 'instant';
  assert.ok(g.marks().cells.length > 0);
});

test('limited mistakes stop the board until restart or mode change', () => {
  const s = settings({ mistakes: 'limit' });
  const g = new GM.Game(GM.generate('hard', 1), s);
  for (let k = 0; k < 3; k++) { assert.ok(!g.failed); g.place(wrongTile(g)); }
  assert.ok(g.failed);
  assert.equal(g.place(rightTile(g)), null);
  assert.equal(g.undo(), false);
  s.mistakes = 'gentle';
  assert.ok(!g.failed);
  s.mistakes = 'limit';
  g.reset();
  assert.ok(!g.failed && !g.touched);
});

test('undo and taking a number back', () => {
  const g = new GM.Game(GM.generate('medium', 2), settings());
  const first = g.selected;
  g.place(0);
  assert.equal(g.tapCell(first), 'removed');
  assert.ok(!g.tileUsed(0));
  g.undo();
  assert.ok(g.tileUsed(0));
  g.undo();
  assert.ok(!g.touched);
  assert.equal(g.selected, first);
  assert.equal(g.undo(), false);
});

test('hints: limited, locked, and solve even a wrongly filled board', () => {
  const s = settings({ hints: 3 });
  const g = new GM.Game(GM.generate('hard', 4), s);
  for (let k = 0; k < 3; k++) { const i = g.selected; g.hint(); assert.ok(g.isRight(i)); assert.equal(g.tapCell(i), null); }
  assert.equal(g.hint(), null);
  s.hints = 0; // unlimited
  while (g.selected !== null) g.place(g.puzzle.bank.findIndex((_, t) => !g.tileUsed(t)));
  for (let k = 0; !g.solved; k++) { assert.ok(k < 60); assert.ok(g.hint()); }
  assert.equal(new Set(Object.values(g.slot)).size, g.blanks.length);
});

test('a board survives closing the app', () => {
  const mem = {}, backend = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v) };
  const a = new GM.Store(backend);
  const p = GM.generate('expert', 5), g = new GM.Game(p, a.settings);
  g.place(0); g.place(1); g.hint(); g.place(rightTile(g)); g.seconds = 61;
  a.save('classic', p, g);
  const b = new GM.Store(backend), saved = b.saves[b.last];
  const g2 = new GM.Game(saved.puzzle, b.settings, saved.state);
  assert.deepEqual(g2.toJSON(), JSON.parse(JSON.stringify(g)));
  assert.ok(g2.undo());
  mem['saba-game-v1'] = '{broken';
  assert.deepEqual(new GM.Store(backend).settings, GM.DEFAULTS);
});

test('statistics and streak', () => {
  const st = new GM.Store({ getItem: () => null, setItem() {} });
  st.finished('classic', 'easy', 90, '2026-12-30');
  st.finished('2026-12-31', 'easy', 60, '2026-12-31');
  assert.deepEqual(st.level('easy'), { started: 0, solved: 2, best: 60, total: 150 });
  assert.equal(st.daily['2026-12-31'], 1);
  assert.equal(st.streak(new Date(2027, 0, 1, 9)), 2);
  st.finished('classic', 'easy', 60, '2027-01-01');
  assert.equal(st.streak(new Date(2027, 0, 1, 9)), 3);
  assert.equal(st.streak(new Date(2027, 0, 3, 9)), 0);
});

test('the grader agrees with boards worked out by hand', () => {
  // 3 + _ = _, _ + 4 = 9 : one direct chain.
  const chain = [{ op: '+', cells: [0, 1, 2] }, { op: '+', cells: [1, 3, 4] }];
  assert.deepEqual(GM.grade(chain, [3, 5, 8, 4, 9], [1, 2], [5, 8]), { direct: 2, start: 1, stuck: [] });
  // 10 - _ = _ alone with 3,7,... : 3/7 and 7/3 both fit, so it would be a guess.
  assert.deepEqual(GM.grade([{ op: '-', cells: [0, 1, 2] }], [10, 3, 7], [1, 2], [3, 7]), { direct: 0, start: 0, stuck: [{ pairs: 2, left: 2 }] });
});
