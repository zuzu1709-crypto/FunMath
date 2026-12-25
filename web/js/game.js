/* State of one board: placing, undo, hints and how mistakes are treated. No DOM here. */
(function (root) {
  'use strict';
  const GM = (root.GM = root.GM || {});
  GM.MAX_MISTAKES = 3;

  /** settings is read live, so changing it mid-board takes effect at once. */
  GM.Game = class {
    constructor(puzzle, settings, saved) {
      this.puzzle = puzzle;
      this.settings = settings;
      this.blanks = puzzle.cells.map((c, i) => (c.blank ? i : -1)).filter((i) => i >= 0)
        .sort((a, b) => puzzle.cells[a].r - puzzle.cells[b].r || puzzle.cells[a].c - puzzle.cells[b].c);
      // slot[i] = index in puzzle.bank of the tile lying on cell i
      this.reset();
      if (saved) Object.assign(this, JSON.parse(JSON.stringify(saved)));
    }

    reset() {
      this.slot = {};
      this.locked = [];
      this.history = [];
      this.hintsUsed = 0;
      this.mistakes = 0;
      this.seconds = 0;
      this.solved = false;
      this.selected = this.blanks[0];
    }

    toJSON() {
      const { slot, locked, history, hintsUsed, mistakes, seconds, solved, selected } = this;
      return { slot, locked, history, hintsUsed, mistakes, seconds, solved, selected };
    }

    get touched() { return Object.keys(this.slot).length > 0; }
    get full() { return this.blanks.every((i) => i in this.slot); }
    get failed() { return this.settings.mistakes === 'limit' && this.mistakes >= GM.MAX_MISTAKES && !this.solved; }
    get hintsLeft() { return Math.max(0, (this.settings.hints || Infinity) - this.hintsUsed); }
    get canUndo() { return this.history.length > 0 && !this.solved && !this.failed; }

    value(i) {
      const c = this.puzzle.cells[i];
      if (!c.blank) return c.v;
      return i in this.slot ? this.puzzle.bank[this.slot[i]] : null;
    }
    tileUsed(t) { return Object.values(this.slot).includes(t); }
    isRight(i) { return this.value(i) === this.puzzle.cells[i].v; }

    /** 'open' | 'right' | 'wrong' for an equation, regardless of what is shown. */
    equation(eq) {
      const [a, b, c] = eq.cells.map((i) => this.value(i));
      if (a === null || b === null || c === null) return 'open';
      return GM.holds(eq.op, a, b, c) ? 'right' : 'wrong';
    }

    /** What the player may see under the chosen mistakes mode. */
    marks() {
      const mode = this.settings.mistakes;
      const wrongEq = (i) => this.puzzle.eqs.some((e) => e.cells.includes(i) && this.equation(e) === 'wrong');
      const shown = (i) => this.full || mode === 'instant' || mode === 'limit' || (mode === 'gentle' && wrongEq(i));
      return {
        // Finished equations get a quiet "right"; a mistake is shown on the number itself.
        eqs: this.puzzle.eqs.map((e) => (mode !== 'end' || this.full) && this.equation(e) === 'right'),
        cells: this.blanks.filter((i) => i in this.slot && !this.isRight(i) && shown(i)),
      };
    }

    /** Tap on a cell. A placed number goes back to the tray. */
    tapCell(i) {
      if (this.solved || this.failed || !this.puzzle.cells[i].blank || this.locked.includes(i)) return null;
      const removed = i in this.slot;
      if (removed) {
        this.remember();
        delete this.slot[i];
      }
      this.selected = i;
      return removed ? 'removed' : 'selected';
    }

    /** Tap on a tray number: puts it in the selected cell. */
    place(tile) {
      const i = this.selected;
      if (this.solved || this.failed || i === null || i in this.slot || this.tileUsed(tile)) return null;
      this.remember();
      this.slot[i] = tile;
      const wrong = !this.isRight(i);
      if (wrong && this.settings.mistakes === 'limit') this.mistakes++;
      return this.after(i, wrong);
    }

    hint() {
      if (this.solved || this.failed || this.hintsLeft === 0) return null;
      let i = this.selected;
      if (i === null || i in this.slot) i = this.blanks.find((b) => !this.isRight(b));
      if (i === undefined) return null;
      const want = this.puzzle.cells[i].v;
      const tiles = this.puzzle.bank.map((n, t) => (n === want ? t : -1)).filter((t) => t >= 0);
      delete this.slot[i];
      let tile = tiles.find((t) => !this.tileUsed(t));
      if (tile === undefined) { // the number lies on a wrong cell: take it from there
        const from = this.blanks.find((b) => tiles.includes(this.slot[b]) && !this.isRight(b));
        tile = this.slot[from];
        delete this.slot[from];
      }
      this.slot[i] = tile;
      this.locked.push(i);
      this.hintsUsed++;
      this.history = []; // a hint cannot be taken back
      return this.after(i, false);
    }

    undo() {
      if (!this.canUndo) return false;
      const last = this.history.pop();
      this.slot = last.slot;
      this.selected = last.selected;
      return true;
    }

    remember() { this.history.push({ slot: { ...this.slot }, selected: this.selected }); }

    after(i, wrong) {
      this.solved = this.blanks.every((b) => this.isRight(b));
      this.selected = this.nextEmpty(i);
      const touching = this.puzzle.eqs.filter((e) => e.cells.includes(i)).map((e) => this.equation(e));
      return { cell: i, wrong, solved: this.solved, failed: this.failed, equations: touching };
    }

    /** Prefer finishing the equation just touched, then reading order. */
    nextEmpty(i) {
      const empty = (b) => this.puzzle.cells[b].blank && !(b in this.slot);
      const near = this.puzzle.eqs.filter((e) => e.cells.includes(i))
        .map((e) => e.cells.filter(empty)).filter((c) => c.length).sort((a, b) => a.length - b.length);
      if (near.length) return near[0][0];
      const next = this.blanks.find(empty);
      return next === undefined ? null : next;
    }
  };
})(globalThis);
