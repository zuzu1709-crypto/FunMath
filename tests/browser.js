// Plays the real pages in Chromium at phone sizes; the parts are independent and run side by side.
// Run: node tests/browser.js [folder for screenshots]
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const URL = 'file://' + path.resolve(__dirname, '../web/index.html');
const out = process.argv[2];
const PAUSE = 300; // longer than the double-tap guard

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
  for (const [w, h] of [[320, 540], [320, 640], [360, 600], [360, 640], [360, 740], [393, 800], [412, 860], [600, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(() => { while (GM.back()); });
    const cut = await page.evaluate(() => { const a = document.getElementById('app'); return a.scrollHeight - a.clientHeight; });
    assert.ok(cut <= 0, `home is cut on ${w}x${h}: ${cut}`);
    const small = {};
    for (const level of ['easy', 'medium', 'hard', 'expert']) {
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
  await page.setViewportSize({ width: 360, height: 740 });
  await page.evaluate(() => { GM.debug.store.saves = {}; while (GM.back()); });
  await text('משחק חדש');
  await shot('2-levels');
},

'mistakes and touch': async ({ page, shot, text, back, G, tapRight, tapWrong, set }) => {
  // Gentle marking, undo, and taking a number back.
  await text('משחק חדש');
  await page.locator('[data-level="medium"]').tap();
  await tapWrong(); await tapWrong(); await tapWrong(); await tapWrong();
  assert.ok(await page.locator('.cell.blank.bad').count() > 0);
  assert.equal(await page.locator('.sign.bad').count(), 0);
  await shot('4-mistake');
  for (let k = 0; k < 4; k++) await text('ביטול');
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
  await set('mistakes:limit'); await set('dark'); await set('timer');
  await back();
  assert.equal(await G((g) => JSON.stringify(g.slot)), before);
  await tapWrong();
  assert.equal(await page.locator('.cell.blank.bad').count(), 1);
  await shot('7-dark');
  await tapWrong(); await tapWrong();
  await text('לנסות שוב את הלוח');
  while (!(await G((g) => g.solved))) await tapRight();
  await page.getByText('כל הכבוד, סבא איציק!').waitFor();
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
  assert.equal(await page.locator('section').count(), 4);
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
'updates in settings': async ({ page, shot, text }) => {
  await page.addInitScript(() => {
    window.calls = [];
    const f = (n, r) => (...a) => { calls.push(n); return r; };
    window.Phone = { ready: f('ready'), version: f('version', 7), checkUpdate: f('checkUpdate'), restart: f('restart'), vibrate: f('vibrate'), setDark: f('setDark') };
  });
  await page.reload();
  assert.equal((await page.evaluate(() => calls)).pop(), 'ready');
  await text('הגדרות');
  await page.getByText('גרסה 7').scrollIntoViewIfNeeded();
  await text('לבדוק אם יש עדכון');
  await page.evaluate(() => GM.updateResult('none'));
  await page.getByText('זו הגרסה הכי חדשה').waitFor();
  await shot('12-updates');
  await page.evaluate(() => GM.updateResult('failed'));
  await page.getByText('לא הצלחתי לבדוק').waitFor();
  await page.evaluate(() => GM.updateResult('ready'));
  await shot('13-update-ready');
  await text('לעבור אליה עכשיו');
  assert.ok((await page.evaluate(() => calls)).includes('restart'));
},
};

(async () => {
  const browser = await chromium.launch();
  const done = await Promise.allSettled(Object.entries(parts).map(([name, run]) => part(browser, name, run)));
  await browser.close();
  done.forEach((d, i) => { if (d.reason) console.error('FAILED: ' + Object.keys(parts)[i], d.reason); });
  if (done.some((d) => d.reason)) process.exit(1);
})();
