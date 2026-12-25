# המשחק של סבא

תשבץ חשבון לאנדרואיד: בלי פרסומות, בלי אינטרנט, עם מספרים וכפתורים גדולים.

- `web/` – the whole game: plain HTML, CSS and JavaScript, no dependencies. Open `web/index.html` to play.
- `android/` – a small app that shows `web/`. It has no internet permission.
- Difficulty is tuned in one table: `GM.LEVELS` in `web/js/generator.js`.

## Tests

    node --test tests/core.test.js
    node tests/browser.js            # needs Playwright

## Build

Needs the Android SDK (platform 35) and JDK 17+. Raise `versionCode` for every update and
always sign with the same key, or the phone will refuse the update.

    cd android && gradle assembleRelease -Pkeystore=/path/saba.jks -PkeystorePassword=...
