/* The Firebase project used for duels. These two are not secrets: firebase/rules.json is what protects the data. */
(function (root) {
  'use strict';
  const GM = (root.GM = root.GM || {});
  // { url: 'https://….firebasedatabase.app', key: '…' }   While null, the game has no duel button.
  GM.FIREBASE = GM.FIREBASE || null;
})(globalThis);
