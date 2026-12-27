/* Firebase over plain requests that the app makes for us (Phone.http, Phone.listen). No screens here. */
(function (root) {
  'use strict';
  const GM = (root.GM = root.GM || {});
  const waiting = {}, streams = {};
  let next = Date.now() % 1e9; // answers to an earlier page must not match ours

  GM.netDone = (id, status, text) => {
    const f = waiting[id];
    delete waiting[id];
    let data = null;
    try { data = JSON.parse(text); } catch (e) { /* no answer, or not from Firebase */ }
    if (f) f({ status, data, ok: status === 200 });
  };
  GM.netEvent = (id, event, text) => { if (streams[id]) streams[id](event, text); };

  const http = (method, url, body, type) => new Promise((done) => {
    const id = ++next;
    waiting[id] = done;
    root.Phone.http(id, method, url, type || 'application/json', body === undefined ? '' : body);
  });

  /** me: {uid, refresh}, kept by the caller and saved with save(). */
  GM.Net = class {
    constructor(config, me, save) {
      Object.assign(this, { config, me, save, idToken: null, until: 0, busy: null, lost: false, refused: false, watches: new Set() });
    }

    /** The identity of this phone: made once, without any sign-up, and then kept. Null when offline. */
    token() {
      if (this.idToken && Date.now() < this.until) return Promise.resolve(this.idToken);
      this.busy = this.busy || this.fetchToken().finally(() => { this.busy = null; });
      return this.busy;
    }
    async fetchToken() {
      const { me, config } = this;
      let r;
      if (me.refresh) {
        r = await http('POST', 'https://securetoken.googleapis.com/v1/token?key=' + config.key,
          'grant_type=refresh_token&refresh_token=' + encodeURIComponent(me.refresh), 'application/x-www-form-urlencoded');
        if (r.ok) return this.keep(r.data.id_token, r.data.refresh_token, r.data.user_id, r.data.expires_in);
        const why = String(r.data && r.data.error && r.data.error.message);
        if (!/USER_NOT_FOUND|TOKEN_EXPIRED|INVALID_REFRESH_TOKEN|USER_DISABLED/.test(why)) return null;
        me.refresh = me.uid = null; // this identity is gone: start as a new phone
      }
      r = await http('POST', 'https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + config.key, '{"returnSecureToken":true}');
      this.refused = r.status > 0 && !r.ok; // there is a connection, but Google said no
      return r.ok ? this.keep(r.data.idToken, r.data.refreshToken, r.data.localId, r.data.expiresIn) : null;
    }
    keep(idToken, refresh, uid, seconds) {
      Object.assign(this.me, { refresh, uid });
      this.save();
      this.until = Date.now() + (Number(seconds) - 300) * 1000;
      return (this.idToken = idToken);
    }

    url(path, token) {
      return this.config.url.replace(/\/$/, '') + '/' + path.split('/').map(encodeURIComponent).join('/') + '.json?auth=' + token;
    }
    /** status 0: no connection; 401: the rules said no. */
    async send(method, path, value) {
      const token = await this.token();
      if (!token) return { status: 0, data: null, ok: false, refused: this.refused };
      const r = await http(method, this.url(path, token), value === undefined ? undefined : JSON.stringify(value));
      // A dead stream may take a minute to notice; the first answer after a failure renews them all.
      if (r.status === 0) this.lost = true;
      else if (this.lost) { this.lost = false; this.reopen(); }
      return r;
    }
    get(path) { return this.send('GET', path); }
    put(path, value) { return this.send('PUT', path, value); }
    patch(value) { return this.send('PATCH', '', value); }

    /** Keeps calling back with the whole value at path: f(value, state), state = 'on' | 'off' | 'denied'. */
    watch(path, f) {
      const w = { path, f, value: null, id: 0, timer: 0, wait: 1000, closed: false };
      this.watches.add(w);
      this.open(w);
      return () => {
        w.closed = true;
        clearTimeout(w.timer);
        this.shut(w);
        this.watches.delete(w);
      };
    }
    shut(w) {
      if (!w.id) return;
      delete streams[w.id];
      root.Phone.unlisten(w.id);
      w.id = 0;
    }
    async open(w) {
      const token = await this.token();
      if (w.closed || w.id) return;
      if (!token) { w.f(w.value, 'off'); return this.again(w); }
      const id = (w.id = ++next);
      streams[id] = (event, text) => {
        if (event === 'put' || event === 'patch') {
          const { path, data } = JSON.parse(text);
          w.value = merge(w.value, path.split('/').filter(Boolean), data, event === 'patch');
          w.wait = 1000;
          w.f(w.value, 'on');
        } else if (event === 'end' || event === 'cancel' || event === 'auth_revoked') {
          this.shut(w);
          if (event === 'auth_revoked') this.until = 0;
          const denied = event === 'cancel' || text === '401' || text === '403';
          if (denied) { w.value = null; w.wait = 15000; }
          w.f(w.value, denied ? 'denied' : 'off');
          if (!w.closed) this.again(w);
        }
      };
      root.Phone.listen(id, this.url(w.path, token));
    }
    again(w) {
      clearTimeout(w.timer);
      w.timer = setTimeout(() => this.open(w), w.wait);
      w.wait = Math.min(15000, w.wait * 2);
    }
    /** Back on screen: the app closed every stream when the game was left. */
    reopen() {
      for (const w of this.watches) { clearTimeout(w.timer); this.shut(w); w.wait = 1000; this.open(w); }
    }
    pause() { for (const w of this.watches) { clearTimeout(w.timer); this.shut(w); } }
  };

  function merge(value, path, data, patch) {
    if (path.length) {
      const o = value && typeof value === 'object' ? { ...value } : {};
      const v = merge(o[path[0]], path.slice(1), data, patch);
      if (v == null) delete o[path[0]]; else o[path[0]] = v;
      return Object.keys(o).length ? o : null;
    }
    if (!patch) return data;
    return Object.entries(data).reduce((o, [k, v]) => merge(o, k.split('/'), v, false), value);
  }
})(globalThis);
