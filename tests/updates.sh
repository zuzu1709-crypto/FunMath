#!/bin/sh
# Tests the updater on a computer, with files made by the real tools/bundle.js.
set -e
cd "$(dirname "$0")/.."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
for v in 12 13 14; do
  cp -r web "$T/web$v"; echo $v > "$T/web$v/version.txt"
  node tools/bundle.js "$T/$v.bundle" "$T/web$v" > /dev/null
done
# what the phones will download must be what is in web/
node tools/bundle.js "$T/now.bundle" > /dev/null
cmp "$T/now.bundle" release/game.bundle || { echo "Run: node tools/bundle.js"; exit 1; }
javac -d "$T/classes" android/app/src/main/java/app/saba/crossmath/Updates.java tests/UpdatesTest.java
java -cp "$T/classes" app.saba.crossmath.UpdatesTest "$T"
