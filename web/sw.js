/* Only for the game as a web page: keeps it on the phone, so it opens without internet, and updates it as a whole. */
'use strict';
const CACHE = 'game';
const here = (name) => new URL(name, self.registration.scope).href;

/** Downloads a new version completely before any of it is used. The page then loads itself again to show it. */
let busy = null;
function update() {
  busy = busy || download().finally(() => { busy = null; });
  return busy;
}
async function saved() {
  const v = await (await caches.open(CACHE)).match(here('version.txt'));
  return v ? +(await v.text()) : 0;
}
async function download() {
  const get = async (name, how) => {
    const r = await fetch(here(name) + how, { cache: 'no-store' });
    if (!r.ok) throw new Error(name);
    return r;
  };
  const version = (await (await get('version.txt', '?t=' + Date.now())).text()).trim();
  const cache = await caches.open(CACHE);
  if (!/^\d+$/.test(version) || +version === await saved()) return;
  const how = '?v=' + version;
  const page = await get('index.html', how);
  const names = [...(await page.clone().text()).matchAll(/(?:src|href)="([a-z][\w/.]*)"/g)].map((m) => m[1]);
  const files = await Promise.all(names.map(async (n) => [n, await get(n, how)]));
  for (const [n, r] of files) await cache.put(here(n), r);
  await cache.put(here('index.html'), page);
  await cache.put(here('version.txt'), new Response(version));
}

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(first()); });
/** The first visit needs the files now. Later this is a newer sw.js: the open page finishes loading before they change. */
async function first() {
  if (!await saved()) return update();
  await new Promise((f) => setTimeout(f, 3000));
  await update().catch(() => {});
}
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
// the page asks whenever the game comes on screen
self.addEventListener('message', (e) => {
  const reply = async (ok) => e.ports[0].postMessage({ ok, saved: await saved() });
  if (e.data === 'check') e.waitUntil(update().then(() => reply(true), () => reply(false)));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !u.href.startsWith(self.registration.scope)) return;
  const page = e.request.mode === 'navigate';
  e.respondWith((async () => {
    const saved = await (await caches.open(CACHE)).match(page ? here('index.html') : u.origin + u.pathname);
    return saved || fetch(e.request);
  })());
  // Also without being asked, so that a version whose page does not work can still be replaced;
  // after the page has loaded, so that one visit never mixes two versions
  if (page) e.waitUntil(new Promise((f) => setTimeout(f, 4000)).then(update).catch(() => {}));
});
