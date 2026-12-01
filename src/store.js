'use strict';
// Where tinted keeps things. All of it is in one folder in your home folder,
// so nothing needs an administrator password:
//
//   ~/.tinted/
//     wine/<version>/      Wine itself (tinted downloads it: `tinted setup`)
//     bottles/<id>/        one bottle per app: a pretend Windows computer (its C: drive is drive_c)
//     apps.json            your Windows apps: their names, bottles and what to open
//     icons/<id>.png|ico   each app's own icon, taken from its .exe
//     logs/<bottle>.log    what Wine said, for when something doesn't start
//     settings.json        which Wine to use, and the window's port
//
// TINTED_HOME moves the whole thing (the tests use it).

const fs = require('fs');
const os = require('os');
const path = require('path');

const home = () => process.env.TINTED_HOME || path.join(os.homedir(), '.tinted');
const dir = (...p) => { const d = path.join(home(), ...p); fs.mkdirSync(d, { recursive: true }); return d; };
const bottlesDir = () => dir('bottles');
const iconsDir = () => dir('icons');
const logsDir = () => dir('logs');
const wineDir = () => dir('wine');

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
/** Write a file whole, so it's never left half-written. */
function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

const DEFAULTS = { wine: '', port: 7843 };
const settings = {
  file: () => path.join(home(), 'settings.json'),
  load: () => ({ ...DEFAULTS, ...readJSON(settings.file(), {}) }),
  set(patch) { const next = { ...settings.load(), ...patch }; writeJSON(settings.file(), next); return next; },
};

/** A short id from a name: "Notepad++ 8.6" → "notepad-8-6" (made unique against `taken`). */
function slug(name, taken = []) {
  let base = String(name || 'app').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, ' ').trim().replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'app';
  let id = base, n = 2;
  while (taken.includes(id)) id = `${base}-${n++}`;
  return id;
}

/** Your Windows apps: [{ id, name, bottle, target, kind, icon, added, used, about }] */
const apps = {
  file: () => path.join(home(), 'apps.json'),
  list: () => readJSON(apps.file(), { apps: [] }).apps || [],
  save: (list) => writeJSON(apps.file(), { apps: list }),
  get: (id) => apps.list().find((a) => a.id === id) || null,
  /** By id, or a name you typed (any case, or the start of it). */
  find(q) {
    const list = apps.list();
    const s = String(q || '').trim().toLowerCase();
    if (!s) return null;
    return list.find((a) => a.id === s) || list.find((a) => a.name.toLowerCase() === s) || list.find((a) => a.name.toLowerCase().startsWith(s)) || list.find((a) => a.name.toLowerCase().includes(s)) || null;
  },
  add(app) {
    const list = apps.list();
    const a = { added: Date.now(), used: 0, ...app, id: app.id || slug(app.name, list.map((x) => x.id)) };
    list.push(a);
    apps.save(list);
    return a;
  },
  update(id, patch) {
    const list = apps.list();
    const i = list.findIndex((a) => a.id === id);
    if (i < 0) return null;
    list[i] = { ...list[i], ...patch, id };
    apps.save(list);
    return list[i];
  },
  remove(id) {
    const list = apps.list();
    const gone = list.find((a) => a.id === id);
    apps.save(list.filter((a) => a.id !== id));
    return gone || null;
  },
};

module.exports = { home, dir, bottlesDir, iconsDir, logsDir, wineDir, readJSON, writeJSON, settings, apps, slug };
