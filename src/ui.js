'use strict';
// tinted in the terminal (`tinted tui`): your Windows apps, and the keys to open,
// add and stop them. Drawn like the rest of the suite, light or dark to match
// pca's look (press L in pca), with Rosé the chameleon in the corner.

const A = require('./ansi');
const Sprite = require('./sprite');
const Look = require('./look');
const Store = require('./store');
const Wine = require('./wine');
const Apps = require('./apps');
const Rose = require('./rose');
const pkg = require('../package.json');

const THEMES = {
  dark: { bg: '#141018', fg: '#f1ecf4', dim: '#a197aa', line: '#4a3f52', accent: '#f39ab2', accent2: '#9d86f0', ok: '#5fd3b6', warn: '#f2b35b', bad: '#ff7186' },
  light: { bg: '#fbf8fb', fg: '#251c29', dim: '#6c6074', line: '#c9bccf', accent: '#b23a62', accent2: '#5b43c4', ok: '#16806b', warn: '#a3620a', bad: '#c0283a' },
};

/** A path dropped into Terminal: '/Users/me/My\ App.exe' or "'/Users/me/My App.exe'" → the real path. */
function dropped(s) {
  let p = String(s || '').trim();
  if ((p.startsWith("'") && p.endsWith("'")) || (p.startsWith('"') && p.endsWith('"'))) p = p.slice(1, -1);
  return p.replace(/\\(.)/g, '$1').replace(/^~(?=\/)/, require('os').homedir());
}

class UI {
  constructor() {
    this.at = 0;
    this.msg = '';
    this.mode = 'list'; // list | add | how | busy
    this.field = '';
    this.busy = null; // { step, got, total }
    this.frame = 0;
    this.tint = 0;
    this.load();
  }

  load() { this.apps = Store.apps.list().sort((a, b) => a.name.localeCompare(b.name)); this.check = Wine.check(); this.running = new Set(Wine.bottles().filter((b) => Wine.busy(b)).map((b) => b.id)); }
  T() { return THEMES[Look.resolved() === 'light' ? 'light' : 'dark']; }
  p(text, fg, more) { return A.paint(text, Object.assign({ fg }, more || {})); }

  start() {
    const out = process.stdout;
    if (!out.isTTY || !process.stdin.isTTY) throw new Error('not a terminal');
    out.write('\x1b[?1049h\x1b[?25l');
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (k) => this.key(k));
    out.on('resize', () => this.draw());
    process.on('SIGTERM', () => this.quit());
    process.on('SIGHUP', () => this.quit());
    this.timer = setInterval(() => { if (this.mode === 'list') { this.load(); this.draw(); } }, 4000);
    this.anim = setInterval(() => { this.frame++; if (this.frame % 40 === 0) this.tint = (this.tint + 1) % Rose.TINTS.length; if (this.mode === 'busy' || this.frame % 7 === 0 || this.frame % 40 === 0) this.draw(); }, 250);
    this.draw();
  }

  quit(code = 0) {
    clearInterval(this.timer); clearInterval(this.anim);
    try { process.stdin.setRawMode(false); } catch { /* gone */ }
    process.stdout.write('\x1b[0m\x1b[?25h\x1b[?1049l');
    process.exit(code);
  }

  say(m) { this.msg = m; this.draw(); }

  key(k) {
    if (k === '\x03') return this.quit();
    if (this.mode === 'add') return this.typing(k);
    if (this.mode === 'how') {
      if (k === '\x1b') { this.mode = 'list'; return this.say(''); }
      if (k === 'i' || k === 'o' || k === '\r' || k === '\n') return this.add(this.pending.file, k === 'i' ? 'install' : k === 'o' ? 'open' : this.pending.how);
      return undefined;
    }
    if (this.mode === 'busy') return undefined;
    const n = this.apps.length + 1;
    if (k === '\x1b[A' || k === 'k') { this.at = (this.at - 1 + n) % n; return this.draw(); }
    if (k === '\x1b[B' || k === 'j') { this.at = (this.at + 1) % n; return this.draw(); }
    if (k === 'q' || k === '\x1b') return this.quit();
    if (k === 'g' && Wine.MAC && !this.check.ready && this.check.rosetta) return this.setup();
    if (k === 'w') { require('./cli').openWindow().then((ok) => this.say(ok ? 'Opened tinted’s window.' : 'Couldn’t open the window.')); return undefined; }
    if (k === 'a' || ((k === '\r' || k === '\n') && this.at === this.apps.length)) {
      if (!this.check.ready) return this.say(this.check.wine ? this.check.problem.split('\n')[0] : 'Get Wine first: press g.');
      this.mode = 'add'; this.field = ''; return this.say('');
    }
    const app = this.apps[this.at];
    if (!app) return undefined;
    if (k === '\r' || k === '\n' || k === 'o') {
      if (!this.check.ready) return this.say(this.check.problem.split('\n')[0]);
      Apps.open(app).then(() => { this.say(`Opening ${app.name}… (it opens in a window of its own)`); setTimeout(() => { this.load(); this.draw(); }, 1500); }).catch((e) => this.say(e.message));
      return undefined;
    }
    if (k === 's') { const b = Wine.bottle(app.bottle); if (b) Wine.stop(b); this.load(); return this.say(`Closed ${app.name}.`); }
    if (k === 'l' && Wine.MAC) { try { require('./mac').addToLaunchpad(app); this.say(`${app.name} is in Launchpad (and ~/Applications/Tinted Apps).`); } catch (e) { this.say(e.message); } return undefined; }
    if (k === 'x' || k === '\x7f') {
      if (this.confirm !== app.id) { this.confirm = app.id; return this.say(`Press x again to remove ${app.name} (and its bottle: everything it saved).`); }
      this.confirm = null;
      if (app.launcher) require('./mac').removeFromLaunchpad(app);
      Apps.forget(app);
      this.load(); this.at = Math.max(0, Math.min(this.at, this.apps.length));
      return this.say(`Removed ${app.name}.`);
    }
    return undefined;
  }

  typing(k) {
    if (k === '\x1b') { this.mode = 'list'; return this.say(''); }
    if (k === '\x7f' || k === '\b') { this.field = this.field.slice(0, -1); return this.draw(); }
    if (k === '\r' || k === '\n') {
      const file = dropped(this.field);
      const fs = require('fs');
      if (!file || !fs.existsSync(file)) return this.say('There’s no file there. Drag the .exe or .msi from Finder into this window, then press Enter.');
      const info = /\.exe$/i.test(file) ? require('./pe').inspect(file) : null;
      this.pending = { file, how: Apps.looksLikeInstaller(file, info) ? 'install' : 'open', name: info ? info.name : '' };
      this.mode = 'how';
      return this.draw();
    }
    // pasted text arrives in one go (dragging a file in types its whole path)
    if (!/[\x00-\x08\x0e-\x1f]/.test(k)) { this.field = (this.field + k.replace(/[\r\n]+$/, '')).slice(0, 1000); if (/[\r\n]$/.test(k)) return this.typing('\r'); this.draw(); }
    return undefined;
  }

  async setup() {
    this.mode = 'busy'; this.busy = { step: 'Getting Wine…' }; this.draw();
    try {
      const rt = await Wine.install((s) => { this.busy = s; }, { again: !!this.check.wine });
      this.mode = 'list'; this.load(); this.say(`Wine ${rt.version} is ready. Press a to add a Windows app.`);
    } catch (e) { this.mode = 'list'; this.load(); this.say(e.message.split('\n')[0]); }
  }

  async add(file, how) {
    this.mode = 'busy'; this.busy = { step: 'Getting ready…' }; this.draw();
    try {
      const r = await Apps.add(file, { how }, (s) => { this.busy = s; });
      this.mode = 'list'; this.load();
      const names = r.added.map((a) => a.name).join(', ');
      this.at = Math.max(0, this.apps.findIndex((a) => a.id === r.added[0].id));
      this.say(`Added ${names}. Press Enter to open it.`);
    } catch (e) { this.mode = 'list'; this.load(); this.say(e.message.split('\n')[0]); }
  }

  bar(got, total, w, t) {
    if (!total) return '';
    const f = Math.max(0, Math.min(w, Math.round((got / total) * w)));
    return this.p('━'.repeat(f), t.accent) + this.p('━'.repeat(w - f), t.line) + ' ' + this.p(`${Math.round((got / total) * 100)}%  ${(got / 1048576).toFixed(0)} of ${(total / 1048576).toFixed(0)} MB`, t.dim);
  }

  draw() {
    const out = process.stdout;
    out.write('\x1b[H' + this.screen(out.columns || 80, out.rows || 24).map((l) => A.paperize(l) + '\x1b[K').join('\r\n') + '\x1b[0m');
  }

  /** The whole screen, as lines (drawn by draw(); the tests read it too). */
  screen(cols, rows) {
    const t = this.T();
    A.setPaper({ bg: t.bg, fg: t.fg });
    const W = Math.min(cols - 2, 92);
    const lines = [];
    const pad = (s, w) => s + ' '.repeat(Math.max(0, w - A.width(A.strip(s))));
    const row = (s) => lines.push(this.p('│', t.line) + ' ' + pad(s, W - 3) + this.p('│', t.line));
    const title = ' ' + this.p('tinted', t.accent, { bold: true }) + ' ' + this.p(pkg.version, t.dim) + ' ' + this.p('Windows apps on your ' + (Wine.MAC ? 'Mac' : 'computer'), t.dim) + ' ';
    lines.push(this.p('╭─', t.line) + title + this.p('─'.repeat(Math.max(0, W - 3 - A.width(A.strip(title)))) + '╮', t.line));
    const blink = this.frame % 22 === 21;
    const pic = Sprite.picture(blink ? Rose.BLINK : Rose.BIG, Rose.SMALL, Rose.TINTS[this.tint], { bg: t.bg });
    const right = [];
    const c = this.check;
    if (!c.wine) right.push(this.p('○ ', t.warn) + this.p(Wine.MAC ? 'Wine isn’t here yet. Press g to get it (no password needed).' : 'Wine isn’t installed (sudo apt install wine).', t.fg));
    else if (!c.ready) right.push(this.p('! ', t.bad) + this.p(c.problem.split('\n')[0].slice(0, W - 40), t.fg));
    else right.push(this.p('● ', t.ok) + this.p(`Wine ${c.wine.version}`, t.fg) + this.p(` from ${c.wine.from}`, t.dim));
    right.push('');
    right.push(this.p('Your Windows apps', t.accent2, { bold: true }));
    if (!this.apps.length) right.push(this.p('None yet. Add one: its installer, or the app itself (.exe or .msi).', t.dim));
    const room = Math.max(3, rows - 16);
    const first = Math.max(0, Math.min(this.at - room + 1, this.apps.length - room));
    this.apps.slice(first, first + room).forEach((a, j) => {
      const i = first + j, sel = i === this.at && this.mode === 'list';
      const on = this.running.has(a.bottle);
      right.push((sel ? this.p('› ', t.accent) : '  ') + (on ? this.p('●', t.ok) : this.p('○', t.dim)) + ' ' + this.p(a.name.padEnd(26).slice(0, 26), sel ? t.accent : t.fg, { bold: sel }) + ' ' + this.p(on ? 'open' : (a.launcher ? 'in Launchpad' : ''), on ? t.ok : t.dim));
    });
    const addSel = this.at === this.apps.length && this.mode === 'list';
    right.push((addSel ? this.p('› ', t.accent) : '  ') + this.p('+ Add a Windows app', addSel ? t.accent : t.dim));
    right.push('');
    // a little about the one picked
    const pick = this.mode === 'list' ? this.apps[this.at] : null;
    if (pick) {
      const b = Wine.bottle(pick.bottle);
      const about = pick.about || {};
      const ago = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
      const bits = [about.CompanyName, (about.ProductVersion || about.FileVersion) && `version ${about.ProductVersion || about.FileVersion}`, b && `acts like ${Wine.WINDOWS[b.windows] || b.windows}`, pick.used ? `opened ${ago(pick.used)}` : 'not opened yet'].filter(Boolean);
      let line = '';
      for (const bit of bits) { const next = line ? `${line} · ${bit}` : bit; if (A.width(next) > W - 35) break; line = next; }
      right.push(this.p(line, t.dim));
      if (this.msg) right.push('');
    }
    if (this.mode === 'add') {
      right.push(this.p('Drag the .exe or .msi here from Finder', t.fg, { bold: true }) + this.p('  (or type its path)', t.dim));
      right.push(this.p('› ', t.accent) + this.field.slice(-(W - 36)) + this.p('█', t.accent));
    } else if (this.mode === 'how') {
      const pn = this.pending;
      right.push(this.p(pn.name || require('path').basename(pn.file), t.fg, { bold: true }) + this.p(pn.how === 'install' ? '  looks like an installer' : '  looks like the app itself', t.dim));
      right.push(this.p('i', t.accent, { bold: true }) + ' install it  ' + this.p('o', t.accent, { bold: true }) + ' it’s the app: just keep it  ' + this.p('enter', t.dim) + this.p(` ${pn.how === 'install' ? 'install' : 'keep'}`, t.dim));
    } else if (this.mode === 'busy') {
      const spin = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'[this.frame % 10];
      right.push(this.p(spin + ' ', t.warn) + (this.busy.step || '').slice(0, W - 34));
      if (this.busy.total) right.push('  ' + this.bar(this.busy.got || 0, this.busy.total, 24, t));
    } else if (this.msg) right.push(this.p(this.msg.slice(0, W - 32), t.dim));
    const picW = Sprite.size(Rose.BIG, Rose.SMALL).w;
    const h = Math.max(Sprite.size(Rose.BIG, Rose.SMALL).h, right.length);
    for (let i = 0; i < h; i++) row((pic[i] || ' '.repeat(picW)) + '   ' + (right[i] || ''));
    row('');
    const keys = this.mode === 'busy' ? 'working… (ctrl+c stops)' : this.mode === 'add' || this.mode === 'how' ? 'enter next · esc back' : `↑↓ pick · enter open · a add · s close · ${Wine.MAC ? 'l Launchpad · ' : ''}x remove · w window${Wine.MAC && !c.ready && c.rosetta ? ' · g get Wine' : ''} · q quit`;
    lines.push(this.p('╰' + '─'.repeat(W - 2) + '╯', t.line));
    lines.push(' ' + this.p(keys, t.dim));
    const top = Math.max(0, Math.floor((rows - lines.length) / 3)), left = ' '.repeat(Math.max(0, Math.floor((cols - W) / 2)));
    const body = [];
    for (let i = 0; i < top; i++) body.push('');
    lines.forEach((l) => body.push(left + l));
    while (body.length < rows) body.push('');
    return body.slice(0, rows);
  }
}

module.exports = { UI, dropped, THEMES };
