#!/bin/sh
# Tests the updater on a computer, with files made by the real tools/bundle.js and throwaway keys.
set -e
cd "$(dirname "$0")/.."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
for k in ours other; do openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$T/$k.pem" 2>/dev/null; done
openssl pkey -in "$T/ours.pem" -pubout -outform DER -out "$T/ours.pub"
for v in 12 13 14; do
  cp -r web "$T/web$v"; echo $v > "$T/web$v/version.txt"
  UPDATE_KEY=$(cat "$T/ours.pem") node tools/bundle.js "$T/$v.bundle" "$T/web$v" > /dev/null
done
UPDATE_KEY=$(cat "$T/other.pem") node tools/bundle.js "$T/forged.bundle" "$T/web14" > /dev/null
javac -d "$T/classes" android/app/src/main/java/app/saba/crossmath/Updates.java tests/UpdatesTest.java
java -cp "$T/classes" app.saba.crossmath.UpdatesTest "$T"
