// Publishes a built, signed app: copies it to release/saba.apk and describes it in release/app.txt.
// Usage: node tools/app.js <apk>
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const apk = fs.readFileSync(process.argv[2]);
if (apk.includes('private.json')) throw new Error('This is the private install file. Build without -Pprivate to publish.');
const code = /versionCode (\d+)/.exec(fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8'))[1];
const sum = crypto.createHash('sha256').update(apk).digest('hex');
fs.writeFileSync(path.join(root, 'release/saba.apk'), apk);
fs.writeFileSync(path.join(root, 'release/app.txt'), `${code} ${sum}\n`);
console.log(`app ${code}: ${apk.length} bytes`);
