'use strict';
// Things for the tests: small Windows programs (with an icon and a name inside them),
// pictures, and a pretend Wine that does just enough (makes bottles, "installs" an
// app, writes down what it was asked to run). Nothing here runs Windows code.

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const pad4 = (b) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b);

/** A small PNG of one colour (r, g, b, a). */
function png(size = 32, [r, g, b, a] = [79, 195, 180, 255]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 4).fill(Buffer.from([r, g, b, a]))]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** An old-style icon picture (a BMP without its file header), 16×16, 32-bit. */
function bmpIcon(size = 16) {
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0); head.writeInt32LE(size, 4); head.writeInt32LE(size * 2, 8);
  head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4).fill(Buffer.from([0x9c, 0x7f, 0xee, 0xff]));
  const mask = Buffer.alloc(size * 4);
  return Buffer.concat([head, pixels, mask]);
}

/** One block of a version table (VS_VERSIONINFO and what's inside it). */
function vblock(key, { type = 1, value = Buffer.alloc(0), valueLen = 0 } = {}, kids = []) {
  let b = pad4(Buffer.concat([Buffer.alloc(6), Buffer.from(key + '\0', 'utf16le')]));
  b = Buffer.concat([b, value]);
  if (kids.length) b = Buffer.concat([pad4(b), ...kids.map(pad4)]);
  b.writeUInt16LE(b.length, 0); b.writeUInt16LE(valueLen, 2); b.writeUInt16LE(type, 4);
  return b;
}
function versionInfo(strings) {
  const fixed = Buffer.alloc(52); fixed.writeUInt32LE(0xfeef04bd, 0); fixed.writeUInt32LE(0x10000, 4);
  const kids = Object.entries(strings).map(([k, v]) => vblock(k, { value: Buffer.from(v + '\0', 'utf16le'), valueLen: v.length + 1 }));
  return vblock('VS_VERSION_INFO', { type: 0, value: fixed, valueLen: 52 }, [vblock('StringFileInfo', {}, [vblock('040904B0', {}, kids)])]);
}

/** A resource section: [{ type, id, data }] → bytes, for a section loaded at `rva`. */
function rsrc(items, rva) {
  const types = [...new Set(items.map((i) => i.type))].sort((a, b) => a - b);
  let off = 16 + 8 * types.length;
  const typeAt = new Map();
  for (const t of types) { typeAt.set(t, off); off += 16 + 8 * items.filter((i) => i.type === t).length; }
  const langAt = items.map(() => { const o = off; off += 16 + 8; return o; });
  const entryAt = items.map(() => { const o = off; off += 16; return o; });
  const dataAt = items.map((i) => { off = (off + 3) & ~3; const o = off; off += i.data.length; return o; });
  const buf = Buffer.alloc((off + 3) & ~3);
  const dir = (at, n) => { buf.writeUInt16LE(n, at + 14); };
  dir(0, types.length);
  types.forEach((t, ti) => {
    buf.writeUInt32LE(t, 16 + ti * 8); buf.writeUInt32LE((typeAt.get(t) | 0x80000000) >>> 0, 16 + ti * 8 + 4);
    const mine = items.map((it, k) => [it, k]).filter(([it]) => it.type === t);
    dir(typeAt.get(t), mine.length);
    mine.forEach(([it, k], j) => {
      const e = typeAt.get(t) + 16 + j * 8;
      buf.writeUInt32LE(it.id, e); buf.writeUInt32LE((langAt[k] | 0x80000000) >>> 0, e + 4);
      dir(langAt[k], 1);
      buf.writeUInt32LE(1033, langAt[k] + 16); buf.writeUInt32LE(entryAt[k], langAt[k] + 20);
      buf.writeUInt32LE(rva + dataAt[k], entryAt[k]); buf.writeUInt32LE(it.data.length, entryAt[k] + 4);
      it.data.copy(buf, dataAt[k]);
    });
  });
  return buf;
}

/**
 * A small Windows program: just the headers and a resource section (nothing to run).
 *   picture: PNG or BMP icon data; strings: what it says about itself; tail: bytes added on the end
 */
function exe({ picture = png(), strings = {}, bits = 32, tail = null } = {}) {
  const RVA = 0x1000, RAW = 0x200;
  const items = [];
  if (picture) {
    const w = picture.readUInt32BE(0) === 0x89504e47 ? picture.readUInt32BE(16) : picture.readInt32LE(4);
    const grp = Buffer.alloc(6 + 14);
    grp.writeUInt16LE(1, 2); grp.writeUInt16LE(1, 4);
    grp[6] = w >= 256 ? 0 : w; grp[7] = w >= 256 ? 0 : w; grp.writeUInt16LE(1, 10); grp.writeUInt16LE(32, 12);
    grp.writeUInt32LE(picture.length, 14); grp.writeUInt16LE(1, 18);
    items.push({ type: 3, id: 1, data: picture }, { type: 14, id: 1, data: grp });
  }
  if (Object.keys(strings).length) items.push({ type: 16, id: 1, data: versionInfo(strings) });
  const sec = rsrc(items, RVA);
  const optSize = bits === 64 ? 240 : 224;
  const head = Buffer.alloc(RAW);
  head.writeUInt16LE(0x5a4d, 0); head.writeUInt32LE(0x40, 0x3c);
  head.writeUInt32LE(0x4550, 0x40);
  head.writeUInt16LE(bits === 64 ? 0x8664 : 0x14c, 0x44); head.writeUInt16LE(1, 0x46); head.writeUInt16LE(optSize, 0x54); head.writeUInt16LE(0x0102, 0x56);
  const opt = 0x58;
  head.writeUInt16LE(bits === 64 ? 0x20b : 0x10b, opt);
  const dirs = bits === 64 ? opt + 112 : opt + 96;
  head.writeUInt32LE(16, bits === 64 ? opt + 108 : opt + 92);
  head.writeUInt32LE(RVA, dirs + 16); head.writeUInt32LE(sec.length, dirs + 20);
  const s = opt + optSize;
  Buffer.from('.rsrc\0\0\0').copy(head, s);
  head.writeUInt32LE(sec.length, s + 8); head.writeUInt32LE(RVA, s + 12); head.writeUInt32LE(sec.length, s + 16); head.writeUInt32LE(RAW, s + 20);
  return Buffer.concat([head, sec, tail || Buffer.alloc(0)]);
}

/** A pretend Wine in a folder of its own: { dir, wine, server }. */
function fakeWine(root) {
  const bin = path.join(root, 'fakewine', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const wine = path.join(bin, 'wine');
  fs.writeFileSync(wine, `#!/usr/bin/env node
'use strict';
const fs = require('fs'), path = require('path');
const F = require(${JSON.stringify(__filename)});
const args = process.argv.slice(2);
const pre = process.env.WINEPREFIX || '';
const unix = (w) => w.replace(/^Z:/i, '').replace(/\\\\/g, '/');
if (pre) fs.appendFileSync(path.join(pre, 'fake-wine.log'), JSON.stringify(args) + '\\n');
if (args[0] === '--version') { console.log('wine-10.0'); process.exit(0); }
const c = path.join(pre, 'drive_c');
if (args[0] === 'wineboot') {
  for (const d of ['windows/system32', 'users/me/AppData/Roaming/Microsoft/Windows/Start Menu/Programs', 'users/me/Desktop', 'Program Files', 'ProgramData/Microsoft/Windows/Start Menu/Programs']) fs.mkdirSync(path.join(c, d), { recursive: true });
  fs.mkdirSync(path.join(pre, 'dosdevices'), { recursive: true });
  try { fs.symlinkSync('../drive_c', path.join(pre, 'dosdevices', 'c:')); fs.symlinkSync('/', path.join(pre, 'dosdevices', 'z:')); } catch {}
  fs.writeFileSync(path.join(pre, 'system.reg'), 'WINE REGISTRY Version 2\\n');
  process.exit(0);
}
if (args[0] === 'regedit') { fs.appendFileSync(path.join(pre, 'applied.reg'), fs.readFileSync(unix(args[2]), 'utf8')); process.exit(0); }
const target = args[0] === 'msiexec' ? args[2] : args[0];
if (/setup|install/i.test(path.basename(unix(String(target))))) {
  // "install" Pebble Notes: a program, a Start-menu shortcut, and an uninstaller's
  const dir = path.join(c, 'Program Files', 'Pebble');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'pebble.exe'), F.exe({ picture: F.png(48, [238, 127, 156, 255]), strings: { ProductName: 'Pebble Notes', CompanyName: 'Pebble Co', ProductVersion: '2.1' } }));
  fs.writeFileSync(path.join(dir, 'unins000.exe'), F.exe({ strings: { FileDescription: 'Setup/Uninstall' } }));
  const menu = path.join(c, 'users/me/AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Pebble');
  fs.mkdirSync(menu, { recursive: true });
  fs.writeFileSync(path.join(menu, 'Pebble Notes.lnk'), require(${JSON.stringify(path.join(__dirname, '..', 'src', 'lnk.js'))}).make({ target: 'C:\\\\Program Files\\\\Pebble\\\\pebble.exe' }));
  fs.writeFileSync(path.join(menu, 'Uninstall Pebble.lnk'), require(${JSON.stringify(path.join(__dirname, '..', 'src', 'lnk.js'))}).make({ target: 'C:\\\\Program Files\\\\Pebble\\\\unins000.exe' }));
  fs.writeFileSync(path.join(c, 'users/me/Desktop/Pebble Notes.lnk'), require(${JSON.stringify(path.join(__dirname, '..', 'src', 'lnk.js'))}).make({ target: 'C:\\\\Program Files\\\\Pebble\\\\pebble.exe' }));
}
process.exit(0);
`, { mode: 0o755 });
  const server = path.join(bin, 'wineserver');
  fs.writeFileSync(server, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  return { dir: path.dirname(bin), wine, server };
}

/** A fresh, empty home for tinted (TINTED_HOME), and a pretend Wine to go with it. */
function sandbox(name = 'tinted-test') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
  const home = path.join(root, 'home');
  fs.mkdirSync(home);
  return { root, home, ...fakeWine(root) };
}

module.exports = { png, bmpIcon, exe, versionInfo, rsrc, fakeWine, sandbox };
