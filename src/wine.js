'use strict';
// Wine: the free program that runs Windows apps on a Mac (or Linux). tinted
// doesn't change Wine; it gets it, keeps each app in a "bottle" of its own,
// and starts things the right way.
//
// Where Wine comes from:
//   - a Mac: tinted downloads Gcenx's ready-made Wine for macOS (the same builds
//     Homebrew uses, github.com/Gcenx/macOS_Wine_builds) into ~/.tinted/wine.
//     No administrator password. On Apple-chip Macs it runs through Rosetta 2.
//   - Linux: your own Wine (sudo apt install wine).
//   - TINTED_WINE=/path/to/wine uses that one instead.
//
// A bottle is a pretend Windows computer: a folder with its own C: drive,
// settings and installed programs. One per app keeps apps from upsetting each other.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');
const Store = require('./store');

const MAC = process.platform === 'darwin';
const releasesUrl = () => process.env.TINTED_WINE_RELEASES || 'https://api.github.com/repos/Gcenx/macOS_Wine_builds/releases?per_page=30';

// ── finding Wine ─────────────────────────────────────────────────────────────

/** Look for bin/wine (or wine64) under a folder, a few levels down. */
function findWineIn(dir, depth = 6) {
  if (!dir || !fs.existsSync(dir) || depth < 0) return null;
  for (const name of ['wine', 'wine64']) {
    const f = path.join(dir, 'bin', name);
    try { if (fs.statSync(f).isFile()) return f; } catch { /* not here */ }
  }
  let kids = [];
  try { kids = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const k of kids) {
    if (!k.isDirectory() || k.name.startsWith('.') || k.name === 'drive_c') continue;
    const f = findWineIn(path.join(dir, k.name), depth - 1);
    if (f) return f;
  }
  return null;
}

function onPath(name) {
  for (const d of String(process.env.PATH || '').split(path.delimiter)) {
    const f = d && path.join(d, name);
    try { if (f && fs.statSync(f).isFile()) return f; } catch { /* no */ }
  }
  return null;
}

/** The Wine to use: { wine, server, version, from } or null. */
function runtime() {
  const pickFrom = (wine, from) => {
    if (!wine) return null;
    const bin = path.dirname(wine);
    const server = ['wineserver', 'wineserver64'].map((n) => path.join(bin, n)).find((f) => fs.existsSync(f)) || onPath('wineserver') || '';
    return { wine, server, bin, from, version: version(wine) };
  };
  if (process.env.TINTED_WINE) return pickFrom(process.env.TINTED_WINE, 'TINTED_WINE');
  const s = Store.settings.load();
  if (s.wine && fs.existsSync(s.wine)) return pickFrom(s.wine, 'tinted');
  // one tinted downloaded before (settings forgotten), then a Wine app, then one on your PATH
  const mine = findWineIn(Store.wineDir());
  if (mine) return pickFrom(mine, 'tinted');
  if (MAC) {
    for (const app of ['Wine Stable', 'Wine Devel', 'Wine Staging']) {
      for (const where of ['/Applications', path.join(os.homedir(), 'Applications')]) {
        const w = findWineIn(path.join(where, `${app}.app`, 'Contents', 'Resources'));
        if (w) return pickFrom(w, `${app}.app`);
      }
    }
  }
  const sys = onPath('wine') || onPath('wine64');
  return sys ? pickFrom(sys, 'your system') : null;
}

const versions = new Map();
/** "wine-10.0" → "10.0" (asked once per Wine; '' if it won't start). */
function version(wine) {
  if (versions.has(wine)) return versions.get(wine);
  let v = '';
  try {
    const r = spawnSync(wine, ['--version'], { encoding: 'utf8', timeout: 20000, env: { ...process.env, WINEDEBUG: '-all' } });
    v = String(r.stdout || '').trim().replace(/^wine-/, '').split(/\s/)[0];
  } catch { /* won't start */ }
  versions.set(wine, v);
  return v;
}

/** Apple chip? Wine for Mac is an Intel program, so those Macs need Rosetta 2. */
let chip = null;
function appleChip() {
  if (!MAC) return false;
  if (chip === null) {
    try { chip = execFileSync('sysctl', ['-n', 'hw.optional.arm64'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === '1'; } catch { chip = os.arch() === 'arm64'; }
  }
  return chip;
}
/** Can this Mac run Intel programs? (Always yes on Intel Macs.) */
let hasRosetta = { yes: false, at: 0 };
function rosetta() {
  if (!appleChip()) return true;
  // once it's there it stays; until then look again now and then (the window asks often)
  if (hasRosetta.yes || Date.now() - hasRosetta.at < 10000) return hasRosetta.yes;
  const r = spawnSync('arch', ['-x86_64', '/usr/bin/true'], { timeout: 10000 });
  hasRosetta = { yes: r.status === 0, at: Date.now() };
  return hasRosetta.yes;
}
const ROSETTA_HELP = 'This Mac has an Apple chip, and Wine needs Rosetta 2 to run on it. Rosetta is Apple\'s, and installing it needs an administrator, once: ask whoever looks after this Mac to open Terminal and run\n\n    softwareupdate --install-rosetta --agree-to-license\n\n(or to open any Intel app, which offers to install it). Then try again.';

/** What's ready and what isn't, in plain words. */
function check() {
  const rt = runtime();
  const out = { mac: MAC, appleChip: appleChip(), rosetta: true, wine: rt ? { version: rt.version, from: rt.from, path: rt.wine } : null, ready: false, problem: '' };
  if (MAC) out.rosetta = rosetta();
  if (!rt) out.problem = MAC ? 'Wine isn\'t here yet. tinted can get it for you (about 200 MB, into your home folder; no password needed).' : 'Wine isn\'t installed. On Linux install it with your package manager, like: sudo apt install wine';
  else if (!out.rosetta) out.problem = ROSETTA_HELP;
  else if (!rt.version) out.problem = 'Wine is here but won\'t start. Get it again with: tinted setup --again';
  out.ready = !out.problem;
  return out;
}

// ── getting Wine (Macs) ──────────────────────────────────────────────────────

/** The newest Wine for macOS: { name, url, size, version, kind } (stable if there is one). */
async function latest(fetchImpl = fetch) {
  const r = await fetchImpl(releasesUrl(), { headers: { accept: 'application/vnd.github+json', 'user-agent': 'tinted' } });
  if (!r.ok) throw new Error(r.status === 403 ? 'GitHub says to wait a little (too many asks from this network). Try again in a few minutes.' : `Couldn't ask GitHub which Wine is newest (it answered ${r.status}).`);
  const releases = await r.json();
  const assets = [];
  for (const rel of releases) for (const a of rel.assets || []) assets.push({ name: a.name, url: a.browser_download_url, size: a.size, at: rel.published_at });
  for (const kind of ['stable', 'devel']) {
    const re = new RegExp(`^wine-${kind}-([\\d.]+)-osx64\\.tar\\.xz$`);
    const hit = assets.find((a) => re.test(a.name));
    if (hit) return { ...hit, version: re.exec(hit.name)[1], kind };
  }
  throw new Error('GitHub didn\'t list a Wine for macOS just now. Try again later.');
}

/** Download a file with progress(got, total). */
async function download(url, file, progress = () => {}, fetchImpl = fetch) {
  const r = await fetchImpl(url, { headers: { 'user-agent': 'tinted' }, redirect: 'follow' });
  if (!r.ok || !r.body) throw new Error(`The download didn't start (${r.status}).`);
  const total = Number(r.headers.get('content-length')) || 0;
  const out = fs.createWriteStream(file);
  let got = 0, last = 0;
  try {
    for await (const chunk of r.body) {
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((res) => out.once('drain', res));
      if (Date.now() - last > 250) { last = Date.now(); progress(got, total); }
    }
  } finally {
    await new Promise((res) => out.end(res));
  }
  progress(got, total);
  if (total && got < total) throw new Error('The download stopped part way. Try again.');
  return got;
}

/**
 * Get Wine for this Mac: download, unpack into ~/.tinted/wine/<name>, check it starts.
 * step({ step, got, total }) is told how it's going.
 */
async function install(step = () => {}, { fetchImpl = fetch, again = false } = {}) {
  if (!MAC && !process.env.TINTED_WINE_RELEASES) throw new Error('On Linux, install Wine with your package manager (like: sudo apt install wine), then tinted uses it.');
  if (!again) { const rt = runtime(); if (rt && rt.version && rt.from === 'tinted') return rt; }
  step({ step: 'Asking GitHub for the newest Wine…' });
  const pick = await latest(fetchImpl);
  const name = pick.name.replace(/\.tar\.xz$/, '');
  const dest = path.join(Store.wineDir(), name);
  const tmp = path.join(Store.wineDir(), `.${name}.${process.pid}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  try {
    const archive = path.join(tmp, pick.name);
    step({ step: `Downloading Wine ${pick.version}`, got: 0, total: pick.size });
    await download(pick.url, archive, (got, total) => step({ step: `Downloading Wine ${pick.version}`, got, total: total || pick.size }), fetchImpl);
    step({ step: 'Unpacking Wine…' });
    const r = spawnSync('tar', ['-xf', archive, '-C', tmp], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`Couldn't unpack Wine: ${(r.stderr || '').trim().split('\n').pop()}`);
    fs.rmSync(archive, { force: true });
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(tmp, dest);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  const wine = findWineIn(dest);
  if (!wine) throw new Error('The Wine download didn\'t have Wine in it. Try again later.');
  // older Wines kept elsewhere: only the new one stays
  for (const other of fs.readdirSync(Store.wineDir())) if (other !== name && !other.startsWith('.')) fs.rmSync(path.join(Store.wineDir(), other), { recursive: true, force: true });
  Store.settings.set({ wine });
  versions.delete(wine);
  step({ step: 'Checking Wine starts…' });
  const rt = runtime();
  if (MAC && !rosetta()) throw new Error(ROSETTA_HELP);
  if (!rt || !rt.version) throw new Error('Wine was downloaded but won\'t start on this Mac. (If this Mac is managed by a school or work, it may only allow approved apps.)');
  return rt;
}

// ── bottles ──────────────────────────────────────────────────────────────────

const WINDOWS = { win11: 'Windows 11', win10: 'Windows 10', win81: 'Windows 8.1', win7: 'Windows 7', winxp: 'Windows XP' };
const DEFAULTS = { windows: 'win10', sharp: false, cmdIsCtrl: true, optIsAlt: true };

const bottlePath = (id) => path.join(Store.bottlesDir(), id);
const metaFile = (id) => path.join(bottlePath(id), 'tinted.json');

function bottles() {
  let names = [];
  try { names = fs.readdirSync(Store.bottlesDir(), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { /* none */ }
  return names.map(bottle).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}

function bottle(id) {
  const dir = bottlePath(id);
  if (!fs.existsSync(dir)) return null;
  const meta = Store.readJSON(metaFile(id), {});
  return { id, name: meta.name || id, dir, ...DEFAULTS, ...meta, ready: fs.existsSync(path.join(dir, 'system.reg')) };
}

function saveBottle(id, patch) {
  const now = Store.readJSON(metaFile(id), {});
  Store.writeJSON(metaFile(id), { ...now, ...patch });
  return bottle(id);
}

/** What Wine needs to know to use a bottle. */
function env(b, rt = runtime(), more = {}) {
  const e = { ...process.env, WINEPREFIX: b.dir, WINEDEBUG: process.env.WINEDEBUG || '-all', ...more };
  if (rt) e.PATH = `${rt.bin}${path.delimiter}${process.env.PATH || ''}`;
  return e;
}

function need() {
  const rt = runtime();
  if (!rt) throw new Error(MAC ? 'tinted needs Wine first. Get it with: tinted setup' : 'Wine isn\'t installed. Install it with your package manager, like: sudo apt install wine');
  if (MAC && !rosetta()) throw new Error(ROSETTA_HELP);
  return rt;
}

/** Run Wine and wait (for setting things up). Returns { code, out }. */
function wineSync(b, args, { rt = need(), timeout = 10 * 60000, more = {} } = {}) {
  const r = spawnSync(rt.wine, args, { env: env(b, rt, more), encoding: 'utf8', timeout, cwd: b.dir });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

/** Run Wine and wait, without blocking (installers, set-up). */
function wineAsync(b, args, { rt = need(), more = {}, cwd = b.dir, log = null } = {}) {
  return new Promise((resolve) => {
    const out = log ? fs.openSync(log, 'a') : 'ignore';
    const child = spawn(rt.wine, args, { env: env(b, rt, more), cwd, stdio: ['ignore', out, out] });
    child.on('error', (e) => resolve({ code: -1, error: e.message }));
    child.on('exit', (code) => { if (log) fs.closeSync(out); resolve({ code }); });
  });
}

/** Wait until nothing is running in a bottle any more (wineserver -w). */
function waitIdle(b, rt = runtime()) {
  if (!rt || !rt.server) return Promise.resolve();
  return new Promise((resolve) => {
    const c = spawn(rt.server, ['-w'], { env: env(b, rt), stdio: 'ignore' });
    c.on('error', () => resolve());
    c.on('exit', () => resolve());
  });
}

/** Close everything running in a bottle. */
function stop(b, rt = runtime()) {
  if (!rt || !rt.server) return false;
  const r = spawnSync(rt.server, ['-k'], { env: env(b, rt), timeout: 20000 });
  return r.status === 0;
}

/**
 * Is anything running in a bottle? While anything is, its wineserver keeps a socket in
 * /tmp/.wine-<your user number>/server-<disk>-<folder number>/ (named after the bottle's folder).
 */
function busy(b) {
  try {
    const st = fs.statSync(b.dir);
    const uid = process.getuid ? process.getuid() : '';
    const tag = `server-${st.dev.toString(16)}-${st.ino.toString(16)}`;
    return [path.join(os.tmpdir(), `.wine-${uid}`), `/tmp/.wine-${uid}`].some((root) => fs.existsSync(path.join(root, tag, 'socket')));
  } catch { return false; }
}

/** The registry settings tinted looks after, as a .reg file Wine can read in one go. */
function regFor(b) {
  const yn = (v) => (v ? '"y"' : '"n"');
  const dpi = b.sharp ? 'dword:000000c0' : 'dword:00000060';
  return [
    'REGEDIT4', '',
    '[HKEY_CURRENT_USER\\Software\\Wine]', `"Version"="${b.windows in WINDOWS ? b.windows : 'win10'}"`, '',
    '[HKEY_CURRENT_USER\\Software\\Wine\\Mac Driver]',
    `"RetinaMode"=${yn(b.sharp)}`,
    `"LeftCommandIsCtrl"=${yn(b.cmdIsCtrl)}`, `"RightCommandIsCtrl"=${yn(b.cmdIsCtrl)}`,
    `"LeftOptionIsAlt"=${yn(b.optIsAlt)}`, `"RightOptionIsAlt"=${yn(b.optIsAlt)}`, '',
    '[HKEY_CURRENT_USER\\Control Panel\\Desktop]', `"LogPixels"=${dpi}`, '',
    '[HKEY_LOCAL_MACHINE\\System\\CurrentControlSet\\Hardware Profiles\\Current\\Software\\Fonts]', `"LogPixels"=${dpi}`, '',
  ].join('\r\n');
}

/** A Mac path as Windows sees it: everything on the Mac is drive Z:. */
const toWindows = (p) => `Z:${path.resolve(p).replace(/\//g, '\\')}`;

/** Put tinted's settings into a bottle's registry. */
async function applySettings(b, rt = need()) {
  const file = path.join(b.dir, 'tinted.reg');
  fs.writeFileSync(file, regFor(b));
  const r = await wineAsync(b, ['regedit', '/S', toWindows(file)], { rt });
  await waitIdle(b, rt);
  return r.code === 0;
}

/** Make a new bottle (a fresh pretend Windows computer). Takes a minute the first time. */
async function create(name, opts = {}, step = () => {}) {
  const rt = need();
  const id = Store.slug(name, bottles().map((x) => x.id));
  fs.mkdirSync(bottlePath(id), { recursive: true });
  let b = saveBottle(id, { name, created: Date.now(), ...DEFAULTS, ...opts });
  step({ step: `Making a Windows for ${name}…` });
  // no pop-ups asking to download Mono and Gecko (Wine's .NET and web view): apps that need them can still get them
  const r = await wineAsync(b, ['wineboot', '--init'], { rt, more: { WINEDLLOVERRIDES: 'mscoree,mshtml=' }, log: logFile(id) });
  await waitIdle(b, rt);
  if (r.code !== 0 && !fs.existsSync(path.join(b.dir, 'system.reg'))) {
    throw new Error(`Wine couldn't make the bottle. What it said is in ${logFile(id)}`);
  }
  step({ step: 'Choosing its settings…' });
  await applySettings(b, rt);
  b = bottle(id);
  return b;
}

/** Change a bottle's settings, and put them in its registry. */
async function configure(id, patch) {
  const allowed = {};
  if (patch.windows in WINDOWS) allowed.windows = patch.windows;
  for (const k of ['sharp', 'cmdIsCtrl', 'optIsAlt']) if (typeof patch[k] === 'boolean') allowed[k] = patch[k];
  if (typeof patch.name === 'string' && patch.name.trim()) allowed.name = patch.name.trim().slice(0, 60);
  const b = saveBottle(id, allowed);
  if (['windows', 'sharp', 'cmdIsCtrl', 'optIsAlt'].some((k) => k in allowed)) await applySettings(b);
  return b;
}

function remove(id) {
  const b = bottle(id);
  if (!b) return false;
  stop(b);
  fs.rmSync(b.dir, { recursive: true, force: true });
  return true;
}

const logFile = (id) => path.join(Store.logsDir(), `${id}.log`);

/** Keep a log from growing forever: start again past 2 MB. */
function freshLog(id) {
  const f = logFile(id);
  try { if (fs.statSync(f).size > 2 * 1024 * 1024) fs.writeFileSync(f, ''); } catch { /* none yet */ }
  fs.appendFileSync(f, `\n── ${new Date().toLocaleString()} ──\n`);
  return f;
}

/** How to start a file in Wine: an .exe straight, an .msi through msiexec, shortcuts and .bat through Windows. */
function commandFor(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.msi') return ['msiexec', '/i', toWindows(file)];
  if (ext === '.lnk' || ext === '.url') return ['start', '/unix', file];
  if (ext === '.bat' || ext === '.cmd') return ['cmd', '/c', toWindows(file)];
  return [file];
}

/**
 * Start something in a bottle. Returns the child process (it runs on after tinted closes).
 * wait: resolve when it ends (for installers) instead of straight away.
 */
function run(b, file, { args = [], wait = false, rt = need() } = {}) {
  const log = freshLog(b.id);
  const fd = fs.openSync(log, 'a');
  const cwd = fs.existsSync(file) ? path.dirname(file) : b.dir;
  const child = spawn(rt.wine, [...commandFor(file), ...args], { env: env(b, rt), cwd, stdio: ['ignore', fd, fd], detached: !wait });
  fs.closeSync(fd);
  if (!wait) { child.on('error', () => {}); child.unref(); return Promise.resolve({ child, log }); }
  return new Promise((resolve) => {
    child.on('error', (e) => resolve({ code: -1, error: e.message, log }));
    child.on('exit', (code) => resolve({ code, log }));
  });
}

/** Wine's own windows: its settings, task manager, registry editor, command prompt, file manager. */
const TOOLS = {
  winecfg: { name: 'Windows settings', args: ['winecfg'] },
  taskmgr: { name: 'Task Manager', args: ['taskmgr'] },
  regedit: { name: 'Registry Editor', args: ['regedit'] },
  cmd: { name: 'Command Prompt', args: ['wineconsole', 'cmd'] },
  explorer: { name: 'File Explorer', args: ['explorer', 'C:\\'] },
  control: { name: 'Control Panel', args: ['control'] },
  uninstaller: { name: 'Add or remove programs', args: ['uninstaller'] },
};
function tool(b, which) {
  const t = TOOLS[which];
  if (!t) throw new Error(`tinted doesn't know "${which}". It knows: ${Object.keys(TOOLS).join(', ')}`);
  const rt = need();
  const fd = fs.openSync(freshLog(b.id), 'a');
  const child = spawn(rt.wine, t.args, { env: env(b, rt), cwd: b.dir, stdio: ['ignore', fd, fd], detached: true });
  fs.closeSync(fd);
  child.on('error', () => {});
  child.unref();
  return t.name;
}

// ── Windows paths in a bottle ────────────────────────────────────────────────

/** Find a path the way Windows would: letters in any case. */
function caseless(base, rel) {
  let cur = base;
  for (const part of rel.split(/[\\/]+/).filter(Boolean)) {
    const direct = path.join(cur, part);
    if (fs.existsSync(direct)) { cur = direct; continue; }
    let hit = null;
    try { hit = fs.readdirSync(cur).find((n) => n.toLowerCase() === part.toLowerCase()); } catch { /* not a folder */ }
    if (!hit) return null;
    cur = path.join(cur, hit);
  }
  return cur;
}

/** "C:\Program Files\App\app.exe" → the real file in the bottle (or null). */
function fromWindows(b, winPath) {
  const m = /^([a-zA-Z]):[\\/]?(.*)$/.exec(String(winPath || '').trim().replace(/^"|"$/g, ''));
  if (!m) return null;
  const letter = m[1].toLowerCase();
  let root = null;
  try { root = fs.realpathSync(path.join(b.dir, 'dosdevices', `${letter}:`)); } catch { /* fall back */ }
  if (!root) root = letter === 'c' ? path.join(b.dir, 'drive_c') : letter === 'z' ? '/' : null;
  if (!root) return null;
  return caseless(root, m[2]);
}

module.exports = {
  MAC, runtime, version, check, appleChip, rosetta, ROSETTA_HELP, latest, download, install, findWineIn,
  WINDOWS, DEFAULTS, bottles, bottle, bottlePath, saveBottle, create, configure, remove, env, need, wineSync, wineAsync, waitIdle, stop, busy,
  regFor, applySettings, toWindows, fromWindows, caseless, commandFor, run, TOOLS, tool, logFile, freshLog,
};
