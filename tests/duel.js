// Duels between three phones and a stranger, with the real Net.java and firebase/rules.json, on a local Firebase.
// Needs a JDK, Playwright and firebase-tools (npm i firebase-tools@14, anywhere; newer ones want JDK 25):
//   FIREBASE=/path/node_modules/.bin/firebase node tests/duel.js [folder for screenshots]
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), readline = require('node:readline');
const http = require('node:http'), https = require('node:https');
const root = path.resolve(__dirname, '..');
const out = process.argv[2];
const DB = 'https://demo.firebaseio.com', PORT = { db: 9310, auth: 9311, site: 9314, tls: 9315 };
const WEBDB = 'https://demo.europe-west1.firebasedatabase.app';
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64'), un = (s) => Buffer.from(s, 'base64').toString('utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const local = (url) => {
  const u = new URL(url);
  if (u.origin === DB || u.origin === WEBDB) { u.searchParams.set('ns', 'demo'); return `http://127.0.0.1:${PORT.db}${u.pathname}${u.search}`; }
  return `http://127.0.0.1:${PORT.auth}/${u.host}${u.pathname}${u.search}`;
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'duel-'));
const kids = [];
// the browser must reach only the local Firebase, never the real one
const noProxy = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k)));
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
    const f = (r) => () => r;
    window.Phone = { firebase: f(JSON.stringify({ url, key: 'k' })), ready: f(), version: f(7), checkUpdate: f(), restart: f(), vibrate: f(), setDark: f(),
      http: (...a) => { toNet('http', ...a); }, listen: (...a) => { toNet('listen', ...a); }, unlisten: (id) => { toNet('close', id); } };
  }, DB);
  await page.goto('file://' + path.join(root, 'web/index.html'));
  p.off = async () => { p.online = false; send('all 0'); };
  return hands(p);
}

/** What a player does and sees, the same on every kind of phone. */
function hands(p) {
  const { page } = p;
  // an open dialog is in front of everything else
  p.tap = async (t) => ((await page.locator('#dialog').isVisible()) ? page.locator('#dialog') : page).getByRole('button', { name: t }).first().tap({ timeout: 8000 });
  p.sees = (t) => page.getByText(t).first().waitFor({ timeout: 8000 });
  p.shot = (n) => out && page.screenshot({ path: path.join(out, n + '.png') });
  p.join = async (as) => { await p.tap('דו־קרב'); await page.locator('#name').fill(as); await p.tap('להצטרף'); };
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

/** The game as a web page on an iPhone: a real site, the browser's own requests, and Google's addresses led to the local Firebase. */
let site = path.join(root, 'web');
async function servers() {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=local', '-keyout', path.join(tmp, 'k.pem'), '-out', path.join(tmp, 'c.pem')], { stdio: 'ignore' });
  const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', txt: 'text/plain' };
  http.createServer((q, r) => {
    const f = path.join(site, new URL(q.url, 'http://x').pathname.replace('/FunMath/web/', '') || 'index.html');
    if (!f.startsWith(site) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': types[f.split('.').pop()] }); r.end(fs.readFileSync(f));
  }).listen(PORT.site);
  https.createServer({ key: fs.readFileSync(path.join(tmp, 'k.pem')), cert: fs.readFileSync(path.join(tmp, 'c.pem')) }, (q, r) => {
    const to = http.request(local('https://' + q.headers.host + q.url), { method: q.method, headers: { ...q.headers, host: '127.0.0.1' } }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); });
    to.on('error', () => r.destroy()); r.on('close', () => to.destroy()); q.pipe(to);
  }).listen(PORT.tls);
}
async function iphone(browser, standalone, link) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'he-IL', ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const p = { name: 'iphone', page, ctx, errors: [] };
  page.on('pageerror', (e) => p.errors.push(String(e.stack)));
  await page.addInitScript((s) => { Object.defineProperty(navigator, 'standalone', { value: s }); }, standalone);
  p.url = `http://localhost:${PORT.site}/FunMath/web/` + link;
  await page.goto(p.url);
  return hands(p);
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
  // the same running time on both phones, and on the end screen
  const [ta, tb] = await Promise.all([seconds(A), seconds(B)]);
  assert.ok(ta > 2 && Math.abs(ta - tb) <= 2, `times ${ta} ${tb}`);
  // B wins
  await B.play(40);
  const last = await B.page.locator('.time').innerText();
  await B.sees('ניצחת!');
  assert.equal((await B.page.locator('.rows .row', { hasText: 'זמן' }).locator('b').innerText()).trim(), last.trim());
  // A had 4 when B won, and it stays so while A plays on, also after closing the game
  const total = (await A.left()) + 4;
  const news = `סבא איציק ניצח (היית ב־4/${total})`;
  await A.sees(news);
  await A.shot('d10-other-first');
  await B.shot('d11-won');
  assert.deepEqual(await rows(B), [['נגד', 'רועי'], ['רמה', 'קשה'], ['זמן', last.trim()], ['רועי היה ב', `4 מתוך ${total}`], ['רמזים', 'בלי רמזים!']]);
  await A.play(2);
  await A.sees(news);
  await A.page.reload();
  await A.page.locator('#dialog').getByText('להמשיך', { exact: true }).tap();
  await A.sees(news);
  await A.play(40);
  await A.sees('כל הכבוד!');
  await A.page.locator('.rows').waitFor();
  await A.shot('d12-lost');
  const lostRows = await rows(A);
  assert.match(lostRows[2][1], /^\d+:\d\d$/);
  assert.deepEqual(lostRows, [['נגד', 'סבא איציק'], ['רמה', 'קשה'], ['הזמן שלך', lostRows[2][1]], ['סבא איציק ניצח בזמן', last.trim()], ['היית באותו רגע', `4 מתוך ${total}`], ['רמזים', 'רמז אחד']]);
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
  const beforeClosing = await seconds(B);
  await B.page.reload();
  await B.sees('להמשיך את הדו־קרב?');
  await B.shot('d13-resume');
  await B.page.waitForTimeout(1500);
  await B.page.locator('#dialog').getByText('להמשיך', { exact: true }).tap();
  assert.ok(await seconds(B) >= beforeClosing + 1, 'the time goes on while the game is closed');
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
  // and, as from a game older than version 14, without the winner's time
  for (const p of [A, B]) await p.page.evaluate(() => Object.defineProperty(GM.debug.current().game, 'seconds', { get() {}, set() {} }));
  await Promise.all([A.play(1), B.play(1)]);
  await Promise.all([A, B].map((p) => p.page.locator('.rows').waitFor({ timeout: 10000 })));
  const [a, b] = [await A.duels(), await B.duels()];
  const loser = a.lost === 2 ? A : B;
  assert.deepEqual((await rows(loser))[3], ['סיים ראשון', loser === A ? 'סבא איציק' : 'רועי']);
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
  return A;
}

async function iphonePart(browser, A) {
  const link = '#d=' + Buffer.from(JSON.stringify({ url: WEBDB, key: 'k' })).toString('base64url');
  // without the link there is a game but no duel; with it, Safari first explains how to install
  const plain = await iphone(browser, false, '');
  await plain.sees('משחק חדש');
  assert.equal(await plain.page.getByText('דו־קרב').count(), 0);
  // the link pasted into the same tab
  await plain.page.goto(plain.url + link);
  await plain.sees('הוספה למסך הבית');
  await plain.ctx.close();
  const safari = await iphone(browser, false, link);
  await safari.sees('הוספה למסך הבית');
  await safari.shot('i1-install');
  assert.ok(safari.page.url().endsWith(link), 'the icon must keep the link');
  await safari.ctx.close();

  const I = await iphone(browser, true, link);
  await I.join('סבא איציק מהים');
  await I.sees('הבקשה נשלחה');
  await A.sees('סבא איציק מהים מבקש להצטרף');
  await A.tap('לאשר');
  await A.page.locator('#dialog').getByText('לאשר', { exact: true }).tap();
  await I.sees('נגד מי לשחק?');
  await I.shot('i2-list');
  await I.tap('רועי'); await I.tap('קל');
  await A.sees('סבא איציק מהים מזמין אותך');
  await A.page.locator('.strip').getByText('לשחק', { exact: true }).tap();
  await waitStart(A, I);
  await A.play(1);
  await I.page.locator('.bar.opp', { hasText: '1 / ' }).waitFor();
  await I.play(1);
  // the connection drops and returns
  await I.ctx.setOffline(true);
  await I.play(1);
  await I.sees('אין חיבור, ממשיכים לשחק');
  await I.ctx.setOffline(false);
  await A.page.locator('.bar.opp', { hasText: '2 / ' }).waitFor({ timeout: 15000 });
  await I.shot('i3-play');
  await I.play(40);
  await I.sees('ניצחת!');
  // the longest name there can be, and nothing is cut off
  await A.sees('סבא איציק מהים ניצח (היית ב־1/');
  await fits(A.page);
  await A.page.setViewportSize({ width: 320, height: 540 });
  await A.play(40);
  await A.page.locator('.rows').waitFor();
  assert.equal((await rows(A))[4][1].split(' ')[0], '1');
  assert.ok(await A.page.evaluate(() => { const a = document.getElementById('app'); return a.scrollHeight <= a.clientHeight && [...document.querySelectorAll('.rows .row')].every((r) => r.scrollWidth <= r.clientWidth); }), 'the end screen fits');
  await A.shot('d14-lost-320');

  // opens without internet and without the link, with everything kept
  await I.page.waitForFunction(async () => (await (await caches.open('game')).keys()).length > 8);
  await I.ctx.setOffline(true);
  await I.page.goto(I.url.replace(link, ''));
  await I.sees('משחק חדש');
  assert.equal((await I.duels()).won, 1);
  await I.tap('משחק חדש'); await I.tap('קל');
  await I.page.locator('.board').waitFor();
  await I.ctx.setOffline(false);
  await I.page.reload();
  await I.tap('דו־קרב');
  await I.sees('השם שלך: סבא איציק מהים');

  // a new version is taken whole, on coming back to the game; one with a missing file never is
  const next = path.join(tmp, 'site');
  fs.cpSync(path.join(root, 'web'), next, { recursive: true });
  const css = fs.readFileSync(path.join(next, 'style.css'));
  const version = (n) => fs.writeFileSync(path.join(next, 'version.txt'), n + '\n');
  version(900);
  fs.rmSync(path.join(next, 'style.css'));
  site = next;
  const saved = () => I.page.evaluate(async () => +(await (await (await caches.open('game')).match(new URL('version.txt', location.href).href)).text()));
  const comeBack = () => I.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  const card = I.page.getByText('מעדכן את המשחק...');
  let loads = 0;
  I.page.on('load', () => loads++);
  const before = await saved();
  await I.page.evaluate(() => { while (GM.back()); });
  await comeBack();
  await sleep(1500);
  assert.equal(await saved(), before);
  assert.equal(await card.count(), 0);
  fs.writeFileSync(path.join(next, 'style.css'), css);
  await comeBack();
  await card.waitFor({ timeout: 15000 });
  await I.shot('i4-updating');
  await I.sees('המשחק עודכן לגרסה 900');
  await sleep(6000); // it settles: no loading in circles
  assert.equal(loads, 1);
  assert.equal(await card.count(), 0);
  assert.equal((await I.duels()).won, 1);
  // not over a board; found by the page's own loading too
  version(901);
  await I.tap('להמשיך לשחק');
  await comeBack();
  await sleep(1500);
  assert.equal(await saved(), 901);
  assert.equal(await card.count(), 0);
  await I.page.evaluate(() => { while (GM.back()); });
  await I.sees('המשחק עודכן לגרסה 901');
  // by hand
  await I.tap('הגדרות');
  await I.sees('גרסה 901');
  await I.tap('לבדוק אם יש עדכון');
  await I.sees('זו הגרסה הכי חדשה');
  // on its side a phone asks to be turned
  await I.page.setViewportSize({ width: 667, height: 375 });
  await I.sees('צריך לסובב את הטלפון');
  assert.deepEqual(I.errors, []);
}

const rows = (p) => p.page.evaluate(() => [...document.querySelectorAll('.rows .row')].map((r) => [...r.children].map((e) => e.textContent.trim())));
const seconds = async (p) => { const [m, s] = (await p.page.locator('.time').innerText()).trim().split(':').map(Number); return m * 60 + s; };

async function fits(page) {
  // first as it is while playing, then on other screens
  for (const [w, h, now] of [[360, 740, 'now'], [320, 540], [360, 640], [800, 1280], [1280, 800], [360, 740]]) {
    if (now) assert.equal(await page.evaluate(() => innerWidth), w);
    else await page.setViewportSize({ width: w, height: h });
    await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [w, h]);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const bad = await page.evaluate(() => {
      const r = (q) => document.querySelector(q).getBoundingClientRect();
      const b = r('.board'), v = r('.versus'), f = r('footer'), t = r('.time'), tray = r('.tray'), wide = document.documentElement.dataset.wide === '1';
      return [b.left < 0 || b.right > innerWidth, b.top < r('header').bottom && b.left < r('header').right, f.bottom > innerHeight + 0.5, v.width < 150, !wide && b.bottom > tray.top + 0.5, t.bottom > r('header').bottom + 0.5, Math.abs((t.left + t.right) - (v.left + v.right)) > 2,
        [...document.querySelectorAll('.bar')].some((e) => e.getBoundingClientRect().bottom > r('header').bottom + 0.5),
        [...document.querySelectorAll('.bar span')].some((e) => e.scrollWidth > e.clientWidth)];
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
  await yes('a', 'PUT', `duels/t/p/${a.uid}`, { n: 3, done: true, t: 75 });
  await no('a', 'PUT', `duels/t/p/${a.uid}`, { n: 3, t: 'x' });
  await yes('b', 'PUT', 'duels/t/win', b.uid);
  await no('a', 'PUT', 'duels/t/win', a.uid);        // the first one stays the winner
  console.log('ok: strangers and cheating are refused');
}

(async () => {
  execFileSync('javac', ['-d', tmp, path.join(root, 'android/app/src/main/java/app/saba/crossmath/Net.java'), path.join(__dirname, 'NetTest.java')], { stdio: ['ignore', 'ignore', 'pipe'] });
  const [browser] = await Promise.all([chromium.launch({ env: noProxy, args: ['--no-proxy-server', `--host-resolver-rules=MAP *.firebasedatabase.app:443 127.0.0.1:${PORT.tls}, MAP *.googleapis.com:443 127.0.0.1:${PORT.tls}`] }), firebase(), servers()]);
  try { const A = await duelPart(browser); console.log('ok: duels'); await iphonePart(browser, A); console.log('ok: iphone'); } catch (e) { if (out) { let i = 0; for (const c of browser.contexts()) await c.pages()[0].screenshot({ path: path.join(out, 'fail' + i++ + '.png') }); } throw e; } finally { await browser.close(); }
})().then(() => { stop(); process.exit(0); }, (e) => { console.error('FAILED', e); stop(); process.exit(1); });
