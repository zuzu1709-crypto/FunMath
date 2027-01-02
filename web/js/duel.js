/* Duels between the phones the manager approved: joining, the list of players, invitations, the race. */
(function (root) {
  'use strict';
  const GM = root.GM;
  const INVITE_MS = 120000, BEAT_MS = 25000, GONE_MS = 70000;

  GM.nameProblem = (name) => (name.length < 2 ? 'השם קצר מדי' : name.length > 14 ? 'השם ארוך מדי'
    : /^[\p{L}\p{N} '"׳״־-]+$/u.test(name) ? '' : 'אפשר לכתוב רק אותיות ומספרים');
  GM.cleanName = (text) => text.normalize('NFKC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  /** Two names that look the same get the same key, and a key belongs to one phone only. */
  GM.nameKey = (name) => GM.cleanName(name).toLowerCase().replace(/["'׳״]/g, '').replace(/[־-]/g, ' ').replace(/\s+/g, ' ').trim();

  GM.startDuels = function (ui) {
    const { el, icon, show, header, ask, store } = ui;
    const D = store.duels;
    const net = new GM.Net(GM.FIREBASE, D.me, () => store.write());
    let state = D.me.uid ? 'offline' : 'none'; // none | pending | member | offline
    let mine = null, request = null, admin = false;
    let players = {}, requests = {}, seen = {}, offset = 0;
    let invite = null, race = null, stops = [], memberStops = [], beat = 0, message = '';
    let seenStop = null;
    const now = () => Date.now() + offset;
    const on = (name) => ui.screen() === name;
    const nameOf = (uid) => (players[uid] ? players[uid].name : 'היריב');

    // ---------- connection ----------
    function connect() {
      if (stops.length || !D.me.uid) return;
      let known = 0;
      const update = (bit, st) => {
        known |= bit;
        if (st === 'off') { if (state !== 'member') setState('offline'); return; }
        if (known === 3) setState(mine ? 'member' : request ? 'pending' : 'none');
      };
      stops = [
        net.watch('players/' + D.me.uid, (v, st) => { if (st !== 'off') mine = v; update(1, st); }),
        net.watch('requests/' + D.me.uid, (v, st) => { if (st !== 'off') request = v; update(2, st); }),
      ];
    }
    function setState(s) {
      const changed = s !== state;
      state = s;
      if (s === 'member' && !memberStops.length) enter();
      if ((s === 'none' || s === 'pending') && memberStops.length) leave();
      if (changed) redraw();
    }
    async function enter() {
      memberStops = [
        net.watch('players', (v) => { players = v || {}; redraw(); }),
        net.watch('invites/' + D.me.uid, (v) => { invite = v; showInvite(); }),
      ];
      sayHere();
      beat = setInterval(sayHere, BEAT_MS);
      const r = await net.get('admin');
      admin = r.ok && r.data === D.me.uid;
      if (admin && memberStops.length) {
        memberStops.push(net.watch('requests', (v) => { requests = v || {}; redraw(); }));
      }
      if (D.current && !race) resume();
    }
    function leave() {
      memberStops.forEach((f) => f());
      memberStops = [];
      clearInterval(beat);
      players = {}; requests = {}; admin = false; invite = null;
      showInvite();
    }
    async function sayHere() {
      if (document.hidden) return;
      const r = await net.put('seen/' + D.me.uid, { '.sv': 'timestamp' });
      if (r.ok && typeof r.data === 'number') offset = r.data - Date.now();
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return net.pause();
      net.reopen();
      if (state === 'member') sayHere();
    });
    function redraw() {
      if (on('duel')) screen();
      ui.homeNote(homeNote());
    }
    const homeNote = () => (Object.keys(requests).length ? 'יש בקשה להצטרף' : '');

    // ---------- screens ----------
    /** Follows who is around only while the list is on screen. */
    function watchSeen() {
      if (seenStop || state !== 'member') return;
      seenStop = net.watch('seen', (v) => { seen = v || {}; if (on('duel')) screen(); });
      const t = setInterval(() => {
        if (!on('duel')) { clearInterval(t); seenStop(); seenStop = null; } else if (document.activeElement === document.body) screen();
      }, 10000);
    }
    function open() {
      message = '';
      connect();
      ui.stop();
      screen();
      watchSeen();
    }
    const say = () => message && el('p', { class: 'say', role: 'status' }, message);

    function screen() {
      if (state === 'none') return join();
      if (state === 'pending') {
        return show('duel', header('דו־קרב'), el('div', { class: 'talk' }, el('h2', {}, 'הבקשה נשלחה'),
          el('p', {}, 'ביקשת להצטרף בשם "' + request.name + '". אחרי שמנהל המשחק יאשר, אפשר יהיה לשחק.'), say()),
        el('nav', {}, el('button', { class: 'big', onclick: cancelRequest }, 'לבחור שם אחר')));
      }
      if (state === 'offline') {
        return show('duel', header('דו־קרב'), el('div', { class: 'talk' }, el('h2', {}, 'מתחבר...'),
          el('p', {}, 'אם זה נמשך, כדאי לבדוק שיש אינטרנט. בינתיים אפשר לשחק לבד.')));
      }
      watchSeen();
      const top = document.getElementById('app').scrollTop;
      const others = Object.keys(players).filter((u) => u !== D.me.uid);
      const here = (u) => seen[u] && now() - seen[u] < GONE_MS;
      others.sort((a, b) => (here(b) ? 1 : 0) - (here(a) ? 1 : 0) || nameOf(a).localeCompare(nameOf(b), 'he'));
      show('duel', header('דו־קרב', el('div', { class: 'note' }, 'השם שלך: ' + (mine ? mine.name : ''))), say(),
        Object.entries(requests).map(([u, r]) => el('section', { class: 'request' }, el('h2', {}, r.name + ' מבקש להצטרף'),
          el('div', { class: 'pair' }, el('button', { class: 'big main low', onclick: () => approve(u, r) }, 'לאשר'),
            el('button', { class: 'big low', onclick: () => reject(u, r) }, 'לדחות')))),
        el('nav', {}, others.length ? el('h2', {}, 'נגד מי לשחק?') : el('p', { class: 'say' }, 'עדיין אין שחקנים נוספים. כשמישהו יצטרף, הוא יופיע כאן.'),
          others.map((u) => el('div', { class: 'player' },
            el('button', { class: 'big' + (here(u) ? ' main' : ''), onclick: () => levels(u) }, nameOf(u),
              el('small', {}, here(u) ? 'במשחק עכשיו' : 'לא במשחק כרגע')),
            admin && el('button', { class: 'round', 'aria-label': 'להסיר את ' + nameOf(u), onclick: () => remove(u) }, icon('cross'))))),
        D.won + D.lost > 0 && el('div', { class: 'tiles' }, el('div', {}, el('b', {}, String(D.won)), 'ניצחונות'),
          el('div', {}, el('b', {}, String(D.lost)), 'הפסדים')));
      document.getElementById('app').scrollTop = top;
    }

    function join() {
      if (on('duel') && document.getElementById('name')) {
        document.getElementById('say').textContent = message;
        return;
      }
      const input = el('input', { id: 'name', maxlength: 14, autocomplete: 'off', 'aria-label': 'השם שלך', enterkeyhint: 'done' });
      const button = el('button', { class: 'big main' }, 'להצטרף');
      const go = async () => {
        const name = GM.cleanName(input.value);
        message = GM.nameProblem(name) || (GM.nameKey(name).length < 2 ? 'השם קצר מדי' : '');
        document.getElementById('say').textContent = message || 'רגע...';
        if (message) return;
        input.blur();
        button.disabled = true;
        message = await claim(name);
        button.disabled = false;
        if (on('duel') && document.getElementById('say')) document.getElementById('say').textContent = message;
      };
      button.addEventListener('click', go);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      show('duel', header('דו־קרב'), el('div', { class: 'talk' }, el('h2', {}, 'איך קוראים לך?'),
        el('p', {}, 'השם הזה יופיע אצל מי שמשחק נגדך.'), input,
        el('p', { id: 'say', class: 'say', role: 'status' }, message)), el('nav', {}, button));
    }
    /** Returns what to tell the player, or '' when it worked. */
    async function claim(name) {
      const key = GM.nameKey(name);
      const offline = 'אין חיבור לאינטרנט. נסה שוב בעוד רגע';
      const first = await net.get('admin');
      if (!first.ok) return first.status || first.refused ? 'לא הצלחתי להתחבר למשחק. נסה שוב מאוחר יותר' : offline;
      const uid = D.me.uid;
      // The very first phone becomes the manager; every other one waits for the manager's approval.
      const r = await net.patch(first.data === null
        ? { admin: uid, ['players/' + uid]: { name, key }, ['names/' + key]: uid }
        : { ['requests/' + uid]: { name, key, at: { '.sv': 'timestamp' } }, ['names/' + key]: uid });
      if (r.ok) { connect(); return ''; }
      if (r.status === 0) return offline;
      const owner = await net.get('names/' + key);
      return owner.data && owner.data !== uid ? 'השם הזה כבר תפוס, נסה שם אחר' : 'לא הצליח. נסה שוב בעוד רגע';
    }
    async function cancelRequest() {
      const r = await net.patch({ ['requests/' + D.me.uid]: null, ['names/' + request.key]: null });
      message = r.ok ? '' : 'לא הצליח. נסה שוב בעוד רגע';
      if (!r.ok && on('duel')) screen();
    }

    // ---------- the manager ----------
    async function manage(change) {
      const r = await net.patch(change);
      message = r.ok ? '' : 'לא הצליח. נסה שוב בעוד רגע';
      if (on('duel')) screen();
    }
    const approve = (u, r) => {
      const accept = () => manage({ ['players/' + u]: { name: r.name, key: r.key }, ['requests/' + u]: null });
      const others = Object.keys(players).filter((p) => p !== D.me.uid);
      if (!others.length) return ask('לאשר את ' + r.name + '?', 'רק אם זה מישהו שאתה מכיר', [['לאשר', accept, true], ['ביטול', () => {}]]);
      ask('לאשר את ' + r.name + '?', 'רק אם זה מישהו שאתה מכיר', [['שחקן חדש', accept, true],
        ['טלפון חדש של שחקן קיים', () => ask('איזה שחקן החליף טלפון?', 'הטלפון הישן שלו יוסר', [
          ...others.map((p) => [nameOf(p), () => manage({
            ['players/' + u]: players[p], ['names/' + players[p].key]: u, ['players/' + p]: null, ['seen/' + p]: null,
            ['requests/' + u]: null, ['names/' + r.key]: null })]), ['ביטול', () => {}]])],
        ['ביטול', () => {}]]);
    };
    const reject = (u, r) => manage({ ['requests/' + u]: null, ['names/' + r.key]: null });
    const remove = (u) => ask('להסיר את ' + nameOf(u) + '?', 'הטלפון הזה לא יוכל לשחק עד שיאושר שוב', [
      ['ביטול', () => {}, true],
      ['להסיר', () => manage({ ['players/' + u]: null, ['names/' + players[u].key]: null, ['seen/' + u]: null, ['invites/' + u]: null })]]);

    // ---------- inviting ----------
    function levels(u) {
      show('duellevels', header('נגד ' + nameOf(u)), el('nav', {}, Object.keys(GM.LEVELS).map((l) =>
        el('button', { class: 'big', 'data-level': l, onclick: () => send(u, l) }, ui.levelName(l)))));
    }
    async function send(to, level) {
      const id = D.me.uid.slice(0, 12) + '-' + Date.now();
      const me = (race = { id, level, opp: to, oppName: nameOf(to), phase: 'waiting' });
      show('duelwait', header('דו־קרב'), el('div', { class: 'talk' }, el('h2', {}, 'מחכה ל' + me.oppName),
        el('p', {}, 'ההזמנה מופיעה אצלו כשהמשחק פתוח. אם הוא לא במשחק, כדאי להתקשר אליו.')),
      el('nav', {}, el('button', { class: 'big', onclick: () => { cancelWait(); open(); } }, 'לבטל את ההזמנה')));
      await new Promise((r) => setTimeout(r, 50)); // let the screen appear before the board is made
      const puzzle = GM.generate(level, id);
      const fail = (text) => { if (race !== me) return; end(); open(); message = text; screen(); };
      const made = await net.put('duels/' + id, { a: D.me.uid, b: to, level, puzzle: JSON.stringify(puzzle), at: Date.now() });
      if (race !== me) return;
      if (!made.ok) return fail('ההזמנה לא נשלחה. בדוק שיש אינטרנט ונסה שוב');
      const sent = await net.put('invites/' + to, { from: D.me.uid, duel: id, level, at: { '.sv': 'timestamp' } });
      if (race !== me) { if (sent.ok) withdraw(me); return; }
      if (!sent.ok) return fail(sent.status ? me.oppName + ' קיבל עכשיו הזמנה אחרת. נסה שוב בעוד שתי דקות' : 'ההזמנה לא נשלחה. בדוק שיש אינטרנט ונסה שוב');
      me.puzzle = puzzle;
      me.invited = true;
      me.timer = setTimeout(() => { if (race === me && me.phase === 'waiting') { cancelWait(); fail2(me.oppName + ' לא ענה להזמנה'); } }, INVITE_MS);
      follow(me);
    }
    const fail2 = (text) => { open(); message = text; screen(); };
    function withdraw(r) {
      net.put('duels/' + r.id + '/no', true);
      net.send('DELETE', 'invites/' + r.opp);
    }
    function cancelWait() {
      if (!race || race.phase !== 'waiting') return;
      if (race.invited) withdraw(race);
      end();
    }
    function end() {
      if (!race) return;
      clearTimeout(race.timer);
      if (race.stop) race.stop();
      race = null;
    }

    /** The invitation is a strip at the top of the screen: everything else moves down for it, so nothing is covered. */
    let strip = null, stripTimer = 0;
    function showInvite() {
      if (strip) { strip.remove(); strip = null; ui.room(0); }
      clearTimeout(stripTimer);
      if (!invite || (race && race.phase !== 'waiting')) return;
      const left = invite.at + INVITE_MS - now();
      if (left <= 0) return;
      const i = invite;
      strip = el('div', { class: 'strip', role: 'alert' }, el('b', {}, nameOf(i.from) + ' מזמין אותך לדו־קרב'),
        el('div', { class: 'pair' }, el('button', { class: 'big low', onclick: () => accept(i) }, 'לשחק'),
          el('button', { class: 'big low quiet', onclick: () => decline(i) }, 'לא עכשיו')));
      document.body.append(strip);
      ui.room(Math.ceil(strip.getBoundingClientRect().height) / (Number(getComputedStyle(document.getElementById('app')).zoom) || 1));
      if (!i.rung) { i.rung = true; ui.beep('right'); }
      stripTimer = setTimeout(showInvite, left);
    }
    function hideInvite() { invite = null; showInvite(); net.send('DELETE', 'invites/' + D.me.uid); }
    function decline(i) { net.put('duels/' + i.duel + '/no', true); hideInvite(); }
    async function accept(i) {
      cancelWait();
      const me = (race = { id: i.duel, level: i.level, opp: i.from, oppName: nameOf(i.from), phase: 'joining' });
      hideInvite();
      ui.stop();
      show('duelwait', el('div', { class: 'talk' }, el('h2', {}, 'מתחברים ל' + me.oppName + '...')));
      const all = await net.get('duels/' + i.duel);
      const go = all.ok && all.data && !all.data.no && await net.put('duels/' + i.duel + '/go', { '.sv': 'timestamp' });
      if (race !== me) return;
      if (!go || !go.ok) { end(); return fail2(all.status ? 'ההזמנה כבר בוטלה' : 'אין חיבור לאינטרנט. נסה שוב בעוד רגע'); }
      me.puzzle = JSON.parse(all.data.puzzle);
      follow(me);
    }

    // ---------- the race ----------
    /** The last that a player has sent. */
    const sent = (me, uid) => (me.data && me.data.p && me.data.p[uid]) || { n: 0 };
    function follow(me) {
      me.stop = net.watch('duels/' + me.id, (v, st) => {
        if (race !== me) return;
        me.live = st === 'on';
        if (v) me.data = v;
        if (!me.data) return;
        if (me.phase === 'waiting' && me.data.no) { end(); return fail2(me.oppName + ' לא יכול לשחק עכשיו'); }
        if (me.data.go && (me.phase === 'waiting' || me.phase === 'joining')) countdown(me);
        // Where both stood at the victory. Both phones get the same order of events, so they show the same numbers.
        if (me.data.win && !me.at) {
          me.at = { me: sent(me, D.me.uid).n, opp: sent(me, me.opp).n };
          if (me.phase === 'race') keep();
        }
        versus();
      });
    }
    function countdown(me) {
      clearTimeout(me.timer);
      me.phase = 'race';
      me.startAt = Date.now() + 3000;
      showInvite();
      const game = ui.playDuel(me.puzzle, null);
      me.game = game;
      keep();
      const num = el('div', { class: 'count' }, '3');
      ui.cover(el('div', { class: 'card' }, el('h2', {}, 'מתחילים עוד'), num));
      ui.beep('tap');
      let n = 3;
      const t = setInterval(() => {
        n--;
        if (race !== me) { clearInterval(t); return; }
        if (n === 0) { clearInterval(t); ui.uncover(); ui.beep('right'); } else { num.textContent = String(n); ui.beep('tap'); }
      }, 1000);
      versus();
    }
    /** The game was closed in the middle of a duel. */
    async function resume() {
      const c = D.current;
      const r = await net.get('duels/' + c.id);
      if (race || D.current !== c || r.status === 0) return;
      const old = !r.data || !r.data.go || now() - r.data.go > 3 * 3600000;
      if (old || c.over) { D.current = null; store.write(); return; }
      ask('להמשיך את הדו־קרב?', 'הלוח נגד ' + c.oppName + ' עוד מחכה', [
        ['להמשיך', () => {
          race = { ...c, phase: 'race' };
          race.game = ui.playDuel(c.puzzle, c.state);
          follow(race);
          if (race.game.solved) solved(); else push();
        }, true],
        ['לצאת מהדו־קרב', () => { D.current = null; store.write(); net.put('duels/' + c.id + '/p/' + D.me.uid, { n: 0, quit: true }); }]]);
    }
    function keep() {
      if (!race || !race.game) return;
      const { id, level, opp, oppName, puzzle, startAt, at, game } = race;
      D.current = { id, level, opp, oppName, puzzle, startAt, at: at || null, state: game.toJSON(), over: race.phase === 'over' };
      store.write();
    }
    const placed = (g) => Object.keys(g.slot).length - g.marks().cells.length;
    // From the common start, so it goes on while the game is not on screen: the opponent goes on too.
    const secondsOf = (me) => Math.max(0, Math.floor((Date.now() - me.startAt) / 1000));
    function runClock(me) {
      clearInterval(me.clock);
      const tick = () => {
        if (race !== me) return clearInterval(me.clock);
        me.time.tell(me.phase === 'over' ? me.game.seconds : secondsOf(me));
      };
      me.clock = setInterval(tick, 250);
      tick();
    }
    /** Both progress bars, in the header of the board. */
    function versus() {
      if (!race || !race.game || !race.box) return;
      const total = race.game.blanks.length;
      const p = sent(race, race.opp);
      const lost = race.data && race.data.win === race.opp;
      const news = lost ? `${race.oppName} ניצח (היית ב־${race.at.me}/${total})` : p.quit ? race.oppName + ' יצא' : race.live === false ? 'אין חיבור, ממשיכים לשחק' : '';
      const bar = (name, n, cls, text) => el('div', { class: 'bar ' + cls },
        el('i', { style: `width:${Math.round((100 * n) / total)}%` }), el('span', {}, text || name), !text && el('b', { dir: 'ltr' }, n + ' / ' + total));
      race.box.textContent = '';
      race.box.append(bar('אתה', placed(race.game), 'me'), bar(race.oppName, Math.min(total, p.n), news ? 'opp news' : 'opp', news), race.time);
      // a long name gets smaller letters, so that nothing is cut off
      const line = race.box.querySelector('.news span');
      for (let size = line && parseFloat(getComputedStyle(line).fontSize); line && line.scrollWidth > line.clientWidth && size > 11;) line.style.fontSize = (size -= 0.5) + 'px';
      // the bars come after the board was measured, and take room from it
      const tall = race.box.offsetHeight;
      if (tall !== race.tall) { race.tall = tall; ui.size(); }
    }
    /** Sends where we are now; after a lost connection, only the latest matters. */
    async function push() {
      const me = race;
      if (!me || me.sending) { if (me) me.dirty = true; return; }
      me.sending = true;
      do {
        me.dirty = false;
        const v = { n: placed(me.game) };
        if (me.game.solved) { v.done = true; v.t = me.game.seconds; }
        const r = await net.put('duels/' + me.id + '/p/' + D.me.uid, v);
        if (r.status === 0 || r.status >= 500) { me.dirty = true; me.live = false; versus(); await new Promise((f) => setTimeout(f, 3000)); }
      } while (me.dirty && race === me);
      me.sending = false;
    }
    function changed() { keep(); versus(); push(); }

    /** Whoever writes "win" first has won: the database lets only one write through. */
    async function solved() {
      const me = race;
      me.phase = 'over';
      me.game.seconds = secondsOf(me);
      push();
      const shownAt = Date.now() + 1900;
      let won = null;
      const path = 'duels/' + me.id + '/win';
      if (me.data && me.data.win) won = me.data.win === D.me.uid;
      while (won === null && race === me) {
        const r = await net.put(path, D.me.uid);
        if (r.ok) won = true;
        else if (r.status) { const w = await net.get(path); if (w.ok) won = w.data === D.me.uid; }
        if (won === null) {
          if (Date.now() > shownAt - 1000) ui.cover(el('div', { class: 'card' }, el('h2', {}, 'הלוח פתור!'), el('p', {}, 'מחכה לאינטרנט כדי לדעת מי ניצח...'),
            el('button', { class: 'big', onclick: () => { ui.uncover(); quit(); } }, 'לא לחכות')));
          await new Promise((f) => setTimeout(f, 3000));
        }
      }
      if (race !== me) return;
      ui.uncover();
      if (won) D.won++; else D.lost++;
      store.days[ui.today()] = 1;
      D.current = null;
      store.write();
      ui.beep('win');
      if (won) ui.confetti();
      setTimeout(() => {
        if (race !== me) return;
        const { game, opp, oppName } = me;
        const at = me.at || { me: sent(me, D.me.uid).n, opp: sent(me, opp).n };
        const time = sent(me, opp).t; // missing when the winner's game is older than version 14
        const of = (n) => n + ' מתוך ' + game.blanks.length;
        ui.summary(won ? 'ניצחת!' : 'כל הכבוד!', won, [
          ['נגד', oppName], ['רמה', ui.levelName(me.level)], [won ? 'זמן' : 'הזמן שלך', ui.clock(game.seconds)],
          ...(won ? [[oppName + ' היה ב', of(at.opp)]]
            : [time === undefined ? ['סיים ראשון', oppName] : [oppName + ' ניצח בזמן', ui.clock(time)], ['היית באותו רגע', of(at.me)]]),
          ['רמזים', ui.hintsText(game.hintsUsed)]],
        [['עוד דו־קרב', () => { end(); levels(opp); }], ['למסך הראשי', () => { end(); ui.home(); }]]);
      }, Math.max(0, shownAt - Date.now()));
    }
    function quit() {
      const me = race;
      if (me && me.phase === 'race') net.put('duels/' + me.id + '/p/' + D.me.uid, { n: placed(me.game), quit: true });
      if (me && me.data && me.data.win === me.opp) D.lost++; // leaving before anyone finished costs nothing
      D.current = null;
      store.write();
      end();
      ui.home();
      showInvite();
    }

    root.addEventListener('resize', () => { if (race && on('play')) versus(); });
    connect();
    GM.duel = {
      open, homeNote, changed, solved, keep, versus,
      box: (n, time) => { race.box = n; race.time = time; race.tall = 0; runClock(race); },
      /** The back button. False: nothing of ours is on screen. */
      back() {
        if (on('duelwait')) { if (race && race.phase === 'waiting') { cancelWait(); open(); } return true; }
        if (on('duellevels')) { open(); return true; }
        if (on('play') && race && race.game) {
          if (race.phase !== 'race') return true; // the result is on its way
          if (race.data && race.data.win) quit();
          else ask('לצאת מהדו־קרב?', race.oppName + ' ימשיך לבד', [['לא, להמשיך לשחק', () => {}, true], ['לצאת', quit]]);
          return true;
        }
        if (on('win') && race) { end(); ui.home(); return true; }
        return false;
      },
    };
  };
})(globalThis);
