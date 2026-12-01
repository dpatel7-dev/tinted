'use strict';
// Your Windows apps: adding them (running their installer in a bottle of their
// own, then finding what it installed), opening them, and their icons.

const fs = require('fs');
const path = require('path');
const Store = require('./store');
const Wine = require('./wine');
const PE = require('./pe');
const Lnk = require('./lnk');

// shortcuts that aren't apps: uninstallers, read-mes, web links, help
const NOT_APPS = /\b(uninstall|uninst|unins\d*|remove|readme|read me|license|licence|help|manual|documentation|website|web site|changelog|release notes|homepage|support|faq|what'?s new|update(r)?|repair)\b/i;

/** Every Start-menu and desktop shortcut in a bottle: [{ file, name, target }] */
function shortcuts(b) {
  const c = path.join(b.dir, 'drive_c');
  const roots = [path.join(c, 'ProgramData', 'Microsoft', 'Windows', 'Start Menu')];
  let users = [];
  try { users = fs.readdirSync(path.join(c, 'users')); } catch { /* new bottle */ }
  for (const u of users) {
    roots.push(path.join(c, 'users', u, 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu'));
    roots.push(path.join(c, 'users', u, 'Desktop'));
    roots.push(path.join(c, 'users', u, 'Start Menu'));
  }
  const out = [];
  const walk = (d, depth) => {
    if (depth > 5) return;
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f, depth + 1);
      else if (/\.lnk$/i.test(e.name)) {
        const l = Lnk.read(f);
        out.push({ file: f, name: e.name.replace(/\.lnk$/i, ''), target: l ? l.target : '', args: l ? l.args : '' });
      }
    }
  };
  roots.forEach((r) => walk(r, 0));
  // the same app from the Start menu and the desktop: once
  const seen = new Set();
  return out.filter((s) => { const k = (s.target || s.name).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** Programs (.exe) under Program Files, for installers that make no shortcuts. */
function programs(b) {
  const c = path.join(b.dir, 'drive_c');
  const out = [];
  for (const pf of ['Program Files', 'Program Files (x86)']) {
    let dirs = [];
    try { dirs = fs.readdirSync(path.join(c, pf), { withFileTypes: true }).filter((d) => d.isDirectory() && !/^(Common Files|Internet Explorer|Windows (Media Player|NT)|WindowsPowerShell)$/i.test(d.name)); } catch { continue; }
    for (const d of dirs) {
      const walk = (dir, depth) => {
        if (depth > 2) return;
        let list = [];
        try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const e of list) {
          const f = path.join(dir, e.name);
          if (e.isDirectory()) walk(f, depth + 1);
          else if (/\.exe$/i.test(e.name) && !NOT_APPS.test(e.name.replace(/[_-]/g, ' ')) && !/^(crash|setup|install|vc_?redist|dxsetup|dotnet)/i.test(e.name)) out.push(f);
        }
      };
      walk(path.join(c, pf, d.name), 0);
    }
  }
  return out;
}

/** Save an app's icon (from its .exe): returns the file name in ~/.tinted/icons, or ''. */
function saveIcon(id, exe) {
  if (!exe) return '';
  const info = PE.inspect(exe);
  if (!info || !info.icon) return '';
  const name = `${id}.${info.icon.type}`;
  for (const old of ['png', 'ico']) fs.rmSync(path.join(Store.iconsDir(), `${id}.${old}`), { force: true });
  fs.writeFileSync(path.join(Store.iconsDir(), name), info.icon.data);
  return name;
}

/** The program behind an app (an .exe), for its icon and name. */
function programOf(b, app) {
  if (/\.exe$/i.test(app.target)) return app.target;
  if (/\.lnk$/i.test(app.target)) {
    const l = Lnk.read(app.target);
    if (l && l.target) return Wine.fromWindows(b, l.target);
  }
  return null;
}

/** Add one app that lives in a bottle (a shortcut or a program). */
function register(b, target, { name, about = {} } = {}) {
  const taken = Store.apps.list();
  const dup = taken.find((a) => a.bottle === b.id && a.target === target);
  if (dup) return dup;
  let exe = /\.exe$/i.test(target) ? target : null;
  if (!exe && /\.lnk$/i.test(target)) { const l = Lnk.read(target); if (l && l.target) exe = Wine.fromWindows(b, l.target); }
  const info = exe ? PE.inspect(exe) : null;
  const nice = name || (info ? info.name : path.basename(target).replace(/\.(lnk|exe)$/i, ''));
  const app = Store.apps.add({ name: nice, bottle: b.id, target, kind: path.extname(target).slice(1).toLowerCase(), about: info ? info.about : about });
  const icon = saveIcon(app.id, exe);
  return icon ? Store.apps.update(app.id, { icon }) : app;
}

/** Is this file an installer (rather than the app itself)? A good guess, from its name and what it says. */
function looksLikeInstaller(file, info = PE.inspect(file)) {
  if (/\.msi$/i.test(file)) return true;
  const text = `${path.basename(file)} ${info && info.about ? `${info.about.FileDescription || ''} ${info.about.ProductName || ''} ${info.about.OriginalFilename || ''}` : ''}`;
  return /\b(setup|install|installer|installation|wizard)\b/i.test(text.replace(/[._-]+/g, ' ')) || /(setup|install)/i.test(path.basename(file));
}

/**
 * Add a Windows app from a file you have (an installer, an .msi, or the app's own .exe).
 *   how: 'install' (run it, then keep what it installed) or 'open' (it's the app itself)
 * step({ step }) hears how it's going. Returns { bottle, added: [apps] }.
 */
async function add(file, { how, name, bottle: into } = {}, step = () => {}) {
  file = path.resolve(String(file || '').replace(/^~(?=\/)/, require('os').homedir()));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`There's no file at ${file}`);
  if (!/\.(exe|msi|bat|cmd|lnk)$/i.test(file)) throw new Error('That isn\'t a Windows program. tinted opens .exe and .msi files.');
  const info = /\.exe$/i.test(file) ? PE.inspect(file) : null;
  if (/\.exe$/i.test(file) && !info) throw new Error('That .exe doesn\'t look like a Windows program (it may be damaged).');
  how = how || (looksLikeInstaller(file, info) ? 'install' : 'open');
  const label = name || (info ? info.name : path.basename(file).replace(/\.\w+$/, ''));

  let b = into ? Wine.bottle(into) : null;
  if (into && !b) throw new Error(`There's no bottle called "${into}".`);
  if (!b) b = await Wine.create(label, {}, step);

  if (how === 'open') {
    // the app itself: it goes inside the bottle, so it stays put if the original is moved or deleted.
    // An app in a folder of its own usually needs the rest of that folder too (its .dll files and
    // data), so the whole folder comes along; one sitting in Downloads or on the Desktop comes alone.
    const dir = path.join(b.dir, 'drive_c', 'Program Files', label.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'App');
    fs.mkdirSync(dir, { recursive: true });
    const from = path.dirname(file);
    const home = require('os').homedir();
    const shared = from === home || /^(Downloads|Desktop|Documents|tmp|Applications)$/i.test(path.basename(from)) || from === path.dirname(from);
    step({ step: `Putting ${label} in its bottle…` });
    if (!shared && folderSize(from, 4 * 1024 * 1024 * 1024) !== null) fs.cpSync(from, dir, { recursive: true });
    else fs.copyFileSync(file, path.join(dir, path.basename(file)));
    return { bottle: b, added: [register(b, path.join(dir, path.basename(file)), { name })] };
  }

  const before = new Set(shortcuts(b).map((s) => s.file));
  const exesBefore = new Set(programs(b));
  step({ step: `Installing ${label}: finish its steps in the window that opens`, waiting: true });
  const r = await Wine.run(b, file, { wait: true });
  step({ step: 'Waiting for the installer to finish…', waiting: true });
  await Wine.waitIdle(b);
  if (r.code !== 0 && r.code !== null && r.code !== 1641 && r.code !== 3010) {
    // still look: some installers say no at the very end after installing everything
    step({ step: `The installer ended with code ${r.code}. Looking for what it installed…` });
  }
  step({ step: 'Finding what it installed…' });
  const fresh = shortcuts(b).filter((s) => !before.has(s.file) && !NOT_APPS.test(s.name));
  let added = fresh.map((s) => register(b, s.file, { name: s.name }));
  if (!added.length) {
    const exes = programs(b).filter((f) => !exesBefore.has(f));
    // the program named most like the installer, else the biggest one
    const words = label.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const score = (f) => words.filter((w) => path.basename(f).toLowerCase().includes(w)).length * 1e12 + fs.statSync(f).size;
    exes.sort((x, y) => score(y) - score(x));
    if (exes[0]) added = [register(b, exes[0], { name: label })];
  }
  if (!added.length) {
    const why = r.code ? ` It ended with code ${r.code}; what Wine said is in ${r.log}` : '';
    throw Object.assign(new Error(`The installer finished, but tinted couldn't find an app it installed.${why} You can still look in its C: drive, or add the program itself with: tinted add <the .exe> --bottle ${b.id}`), { bottle: b });
  }
  return { bottle: b, added };
}

/** A folder's size in bytes, or null when it's bigger than `max` (so it isn't copied by surprise). */
function folderSize(dir, max) {
  let total = 0;
  const walk = (d, depth) => {
    if (depth > 8) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f, depth + 1);
      else if (e.isFile()) { total += fs.statSync(f).size; if (total > max) throw new Error('big'); }
    }
  };
  try { walk(dir, 0); return total; } catch { return null; }
}

/** Look again for apps in a bottle (after installing something more inside it). */
function rescan(b) {
  const have = new Set(Store.apps.list().filter((a) => a.bottle === b.id).map((a) => a.target));
  return shortcuts(b).filter((s) => !have.has(s.file) && !NOT_APPS.test(s.name)).map((s) => register(b, s.file, { name: s.name }));
}

/** Open an app. */
async function open(app) {
  const b = Wine.bottle(app.bottle);
  if (!b) throw new Error(`${app.name}'s bottle is gone. Remove it from tinted and add it again.`);
  if (!fs.existsSync(app.target)) throw new Error(`${app.name} isn't in its bottle any more (it may have been uninstalled).`);
  const r = await Wine.run(b, app.target, { args: app.args || [] });
  Store.apps.update(app.id, { used: Date.now() });
  return { pid: r.child.pid, log: r.log };
}

/** Take an app off the list (its bottle goes too when nothing else uses it). */
function forget(app, { keepBottle = false } = {}) {
  Store.apps.remove(app.id);
  for (const ext of ['png', 'ico']) fs.rmSync(path.join(Store.iconsDir(), `${app.id}.${ext}`), { force: true });
  const others = Store.apps.list().filter((a) => a.bottle === app.bottle);
  if (!keepBottle && !others.length) Wine.remove(app.bottle);
  return { bottleGone: !keepBottle && !others.length };
}

module.exports = { shortcuts, programs, register, add, open, forget, rescan, saveIcon, programOf, looksLikeInstaller, NOT_APPS };
