# המשחק של סבא

תשבץ חשבון לאנדרואיד: בלי פרסומות, עובד גם בלי אינטרנט, עם מספרים וכפתורים גדולים.

- `web/` – the whole game: plain HTML, CSS and JavaScript, no dependencies. Open `web/index.html` to play.
- `android/` – a small app that shows `web/`. The page is cut off from the internet; only the updater goes online, to this repository.
- Difficulty is tuned in one table: `GM.LEVELS` in `web/js/generator.js`.

## Tests

    node --test tests/core.test.js
    node tests/browser.js            # needs Playwright
    sh tests/updates.sh              # needs a JDK

## Sending an update to the phones

1. Change `web/` and raise the number in `web/version.txt`.
2. Merge to `main`. The workflow tests, signs and publishes it to the `updates` branch.
3. Phones fetch it in the background and show it the next time the game is opened.

The workflow needs one repository secret, `UPDATE_KEY`: the private key that matches
`UPDATE_KEY` in `MainActivity.java`. Without it nothing is published. A version that fails to open
is dropped by the phone, which goes back to the previous one.

## Build

Needs the Android SDK (platform 35) and JDK 17+. Only needed when `android/` changes. Raise `versionCode` each time and
always sign with the same key, or the phone will refuse the update.

    cd android && gradle assembleRelease -Pkeystore=/path/saba.jks -PkeystorePassword=...
