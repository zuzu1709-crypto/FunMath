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
head -c 40000 /dev/urandom > "$T/5.apk"
echo "5 $(sha256sum "$T/5.apk" | cut -d' ' -f1)" > "$T/app.txt"
# the published app and its description belong together
if [ -f release/app.txt ]; then
  [ "$(cut -d' ' -f2 release/app.txt)" = "$(sha256sum release/saba.apk | cut -d' ' -f1)" ] || { echo "Run: node tools/app.js <apk>"; exit 1; }
fi
javac -d "$T/classes" android/app/src/main/java/app/saba/crossmath/Updates.java android/app/src/main/java/app/saba/crossmath/AppUpdate.java tests/UpdatesTest.java
java -cp "$T/classes" app.saba.crossmath.UpdatesTest "$T"
