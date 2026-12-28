/* The game as a web page (iPhone, added to the home screen): what the Android app does for it, done by the browser. */
(function (root) {
  'use strict';
  const GM = (root.GM = root.GM || {});
  if (root.Phone) {
    const P = (GM.wire = root.Phone);
    GM.updater = { start: (f) => f(), version: () => P.version(), check: () => P.checkUpdate(), restart: () => P.restart() };
    return;
  }
  if (!/^http/.test(location.protocol)) return;

  const KEY = 'saba-firebase';
  const running = {};
  const quiet = (id) => { const r = running[id]; delete running[id]; if (r) r.abort(); };

  /** Reads server-sent events; unlike EventSource this also tells the status, so "refused" is not "offline". */
  async function listen(id, url) {
    const c = (running[id] = new AbortController());
    let status = 0, timer = 0;
    // Firebase sends a sign of life every 30 seconds
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => c.abort(), 70000); };
    try {
      alive();
      const r = await fetch(url, { headers: { Accept: 'text/event-stream' }, signal: c.signal, cache: 'no-store' });
      status = r.status;
      if (r.ok) {
        const reader = r.body.getReader(), text = new TextDecoder();
        let rest = '', event = '', data = '';
        for (let part; !(part = await reader.read()).done;) {
          alive();
          const lines = (rest + text.decode(part.value, { stream: true })).split('\n');
          rest = lines.pop();
          for (const line of lines) {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) data = line.slice(5).trim();
            else if (!line.trim() && event) {
              if (running[id] !== c) return;
              GM.netEvent(id, event, data);
              event = data = '';
            }
          }
        }
      }
    } catch (e) { /* reported below */ } finally { clearTimeout(timer); }
    if (running[id] !== c) return;
    delete running[id];
    GM.netEvent(id, 'end', String(status));
  }

  async function http(id, method, url, type, body) {
    const c = new AbortController(), timer = setTimeout(() => c.abort(), 15000);
    let status = 0, text = '';
    try {
      const plain = method === 'GET' || method === 'DELETE';
      const r = await fetch(url, { method, signal: c.signal, cache: 'no-store', headers: plain ? {} : { 'Content-Type': type }, body: plain ? undefined : body });
      text = await r.text();
      status = r.status;
    } catch (e) { text = ''; } finally { clearTimeout(timer); }
    GM.netDone(id, status, text);
  }

  /** The private link carries the Firebase address after the #, a part that browsers never send to the site. */
  function firebase() {
    const m = /[#&]d=([\w-]+)/.exec(location.hash);
    try {
      if (m) {
        const json = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
        JSON.parse(json);
        localStorage.setItem(KEY, json);
      }
      return localStorage.getItem(KEY) || '';
    } catch (e) { return ''; }
  }

  GM.wire = { http, listen, unlisten: quiet, firebase };
  // On an iPhone, Safari and the home screen icon keep separate data: playing should start from the icon.
  GM.needsInstall = navigator.standalone === false && /[#&]d=/.test(location.hash);
  document.documentElement.dataset.web = '1';
  // the private link opened in a tab that already shows the game: browsers do not load the page again by themselves
  root.addEventListener('hashchange', () => { if (/[#&]d=/.test(location.hash)) location.reload(); });
  let current = 0; // the version this page was loaded as
  GM.updater = {
    start: (f) => { fetch('version.txt').then((r) => r.text()).then((v) => { current = +v; f(); }).catch(() => {}); },
    version: () => current,
    /** sw.js downloads; the answer is the version that the next loading of the page will show. */
    check() {
      const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (!sw) { setTimeout(() => GM.updateResult('none')); return; }
      const c = new MessageChannel();
      let timer = 0;
      const answer = (r) => { clearTimeout(timer); c.port1.close(); GM.updateResult(r); };
      timer = setTimeout(() => answer('failed'), 30000);
      c.port1.onmessage = (e) => answer(e.data.saved > current ? 'ready' : e.data.ok ? 'none' : 'failed');
      sw.postMessage('check', [c.port2]);
    },
    restart: () => location.reload(),
  };
  if (navigator.serviceWorker) navigator.serviceWorker.register('sw.js').catch(() => {});
})(globalThis);
