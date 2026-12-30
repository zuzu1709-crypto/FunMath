/* Settings, saved boards, statistics and dates. Everything stays on the phone. */
(function (root) {
  'use strict';
  const GM = (root.GM = root.GM || {});
  const KEY = 'saba-game-v1';

  GM.DEFAULTS = {
    mistakes: 'gentle', // gentle | instant | end | limit
    hints: 3,           // 0 = unlimited
    sound: true, vibrate: true, dark: false, big: true, timer: true, sorted: true, divide: '÷',
  };

  const pad = (n) => String(n).padStart(2, '0');
  GM.dayKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  // Harder toward the weekend. Index = day of week, Sunday first.
  const DAILY = ['easy', 'medium', 'medium', 'hard', 'medium', 'hard', 'expert'];
  GM.dailyLevel = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return DAILY[new Date(y, m - 1, d).getDay()];
  };

  GM.Store = class {
    constructor(backend) {
      this.backend = backend;
      let data = {};
      try { data = JSON.parse(backend.getItem(KEY)) || {}; } catch (e) { /* start fresh */ }
      this.settings = { ...GM.DEFAULTS, ...data.settings };
      // The time used to be hidden unless asked for. It is turned on once for everyone; whoever hides it after that is obeyed.
      if (!data.timeShown) this.settings.timer = true;
      this.saves = data.saves || {};   // 'classic' or a day key -> {puzzle, state}
      this.last = data.last || null;
      this.stats = data.stats || {};   // level -> {started, solved, best, total}
      this.days = data.days || {};     // days on which any board was solved
      this.daily = data.daily || {};   // daily boards solved
      this.asked = data.asked || null; // day on which a new app was last offered
      this.duels = { won: 0, lost: 0, current: null, ...data.duels }; // current: a duel being played
      this.duels.me = this.duels.me || {}; // this phone's identity in Firebase
    }
    write() {
      const { settings, saves, last, stats, days, daily, asked, duels } = this;
      try { this.backend.setItem(KEY, JSON.stringify({ settings, saves, last, stats, days, daily, asked, duels, timeShown: true })); }
      catch (e) { /* storage full or blocked: the game still works */ }
    }
    level(name) {
      return (this.stats[name] = this.stats[name] || { started: 0, solved: 0, best: null, total: 0 });
    }
    save(id, puzzle, game) {
      this.saves[id] = { puzzle, state: game.toJSON() };
      this.last = id;
      this.write();
    }
    started(level) { this.level(level).started++; this.write(); }
    finished(id, level, seconds, today) {
      const s = this.level(level);
      s.solved++;
      s.total += seconds;
      s.best = s.best === null ? seconds : Math.min(s.best, seconds);
      this.days[today] = 1;
      if (id !== 'classic') this.daily[id] = 1;
      delete this.saves[id];
      if (this.last === id) this.last = Object.keys(this.saves).pop() || null;
      this.write();
    }
    /** Days in a row, ending today or yesterday. */
    streak(now) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
      if (!this.days[GM.dayKey(d)]) d.setDate(d.getDate() - 1);
      let n = 0;
      while (this.days[GM.dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
      return n;
    }
  };
})(globalThis);
