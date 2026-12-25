/* Counts the solutions of a board, given which numbers are in the tray. */
(function (root) {
  'use strict';
  const GM = (root.GM = root.GM || {});

  GM.holds = function (op, a, b, c) {
    switch (op) {
      case '+': return a + b === c;
      case '-': return a - b === c;
      case '*': return a * b === c;
      case '/': return b !== 0 && a === b * c;
    }
    return false;
  };

  /** The missing value (index `at`: 0=a, 1=b, 2=c) of an equation, or null if there is no whole one. */
  GM.missing = function (op, v, at) {
    const [a, b, c] = v;
    let x;
    if (op === '+') x = at === 0 ? c - b : at === 1 ? c - a : a + b;
    else if (op === '-') x = at === 0 ? c + b : at === 1 ? a - c : a - b;
    else if (op === '*') x = at === 0 ? c / b : at === 1 ? c / a : a * b;
    else x = at === 0 ? b * c : at === 1 ? a / c : a / b;
    return Number.isInteger(x) && x > 0 ? x : null;
  };

  /**
   * eqs: [{cells:[i,j,k], op}], values: number|null per cell, bank: numbers for the null cells.
   * Returns 0, 1 or 2 (2 = more than one). -1 when the search budget ran out.
   */
  GM.countSolutions = function (eqs, values, bank, budget) {
    const vals = values.slice();
    const left = new Map();
    for (const n of bank) left.set(n, (left.get(n) || 0) + 1);
    let nodes = budget || 4000;
    let found = 0;
    const has = (n) => (left.get(n) || 0) > 0;
    const take = (i, n) => { vals[i] = n; left.set(n, left.get(n) - 1); };
    const give = (i) => { left.set(vals[i], left.get(vals[i]) + 1); vals[i] = null; };

    function options(eq) {
      const v = eq.cells.map((i) => vals[i]);
      const open = [0, 1, 2].filter((k) => v[k] === null);
      if (!open.length) return null;
      if (open.length === 3) return { size: Infinity, open };
      const out = [];
      if (open.length === 1) {
        const x = GM.missing(eq.op, v, open[0]);
        if (x !== null && has(x)) out.push([x]);
      } else {
        for (const [n, count] of left) {
          if (!count) continue;
          v[open[0]] = n;
          const x = GM.missing(eq.op, v, open[1]);
          if (x !== null && (left.get(x) || 0) > (x === n ? 1 : 0)) out.push([n, x]);
        }
      }
      return { size: out.length, open, out };
    }

    function search() {
      if (--nodes < 0) return;
      let best = null, bestEq = null;
      for (const eq of eqs) {
        const o = options(eq);
        if (o && (!best || o.size < best.size)) {
          best = o; bestEq = eq;
          if (o.size === 0) return;
          if (o.size === 1) break;
        }
      }
      if (!best) { found++; return; }
      if (best.size === Infinity) {
        const cell = bestEq.cells[0];
        for (const n of [...left.keys()]) {
          if (!has(n)) continue;
          take(cell, n); search(); give(cell);
          if (found > 1 || nodes < 0) return;
        }
        return;
      }
      for (const choice of best.out) {
        const cells = best.open.map((k) => bestEq.cells[k]);
        choice.forEach((n, k) => take(cells[k], n));
        search();
        cells.forEach(give);
        if (found > 1 || nodes < 0) return;
      }
    }
    // An equation without blanks is not looked at by search(), so check those first;
    // equations that become full during the search are checked by the wrapper below.
    const base = search;
    search = function () {
      for (const eq of eqs) {
        const [a, b, c] = eq.cells.map((i) => vals[i]);
        if (a !== null && b !== null && c !== null && !GM.holds(eq.op, a, b, c)) return;
      }
      base();
    };
    search();
    return found > 1 ? 2 : nodes < 0 ? -1 : found;
  };

  /**
   * Solves the way a person does, and reports how hard that was.
   *   direct  - squares found from an equation that misses one number
   *   start   - how many of those are available before anything is filled
   *   stuck   - one entry per moment with no such equation left. Then a person takes an equation
   *             that misses two numbers and tries the pairs in the tray that fit it. Each entry:
   *             pairs = how many fit, left = how many survive following their direct consequences.
   * left = 1 means pure logic is enough at that moment; more would mean guessing.
   */
  GM.grade = function (eqs, solution, blankCells, bank) {
    const vals = solution.map((v, i) => (blankCells.includes(i) ? null : v));
    const tray = bank.slice();
    const put = (vs, tr, i, n) => {
      const k = tr.indexOf(n);
      if (k < 0) return false;
      tr.splice(k, 1); vs[i] = n;
      return true;
    };
    const openOf = (vs, eq) => eq.cells.filter((i) => vs[i] === null);
    // Follows direct consequences; false on a contradiction.
    const follow = (vs, tr, onStep) => {
      for (let moved = true; moved;) {
        moved = false;
        for (const eq of eqs) {
          const v = eq.cells.map((i) => vs[i]);
          const n = v.filter((x) => x === null).length;
          if (n === 0 && !GM.holds(eq.op, v[0], v[1], v[2])) return false;
          if (n !== 1) continue;
          const at = v.indexOf(null), x = GM.missing(eq.op, v, at);
          if (x === null || !put(vs, tr, eq.cells[at], x)) return false;
          if (onStep) onStep();
          moved = true;
        }
      }
      return true;
    };
    const start = new Set(eqs.map((e) => openOf(vals, e)).filter((o) => o.length === 1).map((o) => o[0])).size;
    let direct = 0;
    const stuck = [];
    for (;;) {
      follow(vals, tray, () => direct++);
      if (!tray.length) break;
      let best = null;
      for (const eq of eqs) {
        const open = openOf(vals, eq);
        if (open.length !== 2) continue;
        let pairs = 0, left = 0;
        for (const n of new Set(tray)) {
          const vs = vals.slice(), tr = tray.slice();
          put(vs, tr, open[0], n);
          const v = eq.cells.map((i) => vs[i]);
          const x = GM.missing(eq.op, v, v.indexOf(null));
          if (x === null || !put(vs, tr, open[1], x)) continue;
          pairs++;
          if (follow(vs, tr)) left++;
        }
        // A person looks for the equation that settles things with the least trying.
        if (!best || left < best.left || (left === best.left && pairs < best.pairs)) best = { pairs, left, open };
      }
      if (!best) { stuck.push({ pairs: Infinity, left: Infinity }); break; }
      stuck.push({ pairs: best.pairs, left: best.left });
      best.open.forEach((i) => put(vals, tray, i, solution[i]));
    }
    return { direct, start, stuck };
  };
})(globalThis);
