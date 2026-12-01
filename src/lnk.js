'use strict';
// Windows shortcuts (.lnk files): what they open.
//
// When a Windows app installs, it puts shortcuts in the Start menu and on the
// desktop. tinted reads them to find the apps an installer added, and the
// program behind each one (for its icon). The format is Microsoft's "Shell Link"
// (MS-SHLLINK); only the parts needed here are read.

const fs = require('fs');

const F = { IDLIST: 0x1, LINKINFO: 0x2, NAME: 0x4, RELPATH: 0x8, WORKDIR: 0x10, ARGS: 0x20, ICON: 0x40, UNICODE: 0x80 };

function cstr(buf, p, wide) {
  if (p < 0 || p >= buf.length) return '';
  if (wide) { let e = p; while (e + 1 < buf.length && buf.readUInt16LE(e)) e += 2; return buf.toString('utf16le', p, e); }
  let e = p; while (e < buf.length && buf[e]) e++;
  return buf.toString('latin1', p, e);
}

/** { target, args, workdir, icon, iconIndex, name } from a .lnk file's bytes (null if it isn't one). */
function parse(buf) {
  if (!buf || buf.length < 0x4c || buf.readUInt32LE(0) !== 0x4c) return null;
  const flags = buf.readUInt32LE(0x14);
  const out = { target: '', args: '', workdir: '', icon: '', iconIndex: buf.readInt32LE(0x38), name: '', relpath: '' };
  let p = 0x4c;
  if (flags & F.IDLIST) p += 2 + buf.readUInt16LE(p);
  if (flags & F.LINKINFO) {
    if (p + 28 > buf.length) return out;
    const size = buf.readUInt32LE(p), hsize = buf.readUInt32LE(p + 4), lflags = buf.readUInt32LE(p + 8);
    if (lflags & 1) {
      const local = buf.readUInt32LE(p + 16), suffix = buf.readUInt32LE(p + 24);
      let base = cstr(buf, p + local, false), rest = cstr(buf, p + suffix, false);
      if (hsize >= 0x24) {
        const wl = buf.readUInt32LE(p + 28), ws = buf.readUInt32LE(p + 32);
        if (wl) base = cstr(buf, p + wl, true);
        if (ws) rest = cstr(buf, p + ws, true);
      }
      out.target = rest ? base.replace(/\\?$/, '\\') + rest : base;
    }
    p += size;
  }
  const wide = !!(flags & F.UNICODE);
  const str = () => {
    if (p + 2 > buf.length) return '';
    const n = buf.readUInt16LE(p);
    const bytes = wide ? n * 2 : n;
    const s = wide ? buf.toString('utf16le', p + 2, p + 2 + bytes) : buf.toString('latin1', p + 2, p + 2 + bytes);
    p += 2 + bytes;
    return s;
  };
  if (flags & F.NAME) out.name = str();
  if (flags & F.RELPATH) out.relpath = str();
  if (flags & F.WORKDIR) out.workdir = str();
  if (flags & F.ARGS) out.args = str();
  if (flags & F.ICON) out.icon = str();
  return out;
}

function read(file) {
  try { return parse(fs.readFileSync(file)); } catch { return null; }
}

/** Make a small .lnk (for the tests: the same layout Wine writes). */
function make({ target, args = '', workdir = '', icon = '' }) {
  const ansi = Buffer.from(target + '\0', 'latin1');
  const info = Buffer.alloc(28);
  const volume = Buffer.alloc(17); volume.writeUInt32LE(17, 0); volume.writeUInt32LE(3, 4); volume.writeUInt32LE(0x10, 12);
  info.writeUInt32LE(28 + volume.length + ansi.length + 1, 0); // size
  info.writeUInt32LE(28, 4); // header size
  info.writeUInt32LE(1, 8); // VolumeIDAndLocalBasePath
  info.writeUInt32LE(28, 12); // volume id
  info.writeUInt32LE(28 + volume.length, 16); // local base path
  info.writeUInt32LE(0, 20);
  info.writeUInt32LE(28 + volume.length + ansi.length, 24); // common path suffix: empty
  const linkinfo = Buffer.concat([info, volume, ansi, Buffer.from([0])]);
  let flags = F.LINKINFO | F.UNICODE;
  const strs = [];
  const add = (flag, s) => { if (!s) return; flags |= flag; const b = Buffer.alloc(2); b.writeUInt16LE(s.length); strs.push(b, Buffer.from(s, 'utf16le')); };
  add(F.WORKDIR, workdir); add(F.ARGS, args); add(F.ICON, icon);
  const head = Buffer.alloc(0x4c);
  head.writeUInt32LE(0x4c, 0);
  Buffer.from('0114020000000000c000000000000046', 'hex').copy(head, 4);
  head.writeUInt32LE(flags, 0x14);
  return Buffer.concat([head, linkinfo, ...strs]);
}

module.exports = { parse, read, make };
