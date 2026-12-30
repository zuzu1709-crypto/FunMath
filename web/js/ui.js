/* Screens. Each screen is a function that fills #app; GM.back() serves the phone's back button. */
(function (root) {
  'use strict';
  const GM = root.GM;
  const store = new GM.Store({
    getItem: (k) => localStorage.getItem(k),
    setItem: (k, v) => localStorage.setItem(k, v),
  });
  const S = store.settings;
  const app = document.getElementById('app');
  const dialog = document.getElementById('dialog');

  let screen = 'home';
  let cur = null;      // {id, puzzle, game} of the board on screen
  let month = null;    // first day of the month shown in the calendar
  let returnTo = 'home';
  let lastPlace = 0;

  // ---------- small helpers ----------
  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') n.className = v;
      else if (k === 'onclick') n.addEventListener('click', v);
      else if (v === true) n.setAttribute(k, '');
      else if (v !== false && v != null) n.setAttribute(k, v);
    }
    n.append(...kids.flat().filter((x) => x != null && x !== false));
    return n;
  }
  // replaceChildren() is missing on phones with an old browser component
  function fill(node, kids) { node.textContent = ''; node.append(...kids); }
  const ICONS = {
    back: '<path d="M4 12h15M13 6l6 6-6 6"/>',
    gear: '<circle cx="12" cy="12" r="2.9"/><path stroke-width="2" d="M19.0 10.3L21.7 10.5L21.7 13.5L19.0 13.7L18.2 15.7L19.9 17.8L17.8 19.9L15.7 18.2L13.7 19.0L13.5 21.7L10.5 21.7L10.3 19.0L8.3 18.2L6.2 19.9L4.1 17.8L5.8 15.7L5.0 13.7L2.3 13.5L2.3 10.5L5.0 10.3L5.8 8.3L4.1 6.2L6.2 4.1L8.3 5.8L10.3 5.0L10.5 2.3L13.5 2.3L13.7 5.0L15.7 5.8L17.8 4.1L19.9 6.2L18.2 8.3z"/>',
    undo: '<path d="M9 5L4 10l5 5"/><path d="M4 10h10a5.5 5.5 0 010 11h-3"/>',
    bulb: '<path d="M9 18h6M10 21.3h4M12 2.7a6.5 6.5 0 00-3.8 11.8c.6.5.8 1.2.8 2h6c0-.8.2-1.5.8-2A6.5 6.5 0 0012 2.7z"/>',
    restart: '<path d="M19.5 12a7.5 7.5 0 11-2.3-5.4"/><path d="M19.8 3v4.5h-4.5"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 2.8v4M16 2.8v4"/>',
    stats: '<path d="M5 20.5v-7M12 20.5v-16M19 20.5v-11"/>',
    crown: '<path fill="#ffd257" stroke="#b97a08" stroke-width="1" d="M3 18.5L1.8 7.5l5.4 4.2L12 4l4.8 7.7 5.4-4.2L21 18.5z"/><circle cx="12" cy="14.5" r="1.7" fill="#d6402f" stroke="none"/>',
    prev: '<path d="M9 5l7 7-7 7"/>',
    next: '<path d="M15 5l-7 7 7 7"/>',
    cross: '<path d="M6 6l12 12M18 6L6 18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  };
  function icon(name) {
    const s = el('span', { class: 'icon', 'aria-hidden': 'true' });
    s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
    return s;
  }
  const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  /** Beside the level of a board that waits to be continued. */
  const timeSoFar = (saved) => [' · זמן: ', el('span', { dir: 'ltr' }, clock(saved.state.seconds || 0))];
  /** The running time in its own frame. */
  function timeBadge() {
    const time = el('span', { dir: 'ltr' });
    const badge = el('div', { class: 'time', role: 'timer', 'aria-label': 'זמן' }, time, icon('clock'));
    badge.tell = (s) => { time.textContent = clock(s); };
    badge.tell(0);
    return badge;
  }
  const dateText = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('he-IL', { day: 'numeric', month: 'long' });
  };
  const levelName = (l) => GM.LEVELS[l].name;
  const today = () => GM.dayKey(new Date());
  const beep = (k) => GM.feedback(k, S);

  function show(name, ...kids) {
    screen = name;
    app.className = 'screen-' + name;
    fill(app, kids.flat().filter((x) => x != null && x !== false && x !== ''));
    app.scrollTop = 0;
    document.documentElement.dataset.theme = S.dark ? 'dark' : 'light';
    if (root.Phone) root.Phone.setDark(S.dark);
  }
  const header = (title, sub, ...side) => el('header', {},
    el('button', { class: 'round', 'aria-label': 'חזרה', onclick: GM_back }, icon('back')),
    el('div', { class: 'title' }, typeof title === 'string' ? el('h1', {}, title) : title, sub),
    el('div', { class: 'side' }, ...side));

  function ask(title, text, buttons, cls) {
    fill(dialog, [el('div', { class: 'card ' + (cls || ''), role: 'alertdialog', 'aria-label': title },
      el('h2', {}, title), text && el('p', {}, text),
      buttons.map(([label, fn, main]) => el('button', { class: main ? 'big main' : 'big', onclick: () => { closeDialog(); fn(); } }, label)))]);
    dialog.hidden = false;
  }
  function closeDialog() { dialog.hidden = true; fill(dialog, []); dialog.onback = null; }

  // ---------- home ----------
  let updated = false; // just changed over to a new version
  function home() {
    stop();
    const h = new Date().getHours();
    const hello = h >= 5 && h < 12 ? 'בוקר טוב' : h >= 12 && h < 17 ? 'צהריים טובים' : h >= 17 && h < 21 ? 'ערב טוב' : 'לילה טוב';
    const saved = store.last && store.saves[store.last];
    show('home',
      el('div', { class: 'hello' }, el('div', { class: 'logo', dir: 'ltr', 'aria-hidden': 'true' },
        ...['7', '+', '5', '=', '12'].map((t) => el('span', {}, t))),
        el('h1', {}, hello + ',', el('br', {}), 'סבא איציק!'), updated ? el('p', { class: 'updated', role: 'status' }, 'המשחק עודכן לגרסה ' + GM.updater.version()) : el('p', {}, 'המשחק של סבא')),
      el('nav', {},
        saved && el('button', { class: 'big main', onclick: () => open(store.last) }, 'להמשיך לשחק',
          el('small', {}, store.last === 'classic' ? 'רמה: ' + levelName(saved.puzzle.level) : 'אתגר יומי, ' + dateText(store.last),
            timeSoFar(saved))),
        el('button', { class: saved ? 'big' : 'big main', onclick: levels }, 'משחק חדש'),
        el('button', { class: 'big', onclick: () => { month = null; daily(); } }, 'אתגר יומי',
          el('small', {}, store.daily[today()] ? 'של היום כבר נפתר, כל הכבוד!' : dateText(today()))),
        GM.duel && el('button', { class: 'big', onclick: GM.duel.open }, 'דו־קרב', el('small', { id: 'duelnote' }, GM.duel.homeNote())),
        el('div', { class: 'pair' },
          el('button', { class: 'big low', onclick: stats }, icon('stats'), 'הישגים'),
          el('button', { class: 'big low', onclick: () => { returnTo = 'home'; settings(); } }, icon('gear'), 'הגדרות'))));
    updated = false;
    renew();
    offerApp();
  }

  /** A new version of the app itself needs the player's agreement. Offered here only, once a day. */
  function offerApp(anyway) {
    const P = root.Phone;
    if (!P || !P.appUpdate || !P.appUpdate() || !dialog.hidden) return;
    if (!anyway && (screen !== 'home' || store.asked === today())) return;
    store.asked = today();
    store.write();
    ask('יש עדכון חדש', 'לוחצים "עדכן", ואז מאשרים במסך שייפתח. המשחקים שלך נשמרים.', [
      ['עדכן', () => P.installApp(), true], ['לא עכשיו', () => {}]]);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { failedOver = false; renew(); offerApp(); check(); } });

  function levels() {
    const notes = { easy: 'חיבור וחיסור, צעד אחרי צעד', medium: 'גם כפל וחילוק, עם קצת מחשבה', hard: 'לוח גדול, צריך להשוות אפשרויות', expert: 'הרבה משבצות ריקות והרבה מחשבה', master: 'לימים שבא לך אתגר אמיתי' };
    show('levels', header('משחק חדש'),
      el('nav', {}, Object.keys(GM.LEVELS).map((l, i) => el('button', { class: 'big level', 'data-level': l, onclick: () => pick(l) },
        el('span', { class: 'dots', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4].map((k) => el('i', { class: k <= i ? 'on' : '' }))),
        levelName(l), el('small', {}, notes[l])))));
  }
  function pick(level) {
    const old = store.saves.classic;
    if (old && Object.keys(old.state.slot).length) {
      ask('יש לוח שלא סיימת', 'רמה: ' + levelName(old.puzzle.level), [
        ['להמשיך את הלוח הקודם', () => open('classic'), true],
        ['להתחיל לוח חדש', () => fresh(level)]]);
    } else fresh(level);
  }
  const seed = () => Date.now() + '-' + Math.random();
  function fresh(level) {
    if (level !== 'master') return begin('classic', level, seed());
    // These take the longest to make, on a slow phone up to a second or two.
    fill(dialog, [el('div', { class: 'card' }, el('h2', {}, 'מכין לוח...'))]);
    dialog.hidden = false;
    dialog.onback = () => { dialog.hidden = false; }; // nothing to go back to for this moment
    setTimeout(() => { closeDialog(); begin('classic', level, seed()); }, 60);
  }
  function begin(id, level, s) {
    const puzzle = GM.generate(level, s);
    store.saves[id] = { puzzle, state: new GM.Game(puzzle, S).toJSON() };
    store.started(level);
    open(id);
  }
  function openDay(key) {
    if (store.saves[key]) open(key);
    else begin(key, GM.dailyLevel(key), 'daily-' + key);
  }

  // ---------- the board ----------
  function open(id) {
    const { puzzle, state } = store.saves[id];
    cur = { id, puzzle, game: new GM.Game(puzzle, S, state) };
    store.save(id, puzzle, cur.game);
    play();
  }
  function play() {
    const { id, puzzle, duel } = cur;
    const signs = { '+': '+', '-': '−', '*': '×', '/': S.divide };
    const board = el('div', { class: 'board', dir: 'ltr' });
    cur.cellEls = puzzle.cells.map((c, i) => {
      const n = el(c.blank ? 'button' : 'div', { class: c.blank ? 'cell blank' : 'cell', 'data-i': i });
      n.style.gridArea = `${c.r + 1} / ${c.c + 1}`;
      return n;
    });
    cur.eqEls = puzzle.eqs.map((e) => {
      const [a, b, c] = e.cells.map((i) => puzzle.cells[i]);
      const op = el('div', { class: 'cell sign' }, signs[e.op]);
      const eq = el('div', { class: 'cell sign' }, '=');
      op.style.gridArea = `${(a.r + b.r) / 2 + 1} / ${(a.c + b.c) / 2 + 1}`;
      eq.style.gridArea = `${(b.r + c.r) / 2 + 1} / ${(b.c + c.c) / 2 + 1}`;
      return { op, eq };
    });
    board.append(...cur.cellEls, ...cur.eqEls.flatMap((e) => [e.op, e.eq]));
    board.addEventListener('click', tapBoard);
    cur.board = board;

    cur.order = puzzle.bank.map((_, t) => t);
    if (S.sorted) cur.order.sort((a, b) => puzzle.bank[a] - puzzle.bank[b]);
    cur.tray = el('div', { class: 'tray', dir: 'ltr' });
    cur.tileEls = [];
    for (const t of cur.order) {
      cur.tileEls[t] = el('button', { class: 'tile', 'data-t': t, onclick: () => tapTile(t) }, String(puzzle.bank[t]));
      cur.tray.append(cur.tileEls[t]);
    }
    cur.note = el('div', duel ? { class: 'versus' } : { class: 'note', role: 'status' });
    cur.undo = el('button', { class: 'big tool', onclick: () => { if (cur.game.undo()) { beep('remove'); keep(); refresh(); } } }, icon('undo'), 'ביטול');
    cur.hintText = el('span', {});
    cur.hint = el('button', { class: 'big tool', onclick: tapHint }, icon('bulb'), cur.hintText);

    cur.time = timeBadge();
    if (duel) GM.duel.box(cur.note, cur.time);
    show('play',
      duel ? header(cur.note) : header(id === 'classic' ? levelName(puzzle.level) : dateText(id), el('div', { class: 'under' }, S.timer && cur.time, cur.note),
        el('button', { class: 'round', 'aria-label': 'להתחיל את הלוח מחדש', onclick: askRestart }, icon('restart')),
        el('button', { class: 'round', 'aria-label': 'הגדרות', onclick: () => { stop(); returnTo = 'play'; settings(); } }, icon('gear'))),
      el('div', { class: 'area' }, board), cur.tray,
      el('footer', {}, cur.hint, cur.undo));
    size();
    refresh();
    start();
    if (cur.game.failed) sayFailed();
  }

  /** Tablets get larger everything, and on their side the board and the numbers sit next to each other. */
  function fit() {
    const W = root.innerWidth, H = root.innerHeight;
    const tablet = Math.min(W, H) >= 600;
    const wide = tablet && W > H;
    const zoom = tablet ? Math.max(1, Math.min(1.6, wide ? W / 900 : W / 560, wide ? H / 560 : H / 740)) : 1;
    const d = document.documentElement;
    d.dataset.tablet = tablet ? '1' : '0';
    d.dataset.wide = wide ? '1' : '0';
    d.style.setProperty('--zoom', zoom);
    size();
  }
  /** Sizes a board in whole screen dots and puts it on a whole dot, so that every line is straight and equally thick. */
  function setCell(board, { cols, rows }, size) {
    const dots = root.devicePixelRatio || 1;
    const unit = (n, round) => round(n / dots * 64) / 64; // browsers count in 1/64 px
    const cell = unit(Math.floor(size * dots + 0.01), Math.round);
    board.style.setProperty('--thick', unit(Math.max(1, Math.round(dots)), Math.ceil) + 'px');
    // the thickness as really drawn, which the browser may have rounded
    board.style.setProperty('--lap', Math.ceil(parseFloat(getComputedStyle(board.firstChild).borderTopWidth) * 64) / 64 + 'px');
    board.style.setProperty('--cell', cell + 'px');
    board.style.gridTemplateColumns = `repeat(${cols}, ${cell}px)`;
    board.style.gridTemplateRows = `repeat(${rows}, ${cell}px)`;
    board.style.left = board.style.top = '0px';
    const box = board.getBoundingClientRect(), off = (n) => Math.round(n * dots) / dots - n + 'px';
    board.style.left = off(box.left);
    board.style.top = off(box.top);
    return cell;
  }
  /** Squares and tray numbers as large as the screen allows, up to a comfortable maximum. */
  function size() {
    if (screen !== 'play') return;
    const tablet = document.documentElement.dataset.tablet === '1';
    const wide = document.documentElement.dataset.wide === '1';
    const { cols, rows } = cur.puzzle;
    const count = cur.puzzle.bank.length;
    const area = cur.board.parentElement;
    cur.board.style.setProperty('--cell', '0px');
    cur.board.style.gridTemplateColumns = cur.board.style.gridTemplateRows = 'none';
    const perRow = wide ? (count <= 12 ? 3 : 4)
      : count <= 14 ? Math.min(7, Math.max(5, Math.ceil(count / 2))) : tablet ? 9 : 7;
    const gap = 6;
    let tile = Math.min(tablet ? 84 : 62, Math.floor((cur.tray.clientWidth - 16 - gap * (perRow - 1)) / perRow));
    cur.tray.style.gridTemplateColumns = 'none';
    cur.tray.style.setProperty('--tile', '0px');
    const lines = Math.ceil(count / perRow);
    if (wide) tile = Math.min(tile, Math.floor((cur.tray.clientHeight - 20 - gap * (lines - 1)) / lines / 0.9));
    cur.tray.style.gridTemplateColumns = `repeat(${perRow}, ${tile}px)`;
    cur.tray.style.setProperty('--tile', tile + 'px');
    const cell = Math.floor(Math.min(tablet ? 96 : 58, (area.clientWidth - 10) / cols, (area.clientHeight - 6) / rows) * 2) / 2;
    cur.cell = setCell(cur.board, cur.puzzle, cell);
  }

  function refresh() {
    const { game, puzzle } = cur;
    const m = game.marks();
    puzzle.eqs.forEach((e, k) => {
      const { op, eq } = cur.eqEls[k];
      for (const n of [op, eq]) {
        n.classList.toggle('good', m.eqs[k] && e.cells.some((i) => puzzle.cells[i].blank));
      }
    });
    cur.cellEls.forEach((n, i) => {
      const v = game.value(i), c = puzzle.cells[i];
      n.textContent = v === null ? '' : v;
      if (!c.blank) return;
      n.classList.toggle('filled', v !== null);
      n.classList.toggle('selected', i === game.selected && !game.solved);
      n.classList.toggle('locked', game.locked.includes(i));
      n.classList.toggle('bad', m.cells.includes(i));
      n.setAttribute('aria-label', v === null ? 'משבצת ריקה' : String(v));
    });
    cur.tileEls.forEach((n, t) => {
      n.classList.toggle('used', game.tileUsed(t));
      n.disabled = game.tileUsed(t);
    });
    cur.undo.disabled = !game.canUndo;
    const left = game.hintsLeft;
    cur.hintText.textContent = left === Infinity ? 'רמז' : `רמז (${left})`;
    cur.hint.disabled = left === 0;
    note();
  }
  function note() {
    const { game } = cur;
    if (cur.duel) return GM.duel.versus();
    const parts = [];
    if (S.mistakes === 'limit') parts.push(`טעויות ${game.mistakes}/${GM.MAX_MISTAKES}`);
    const wrong = game.full && !game.solved;
    if (wrong) parts.splice(0, 9, 'יש מספר שגוי');
    cur.note.textContent = parts.join(' · ');
    app.classList.toggle('told', wrong); // makes room for the message beside the time
    cur.time.tell(game.seconds);
  }

  /** A tap that lands next to an open square counts for the nearest one. */
  function tapBoard(ev) {
    const box = cur.board.getBoundingClientRect();
    const cell = cur.cell;
    const x = (ev.clientX - box.left) / cell, y = (ev.clientY - box.top) / cell;
    let best = null, dist = 0.95;
    for (const i of cur.game.blanks) {
      if (cur.game.locked.includes(i)) continue;
      const c = cur.puzzle.cells[i];
      const inside = x >= c.c && x < c.c + 1 && y >= c.r && y < c.r + 1;
      const d = inside ? 0 : Math.hypot(x - c.c - 0.5, y - c.r - 0.5);
      // Only a direct hit removes a number; near misses just select empty squares.
      if (d > 0 && i in cur.game.slot) continue;
      if (d < dist) { best = i; dist = d; }
    }
    if (best === null) return;
    const done = cur.game.tapCell(best);
    if (!done) return;
    beep(done === 'removed' ? 'remove' : 'tap');
    keep();
    refresh();
  }
  function tapTile(t) {
    // A shaky finger often taps twice: the second tap must not place another number.
    const now = performance.now();
    if (now - lastPlace < 280) return;
    const r = cur.game.place(t);
    if (!r) return;
    lastPlace = now;
    placed(r);
  }
  function tapHint() {
    const now = performance.now();
    if (now - lastPlace < 600) return;
    const r = cur.game.hint();
    if (!r) return;
    lastPlace = now;
    placed(r);
  }
  function placed(r) {
    refresh();
    if (r.solved) return won();
    keep();
    const mode = cur.game.settings.mistakes;
    const bad = mode === 'instant' || mode === 'limit' ? r.wrong : mode === 'gentle' && r.equations.includes('wrong');
    beep(bad ? 'wrong' : mode !== 'end' && r.equations.includes('right') ? 'right' : 'tap');
    if (r.failed) sayFailed();
  }
  function keep() {
    if (cur.duel) GM.duel.changed();
    else store.save(cur.id, cur.puzzle, cur.game);
  }

  function won() {
    stop();
    if (cur.duel) {
      cur.board.classList.add('done');
      return GM.duel.solved();
    }
    const { id, puzzle, game } = cur;
    const before = store.level(puzzle.level).best;
    store.finished(id, puzzle.level, game.seconds, today());
    beep('win');
    cur.board.classList.add('done');
    confetti();
    const here = cur;
    setTimeout(() => {
      if (cur === here && screen === 'play') finish(before !== null && game.seconds < before);
    }, 1900);
  }
  function confetti() {
    const box = el('div', { class: 'confetti', 'aria-hidden': 'true' });
    const colors = ['#f6b93b', '#e55039', '#38ada9', '#1d5fc4', '#8e5cd9', '#78c94b'];
    for (let i = 0; i < 70; i++) {
      const p = el('i', {});
      p.style.left = Math.random() * 100 + '%';
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = Math.random() * 0.9 + 's';
      p.style.animationDuration = 1.6 + Math.random() * 1.2 + 's';
      p.style.setProperty('--drift', Math.round(Math.random() * 160 - 80) + 'px');
      if (i % 3 === 0) p.style.borderRadius = '50%';
      box.append(p);
    }
    document.body.append(box);
    setTimeout(() => box.remove(), 3800);
  }
  const hintsText = (n) => (n === 0 ? 'בלי רמזים!' : n === 1 ? 'רמז אחד' : String(n));
  function finish(record) {
    const { id, puzzle, game } = cur;
    const streak = store.streak(new Date());
    summary('כל הכבוד, סבא איציק!', true, [
      ['רמה', levelName(puzzle.level)],
      ['זמן', clock(game.seconds) + (record ? ' שיא חדש!' : '')],
      ['רמזים', hintsText(game.hintsUsed)],
      ...(streak > 1 ? [['ימים ברצף', String(streak)]] : [])],
    [id === 'classic' ? ['עוד לוח ברמה הזאת', () => fresh(puzzle.level)] : ['חזרה ללוח השנה', daily],
      ['למסך הראשי', home]]);
  }
  /** The screen after a solved board: rows are [label, value], buttons are [label, action]. */
  function summary(title, crown, rows, buttons) {
    const { puzzle } = cur;
    const board = cur.board.cloneNode(true);
    board.setAttribute('aria-hidden', 'true');
    board.querySelectorAll('button').forEach((b) => { b.tabIndex = -1; });
    const scale = (cell) => setCell(board, puzzle, cell);
    show('win',
      el('div', { class: 'trophy' }, el('h1', {}, title), crown && icon('crown'), el('div', { class: 'frame' }, board)),
      el('div', { class: 'result' },
        el('div', { class: 'rows' }, rows.map(([a, b]) => el('div', { class: 'row' }, el('span', {}, a), el('b', {}, b)))),
        buttons.map(([label, f], i) => el('button', { class: i ? 'big plain' : 'big', onclick: f }, label))));
    // As large as fits together with everything else on this screen.
    let cell = Math.min(30, 270 / puzzle.cols);
    for (scale(cell); app.scrollHeight > app.clientHeight && cell > 9; scale(cell)) cell -= 1;
  }
  function sayFailed() {
    ask('נגמרו הטעויות', 'לא נורא, אפשר לנסות שוב', [
      ['לנסות שוב את הלוח', restart, true],
      ['לשחק בלי הגבלת טעויות', () => { S.mistakes = 'instant'; keep(); refresh(); }]]);
    dialog.onback = home;
  }
  function askRestart() {
    if (cur.game.solved) return;
    ask('להתחיל את הלוח מחדש?', 'כל המספרים יחזרו למטה', [['לא, להמשיך לשחק', () => {}, true], ['כן, מהתחלה', restart]]);
  }
  function restart() { cur.game.reset(); keep(); refresh(); }

  // ---------- time ----------
  let ticker = null;
  function start() {
    stop();
    if (cur.duel) return; // keeps its own time
    ticker = setInterval(() => {
      if (document.hidden || !dialog.hidden || cur.game.solved) return;
      cur.game.seconds++;
      cur.time.tell(cur.game.seconds);
      if (cur.game.seconds % 10 === 0) keep();
    }, 1000);
  }
  function stop() {
    if (ticker === null) return;
    clearInterval(ticker);
    ticker = null;
    if (!cur.game.solved && !cur.duel) keep();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && ticker !== null && !cur.game.solved && !cur.duel) keep(); });

  // ---------- daily ----------
  function daily() {
    stop();
    const now = new Date();
    month = month || new Date(now.getFullYear(), now.getMonth(), 1);
    const y = month.getFullYear(), m = month.getMonth();
    const isNow = y === now.getFullYear() && m === now.getMonth();
    const go = (step) => () => { month = new Date(y, m + step, 1); daily(); };
    const key = today(), begun = store.saves[key];
    const days = [];
    for (let k = 0; k < month.getDay(); k++) days.push(el('span', {}));
    for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
      const day = GM.dayKey(new Date(y, m, d));
      const solved = store.daily[day];
      days.push(el('button', {
        class: 'day' + (day === key ? ' today' : '') + (solved ? ' solved' : ''), disabled: day > key,
        'aria-label': dateText(day) + (solved ? ', נפתר' : ''), onclick: () => openDay(day),
      }, String(d), solved && icon('check')));
    }
    show('daily', header('אתגר יומי'),
      el('div', { class: 'month' },
        el('button', { class: 'round', 'aria-label': 'החודש הקודם', onclick: go(-1) }, icon('prev')),
        el('h2', {}, month.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' })),
        el('button', { class: 'round', 'aria-label': 'החודש הבא', disabled: isNow, onclick: go(1) }, icon('next'))),
      el('div', { class: 'days' }, ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'].map((d) => el('b', {}, d + '׳')), days),
      el('nav', {}, el('button', { class: 'big main', onclick: () => openDay(key) },
        begun ? 'להמשיך את של היום' : store.daily[key] ? 'לשחק שוב את של היום' : 'לשחק את של היום',
        el('small', {}, 'רמה: ' + levelName(GM.dailyLevel(key)), begun && timeSoFar(begun)))));
  }

  // ---------- statistics ----------
  function stats() {
    const total = Object.values(store.stats).reduce((n, s) => n + s.solved, 0);
    show('stats', header('הישגים'),
      el('div', { class: 'tiles' },
        el('div', {}, el('b', {}, String(total)), 'לוחות נפתרו'),
        el('div', {}, el('b', {}, String(store.streak(new Date()))), 'ימים ברצף')),
      Object.keys(GM.LEVELS).map((l) => {
        const s = store.stats[l] || { solved: 0 };
        const row = (a, b) => el('div', { class: 'row' }, el('span', {}, a), el('b', {}, b));
        return el('section', {}, el('h2', {}, levelName(l)), row('לוחות שנפתרו', String(s.solved)),
          s.solved > 0 && row('הזמן הטוב ביותר', clock(s.best)), s.solved > 0 && row('זמן ממוצע', clock(s.total / s.solved)));
      }));
  }

  // ---------- settings ----------
  function settings() {
    const set = (k, v) => () => {
      S[k] = v; store.write();
      const y = app.scrollTop; settings(); app.scrollTop = y;
      beep('tap');
    };
    const choice = (title, key, list) => el('section', {}, el('h2', {}, title), el('div', { role: 'radiogroup', 'aria-label': title },
      list.map(([v, label, small]) => el('button', { class: 'option', role: 'radio', 'data-set': key + ':' + v, 'aria-checked': String(S[key] === v), onclick: set(key, v) },
        el('span', { class: 'mark' }, S[key] === v && icon('check')), el('span', {}, label, small && el('small', {}, small))))));
    const toggle = (key, label) => el('button', { class: 'option switch', role: 'switch', 'data-set': key, 'aria-checked': String(S[key]), onclick: set(key, !S[key]) },
      el('span', {}, label), el('span', { class: 'state' }, S[key] ? 'פועל' : 'כבוי'));
    show('settings', header('הגדרות'),
      el('section', {}, el('button', { class: 'option', onclick: how }, 'איך משחקים?')),
      choice('מה קורה כשטועים', 'mistakes', [
        ['gentle', 'סימון עדין', 'מספר שגוי מסומן כשהתרגיל שלו מלא'],
        ['instant', 'סימון מיידי', 'כל מספר שגוי מסומן ברגע ששמים אותו'],
        ['end', 'בדיקה רק בסוף', 'שום דבר לא מסומן עד שהלוח מלא'],
        ['limit', 'שלוש טעויות', 'אחרי שלוש טעויות מתחילים את הלוח מחדש']]),
      choice('רמזים בכל לוח', 'hints', [[3, 'שלושה'], [5, 'חמישה'], [0, 'בלי הגבלה']]),
      el('section', {}, el('h2', {}, 'תצוגה וצליל'),
        toggle('big', 'מספרים גדולים'), toggle('dark', 'מסך כהה'), toggle('sound', 'צלילים'),
        toggle('vibrate', 'רטט'), toggle('timer', 'להציג זמן'), toggle('sorted', 'לסדר את המספרים מקטן לגדול')),
      choice('סימן החילוק', 'divide', [['÷', '÷'], [':', ':'], ['/', '/']]),
      GM.updater ? updates() : []);
    document.documentElement.dataset.big = S.big ? '1' : '0';
  }
  // ---------- updates ----------
  // Looked for whenever the game comes on screen, and downloaded in the background. The game changes over on the
  // home screen only, and says so; in the settings one can also ask by hand.
  const MARK = 'saba-updating';
  let updateNote = '', byHand = false, checking = false, tries = 0, waiting = false;
  let failedOver = false; // the change did not bring another version: not again before the next opening
  function check(hand) {
    if (!GM.updater) return;
    if (hand) byHand = true;
    tries = hand ? 1 : 4;
    if (checking) return;
    checking = true;
    GM.updater.check();
  }
  function renew() {
    if (!waiting || failedOver || screen !== 'home' || !dialog.hidden || document.hidden || document.querySelector('.strip')) return;
    waiting = false;
    const card = el('div', { class: 'card', role: 'status' }, el('h2', {}, 'מעדכן את המשחק...'),
      el('p', {}, 'זה לוקח רק רגע. הלוחות וההישגים שלך נשמרים.'), el('div', { class: 'progress' }, el('i')));
    fill(dialog, [card]);
    dialog.hidden = false;
    dialog.onback = () => { fill(dialog, [card]); dialog.hidden = false; };
    setTimeout(() => {
      closeDialog();
      if (document.hidden) { waiting = true; return; } // the player left: a version must open on screen to prove itself
      changeOver();
    }, 2500); // long enough to read
  }
  function changeOver() {
    localStorage.setItem(MARK, GM.updater.version());
    GM.updater.restart();
  }
  function updates() {
    const note = el('p', { class: 'update-note', role: 'status' }, updateNote || 'המשחק מתעדכן לבד');
    return el('section', {}, el('h2', {}, 'גרסה ' + GM.updater.version()), note,
      el('button', { class: 'option', onclick: () => { note.textContent = 'בודק...'; check(true); } }, 'לבדוק אם יש עדכון'));
  }
  GM.updateResult = function (result) {
    // also the answer when the app is already busy checking by itself
    if (result === 'failed' && tries-- > 0) { setTimeout(() => GM.updater.check(), byHand ? 1500 : 3000); return; }
    checking = false;
    const hand = byHand;
    byHand = false;
    if (!hand || screen !== 'settings') {
      if (result === 'ready') { waiting = true; renew(); }
      if (result === 'app') offerApp();
      return;
    }
    if (result === 'app') {
      settings();
      return offerApp(true);
    }
    if (result === 'ready') {
      updateNote = 'יש גרסה חדשה. היא תופיע בפתיחה הבאה';
      ask('יש גרסה חדשה', 'הלוח וההישגים נשמרים', [
        ['לעבור אליה עכשיו', changeOver, true], ['אחר כך', () => {}]]);
    } else updateNote = result === 'none' ? 'זו הגרסה הכי חדשה' : 'לא הצלחתי לבדוק. אולי אין אינטרנט';
    const y = app.scrollTop; settings(); app.scrollTop = y;
    updateNote = '';
  };

  const step = (n, t) => el('li', {}, el('b', {}, n), el('span', {}, t));
  /** First visit with the private link on an iPhone. */
  function install() {
    show('install', el('div', { class: 'talk' }, el('h2', {}, 'עוד רגע מתחילים'), el('p', {}, 'מוסיפים את המשחק למסך הבית, ומשחקים משם:')),
      el('ol', {},
        step('1', 'לוחצים על כפתור השיתוף: ריבוע עם חץ למעלה. אם הוא לא מופיע, לוחצים קודם על שלוש הנקודות.'),
        step('2', 'גוללים ובוחרים "הוספה למסך הבית", ואז "הוספה".'),
        step('3', 'סוגרים את הדף, ופותחים את המשחק מהסמל החדש.')));
  }
  function how() {
    show('how', header('איך משחקים?'),
      el('div', { class: 'demo', dir: 'ltr' }, ['7', '+', '', '=', '12'].map((t) => el('div', { class: 'cell' + (t ? '' : ' blank selected') }, t))),
      el('ol', {},
        step('1', 'המטרה: שכל תרגיל בלוח יצא נכון, גם לרוחב וגם לאורך.'),
        step('2', 'נוגעים במשבצת ריקה. היא נצבעת בכחול.'),
        step('3', 'נוגעים במספר מתחת ללוח, והוא קופץ למשבצת.'),
        step('4', 'טעית? נוגעים במספר שבלוח והוא חוזר למטה.'),
        step('5', 'נתקעת? לוחצים על רמז.')),
      el('nav', {}, el('button', { class: 'big main', onclick: GM_back }, 'הבנתי')));
  }

  // ---------- back button ----------
  /** Returns false when already on the home screen, so the phone may leave the app. */
  function GM_back() {
    if (!dialog.hidden) {
      const f = dialog.onback;
      closeDialog();
      if (f) f();
      return true;
    }
    if (screen === 'home') return false;
    if (GM.duel && GM.duel.back()) return true;
    if (screen === 'how') settings();
    else if (screen === 'settings' && returnTo === 'play') play();
    else if (screen === 'play' && cur.id !== 'classic') daily();
    else home();
    return true;
  }
  GM.back = () => GM_back();

  root.addEventListener('resize', fit);
  fit();
  document.documentElement.dataset.big = S.big ? '1' : '0';
  GM.debug = { store, current: () => cur, begin };
  // Only phones that got the private install file or link know the Firebase project; the others have no duel button.
  try { GM.FIREBASE = JSON.parse(GM.wire.firebase()); } catch (e) { GM.FIREBASE = null; }
  if (GM.FIREBASE && !GM.needsInstall) {
    GM.startDuels({
      el, icon, show, header, ask, store, beep, confetti, summary, hintsText, clock, levelName, today, home, stop, size,
      screen: () => screen,
      homeNote: (text) => { const n = document.getElementById('duelnote'); if (n) n.textContent = text; },
      cover: (card) => { fill(dialog, [card]); dialog.hidden = false; dialog.onback = () => { fill(dialog, [card]); dialog.hidden = false; }; },
      uncover: closeDialog,
      /** Makes room at the top of every screen. */
      room: (px) => { app.style.paddingTop = px ? px + 'px' : ''; fit(); },
      /** Same rules for both players: mistakes are only marked, and there is one hint. */
      playDuel(puzzle, state) {
        const rules = Object.create(S, { mistakes: { value: 'gentle' }, hints: { value: 1 } });
        cur = { id: 'duel', duel: true, puzzle, game: new GM.Game(puzzle, rules, state) };
        play();
        return cur.game;
      },
    });
  }
  if (GM.needsInstall) install();
  else {
    if (!GM.updater) home();
    else {
      let drawn = false;
      GM.updater.start(() => {
        const from = localStorage.getItem(MARK), now = GM.updater.version();
        localStorage.removeItem(MARK);
        updated = from !== null && +from !== +now;
        failedOver = from !== null && !updated;
        if (!drawn || (updated && screen === 'home' && dialog.hidden)) home();
        drawn = true;
        setTimeout(check);
      });
      if (!drawn) { drawn = true; home(); } // a web page learns its version a moment later
    }
  }
  if (root.Phone) root.Phone.ready(); // tells the app that this version works
})(globalThis);
