/* Only for the game as a web page: keeps it on the phone, so it opens without internet, and updates it as a whole. */
'use strict';
const CACHE = 'game';
const here = (name) => new URL(name, self.registration.scope).href;

/** Downloads a new version completely before any of it is used. It shows the next time the game is opened. */
async function update() {
  const get = async (name, how) => {
    const r = await fetch(here(name) + how, { cache: 'no-store' });
    if (!r.ok) throw new Error(name);
    return r;
  };
  const version = (await (await get('version.txt', '?t=' + Date.now())).text()).trim();
  const cache = await caches.open(CACHE);
  const old = await cache.match(here('version.txt'));
  if (!/^\d+$/.test(version) || (old && (await old.text()).trim() === version)) return;
  const how = '?v=' + version;
  const page = await get('index.html', how);
  const names = [...(await page.clone().text()).matchAll(/(?:src|href)="([a-z][\w/.]*)"/g)].map((m) => m[1]);
  const files = await Promise.all(names.map(async (n) => [n, await get(n, how)]));
  for (const [n, r] of files) await cache.put(here(n), r);
  await cache.put(here('index.html'), page);
  await cache.put(here('version.txt'), new Response(version));
}

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(update()); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !u.href.startsWith(self.registration.scope)) return;
  const page = e.request.mode === 'navigate';
  e.respondWith((async () => {
    const saved = await (await caches.open(CACHE)).match(page ? here('index.html') : u.origin + u.pathname);
    return saved || fetch(e.request);
  })());
  // after the page has loaded, so that one visit never mixes two versions
  if (page) e.waitUntil(new Promise((f) => setTimeout(f, 4000)).then(update).catch(() => {}));
});
