// Duels between three phones and a stranger, with the real Net.java and firebase/rules.json, on a local Firebase.
// Needs a JDK, Playwright and firebase-tools (npm i firebase-tools@14, anywhere; newer ones want JDK 25):
//   FIREBASE=/path/node_modules/.bin/firebase node tests/duel.js [folder for screenshots]
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), readline = require('node:readline');
const root = path.resolve(__dirname, '..');
const out = process.argv[2];
const DB = 'https://demo.firebaseio.com', PORT = { db: 9310, auth: 9311 };
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64'), un = (s) => Buffer.from(s, 'base64').toString('utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const local = (url) => {
  const u = new URL(url);
  if (u.origin === DB) { u.searchParams.set('ns', 'demo'); return `http://127.0.0.1:${PORT.db}${u.pathname}${u.search}`; }
  return `http://127.0.0.1:${PORT.auth}/${u.host}${u.pathname}${u.search}`;
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'duel-'));
const kids = [];
function stop() { for (const k of kids) { try { process.kill(-k.pid, 'SIGTERM'); } catch (e) { /* gone */ } } fs.rmSync(tmp, { recursive: true, force: true }); }

async function firebase() {
  fs.copyFileSync(path.join(root, 'firebase/rules.json'), path.join(tmp, 'rules.json'));
  fs.writeFileSync(path.join(tmp, 'firebase.json'), JSON.stringify({ database: { rules: 'rules.json' },
    emulators: { singleProjectMode: false, ui: { enabled: false }, hub: { port: 9312 }, logging: { port: 9313 }, database: { port: PORT.db }, auth: { port: PORT.auth } } }));
  const p = spawn(process.env.FIREBASE || 'firebase', ['emulators:start', '--project', 'demo-saba', '--only', 'database,auth'], { cwd: tmp, detached: true });
  kids.push(p);
  let log = '';
  await new Promise((ok, no) => {
    const see = (d) => { log += d; if (/All emulators ready/.test(log)) ok(); };
    p.stdout.on('data', see); p.stderr.on('data', see);
    p.on('exit', () => no(new Error('Firebase did not start:\n' + log)));
    p.on('error', no);
  });
  const r = await fetch(`http://127.0.0.1:${PORT.db}/.settings/rules.json?ns=demo`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: fs.readFileSync(path.join(root, 'firebase/rules.json')) });
  assert.equal(r.status, 200, await r.text());
}

async function phone(browser, name) {
  const java = spawn('java', ['-cp', tmp, 'app.saba.crossmath.NetTest'], { stdio: ['pipe', 'pipe', 'ignore'], detached: true });
  kids.push(java);
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'he-IL' });
  const page = await ctx.newPage();
  const p = { name, page, online: true, errors: [] };
  page.on('pageerror', (e) => p.errors.push(String(e.stack)));
  const send = (s) => java.stdin.write(s + '\n');
  readline.createInterface({ input: java.stdout }).on('line', (line) => {
    const [kind, id, a, b] = line.split(' ');
    const call = kind === 'done' ? ['netDone', +id, +a, un(b)] : ['netEvent', +id, un(a), un(b)];
    if (!p.online) return;
    page.evaluate(([f, ...x]) => GM[f] && GM[f](...x), call).catch(() => {});
  });
  await page.exposeFunction('toNet', (kind, id, ...a) => {
    if (!p.online && kind !== 'close') {
      setTimeout(() => page.evaluate(([k, i]) => (k === 'http' ? GM.netDone(i, 0, '') : GM.netEvent(i, 'end', '0')), [kind, id]).catch(() => {}), 20);
      return;
    }
    if (kind === 'http') { const [method, url, type, body] = a; send(`http ${id} ${method} ${b64(local(url))} ${b64(type)} ${b64(body)}`); }
    else if (kind === 'listen') send(`listen ${id} ${b64(local(a[0]))}`);
    else send(`close ${id}`);
  });
  await page.addInitScript((url) => {
    window.GM = { FIREBASE: { url, key: 'k' } };
    const f = (r) => () => r;
    window.Phone = { ready: f(), version: f(7), checkUpdate: f(), restart: f(), vibrate: f(), setDark: f(),
      http: (...a) => { toNet('http', ...a); }, listen: (...a) => { toNet('listen', ...a); }, unlisten: (id) => { toNet('close', id); } };
  }, DB);
  await page.goto('file://' + path.join(root, 'web/index.html'));
  // an open dialog is in front of everything else
  p.tap = async (t) => ((await page.locator('#dialog').isVisible()) ? page.locator('#dialog') : page).getByRole('button', { name: t }).first().tap({ timeout: 8000 });
  p.sees = (t) => page.getByText(t).first().waitFor({ timeout: 8000 });
  p.shot = (n) => out && page.screenshot({ path: path.join(out, n + '.png') });
  p.join = async (as) => { await p.tap('דו־קרב'); await page.locator('#name').fill(as); await p.tap('להצטרף'); };
  p.off = async () => { p.online = false; send('all 0'); };
  p.me = () => page.evaluate(() => ({ ...GM.debug.store.duels.me }));
  p.duels = () => page.evaluate(() => { const { won, lost, current } = GM.debug.store.duels; return { won, lost, current: !!current }; });
  // places k right numbers by tapping
  p.play = async (k) => {
    for (let i = 0; i < k; i++) {
      const t = await page.evaluate(() => { const g = GM.debug.current().game; return g.solved ? -1 : g.puzzle.bank.findIndex((n, t) => !g.tileUsed(t) && n === g.puzzle.cells[g.selected].v); });
      if (t < 0) return;
      await page.locator(`[data-t="${t}"]`).tap();
      await page.waitForTimeout(290);
    }
  };
  p.left = () => page.evaluate(() => { const g = GM.debug.current().game; return g.blanks.length - Object.keys(g.slot).length; });
  return p;
}

const waitStart = async (...ps) => { for (const p of ps) { await p.page.locator('.versus .bar').first().waitFor({ timeout: 8000 }); await p.page.locator('#dialog').waitFor({ state: 'hidden', timeout: 8000 }); } };

async function duelPart(browser) {
  const A = await phone(browser, 'A'), [B, C] = await Promise.all([phone(browser, 'B'), phone(browser, 'C')]);
  await A.shot('d1-home');
  // the first phone is the manager
  await A.join('רועי');
  await A.sees('עדיין אין שחקנים');
  // names: rules for the text, and one owner each
  await B.join('א');
  await B.sees('השם קצר מדי');
  await B.page.locator('#name').fill('  רועי ');
  await B.tap('להצטרף');
  await B.sees('השם הזה כבר תפוס');
  await B.shot('d2-taken');
  await B.page.locator('#name').fill('סבא  איציק');
  await B.tap('להצטרף');
  await B.sees('הבקשה נשלחה');
  await B.shot('d3-pending');
  // two phones cannot hold the same name, also with other spaces
  await C.join('סבא איציק ');
  await C.sees('השם הזה כבר תפוס');
  await C.page.locator('#name').fill('דני');
  await C.tap('להצטרף');
  await C.sees('הבקשה נשלחה');
  await A.sees('סבא איציק מבקש להצטרף');
  await A.sees('דני מבקש להצטרף');
  await A.shot('d4-manager');
  // a rejected phone is asked again and its name is free
  await A.page.locator('section', { hasText: 'דני' }).getByText('לדחות').tap();
  await C.page.locator('#name').waitFor();
  await A.tap('לאשר');
  await A.page.locator('#dialog').getByText('לאשר', { exact: true }).tap();
  await B.sees('נגד מי לשחק?');
  await A.sees('במשחק עכשיו');
  await A.shot('d5-list');

  await strangers(A, B, C);

  // decline, then a full duel that the invited player wins
  await A.tap('סבא איציק');
  await A.tap('קל');
  await A.sees('מחכה לסבא איציק');
  await A.shot('d6-waiting');
  await B.sees('רועי מזמין אותך לדו־קרב');
  await B.tap('לא עכשיו');
  await A.sees('לא יכול לשחק עכשיו');
  // cancelled by the inviter: the strip disappears
  await A.tap('סבא איציק'); await A.tap('קל');
  await B.sees('רועי מזמין אותך');
  await A.tap('לבטל את ההזמנה');
  await B.page.locator('.strip').waitFor({ state: 'detached' });

  // the invitation comes while B is busy with a board of its own, and does not disturb it
  await B.page.evaluate(() => GM.debug.begin('classic', 'medium', 'own'));
  await B.play(2);
  await A.tap('סבא איציק'); await A.tap('קשה');
  await B.sees('רועי מזמין אותך');
  const [low, top] = await B.page.evaluate(() => [document.querySelector('.strip').getBoundingClientRect().bottom, document.querySelector('header').getBoundingClientRect().top]);
  assert.ok(top >= low - 0.01, `the invitation covers the game: ${low} ${top}`);
  await B.shot('d7-invite');
  await B.page.locator('.strip').getByText('לשחק', { exact: true }).tap();
  await A.page.locator('.count').waitFor({ timeout: 8000 });
  await A.shot('d8-count');
  await waitStart(A, B);
  const board = (p) => p.page.evaluate(() => JSON.stringify(GM.debug.current().puzzle));
  assert.equal(await board(A), await board(B));
  assert.equal(await A.page.evaluate(() => GM.debug.current().game.hintsLeft), 1);
  await A.play(3);
  await A.page.waitForTimeout(650); // the guard against double taps
  await A.page.locator('.tool').first().tap(); // the only hint
  await A.page.waitForTimeout(300);
  assert.equal(await A.page.evaluate(() => GM.debug.current().game.hintsLeft), 0);
  await B.play(6);
  await A.page.locator('.bar.opp', { hasText: '6 / ' }).waitFor();
  await B.page.locator('.bar.opp', { hasText: '4 / ' }).waitFor();
  await A.shot('d9-play');
  await fits(A.page);
  // B wins
  await B.play(40);
  await B.sees('ניצחת!');
  await A.sees('סבא איציק סיים ראשון!');
  await A.shot('d10-other-first');
  await B.shot('d11-won');
  await A.play(40);
  await A.sees('כל הכבוד!');
  await A.page.locator('.rows').waitFor();
  await A.shot('d12-lost');
  assert.deepEqual(await A.duels(), { won: 0, lost: 1, current: false });
  assert.deepEqual(await B.duels(), { won: 1, lost: 0, current: false });
  // B's own board is still there
  await B.tap('למסך הראשי');
  await B.sees('להמשיך לשחק');
  assert.equal(await B.page.evaluate(() => Object.keys(GM.debug.store.saves.classic.state.slot).length), 2);

  // B invites; A loses the connection, plays on, and it catches up. B closes the game and resumes.
  await A.tap('למסך הראשי');
  await B.tap('דו־קרב'); await B.tap('רועי'); await B.tap('קל');
  await A.sees('סבא איציק מזמין אותך');
  await A.page.locator('.strip').getByText('לשחק', { exact: true }).tap();
  await waitStart(A, B);
  await A.play(1);
  await A.off();
  await A.play(2);
  await A.sees('אין חיבור, ממשיכים לשחק');
  await B.play(2);
  await B.page.reload();
  await B.sees('להמשיך את הדו־קרב?');
  await B.shot('d13-resume');
  await B.page.locator('#dialog').getByText('להמשיך', { exact: true }).tap();
  assert.equal(await B.page.evaluate(() => Object.keys(GM.debug.current().game.slot).length), 2);
  A.online = true;
  await B.page.locator('.bar.opp', { hasText: '3 / ' }).waitFor({ timeout: 15000 });
  await A.page.locator('.bar.opp', { hasText: '2 / ' }).waitFor({ timeout: 15000 });
  // leaving asks first; the other one can still finish and win
  await B.page.evaluate(() => GM.back());
  await B.tap('לצאת');
  await A.sees('סבא איציק יצא');
  await A.play(40);
  await A.sees('ניצחת!');
  assert.deepEqual(await A.duels(), { won: 1, lost: 1, current: false });
  await A.tap('למסך הראשי');

  // both finish at the same moment: exactly one wins
  await A.tap('דו־קרב'); await A.tap('סבא איציק'); await A.tap('אלוף');
  await B.sees('רועי מזמין אותך'); await B.page.locator('.strip').getByText('לשחק', { exact: true }).tap();
  await waitStart(A, B);
  await fits(A.page);
  await Promise.all([A, B].map(async (p) => { await p.play((await p.left()) - 1); }));
  await Promise.all([A.play(1), B.play(1)]);
  await Promise.all([A, B].map((p) => p.page.locator('.rows').waitFor({ timeout: 10000 })));
  const [a, b] = [await A.duels(), await B.duels()];
  assert.equal(a.won + b.won, 3, JSON.stringify([a, b]));
  assert.equal(a.lost + b.lost, 2); // leaving in the middle was not counted

  // Grandpa has a new phone: the manager moves his name to it, and the old one is out
  await A.tap('למסך הראשי'); await A.tap('דו־קרב');
  await C.page.locator('#name').fill('סבא חדש');
  await C.tap('להצטרף');
  await A.sees('סבא חדש מבקש להצטרף');
  await A.tap('לאשר');
  await A.tap('טלפון חדש של שחקן קיים');
  await A.page.locator('#dialog').getByText('סבא איציק').tap();
  await C.sees('השם שלך: סבא איציק');
  await B.tap('למסך הראשי'); await B.tap('דו־קרב');
  await B.page.locator('#name').waitFor({ timeout: 20000 });
  // removed: outside at once
  await A.page.getByLabel('להסיר את סבא איציק').tap();
  await A.tap('להסיר');
  await A.sees('עדיין אין שחקנים');
  await C.page.locator('#name').waitFor({ timeout: 20000 });
  for (const p of [A, B, C]) assert.deepEqual(p.errors, [], p.name);
}

async function fits(page) {
  for (const [w, h] of [[320, 540], [360, 640], [800, 1280], [1280, 800], [360, 740]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [w, h]);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const bad = await page.evaluate(() => {
      const r = (q) => document.querySelector(q).getBoundingClientRect();
      const b = r('.board'), v = r('.versus'), f = r('footer');
      return [b.left < 0 || b.right > innerWidth, b.top < r('header').bottom && b.left < r('header').right, f.bottom > innerHeight + 0.5, v.width < 150,
        [...document.querySelectorAll('.bar')].some((e) => e.getBoundingClientRect().bottom > r('header').bottom + 0.5)];
    });
    assert.ok(!bad.some(Boolean), `duel board on ${w}x${h}: ${bad}`);
    if (out) await page.screenshot({ path: path.join(out, `d-${w}x${h}.png`) });
  }
}

/** Everything a phone that was not approved, or an approved one that cheats, might try with the bare database. */
async function strangers(A, B, C) {
  const [a, b, c] = await Promise.all([A, B, C].map((p) => p.me()));
  const token = async (refresh) => (await (await fetch(local('https://securetoken.googleapis.com/v1/token?key=k'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + refresh })).json()).id_token;
  const T = { a: await token(a.refresh), b: await token(b.refresh), c: await token(c.refresh), none: '' };
  const call = async (who, method, p, v) => (await fetch(local(`${DB}/${p}.json${T[who] ? '?auth=' + T[who] : ''}`), { method, body: v === undefined ? undefined : JSON.stringify(v) })).status;
  const no = async (...x) => assert.equal(await call(...x), 401, 'should be refused: ' + JSON.stringify(x));
  const yes = async (...x) => assert.equal(await call(...x), 200, 'should be allowed: ' + JSON.stringify(x));
  const ts = { '.sv': 'timestamp' };
  for (const who of ['none', 'c']) {
    for (const p of ['', 'players', 'requests', 'seen', 'invites', 'duels', 'names', 'players/' + b.uid, 'invites/' + b.uid]) await no(who, 'GET', p);
    await no(who, 'PUT', 'admin', c.uid);
    await no(who, 'PUT', 'invites/' + b.uid, { from: c.uid, duel: 'x', level: 'easy', at: ts });
    await no(who, 'PUT', 'duels/x', { a: c.uid, b: b.uid, level: 'easy', puzzle: '{}', at: 1 });
    await no(who, 'PUT', 'seen/' + c.uid, ts);
    await no(who, 'DELETE', '');
  }
  await no('c', 'PATCH', '', { ['players/' + c.uid]: { name: 'זר', key: 'זר' }, ['names/זר']: c.uid }); // approving oneself
  await no('c', 'PUT', 'names/זר', c.uid);                                                            // a name without a request
  await no('c', 'PATCH', '', { ['names/רועי']: null });
  await no('c', 'PATCH', '', { ['requests/' + c.uid]: { name: 'זר', key: 'רועי', at: ts } });           // somebody else's name
  await no('c', 'PATCH', '', { ['requests/' + b.uid]: { name: 'זר', key: 'זר', at: ts }, ['names/זר']: b.uid });
  // an approved player is not a manager, and cannot pretend to be another or decide the result alone
  await no('b', 'PUT', 'admin', b.uid);
  await no('b', 'GET', 'requests');
  await no('b', 'DELETE', 'players/' + a.uid);
  await no('b', 'PUT', 'players/' + b.uid + '/name', 'רועי');
  await no('b', 'PUT', 'invites/' + a.uid, { from: a.uid, duel: 'x', level: 'easy', at: ts });
  await no('b', 'PUT', 'duels/x', { a: b.uid, b: c.uid, level: 'easy', puzzle: '{}', at: 1 });
  await yes('a', 'PUT', 'duels/t', { a: a.uid, b: b.uid, level: 'easy', puzzle: '{}', at: 1 });
  await no('c', 'GET', 'duels/t');
  await no('a', 'PUT', 'duels/t/go', ts);            // only the invited one accepts
  await no('b', 'PUT', 'duels/t/win', b.uid);        // not before the start
  await yes('b', 'PUT', 'duels/t/go', ts);
  await no('a', 'PUT', 'duels/t/no', true);          // too late to cancel
  await no('a', 'PUT', 'duels/t/win', b.uid);
  await no('a', 'PUT', `duels/t/p/${b.uid}`, { n: 0 });
  await yes('a', 'PUT', `duels/t/p/${a.uid}`, { n: 3 });
  await yes('b', 'PUT', 'duels/t/win', b.uid);
  await no('a', 'PUT', 'duels/t/win', a.uid);        // the first one stays the winner
  console.log('ok: strangers and cheating are refused');
}

(async () => {
  execFileSync('javac', ['-d', tmp, path.join(root, 'android/app/src/main/java/app/saba/crossmath/Net.java'), path.join(__dirname, 'NetTest.java')], { stdio: ['ignore', 'ignore', 'pipe'] });
  const [browser] = await Promise.all([chromium.launch(), firebase()]);
  try { await duelPart(browser); console.log('ok: duels'); } catch (e) { if (out) { let i = 0; for (const c of browser.contexts()) await c.pages()[0].screenshot({ path: path.join(out, 'fail' + i++ + '.png') }); } throw e; } finally { await browser.close(); }
})().then(() => { stop(); process.exit(0); }, (e) => { console.error('FAILED', e); stop(); process.exit(1); });
