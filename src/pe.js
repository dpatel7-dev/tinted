'use strict';
// Reading a Windows program (.exe or .dll) without running it: its icon, and its
// real name ("Notepad++" rather than "npp.8.6.Installer.x64.exe").
//
// Windows programs keep both in their "resources", a small table of contents
// inside the file. Only that part is read, and nothing in it is ever run.

const fs = require('fs');

const RT_ICON = 3, RT_GROUP_ICON = 14, RT_VERSION = 16;

/** The parts of a .exe that matter here: its sections, and where its resources are. */
function parse(buf) {
  if (buf.length < 64 || buf.readUInt16LE(0) !== 0x5a4d) return null; // "MZ"
  const pe = buf.readUInt32LE(0x3c);
  if (pe + 24 > buf.length || buf.readUInt32LE(pe) !== 0x4550) return null; // "PE\0\0"
  const sections = buf.readUInt16LE(pe + 6);
  const optSize = buf.readUInt16LE(pe + 20);
  const opt = pe + 24;
  const magic = buf.readUInt16LE(opt);
  const dirs = magic === 0x20b ? opt + 112 : opt + 96; // PE32+ (64-bit) or PE32
  const count = buf.readUInt32LE(magic === 0x20b ? opt + 108 : opt + 92);
  if (count < 3 || dirs + 24 > buf.length) return { sections: [], res: null, bits: magic === 0x20b ? 64 : 32 };
  const resRva = buf.readUInt32LE(dirs + 16);
  const table = [];
  let s = opt + optSize;
  for (let i = 0; i < sections && s + 40 <= buf.length; i++, s += 40) {
    table.push({ va: buf.readUInt32LE(s + 12), vsize: buf.readUInt32LE(s + 8), raw: buf.readUInt32LE(s + 20), rsize: buf.readUInt32LE(s + 16) });
  }
  return { sections: table, resRva, bits: magic === 0x20b ? 64 : 32 };
}

function offsetOf(info, rva) {
  for (const s of info.sections) {
    if (rva >= s.va && rva < s.va + Math.max(s.vsize, s.rsize)) return rva - s.va + s.raw;
  }
  return -1;
}

/** Every resource: [{ type, id, lang, data }] (named ones get their name as id). */
function resources(buf) {
  const info = parse(buf);
  if (!info || !info.resRva) return [];
  const base = offsetOf(info, info.resRva);
  if (base < 0) return [];
  const out = [];
  const nameAt = (off) => { const p = base + off; const n = buf.readUInt16LE(p); return buf.toString('utf16le', p + 2, p + 2 + n * 2); };
  const entries = (off) => {
    const p = base + off;
    if (p + 16 > buf.length) return [];
    const n = buf.readUInt16LE(p + 12) + buf.readUInt16LE(p + 14);
    const list = [];
    for (let i = 0; i < n && i < 4096; i++) {
      const e = p + 16 + i * 8;
      if (e + 8 > buf.length) break;
      const name = buf.readUInt32LE(e), to = buf.readUInt32LE(e + 4);
      list.push({ id: name & 0x80000000 ? nameAt(name & 0x7fffffff) : name, dir: !!(to & 0x80000000), off: to & 0x7fffffff });
    }
    return list;
  };
  for (const t of entries(0)) {
    if (!t.dir) continue;
    for (const n of entries(t.off)) {
      if (!n.dir) continue;
      for (const l of entries(n.off)) {
        if (l.dir) continue;
        const d = base + l.off;
        if (d + 8 > buf.length) continue;
        const at = offsetOf(info, buf.readUInt32LE(d)), size = buf.readUInt32LE(d + 4);
        if (at < 0 || at + size > buf.length) continue;
        out.push({ type: t.id, id: n.id, lang: l.id, data: buf.subarray(at, at + size) });
      }
    }
  }
  return out;
}

/**
 * The program's icon, as the best single picture: { type: 'png'|'ico', data, size }.
 * (Big and full-colour wins. A .ico is made around the picture when it isn't a PNG.)
 */
function icon(buf) {
  const res = resources(buf);
  const groups = res.filter((r) => r.type === RT_GROUP_ICON);
  const icons = new Map(res.filter((r) => r.type === RT_ICON).map((r) => [r.id, r.data]));
  if (!groups.length || !icons.size) return null;
  const g = groups[0].data; // the first group is the program's own icon
  const n = g.length >= 6 ? g.readUInt16LE(4) : 0;
  let best = null;
  for (let i = 0; i < n; i++) {
    const e = 6 + i * 14;
    if (e + 14 > g.length) break;
    const w = g[e] || 256, h = g[e + 1] || 256, bits = g.readUInt16LE(e + 6), id = g.readUInt16LE(e + 12);
    const data = icons.get(id);
    if (!data) continue;
    const png = data.length > 8 && data.readUInt32BE(0) === 0x89504e47;
    const score = w * 1000 + (bits || 32) + (png ? 1 : 0);
    if (!best || score > best.score) best = { w, h, bits, data, png, score, colors: g[e + 2], planes: g.readUInt16LE(e + 4) };
  }
  if (!best) return null;
  if (best.png) return { type: 'png', data: Buffer.from(best.data), size: best.w };
  // a .ico with just this one picture in it
  const head = Buffer.alloc(22);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
  head[6] = best.w >= 256 ? 0 : best.w; head[7] = best.h >= 256 ? 0 : best.h; head[8] = best.colors; head[9] = 0;
  head.writeUInt16LE(best.planes || 1, 10); head.writeUInt16LE(best.bits || 32, 12);
  head.writeUInt32LE(best.data.length, 14); head.writeUInt32LE(22, 18);
  return { type: 'ico', data: Buffer.concat([head, best.data]), size: best.w };
}

/** The words a program says about itself: { FileDescription, ProductName, CompanyName, ProductVersion, … } */
function about(buf) {
  const v = resources(buf).find((r) => r.type === RT_VERSION);
  if (!v) return {};
  const d = v.data;
  const out = {};
  const align = (n) => (n + 3) & ~3;
  // a block: wLength, wValueLength, wType, key (UTF-16, ends with 0), value, children
  function block(p, end, depth, inStrings) {
    while (p + 6 <= end) {
      const len = d.readUInt16LE(p);
      if (len < 6) break;
      const stop = Math.min(p + len, end);
      const valueLen = d.readUInt16LE(p + 2), type = d.readUInt16LE(p + 4);
      let k = p + 6, key = '';
      while (k + 1 < stop) { const c = d.readUInt16LE(k); k += 2; if (!c) break; key += String.fromCharCode(c); }
      let val = align(k);
      if (inStrings && depth === 3) {
        const chars = type === 1 ? valueLen : valueLen / 2;
        let s = '';
        for (let i = 0; i < chars && val + i * 2 + 1 < stop; i++) { const c = d.readUInt16LE(val + i * 2); if (!c) break; s += String.fromCharCode(c); }
        if (key && s.trim()) out[key] = s.trim();
      } else {
        const valueBytes = type === 1 && depth > 0 ? valueLen * 2 : valueLen;
        const kids = align(val + valueBytes);
        block(kids, stop, depth + 1, inStrings || key === 'StringFileInfo');
      }
      p = align(p + len);
    }
  }
  try { block(0, d.length, 0, false); } catch { /* a damaged table: keep what was read */ }
  return out;
}

/** A good name for a program: its own description, else its file name made tidy. */
function niceName(file, info = {}) {
  const fromFile = String(file).split(/[\\/]/).pop().replace(/\.(exe|msi|lnk|bat)$/i, '');
  const bad = /^(setup|install|installer|launcher|app|program|application|unins\d*)$/i;
  let name = info.ProductName || info.FileDescription || '';
  if (!name || bad.test(name) || name.length > 48) name = info.FileDescription && !bad.test(info.FileDescription) && info.FileDescription.length <= 48 ? info.FileDescription : '';
  if (!name) {
    name = fromFile
      .replace(/[._-]+(x64|x86|win64|win32|amd64|arm64|64bit|32bit)\b.*/i, '')
      .replace(/[._ -]*(setup|install|installer|portable|full|offline)\b/gi, '')
      .replace(/[._ -]v?\d+(\.\d+)+.*$/i, '')
      .replace(/[._]+/g, ' ').trim();
  }
  // installers often say so in their name: "Example Setup", "Example Installer"
  name = name.replace(/\s+(setup|installer|install|installation)(\s+(program|wizard))?$/i, '').trim();
  return name || fromFile;
}

/**
 * The program part of a file, without what's added on the end. (Installers often carry
 * gigabytes after it: everything they install. Only the program part has the icon.)
 */
function readImage(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const head = Buffer.alloc(Math.min(size, 64 * 1024));
    fs.readSync(fd, head, 0, head.length, 0);
    const info = parse(head);
    if (!info) return null;
    const end = Math.min(size, Math.max(head.length, ...info.sections.map((s) => s.raw + s.rsize)));
    if (end > 400 * 1024 * 1024) return null;
    if (end <= head.length) return head.subarray(0, end);
    const buf = Buffer.alloc(end);
    head.copy(buf);
    fs.readSync(fd, buf, head.length, end - head.length, head.length);
    return buf;
  } finally { fs.closeSync(fd); }
}

/** Read just enough of a file: { icon, about, name, bits } (null if it isn't a Windows program). */
function inspect(file) {
  let buf;
  try {
    if (!fs.statSync(file).isFile()) return null;
    buf = readImage(file);
  } catch { return null; }
  if (!buf) return null;
  const info = parse(buf);
  if (!info) return null;
  const a = about(buf);
  return { icon: icon(buf), about: a, name: niceName(file, a), bits: info.bits };
}

module.exports = { parse, resources, icon, about, niceName, inspect, readImage, RT_ICON, RT_GROUP_ICON, RT_VERSION };
