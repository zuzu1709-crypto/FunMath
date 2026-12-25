// Packs web/ into one signed update file. The format is described in Updates.java.
// Usage: UPDATE_KEY="<private key, PEM>" node tools/bundle.js <output file> [web folder]
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const SHELL = 1; // oldest app that can run this game; raise together with Updates.SHELL when web/ needs it

const [out, web = path.join(__dirname, '../web')] = process.argv.slice(2);
const key = process.env.UPDATE_KEY;
if (!out || !key) { console.error('Needs an output file and UPDATE_KEY'); process.exit(1); }
const version = Number(fs.readFileSync(path.join(web, 'version.txt'), 'utf8'));
if (!Number.isInteger(version) || version < 1) throw new Error('web/version.txt must hold a whole number');

const files = fs.readdirSync(web, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => path.relative(web, path.join(f.parentPath, f.name)).split(path.sep).join('/')).sort();
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const parts = [i32(version), i32(SHELL), u16(files.length)];
for (const name of files) {
  if (!/^[a-z0-9]+(\/[a-z0-9]+)*\.[a-z0-9]+$/.test(name)) throw new Error('The app would refuse this file name: ' + name);
  const data = fs.readFileSync(path.join(web, name));
  parts.push(u16(name.length), Buffer.from(name), i32(data.length), data);
}
const body = Buffer.concat(parts);
const sig = crypto.sign('sha256', body, key);
fs.writeFileSync(out, Buffer.concat([u16(sig.length), sig, body]));
console.log(`version ${version}: ${files.length} files, ${body.length} bytes`);
