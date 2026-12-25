/* Short tones made in code, and vibration. */
(function (root) {
  'use strict';
  const GM = (root.GM = root.GM || {});
  let ctx = null;
  const TONES = { // [frequency, start, length]
    tap: [[520, 0, 0.06]],
    remove: [[330, 0, 0.08]],
    right: [[660, 0, 0.09], [880, 0.09, 0.14]],
    wrong: [[220, 0, 0.16]],
    win: [[523, 0, 0.15], [659, 0.15, 0.15], [784, 0.3, 0.15], [1047, 0.45, 0.4]],
  };
  const BUZZ = { tap: 15, remove: 15, right: 30, wrong: 90, win: 250 };

  GM.feedback = function (kind, settings) {
    if (settings.vibrate) {
      if (root.Phone) root.Phone.vibrate(BUZZ[kind]);
      else if (navigator.vibrate) navigator.vibrate(BUZZ[kind]);
    }
    if (!settings.sound) return;
    try {
      ctx = ctx || new AudioContext();
      if (ctx.state === 'suspended') ctx.resume();
      for (const [f, at, len] of TONES[kind]) {
        const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
        o.type = 'triangle';
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.25, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        o.connect(g).connect(ctx.destination);
        o.start(t);
        o.stop(t + len + 0.02);
      }
    } catch (e) { /* no sound on this device */ }
  };
})(globalThis);
