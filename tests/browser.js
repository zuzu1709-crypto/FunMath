// Plays the real pages in Chromium at phone sizes; the parts are independent and run side by side.
// Run: node tests/browser.js [folder for screenshots]
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const URL = 'file://' + path.resolve(__dirname, '../web/index.html');
const out = process.argv[2];
const PAUSE = 300; // longer than the double-tap guard

// Resizes and waits until the page has laid itself out again.
async function view(page, width, height) {
  await page.setViewportSize({ width, height });
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function part(browser, name, run) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'he-IL' });
  const page = await ctx.newPage();
  const errors = [], requests = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => { if (!r.url().startsWith('file:')) requests.push(r.url()); });
  const shot = (n) => out && page.screenshot({ path: path.join(out, n + '.png') });
  const text = (t) => page.getByText(t, { exact: true }).first().tap();
  const back = () => page.evaluate(() => GM.back());
  const G = (f, a) => page.evaluate(`(${f})(GM.debug.current().game, ${JSON.stringify(a)})`);
  const tapRight = async () => {
    const t = await G((g) => g.puzzle.bank.findIndex((n, t) => !g.tileUsed(t) && n === g.puzzle.cells[g.selected].v));
    await page.locator(`[data-t="${t}"]`).tap();
    await page.waitForTimeout(PAUSE);
  };
  const tapWrong = async () => {
    const t = await G((g) => g.puzzle.bank.findIndex((n, t) => !g.tileUsed(t) && n !== g.puzzle.cells[g.selected].v));
    await page.locator(`[data-t="${t}"]`).tap();
    await page.waitForTimeout(PAUSE);
  };
  const set = (k) => page.locator(`[data-set="${k}"]`).tap();

  await page.goto(URL);

  await run({ page, shot, text, back, G, tapRight, tapWrong, set });
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, [], 'the game must never use the network');
  await ctx.close();
  console.log('ok: ' + name);
}

const parts = {
'sizes': async ({ page, shot, text, back, G, tapRight, tapWrong, set }) => {
  await shot('1-home');
  // 25 boards of every level on every screen: nothing overlaps or leaves the screen.
  for (const [w, h] of [[320, 540], [320, 640], [360, 600], [360, 640], [360, 740], [393, 800], [412, 860]]) {
    await view(page, w, h);
    await page.evaluate(() => { while (GM.back()); });
    const cut = await page.evaluate(() => { const a = document.getElementById('app'); return a.scrollHeight - a.clientHeight; });
    assert.ok(cut <= 0, `home is cut on ${w}x${h}: ${cut}`);
    const small = {};
    for (const level of ['easy', 'medium', 'hard', 'expert', 'master']) {
      const m = await page.evaluate((level) => {
        let cell = 99, tile = 99, bad = [];
        for (let s = 0; s < 25; s++) {
          GM.debug.begin('classic', level, 'fit' + s);
          const r = (q) => document.querySelector(q).getBoundingClientRect();
          const b = r('.board'), t = r('.tray'), f = r('footer'), top = r('header').bottom;
          if (b.left < 0 || b.right > innerWidth || b.top < top || b.bottom > t.top || t.left < 0 || t.right > innerWidth || t.bottom > f.top + 0.5 || f.bottom > innerHeight + 0.5) bad.push(s);
          if ([...document.querySelectorAll('.cell,.tile')].some((e) => e.scrollWidth > e.clientWidth + 1)) bad.push('text ' + s);
          cell = Math.min(cell, GM.debug.current().cell); tile = Math.min(tile, r('.tile').height);
        }
        return { cell, tile, bad };
      }, level);
      assert.deepEqual(m.bad, [], `${level} on ${w}x${h}`);
      assert.ok(m.cell >= (h >= 740 ? 38 : h >= 600 ? 31 : 26), `${level} on ${w}x${h}: ${m.cell}`);
      small[level] = m.cell + '/' + Math.round(m.tile);
      if ((w === 360 && h === 740) || (w === 320 && h === 540)) await shot('3-' + level + '-' + h);
    }
    console.log(`${w}x${h} smallest square/tray px`, JSON.stringify(small));
  }
  await view(page, 360, 740);
  await page.evaluate(() => { GM.debug.store.saves = {}; while (GM.back()); });
  await text('משחק חדש');
  await shot('2-levels');
},

'end screen and the hardest level': async ({ page, shot, text, back, G }) => {
  await text('משחק חדש'); await page.locator('[data-level="master"]').tap();
  await page.locator('.board').waitFor();
  assert.equal(await G((g) => g.puzzle.level), 'master');
  const solve = (level, hints) => page.evaluate(([level, hints]) => {
    GM.debug.begin('classic', level, 'end' + hints);
    const g = GM.debug.current().game;
    g.seconds = 754;
    for (let k = 0; k < hints; k++) g.hint();
    while (g.blanks.length - Object.keys(g.slot).length > 1) g.place(g.puzzle.bank.findIndex((n, t) => !g.tileUsed(t) && n === g.puzzle.cells[g.selected].v));
    [...document.querySelectorAll('.tile')].find((t) => !g.tileUsed(+t.dataset.t)).click();
  }, [level, hints]);
  for (const [w, h, level, hints, say] of [[320, 540, 'master', 1, 'רמז אחד'], [360, 640, 'master', 2, '2'], [360, 740, 'expert', 3, '3'], [800, 1280, 'hard', 0, 'בלי רמזים!'], [1280, 800, 'master', 2, '2'], [960, 600, 'easy', 0, 'בלי רמזים!']]) {
    await view(page, w, h);
    await solve(level, hints);
    await page.locator('.rows').waitFor();
    const t = (await page.locator('.rows .row b').allInnerTexts());
    assert.equal(t[2], say);
    assert.match(t[1], /^12:34/);
    const m = await page.evaluate(() => { const a = document.getElementById('app'); return [a.scrollHeight - a.clientHeight, ...[...a.querySelectorAll('.frame,.rows,button.big')].map((e) => e.getBoundingClientRect()).map((r) => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight)]; });
    assert.ok(m[0] <= 1 && m.slice(1).every(Boolean), `${w}x${h} ${m}`);
    await page.waitForTimeout(2000);
    await shot('w-' + w + 'x' + h);
  }
  assert.equal(await back(), true);
  assert.equal(await page.getByText('להמשיך לשחק').count(), 0);
},

'tablets': async ({ page, shot, text, back }) => {
  for (const [w, h, least] of [[600, 960, 50], [768, 1024, 50], [800, 1280, 72], [1024, 1366, 76], [960, 600, 50], [1024, 768, 64], [1280, 800, 68], [1366, 1024, 80]]) {
    await view(page, w, h);
    await page.evaluate(() => { GM.debug.store.saves = {}; while (GM.back()); });
    const cut = async (name) => {
      const m = await page.evaluate(() => { const a = document.getElementById('app'), r = [...a.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
        return { tall: a.scrollHeight - a.clientHeight, out: r.filter((q) => q.left < 0 || q.right > innerWidth + 0.5).length, min: Math.min(...r.map((q) => q.height)) }; });
      assert.equal(m.out, 0, `${name} on ${w}x${h}`);
      if (name === 'home') assert.ok(m.tall <= 1, `home is cut on ${w}x${h}: ${m.tall}`);
    };
    await cut('home');
    const big = {};
    for (const level of ['easy', 'medium', 'hard', 'expert', 'master']) {
      const m = await page.evaluate((level) => {
        let cell = 999, tile = 999; const bad = [];
        const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
        for (let s = 0; s < 15; s++) {
          GM.debug.begin('classic', level, 'fit' + s);
          const r = (q) => document.querySelector(q).getBoundingClientRect();
          const tiles = [...document.querySelectorAll('.tile')].map((t) => t.getBoundingClientRect());
          const all = [r('.board'), r('header'), r('footer'), { left: Math.min(...tiles.map((t) => t.left)), right: Math.max(...tiles.map((t) => t.right)), top: tiles[0].top, bottom: tiles[tiles.length - 1].bottom }];
          if (all.some((a, i) => a.left < -0.5 || a.top < -0.5 || a.right > innerWidth + 0.5 || a.bottom > innerHeight + 0.5 || all.some((b, j) => i < j && hit(a, b)))) bad.push(s);
          if ([...document.querySelectorAll('.cell,.tile')].some((e) => e.scrollWidth > e.clientWidth + 1)) bad.push('text ' + s);
          cell = Math.min(cell, GM.debug.current().cell); tile = Math.min(tile, tiles[0].height);
        }
        return { cell, tile, bad };
      }, level);
      assert.deepEqual(m.bad, [], `${level} on ${w}x${h}`);
      assert.ok(m.cell >= least && m.tile >= 48, `${level} on ${w}x${h}: ${m.cell} ${m.tile}`);
      big[level] = m.cell + '/' + Math.round(m.tile);
    }
    if (w === 800 || w === 1280) await shot('t-play-' + w);
    // turning the tablet in the middle of a board
    await view(page, h, w);
    await page.waitForFunction(([W, H]) => {
      const b = document.querySelector('.board').getBoundingClientRect();
      return innerWidth === W && innerHeight === H && b.left >= 0 && b.top >= 0 && b.right <= W && b.bottom <= H;
    }, [h, w], { timeout: 5000 });
    await view(page, w, h);
    await page.evaluate(() => { while (GM.back()); });
    if (w === 800 || w === 1280) await shot('t-home-' + w);
    await text('משחק חדש'); await cut('levels'); await back();
    await text('הגדרות'); await cut('settings');
    if (w === 1280) await shot('t-settings-' + w);
    await back();
    await page.getByText('אתגר יומי').tap(); await cut('daily');
    if (w === 800) await shot('t-daily-' + w);
    console.log(`${w}x${h} smallest square/tray px`, JSON.stringify(big));
  }
},

'mistakes and touch': async ({ page, shot, text, back, G, tapRight, tapWrong, set }) => {
  // Gentle marking, undo, and taking a number back.
  await text('משחק חדש');
  await page.locator('[data-level="medium"]').tap();
  // on some boards it takes more than a few numbers until an exercise is full
  let placed = 0;
  while (placed < 4 || (placed < 9 && !await page.locator('.cell.blank.bad').count())) { await tapWrong(); placed++; }
  assert.ok(await page.locator('.cell.blank.bad').count() > 0);
  assert.equal(await page.locator('.sign.bad').count(), 0);
  await shot('4-mistake');
  for (let k = 0; k < placed; k++) await text('ביטול');
  assert.equal(await G((g) => g.touched), false);

  // A double tap places one number only; a near miss still selects the empty square.
  const tile = page.locator('.tile').first();
  const bb = await tile.boundingBox();
  await page.touchscreen.tap(bb.x + 20, bb.y + 20);
  await page.locator('.tile:not(.used)').first().tap();
  assert.equal(await G((g) => Object.keys(g.slot).length), 1);
  await text('ביטול');
  const near = await page.evaluate(() => {
    const { game: g, puzzle: p } = GM.debug.current();
    const i = g.blanks[g.blanks.length - 1];
    const r = document.querySelector(`[data-i="${i}"]`).getBoundingClientRect();
    return { i, x: r.left + r.width / 2, y: r.bottom + 6 };
  });
  await page.touchscreen.tap(near.x, near.y);
  assert.equal(await G((g) => g.selected), near.i);
},

'reopen, settings, win': async ({ page, shot, text, back, G, tapRight, tapWrong, set }) => {
  await text('משחק חדש');
  await page.locator('[data-level="medium"]').tap();
  // Close in the middle, reopen, go on, change settings from inside the board, and win.
  await tapRight(); await tapRight();
  await text('רמז (3)');
  const before = await G((g) => JSON.stringify(g.slot));
  await page.reload();
  assert.match(await page.locator('.main').innerText(), /להמשיך לשחק/);
  await shot('5-home-continue');
  await page.locator('.main').tap();
  assert.equal(await G((g) => JSON.stringify(g.slot)), before);
  await page.getByLabel('הגדרות').tap();
  await shot('6-settings');
  await set('mistakes:limit'); await set('dark');
  await back();
  assert.equal(await G((g) => JSON.stringify(g.slot)), before);
  await tapWrong();
  assert.equal(await page.locator('.cell.blank.bad').count(), 1);
  await shot('7-dark');
  await tapWrong(); await tapWrong();
  await text('לנסות שוב את הלוח');
  while (!(await G((g) => g.solved))) await tapRight();
  assert.equal(await page.locator('.confetti i').count(), 70);
  await shot('8-confetti');
  await page.getByText('כל הכבוד, סבא איציק!').waitFor();
  assert.match(await page.locator('.rows').innerText(), /בינוני[^]*בלי רמזים/);
  // every number on the solved board is easy to read, in dark mode too
  const contrast = await page.locator('.frame .cell').evaluateAll((all) => {
    const light = (c) => { const [r, g, b] = c.match(/\d+/g).map((v) => ((v / 255 + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    return Math.min(...all.map((x) => { const s = getComputedStyle(x), [a, b] = [light(s.color), light(s.backgroundColor)].sort((m, n) => n - m); return (a + 0.05) / (b + 0.05); }));
  });
  assert.ok(contrast > 4.5, 'contrast ' + contrast);
  await shot('8-win');
  await text('למסך הראשי');
  assert.equal(await page.getByText('להמשיך לשחק').count(), 0);
},

'daily, statistics, back button': async ({ page, shot, text, back, G, tapRight, tapWrong, set }) => {
  // Daily.
  await page.getByText('אתגר יומי').tap();
  await page.locator('.day.today').tap();
  while (!(await G((g) => g.solved))) await tapRight();
  await text('חזרה ללוח השנה');
  assert.equal(await page.locator('.day.today.solved').count(), 1);
  await shot('9-daily');
  await back();
  await text('הישגים');
  assert.equal(await page.locator('.tiles b').first().innerText(), '1');
  assert.equal(await page.locator('section').count(), 5);
  assert.doesNotMatch(await page.locator('#app').innerText(), /object|undefined|NaN/);
  await shot('10-stats');
  await back();
  await text('הגדרות'); await text('איך משחקים?');
  await shot('11-how');
  assert.deepEqual([await back(), await back(), await back()], [true, true, false]);
},

'unfinished board is kept': async ({ page, shot, text, back, G, tapRight, tapWrong, set }) => {
  // Unfinished board is not lost by accident.
  await text('משחק חדש'); await page.locator('[data-level="easy"]').tap(); await tapRight(); await back();
  await text('משחק חדש'); await page.locator('[data-level="hard"]').tap();
  await text('להמשיך את הלוח הקודם');
  assert.equal(await G((g) => g.puzzle.level), 'easy');
},
'a new app is offered': async ({ page, shot, text, back, set }) => {
  const title = page.getByText('יש עדכון חדש'), installs = () => page.evaluate(() => window.installs);
  await page.addInitScript(() => {
    window.installs = 0; window.waiting = 5;
    const f = (r) => () => r;
    window.Phone = { ready: f(), version: f(7), checkUpdate: f(), restart: f(), vibrate: f(), setDark: f(), appUpdate: () => waiting, installApp: () => { installs++; } };
  });
  await page.reload();
  assert.equal(await page.getByText('דו־קרב').count(), 0); // no private file on this phone
  await title.waitFor();
  await shot('14-new-app');
  await text('לא עכשיו');
  // not again today, neither on return nor on a new start
  await page.reload();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.equal(await title.count(), 0);
  // tomorrow, but never over a board
  await page.evaluate(() => { GM.debug.store.asked = '2000-01-01'; GM.debug.begin('classic', 'easy', 'x'); document.dispatchEvent(new Event('visibilitychange')); GM.updateResult('app'); });
  assert.equal(await title.count(), 0);
  await back();
  await title.waitFor();
  await text('עדכן');
  assert.equal(await installs(), 1);
  // asking in the settings always answers
  await text('הגדרות');
  await text('לבדוק אם יש עדכון');
  await page.evaluate(() => GM.updateResult('app'));
  await title.waitFor();
  assert.equal(await back(), true);
  assert.equal(await installs(), 1);
  // nothing waiting: nothing shown
  await page.evaluate(() => { waiting = 0; GM.debug.store.asked = null; while (GM.back()); });
  assert.equal(await title.count(), 0);
},
'home with duels': async ({ page, shot, text }) => {
  await page.addInitScript(() => {
    const f = () => {};
    window.answer = () => [0, ''];
    window.Phone = { firebase: () => '{"url":"https://demo.firebaseio.com","key":"k"}', ready: f, version: f, checkUpdate: f, restart: f, vibrate: f, setDark: f, http: (id, method, url) => setTimeout(() => GM.netDone(id, ...window.answer(url))), listen: f, unlisten: f };
  });
  await page.reload();
  await page.evaluate(() => { GM.debug.begin('classic', 'easy', 'x'); GM.back(); });
  for (const [w, h] of [[320, 540], [320, 640], [360, 600], [360, 740], [412, 860], [600, 960], [960, 600], [1280, 800]]) {
    await view(page, w, h);
    const cut = await page.evaluate(() => { const a = document.getElementById('app'); return a.scrollHeight - a.clientHeight; });
    await shot('h-' + w + 'x' + h);
    assert.ok(cut <= 1, `home with duels is cut on ${w}x${h}: ${cut}`);
  }
  // without a connection the rest of the game goes on
  await text('דו־קרב');
  await page.locator('#name').fill('סבא איציק');
  await text('להצטרף');
  await page.getByText('אין חיבור לאינטרנט').waitFor();
  // connected, but refused: by the database rules, or already by the sign-in
  const token = JSON.stringify({ idToken: 't', refreshToken: 'r', localId: 'u', expiresIn: '3600' });
  for (const [signIn, db] of [[[400, '{}'], [0, '']], [[200, token], [401, '{}']]]) {
    await page.evaluate(([a, b]) => { document.getElementById('say').textContent = ''; window.answer = (url) => (url.includes('signUp') ? a : b); }, [signIn, db]);
    await text('להצטרף');
    await page.getByText('לא הצלחתי להתחבר למשחק').waitFor();
  }
},
'updates in settings': async ({ page, shot, text }) => {
  await page.addInitScript(() => {
    window.calls = [];
    const f = (n, r) => (...a) => { calls.push(n); return r; };
    window.Phone = { ready: f('ready'), version: f('version', 7), checkUpdate: f('checkUpdate'), restart: f('restart'), vibrate: f('vibrate'), setDark: f('setDark') };
  });
  await page.reload();
  assert.ok((await page.evaluate(() => calls)).includes('ready'));
  await text('הגדרות');
  await page.getByText('גרסה 7').scrollIntoViewIfNeeded();
  await text('לבדוק אם יש עדכון');
  await page.evaluate(() => GM.updateResult('none'));
  await page.getByText('זו הגרסה הכי חדשה').waitFor();
  await shot('12-updates');
  await text('לבדוק אם יש עדכון');
  await page.evaluate(() => { GM.updateResult('failed'); GM.updateResult('failed'); });
  await page.getByText('לא הצלחתי לבדוק').waitFor();
  await text('לבדוק אם יש עדכון');
  await page.evaluate(() => GM.updateResult('ready'));
  await shot('13-update-ready');
  await text('לעבור אליה עכשיו');
  assert.ok((await page.evaluate(() => calls)).includes('restart'));
},
'updates by themselves': async ({ page, shot, text, back }) => {
  // the app answers with window.answers in turn; changing over loads the page again as the next version
  await page.addInitScript(() => {
    const f = (r) => () => r;
    window.checks = 0; window.answers = ['none'];
    window.Phone = { ready: f(), version: () => +(localStorage.getItem('v') || 9), vibrate: f(), setDark: f(), appUpdate: f(0),
      checkUpdate: () => { checks++; const a = answers.length > 1 ? answers.shift() : answers[0]; setTimeout(() => GM.updateResult(a), 50); },
      restart: () => { if (!window.broken) localStorage.setItem('v', Phone.version() + 1); location.reload(); } };
  });
  const card = page.getByText('מעדכן את המשחק...'), done = (n) => page.getByText('המשחק עודכן לגרסה ' + n);
  const comeBack = (answers) => page.evaluate((a) => { window.answers = a; document.dispatchEvent(new Event('visibilitychange')); }, answers);
  await page.reload();
  // one check for each opening, and nothing to see when there is nothing new
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => checks), 1);
  assert.equal(await card.count(), 0);
  // never over a board; it waits for the home screen, and the board is kept
  await page.evaluate(() => GM.debug.begin('classic', 'easy', 'x'));
  await page.locator('.tile').first().tap();
  await comeBack(['ready']);
  await page.waitForTimeout(400);
  assert.equal(await card.count(), 0);
  await back();
  await card.waitFor();
  await page.waitForTimeout(900);
  await shot('15-updating');
  assert.equal(await back(), true); // cannot be closed halfway
  assert.equal(await card.count(), 1);
  await done(10).waitFor();
  await shot('16-updated');
  await page.locator('button', { hasText: 'להמשיך לשחק' }).tap();
  assert.equal(await page.evaluate(() => Object.keys(GM.debug.current().game.slot).length), 1);
  await back();
  assert.equal(await done(10).count(), 0); // said once
  // the app may be busy with its own check at first
  await comeBack(['failed', 'ready']);
  await done(11).waitFor();
  // a version that does not open is not announced
  await page.evaluate(() => { window.broken = true; });
  await comeBack(['ready']);
  await card.waitFor();
  await page.waitForFunction(() => !window.broken && document.querySelector('#app.screen-home'));
  assert.equal(await page.getByText('המשחק עודכן').count(), 0);
  // silent in the settings unless asked there
  await text('הגדרות');
  await comeBack(['ready']);
  await page.waitForTimeout(400);
  assert.equal(await page.getByText('יש גרסה חדשה').count(), 0);
  await back();
  await done(12).waitFor();
  // left in the middle: it waits until the player is back
  await comeBack(['ready']);
  await card.waitFor();
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); });
  await page.waitForTimeout(3000);
  assert.equal(await page.evaluate(() => Phone.version()), 12);
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  await done(13).waitFor();
},
'time': async ({ page, shot, text, back, tapWrong, set, G }) => {
  const time = page.locator('.time'), go = () => page.locator('button', { hasText: 'להמשיך לשחק' });
  // a phone where the time was hidden, as it was for everyone, with a board begun long ago
  await page.evaluate(() => {
    GM.debug.begin('classic', 'medium', 'x');
    const g = GM.debug.current().game; g.seconds = 270;
    while (GM.back());
    const k = 'saba-game-v1', d = JSON.parse(localStorage.getItem(k));
    delete d.timeShown; d.settings.timer = false; localStorage.setItem(k, JSON.stringify(d));
  });
  await page.reload();
  await page.getByText('רמה: בינוני · זמן: 4:3').waitFor();
  await shot('17-home-time');
  await go().tap();
  await time.waitFor();
  assert.match(await time.innerText(), /4:3\d/);
  const width = (await time.boundingBox()).width;
  await page.waitForTimeout(2200);
  const s = await G((g) => g.seconds);
  assert.ok(s >= 272 && s <= 275, 'it runs: ' + s);
  assert.equal((await time.boundingBox()).width, width);
  assert.ok(await page.evaluate(() => document.querySelector('.time .icon').getBoundingClientRect().right <= document.querySelector('.time span[dir]').getBoundingClientRect().left));
  await shot('18-time');
  // stands still while the board is away, and goes on from there
  await back();
  await page.waitForTimeout(1500);
  await go().tap();
  assert.ok(await G((g) => g.seconds) <= s + 1);
  // the message for a full board with a mistake has room beside the time
  await page.evaluate(() => { const { game: g } = GM.debug.current(); const p = g.puzzle; GM.debug.begin('classic', 'easy', 'y'); });
  while (!await G((g) => g.full)) await tapWrong().catch(async () => { await page.locator('.tile:not(.used)').first().tap(); await page.waitForTimeout(300); });
  await page.getByText('יש מספר שגוי').waitFor();
  await shot('19-time-wrong');
  const [t, n, h] = await page.evaluate(() => ['.time', '.note', 'header'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }));
  assert.ok(t.bottom <= n.top + 1 && n.bottom - n.top < 24 && n.bottom <= h.bottom + 1 && n.left >= 0);
  // a daily board: played, continued with its time, and played again from nothing
  await page.evaluate(() => { while (GM.back()); });
  await page.locator('button', { hasText: 'אתגר יומי' }).last().tap();
  const start = (t) => page.locator('button', { hasText: t });
  await start('לשחק את של היום').tap();
  await page.evaluate(() => { const g = GM.debug.current().game; g.hint(); g.seconds = 95; });
  await back();
  await page.getByText('זמן: 1:3').waitFor();
  await shot('20-daily-continue');
  await start('להמשיך את של היום').tap();
  assert.equal(await G((g) => g.hintsUsed), 1);
  await page.evaluate(() => { const g = GM.debug.current().game; g.settings.hints = 0; while (g.blanks.filter((b) => !g.isRight(b)).length > 1) g.hint(); });
  await page.waitForTimeout(700);
  await page.locator('.tool').first().tap();
  await page.locator('.rows').waitFor();
  await page.getByText('חזרה ללוח השנה').tap();
  await start('לשחק שוב את של היום').tap();
  assert.deepEqual(await G((g) => [g.hintsUsed, g.seconds < 3, Object.keys(g.slot).length]), [0, true, 0]);
  await page.evaluate(() => { while (GM.back()); });
  await go().tap();
  // whoever hides it is obeyed, also after closing the game
  await page.locator('[aria-label="הגדרות"]').tap();
  await set('timer');
  await back();
  assert.equal(await time.count(), 0);
  await page.reload();
  await go().tap();
  await page.locator('.board').waitFor();
  assert.equal(await time.count(), 0);
},
'straight lines': async ({ page }) => {
  const check = async ([w, h, d]) => {
    // a browser that really runs at this density: an emulated one rounds lines differently from a phone
    const browser = await chromium.launch({ args: [`--force-device-scale-factor=${d}`, `--window-size=${w},${h}`] });
    const ctx = await browser.newContext({ viewport: null, hasTouch: true, locale: 'he-IL' });
    const p = await ctx.newPage();
    for (const level of ['קל', 'מומחה']) {
      await p.goto(page.url());
      await p.getByText('משחק חדש').first().tap();
      await p.locator('button', { hasText: level }).first().tap();
      const board = p.locator('.board');
      await board.waitFor();
      await p.evaluate(() => { document.querySelectorAll('.selected').forEach((x) => x.classList.remove('selected')); });
      assert.equal(await p.evaluate(() => devicePixelRatio), d);
      const box = await board.boundingBox();
      const png = (await p.screenshot()).toString('base64'); // whole: a cut-out may start inside a dot and come out blurred
      // Along every line of the board, the dark pixels must be in the same place beside each cell.
      const [lines, crooked] = await p.evaluate(async ([data, ox, oy, d]) => {
        const i = new Image();
        i.src = 'data:image/png;base64,' + data;
        await i.decode();
        const c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }), g = c.getContext('2d');
        g.drawImage(i, 0, 0);
        const D = g.getImageData(0, 0, i.width, i.height).data;
        const dark = (x, y) => { const o = (y * i.width + x) * 4; return D[o] < 110 && D[o + 1] < 110; };
        const b = document.querySelector('.board'), cell = parseFloat(b.style.getPropertyValue('--cell'));
        const count = (s) => +s.match(/repeat\((\d+)/)[1], cols = count(b.style.gridTemplateColumns), rows = count(b.style.gridTemplateRows);
        const crooked = [];
        let lines = 0;
        for (const upright of [true, false]) {
          const [across, along] = upright ? [cols, rows] : [rows, cols], [o1, o2] = upright ? [ox, oy] : [oy, ox];
          for (let n = 0; n <= across; n++) {
            const places = new Set(), at = Math.round((o1 + n * cell) * d), near = Math.ceil(2 * d);
            for (let m = 0; m < along; m++) {
              const y = Math.round((o2 + (m + 0.12) * cell) * d), found = [];
              for (let x = at - near; x <= at + near; x++) if (upright ? dark(x, y) : dark(y, x)) found.push(x);
              if (found.length) places.add(found.join());
            }
            if (places.size) lines++;
            if (places.size > 1) crooked.push([upright ? 'upright' : 'level', n, ...places].join(' '));
          }
        }
        return [lines, crooked];
      }, [png, box.x, box.y, d]);
      assert.ok(lines > 10, 'lines found');
      assert.deepEqual(crooked, [], `crooked lines at ${w}x${h}@${d}, ${level}`);
    }
    // the example in the explanation has its lines too
    await p.goto(page.url());
    await p.locator('button', { hasText: 'הגדרות' }).tap();
    await p.locator('button', { hasText: 'איך משחקים' }).tap();
    assert.ok(await p.locator('.demo .cell').evaluateAll((all) => all.length === 5 && all.every((c) => parseFloat(getComputedStyle(c).borderTopWidth) > 0.5)));
    await browser.close();
  };
  await Promise.all([[360, 740, 2], [375, 667, 2], [393, 852, 3], [412, 915, 2.625], [393, 873, 2.75], [320, 540, 1.5], [800, 1280, 2]].map(check));
},
};

(async () => {
  const browser = await chromium.launch();
  const done = await Promise.allSettled(Object.entries(parts).map(([name, run]) => part(browser, name, run)));
  await browser.close();
  done.forEach((d, i) => { if (d.reason) console.error('FAILED: ' + Object.keys(parts)[i], d.reason); });
  if (done.some((d) => d.reason)) process.exit(1);
})();
