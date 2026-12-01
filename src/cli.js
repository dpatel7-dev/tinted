'use strict';
// tinted: Windows apps on your Mac.
//
//   tinted                    open tinted's window (your Windows apps)
//   tinted tui                the same, in the terminal
//   tinted setup              get Wine (the free program that runs Windows apps)
//   tinted add <file>         add a Windows app: its installer, or the app itself
//   tinted open <app>         open one
//   tinted list               your Windows apps
//   tinted close <app>        close one (everything in its bottle)
//   tinted remove <app>       take one away (with its bottle)
//   tinted launchpad <app>    put one in Launchpad, Spotlight and the Dock
//   tinted bottles            the bottles, and their settings
//   tinted set <bottle> …     change a bottle's settings
//   tinted tool <bottle> <t>  Wine's own windows: winecfg, taskmgr, regedit, cmd, explorer
//   tinted doctor             is everything ready?

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const A = require('./ansi');
const Store = require('./store');
const Wine = require('./wine');
const Apps = require('./apps');
const pkg = require('../package.json');

const HELP = `
  tinted ${pkg.version}: Windows apps on your ${Wine.MAC ? 'Mac' : 'computer'}

  tinted                     open tinted's window: your Windows apps
  tinted tui                 the same, here in the terminal
  tinted setup               get Wine, the free program that runs Windows apps
                             (about 200 MB, into ~/.tinted; no password needed)
  tinted add <file>          add a Windows app from its installer (.exe or .msi),
                             or the app itself. --open: it's the app, don't install
                             --name "Name"   --bottle <bottle>: into one you have
  tinted open <app>          open one (a name, or the start of one)
  tinted list                your Windows apps
  tinted close <app>         close it (and anything else in its bottle)
  tinted remove <app>        take it away, with its bottle (everything it saved)
  tinted launchpad <app>     put it in Launchpad, Spotlight and the Dock
  tinted bottles             your bottles and their settings
  tinted set <bottle> windows=win10 sharp=on cmd=on option=on
  tinted tool <bottle> <winecfg|taskmgr|regedit|cmd|explorer|control|uninstaller>
  tinted log <bottle>        what Wine said (when an app won't start)
  tinted doctor              is everything ready?
  tinted update · uninstall  (uninstalling keeps your apps and bottles in ~/.tinted)

  Each app gets a bottle: a pretend Windows computer of its own, with its own
  C: drive, so apps can't upset each other. It all lives in ~/.tinted.
`;

const say = (s = '') => process.stdout.write(s + '\n');
const c = (s, fg) => A.paint(s, { fg });
const flag = (args, name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, v !== undefined && !v.startsWith('--') ? 2 : 1); return v !== undefined && !v.startsWith('--') ? v : true; };

function pickApp(q) {
  const a = Store.apps.find(q);
  if (a) return a;
  const all = Store.apps.list();
  if (!all.length) throw new Error('No Windows apps yet. Add one: tinted add <its installer or .exe>');
  throw new Error(q ? `No app called "${q}". Yours: ${all.map((x) => x.name).join(', ')}` : `Which one? Yours: ${all.map((x) => x.name).join(', ')}`);
}
function pickBottle(q) {
  const s = String(q || '').toLowerCase();
  const b = Wine.bottles().find((x) => x.id === s || x.name.toLowerCase() === s) || (Store.apps.find(q) && Wine.bottle(Store.apps.find(q).bottle));
  if (!b) throw new Error(q ? `No bottle called "${q}". See them with: tinted bottles` : 'Which bottle? See them with: tinted bottles');
  return b;
}

/** A line that rewrites itself: for downloads and installs. */
function progress() {
  const tty = process.stdout.isTTY;
  let last = '';
  return (s) => {
    let line = s.step || '';
    if (s.total) line += `  ${Math.round(((s.got || 0) / s.total) * 100)}% (${((s.got || 0) / 1048576).toFixed(0)} of ${(s.total / 1048576).toFixed(0)} MB)`;
    if (line === last) return;
    last = line;
    if (tty) process.stdout.write(`\r\x1b[K  ${c('›', '#f39ab2')} ${line}`);
    else say(`  › ${line}`);
  };
}
const done = () => { if (process.stdout.isTTY) process.stdout.write('\r\x1b[K'); };

/** Start tinted's window server in the background (it stops itself when nobody's looked for a while). */
async function ensureServer() {
  const Server = require('./server');
  let url = await Server.runningUrl();
  if (url) return url;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'bin', 'tinted.js'), 'serve', '--idle', '20'], { detached: true, stdio: 'ignore', env: process.env });
  child.unref();
  for (let i = 0; i < 40 && !url; i++) { await new Promise((r) => setTimeout(r, 150)); url = await Server.runningUrl(); }
  if (!url) throw new Error('tinted\'s window didn\'t start. Try: tinted serve (and look at what it says).');
  return url;
}

async function openWindow() {
  const url = await ensureServer();
  return require('./open').openWindow(url, { width: 1180, height: 780 }) ? url : url;
}

async function main(argv) {
  const args = [...argv];
  const cmd = (args.shift() || '').toLowerCase();
  if (cmd === '--version' || cmd === '-v' || cmd === 'version') return say(`tinted ${pkg.version}`);
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') return say(HELP);

  // the first time on a Mac: tinted gets its own Mac app too (~/Applications/Tinted.app)
  if (Wine.MAC && !fs.existsSync(path.join(require('os').homedir(), 'Applications', 'Tinted.app')) && !['serve', 'mac-app', 'uninstall', 'update'].includes(cmd)) {
    try { require('./mac').mainApp(path.join(__dirname, '..', 'assets', 'tinted.png')); } catch { /* not important */ }
  }

  switch (cmd) {
    case '':
    case 'window':
    case 'app': {
      if (!require('./open').canWindow() && process.stdout.isTTY && cmd === '') return new (require('./ui').UI)().start();
      const url = await openWindow();
      if (cmd !== 'window') say(`\n  ${c('tinted', '#f39ab2')} is open in its own window.  ${c(`(the terminal version: tinted tui · the address: ${url})`, '#a197aa')}\n`);
      return undefined;
    }
    case 'tui': return new (require('./ui').UI)().start();
    case 'serve': {
      const idle = Number(flag(args, '--idle')) || 0;
      const port = Number(flag(args, '--port')) || 0;
      const s = await require('./server').start({ port, idleMinutes: idle, log: (m) => say(m) });
      if (!idle) say(`  Press ctrl+c to stop. (Its window: ${s.url})`);
      return new Promise(() => {});
    }
    case 'setup':
    case 'get-wine': {
      const again = !!flag(args, '--again');
      say(`\n  ${c('Getting Wine', '#f39ab2')}: the free program that runs Windows apps. It goes in ~/.tinted, so no password is needed.\n`);
      const rt = await Wine.install(progress(), { again });
      done();
      say(`  ${c('Done.', '#5fd3b6')} Wine ${rt.version} is ready. Add a Windows app: tinted add <its installer>\n`);
      return undefined;
    }
    case 'mac-app': {
      // (re)make ~/Applications/Tinted.app (the installer runs this after an update)
      const made = require('./mac').mainApp(path.join(__dirname, '..', 'assets', 'tinted.png'));
      if (made) say(`  Tinted is in your Applications folder: ${made}`);
      else say('  That\'s for Macs.');
      return undefined;
    }
    case 'doctor':
    case 'check': {
      const k = Wine.check();
      say('');
      say(`  tinted ${pkg.version} on ${Wine.MAC ? 'macOS' : process.platform}${k.appleChip ? ' (Apple chip)' : ''}`);
      say(`  ${k.wine ? c('●', '#5fd3b6') : c('○', '#f2b35b')} Wine: ${k.wine ? `${k.wine.version || 'won\'t start'} (from ${k.wine.from})` : Wine.MAC ? 'not here yet: tinted setup' : 'not installed'}`);
      if (Wine.MAC && k.appleChip) say(`  ${k.rosetta ? c('●', '#5fd3b6') : c('!', '#ff7186')} Rosetta 2 (runs Intel programs like Wine): ${k.rosetta ? 'here' : 'missing'}`);
      say(`  ${c('●', '#5fd3b6')} ${Store.apps.list().length} apps in ${Wine.bottles().length} bottles, in ${Store.home()}`);
      if (k.problem) say(`\n  ${k.problem.split('\n').join('\n  ')}`);
      say('');
      return undefined;
    }
    case 'add':
    case 'install': {
      const how = flag(args, '--open') ? 'open' : flag(args, '--install') ? 'install' : undefined;
      const name = flag(args, '--name');
      const bottle = flag(args, '--bottle');
      const file = args.join(' ');
      if (!file) throw new Error('Which file? Like: tinted add ~/Downloads/setup.exe');
      if (!Wine.check().wine && Wine.MAC) { say(`\n  tinted needs Wine first. Getting it now…\n`); await Wine.install(progress()); done(); }
      const r = await Apps.add(file, { how, name: typeof name === 'string' ? name : undefined, bottle: typeof bottle === 'string' ? bottle : undefined }, progress());
      done();
      say(`\n  ${c('Added', '#5fd3b6')} ${r.added.map((a) => a.name).join(', ')}. Open it: tinted open "${r.added[0].name}"\n`);
      return undefined;
    }
    case 'open':
    case 'run': {
      const a = pickApp(args.join(' '));
      await Apps.open(a);
      say(`  Opening ${a.name}… (it opens in a window of its own)`);
      return undefined;
    }
    case 'list':
    case 'ls': {
      const all = Store.apps.list().sort((x, y) => x.name.localeCompare(y.name));
      if (!all.length) return say('\n  No Windows apps yet. Add one: tinted add <its installer or .exe>\n');
      const busy = new Set(Wine.bottles().filter((b) => Wine.busy(b)).map((b) => b.id));
      say('');
      for (const a of all) say(`  ${busy.has(a.bottle) ? c('●', '#5fd3b6') : c('○', '#a197aa')} ${a.name.padEnd(28)} ${c(`bottle ${a.bottle}`, '#a197aa')}`);
      say('');
      return undefined;
    }
    case 'close':
    case 'stop':
    case 'quit': {
      const b = pickBottle(args.join(' '));
      Wine.stop(b);
      say(`  Closed everything in ${b.name}.`);
      return undefined;
    }
    case 'remove':
    case 'rm': {
      const keep = !!flag(args, '--keep-bottle');
      const a = pickApp(args.join(' '));
      if (a.launcher) require('./mac').removeFromLaunchpad(a);
      const r = Apps.forget(a, { keepBottle: keep });
      say(`  Removed ${a.name}${r.bottleGone ? ' and its bottle' : ''}.`);
      return undefined;
    }
    case 'launchpad': {
      const off = !!flag(args, '--off');
      const a = pickApp(args.join(' '));
      if (off) { require('./mac').removeFromLaunchpad(a); return say(`  ${a.name} is out of Launchpad.`); }
      const made = require('./mac').addToLaunchpad(a);
      say(`  ${a.name} is in Launchpad and Spotlight now. (${made})`);
      return undefined;
    }
    case 'bottles': {
      const list = Wine.bottles();
      if (!list.length) return say('\n  No bottles yet. Each app you add gets one.\n');
      const apps = Store.apps.list();
      say('');
      for (const b of list) {
        say(`  ${c(b.name, '#f39ab2')} ${c(`(${b.id})`, '#a197aa')}  ${Wine.WINDOWS[b.windows] || b.windows} · sharp text ${b.sharp ? 'on' : 'off'} · ⌘ as Ctrl ${b.cmdIsCtrl ? 'on' : 'off'} · ⌥ as Alt ${b.optIsAlt ? 'on' : 'off'}`);
        const mine = apps.filter((a) => a.bottle === b.id).map((a) => a.name);
        say(`    ${mine.length ? mine.join(', ') : c('no apps', '#a197aa')}   ${c(b.dir, '#6c6074')}`);
      }
      say('');
      return undefined;
    }
    case 'set': {
      const b = pickBottle(args.shift());
      const patch = {};
      const yes = (v) => /^(on|yes|y|true|1)$/i.test(v);
      for (const kv of args) {
        const [k, v = ''] = kv.split('=');
        if (k === 'windows') patch.windows = v;
        else if (k === 'sharp' || k === 'retina') patch.sharp = yes(v);
        else if (k === 'cmd' || k === 'command') patch.cmdIsCtrl = yes(v);
        else if (k === 'option' || k === 'opt' || k === 'alt') patch.optIsAlt = yes(v);
        else if (k === 'name') patch.name = v;
        else throw new Error(`tinted doesn't know "${k}". It knows windows=, sharp=, cmd=, option=, name=`);
      }
      if (patch.windows && !(patch.windows in Wine.WINDOWS)) throw new Error(`Windows is one of: ${Object.keys(Wine.WINDOWS).join(', ')}`);
      await Wine.configure(b.id, patch);
      say(`  Changed ${b.name}.`);
      return undefined;
    }
    case 'tool': {
      const b = pickBottle(args.shift());
      say(`  Opening ${Wine.tool(b, (args.shift() || 'winecfg').toLowerCase())} for ${b.name}…`);
      return undefined;
    }
    case 'winecfg': case 'taskmgr': case 'regedit': case 'cmd': case 'explorer': case 'control': {
      const b = pickBottle(args.join(' '));
      say(`  Opening ${Wine.tool(b, cmd)} for ${b.name}…`);
      return undefined;
    }
    case 'log': {
      const b = pickBottle(args.join(' '));
      try { process.stdout.write(fs.readFileSync(Wine.logFile(b.id), 'utf8').split('\n').slice(-80).join('\n') + '\n'); } catch { say('  Nothing yet.'); }
      return undefined;
    }
    case 'rescan': {
      const b = pickBottle(args.join(' '));
      const found = Apps.rescan(b);
      say(found.length ? `  Found ${found.map((a) => a.name).join(', ')}.` : '  Nothing new.');
      return undefined;
    }
    case 'update': return update();
    case 'uninstall': return uninstall();
    default:
      // `tinted something.exe` adds it
      if (/\.(exe|msi)$/i.test(cmd) || /\.(exe|msi)$/i.test(argv.join(' '))) return main(['add', ...argv]);
      throw new Error(`tinted doesn't know "${cmd}". See what it can do: tinted help`);
  }
}

/** Get the newest tinted (the installer updates too): from the website, else from GitHub. */
function update() {
  const { spawnSync } = require('child_process');
  const site = 'https://djp7.pythonanywhere.com/tinted/install.sh';
  const gh = 'https://raw.githubusercontent.com/dpatel7-dev/tinted/main/install.sh';
  say(`  Updating tinted from ${site}`);
  const r = spawnSync('sh', ['-c', `s=$(curl -fsSL "${site}" 2>/dev/null) || { echo "  The website didn't answer, so this comes from GitHub instead." >&2; s=$(curl -fsSL "${gh}") || exit 1; }; printf '%s\\n' "$s" | sh`], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('The update didn\'t finish. The tinted you have still works.');
}

/**
 * Take tinted away: itself, its Mac apps and its command. Your Windows apps, their bottles
 * and Wine stay in ~/.tinted (install tinted again to use them; delete the folder to remove them).
 */
async function uninstall() {
  const root = Store.home();
  const Mac = require('./mac');
  // its window, if it's open
  try { const Server = require('./server'); const port = Server.runningPort(); if (port) await require('./local').ask(port, Server.secret(), 'quit', {}, Server.HEADER).catch(() => {}); } catch { /* not running */ }
  for (const a of Store.apps.list()) if (a.launcher) Mac.removeFromLaunchpad(a);
  try { if (!fs.readdirSync(Mac.appsFolder()).length) fs.rmdirSync(Mac.appsFolder()); } catch { /* not there */ }
  if (Wine.MAC) fs.rmSync(path.join(require('os').homedir(), 'Applications', 'Tinted.app'), { recursive: true, force: true });
  let launcher = '';
  try { launcher = fs.readFileSync(path.join(root, 'launcher'), 'utf8').trim(); } catch { /* not from the installer */ }
  fs.rmSync(path.join(root, 'app'), { recursive: true, force: true });
  fs.rmSync(path.join(root, 'node'), { recursive: true, force: true });
  fs.rmSync(path.join(root, 'launcher'), { force: true });
  if (launcher && /tinted$/.test(launcher)) fs.rmSync(launcher, { force: true });
  say(`  tinted is uninstalled. ${c(`Your Windows apps, their bottles and Wine are still in ${root}: install tinted again to use them, or delete that folder to remove them for good.`, '#a197aa')}`);
}

module.exports = { main, openWindow, ensureServer, HELP };
