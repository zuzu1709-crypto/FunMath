# המשחק של סבא

תשבץ חשבון לאנדרואיד: בלי פרסומות, עובד גם בלי אינטרנט, עם מספרים וכפתורים גדולים.

- `web/` – the whole game: plain HTML, CSS and JavaScript, no dependencies. Open `web/index.html` to play.
- `android/` – a small app that shows `web/`. The page is cut off from the internet; only the updater (to this repository) and duels (to Firebase) go online.
- iPhone: the same `web/` as a page on GitHub Pages (main, root folder), added to the home screen. `web/js/browser.js` does
  what the Android app does there, `web/sw.js` keeps it working without internet and updates it. Duels open only through the
  private link: the page's address + `#d=` + base64url of `private.json`. Never publish that link.
- Difficulty is tuned in one table: `GM.LEVELS` in `web/js/generator.js`.

## Tests

    node --test tests/core.test.js
    node tests/browser.js            # needs Playwright
    sh tests/updates.sh              # needs a JDK
    node tests/duel.js               # needs firebase-tools, see the top of the file

## Duels

Phones meet through a free Firebase project. Its address and key stay out of this public repository:
they are in `private.json` (`{"url": "https://...", "key": "..."}`), which the owner keeps, and reach a phone only
in the private install file, built with `-Pprivate=<its folder>`. The phone keeps them through later updates.
Without them there is no duel button. Never publish the private install file (`tools/app.js` refuses it).
Each phone gets its own anonymous identity and picks a name nobody else has. The first phone to join
is the manager, and any other phone stays outside until the manager approves it on the duel screen.
`firebase/rules.json` enforces this and is pasted in the Firebase console, under Realtime Database > Rules.

## Sending an update to the phones

The game looks for a new version whenever it comes on screen and changes over on the home screen, with a clear message.

1. Change `web/`, raise the number in `web/version.txt`, and run `node tools/bundle.js`.
2. Run the tests and merge to `main`. That is all: phones fetch `release/game.bundle` from `main`
   in the background and show it the next time the game is opened.

A version that fails to open is dropped by the phone, which goes back to the previous one.
Whoever can write to `main` can change the game, so keep the GitHub account protected.

## Build

Needs the Android SDK (platform 35) and JDK 17+. Only needed when `android/` changes. Raise `versionCode` each time and
always sign with the same key, or the phone will refuse the update.

    cd android && gradle assembleRelease -Pkeystore=/path/saba.jks -PkeystorePassword=...
    node tools/app.js android/app/build/outputs/apk/release/app-release.apk

After merging to `main`, phones with version 1.3 or later download `release/saba.apk` in the
background and offer it on the home screen, once a day until it is installed.
