'use strict';
// tinted's tests: `npm test` (node --test). A pretend Wine stands in for the real one,
// so they run anywhere, quickly, and nothing Windows is ever run.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const F = require('./fixtures');

const box = F.sandbox();
process.env.TINTED_HOME = box.home;
process.env.TINTED_WINE = box.wine;
process.env.TINTED_APPS_FOLDER = path.join(box.root, 'Tinted Apps');

const Store = require('../src/store');
const PE = require('../src/pe');
const Lnk = require('../src/lnk');
const Wine = require('../src/wine');
const Apps = require('../src/apps');
const Server = require('../src/server');
const Rose = require('../src/rose');
const { UI, dropped } = require('../src/ui');
const Cli = require('../src/cli');

test.after(() => fs.rmSync(box.root, { recursive: true, force: true }));

const write = (name, data) => { const f = path.join(box.root, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };

// ── reading Windows programs ────────────────────────────────────────────────

test('a program\'s icon and name come out of it', () => {
  const f = write('dl/thing.exe', F.exe({ strings: { ProductName: 'Pebble Notes', CompanyName: 'Pebble Co', ProductVersion: '2.1' } }));
  const i = PE.inspect(f);
  assert.equal(i.name, 'Pebble Notes');
  assert.equal(i.about.CompanyName, 'Pebble Co');
  assert.equal(i.icon.type, 'png');
  assert.deepEqual(i.icon.data, F.png());
  assert.equal(i.bits, 32);
});

test('an old-style icon becomes a .ico with one picture in it', () => {
  const f = write('dl/old.exe', F.exe({ picture: F.bmpIcon(16), bits: 64 }));
  const i = PE.inspect(f);
  assert.equal(i.bits, 64);
  assert.equal(i.icon.type, 'ico');
  assert.equal(i.icon.data.readUInt16LE(2), 1); // an icon
  assert.equal(i.icon.data.readUInt16LE(4), 1); // with one picture
  assert.equal(i.icon.data[6], 16);
  assert.equal(i.icon.data.readUInt32LE(18), 22); // right after the header
});

test('an installer with gigabytes on the end: only the program part is read', () => {
  const f = write('dl/big-setup.exe', F.exe({ strings: { FileDescription: 'Big Setup' }, tail: Buffer.alloc(3 * 1024 * 1024, 7) }));
  const buf = PE.readImage(f);
  assert.ok(buf.length <= 64 * 1024, `read ${buf.length} bytes`); // not the 3 MB after it
  assert.equal(PE.inspect(f).name, 'Big');
});

test('things that aren\'t Windows programs are turned away', () => {
  assert.equal(PE.inspect(write('dl/notes.txt', 'hello')), null);
  assert.equal(PE.inspect(write('dl/fake.exe', Buffer.from('MZ but nothing else'))), null);
  assert.equal(PE.inspect(path.join(box.root, 'nowhere.exe')), null);
});

test('tidy names from file names', () => {
  assert.equal(PE.niceName('npp.8.6.Installer.x64.exe'), 'npp');
  assert.equal(PE.niceName('VLC-3.0.20-win64.exe'), 'VLC');
  assert.equal(PE.niceName('Paint_Setup.exe'), 'Paint');
  assert.equal(PE.niceName('x.exe', { ProductName: 'Example Setup' }), 'Example');
  assert.equal(PE.niceName('x.exe', { ProductName: 'setup', FileDescription: 'Krita' }), 'Krita');
});

test('shortcuts (.lnk) are read the way Windows writes them', () => {
  const l = Lnk.parse(Lnk.make({ target: 'C:\\Program Files\\Pebble\\pebble.exe', args: '--quiet', workdir: 'C:\\Program Files\\Pebble', icon: 'C:\\icon.ico' }));
  assert.equal(l.target, 'C:\\Program Files\\Pebble\\pebble.exe');
  assert.equal(l.args, '--quiet');
  assert.equal(l.workdir, 'C:\\Program Files\\Pebble');
  assert.equal(l.icon, 'C:\\icon.ico');
  assert.equal(Lnk.parse(Buffer.from('nope')), null);
});

// ── where things are kept ───────────────────────────────────────────────────

test('names become short ids that don\'t clash', () => {
  assert.equal(Store.slug('Pebble Notes!'), 'pebble-notes');
  assert.equal(Store.slug('Pebble Notes', ['pebble-notes']), 'pebble-notes-2');
  assert.match(Store.slug('★★★'), /^[a-z0-9-]+$/);
});

test('the app list: add, find, change, remove', () => {
  const a = Store.apps.add({ name: 'Scratch Pad', bottle: 'x', target: '/x.exe', kind: 'exe' });
  assert.equal(Store.apps.get(a.id).name, 'Scratch Pad');
  assert.equal(Store.apps.find('scratch').id, a.id);
  Store.apps.update(a.id, { name: 'Scratch' });
  assert.equal(Store.apps.get(a.id).name, 'Scratch');
  Store.apps.remove(a.id);
  assert.equal(Store.apps.get(a.id), null);
});

// ── Wine ────────────────────────────────────────────────────────────────────

test('Mac paths as Windows sees them, and back', () => {
  assert.equal(Wine.toWindows('/Users/me/Downloads/a b.exe'), 'Z:\\Users\\me\\Downloads\\a b.exe');
  assert.deepEqual(Wine.commandFor('/d/x.msi'), ['msiexec', '/i', 'Z:\\d\\x.msi']);
  assert.deepEqual(Wine.commandFor('/d/x.lnk'), ['start', '/unix', '/d/x.lnk']);
  assert.deepEqual(Wine.commandFor('/d/x.bat'), ['cmd', '/c', 'Z:\\d\\x.bat']);
  assert.deepEqual(Wine.commandFor('/d/x.exe'), ['/d/x.exe']);
});

test('a bottle\'s settings, as registry lines', () => {
  const reg = Wine.regFor({ windows: 'win7', sharp: true, cmdIsCtrl: false, optIsAlt: true });
  assert.match(reg, /^REGEDIT4\r\n/);
  assert.match(reg, /"Version"="win7"/);
  assert.match(reg, /"RetinaMode"="y"/);
  assert.match(reg, /"LeftCommandIsCtrl"="n"/);
  assert.match(reg, /"RightOptionIsAlt"="y"/);
  assert.match(reg, /"LogPixels"=dword:000000c0/);
  assert.match(Wine.regFor({ windows: 'nonsense' }), /"Version"="win10"/);
});

test('the pretend Wine is found and ready', () => {
  const k = Wine.check();
  assert.equal(k.wine.version, '10.0');
  assert.equal(k.wine.from, 'TINTED_WINE');
  assert.ok(k.ready, k.problem);
  assert.equal(Wine.runtime().server, box.server);
});

let pebble;
test('adding an installer: a bottle, then the app it installed (not its uninstaller)', async () => {
  const steps = [];
  const f = write('Downloads/PebbleSetup.exe', F.exe({ strings: { ProductName: 'Pebble Notes Setup', CompanyName: 'Pebble Co' } }));
  assert.ok(Apps.looksLikeInstaller(f));
  const r = await Apps.add(f, {}, (s) => steps.push(s.step));
  assert.equal(r.added.length, 1);
  pebble = r.added[0];
  assert.equal(pebble.name, 'Pebble Notes');
  assert.equal(pebble.about.CompanyName, 'Pebble Co');
  assert.match(pebble.icon, /\.png$/);
  assert.ok(fs.existsSync(path.join(Store.iconsDir(), pebble.icon)));
  assert.ok(steps.some((s) => /Making a Windows/.test(s)));
  const b = Wine.bottle(r.bottle.id);
  assert.ok(b.ready);
  assert.equal(b.windows, 'win10');
  assert.match(fs.readFileSync(path.join(b.dir, 'applied.reg'), 'utf8'), /"LeftCommandIsCtrl"="y"/);
  // the Start-menu and desktop shortcuts are the same app: once
  assert.equal(Apps.shortcuts(b).filter((s) => /Pebble Notes/.test(s.name)).length, 1);
  assert.equal(Apps.programOf(b, pebble), path.join(b.dir, 'drive_c', 'Program Files', 'Pebble', 'pebble.exe'));
});

test('opening an app runs it in its bottle', async () => {
  const r = await Apps.open(pebble);
  assert.ok(r.pid > 0);
  await new Promise((done) => setTimeout(done, 400));
  const said = fs.readFileSync(path.join(Wine.bottlePath(pebble.bottle), 'fake-wine.log'), 'utf8');
  assert.ok(said.includes(JSON.stringify(['start', '/unix', pebble.target])), said);
  assert.ok(Store.apps.get(pebble.id).used > 0);
});

test('a Windows path in a bottle finds the real file, in any case', () => {
  const b = Wine.bottle(pebble.bottle);
  assert.equal(Wine.fromWindows(b, 'c:\\PROGRAM FILES\\pebble\\PEBBLE.EXE'), path.join(b.dir, 'drive_c', 'Program Files', 'Pebble', 'pebble.exe'));
  assert.equal(Wine.fromWindows(b, 'C:\\nope\\x.exe'), null);
  assert.equal(Wine.fromWindows(b, 'not a path'), null);
});

test('changing a bottle puts the change in its registry', async () => {
  const b = await Wine.configure(pebble.bottle, { windows: 'win7', sharp: true, nonsense: 1 });
  assert.equal(b.windows, 'win7');
  assert.equal(b.sharp, true);
  assert.equal(b.nonsense, undefined);
  assert.match(fs.readFileSync(path.join(b.dir, 'applied.reg'), 'utf8'), /"Version"="win7"[\s\S]*"RetinaMode"="y"/);
});

test('adding the app itself: its folder comes along into the bottle', async () => {
  const dir = path.join(box.root, 'Games', 'Tiles');
  write('Games/Tiles/tiles.exe', F.exe({ strings: { FileDescription: 'Tiles' } }));
  write('Games/Tiles/tiles.dll', 'a library it needs');
  const r = await Apps.add(path.join(dir, 'tiles.exe'), { how: 'open' });
  const app = r.added[0];
  assert.equal(app.name, 'Tiles');
  assert.ok(app.target.startsWith(path.join(r.bottle.dir, 'drive_c')));
  assert.ok(fs.existsSync(path.join(path.dirname(app.target), 'tiles.dll')));
  // one sitting in Downloads comes alone
  const lone = await Apps.add(write('Downloads/solo.exe', F.exe({ strings: { ProductName: 'Solo' } })), { how: 'open' });
  assert.deepEqual(fs.readdirSync(path.dirname(lone.added[0].target)), ['solo.exe']);
});

test('installing more into a bottle, then finding new apps in it', async () => {
  const b = Wine.bottle(pebble.bottle);
  const menu = path.join(b.dir, 'drive_c/users/me/AppData/Roaming/Microsoft/Windows/Start Menu/Programs');
  fs.writeFileSync(path.join(b.dir, 'drive_c/Program Files/Pebble/sketch.exe'), F.exe({ strings: { ProductName: 'Pebble Sketch' } }));
  fs.writeFileSync(path.join(menu, 'Pebble Sketch.lnk'), Lnk.make({ target: 'C:\\Program Files\\Pebble\\sketch.exe' }));
  fs.writeFileSync(path.join(menu, 'Pebble Help.lnk'), Lnk.make({ target: 'C:\\x.chm' }));
  const found = Apps.rescan(b);
  assert.deepEqual(found.map((a) => a.name), ['Pebble Sketch']);
  assert.deepEqual(Apps.rescan(b), []);
});

test('not-Windows files are turned away when adding', async () => {
  await assert.rejects(Apps.add(write('dl/song.mp3', 'x')), /isn't a Windows program/);
  await assert.rejects(Apps.add(write('dl/broken.exe', 'MZ')), /doesn't look like a Windows program/);
  await assert.rejects(Apps.add(path.join(box.root, 'gone.exe')), /no file/);
});

test('removing the last app in a bottle takes the bottle too', () => {
  const apps = Store.apps.list().filter((a) => a.bottle === pebble.bottle);
  assert.equal(apps.length, 2);
  assert.equal(Apps.forget(apps[0]).bottleGone, false);
  assert.ok(Wine.bottle(pebble.bottle));
  assert.equal(Apps.forget(apps[1]).bottleGone, true);
  assert.equal(Wine.bottle(pebble.bottle), null);
});

// ── the window's server ─────────────────────────────────────────────────────

test('the window: only with its secret, and it answers what the page asks', async () => {
  const s = await Server.start({ port: 0 });
  try {
    const base = `http://127.0.0.1:${s.port}/${s.secret}`;
    const call = (what, body, header = s.secret) => fetch(`${base}/api/${what}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-tinted': header }, body: JSON.stringify(body || {}) });
    // the page has its secret and the version in it
    const page = await (await fetch(`${base}/`)).text();
    assert.ok(page.includes(`"secret":"${s.secret}"`));
    assert.ok(page.includes('"version":"1.0.0"'));
    assert.equal((await fetch(`http://127.0.0.1:${s.port}/wrong/`)).status, 404);
    assert.equal((await call('state', {}, 'nope')).status, 403);
    // the state
    const st = await (await call('state')).json();
    assert.ok(st.check.ready);
    assert.ok(st.apps.length >= 2);
    const tiles = st.apps.find((a) => a.name === 'Tiles');
    assert.ok(tiles.icon.startsWith(`/${s.secret}/icon/`));
    assert.equal((await fetch(`http://127.0.0.1:${s.port}${tiles.icon}`)).headers.get('content-type'), 'image/png');
    assert.equal(st.windows.win11, 'Windows 11');
    assert.equal(st.tools.winecfg, 'Windows settings');
    // looking at a file before adding it
    const f = write('Downloads/Krita-5.2-setup.exe', F.exe({ strings: { ProductName: 'Krita', CompanyName: 'Krita Foundation' } }));
    const info = await (await call('inspect', { file: f })).json();
    assert.equal(info.name, 'Krita');
    assert.equal(info.installer, true);
    assert.match(info.icon, /^data:image\/png;base64,/);
    // dropping a file on the window
    const up = await fetch(`${base}/upload?name=${encodeURIComponent('../../evil name.exe')}`, { method: 'POST', headers: { 'x-tinted': s.secret }, body: F.exe() });
    const { file } = await up.json();
    assert.equal(path.dirname(file), path.join(box.home, 'downloads'));
    assert.equal(path.basename(file), 'evil name.exe');
    assert.equal((await fetch(`${base}/upload?name=a.exe`, { method: 'POST', body: 'x' })).status, 403);
    assert.equal((await fetch(`${base}/upload?name=a.sh`, { method: 'POST', headers: { 'x-tinted': s.secret }, body: 'x' })).status, 400);
    // adding runs as a job the page can follow
    const { job } = await (await call('add', { file: f, how: 'install' })).json();
    let j;
    for (let i = 0; i < 100; i++) { j = (await (await call('state')).json()).jobs.find((x) => x.id === job); if (j.done) break; await new Promise((r) => setTimeout(r, 50)); }
    assert.equal(j.error, '');
    assert.equal(j.result.added.length, 1);
    // renaming, and things that aren't there
    const id = j.result.added[0];
    assert.equal((await (await call('rename', { id, name: '  Paint  ' })).json()).app.name, 'Paint');
    assert.equal((await call('rename', { id: 'nope', name: 'x' })).status, 404);
    assert.equal((await call('whatever')).status, 404);
    const log = await (await call('log', { bottle: j.result.bottle })).json();
    assert.equal(typeof log.text, 'string');
  } finally { await s.close(); }
});

test('only 127.0.0.1 or localhost by name (no other names pointing here)', async () => {
  const s = await Server.start({ port: 0 });
  try {
    const http = require('http');
    const status = await new Promise((done) => http.get({ host: '127.0.0.1', port: s.port, path: `/${s.secret}/`, headers: { host: 'evil.example:80' } }, (r) => { r.resume(); done(r.statusCode); }));
    assert.equal(status, 403);
  } finally { await s.close(); }
});

// ── Rosé, the terminal and the command line ─────────────────────────────────

test('Rosé is the same in the window as in the terminal', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'rose.js'), 'utf8'), sandbox);
  const W = sandbox.window.ROSE;
  assert.deepEqual([...W.BIG], Rose.BIG);
  assert.deepEqual([...W.BLINK], Rose.BLINK);
  assert.deepEqual({ ...W.INK }, Rose.INK);
  assert.equal(W.TINTS.length, Rose.TINTS.length);
  // every row the same width, every colour known
  for (const pic of [Rose.BIG, Rose.SMALL, Rose.BLINK]) {
    assert.equal(new Set(pic.map((r) => r.length)).size, 1);
    for (const ch of pic.join('')) assert.ok(ch === '.' || ch in Rose.INK, ch);
  }
});

test('a path dragged into the terminal is read back as a path', () => {
  assert.equal(dropped("'/Users/me/My Setup.exe' "), '/Users/me/My Setup.exe');
  assert.equal(dropped('/Users/me/My\\ Setup\\ \\(1\\).exe'), '/Users/me/My Setup (1).exe');
  assert.equal(dropped('"/tmp/a.exe"'), '/tmp/a.exe');
});

test('the terminal draws its list without a terminal attached', () => {
  const ui = new UI();
  const lines = ui.screen(110, 32);
  assert.equal(lines.length, 32);
  const text = require('../src/ansi').strip(lines.join('\n'));
  assert.match(text, /tinted 1\.0\.0/);
  assert.match(text, /Wine 10\.0/);
  assert.match(text, /Tiles/);
  assert.match(text, /\+ Add a Windows app/);
  ui.mode = 'add'; ui.field = '/Users/me/Downloads/Setup.exe';
  assert.match(require('../src/ansi').strip(ui.screen(110, 32).join('\n')), /Drag the \.exe or \.msi here/);
});

test('the command line knows its words', async () => {
  assert.match(Cli.HELP, /tinted add/);
  let said = '';
  const was = process.stdout.write;
  process.stdout.write = (s) => { said += s; return true; };
  try { await Cli.main(['--version']); await Cli.main(['list']); await Cli.main(['bottles']); } finally { process.stdout.write = was; }
  assert.match(said, /tinted 1\.0\.0/);
  assert.match(said, /Tiles/);
});

// ── getting Wine (last: it changes which Wine the tests use) ────────────────

test('getting Wine: the newest stable build, unpacked into ~/.tinted/wine', async () => {
  const { execFileSync } = require('child_process');
  // a pretend release, shaped like Gcenx's: wine-stable-X-osx64.tar.xz with a Wine app inside
  const pack = path.join(box.root, 'pack');
  const bin = path.join(pack, 'Wine Stable.app', 'Contents', 'Resources', 'wine', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.copyFileSync(box.wine, path.join(bin, 'wine')); fs.chmodSync(path.join(bin, 'wine'), 0o755);
  fs.copyFileSync(box.server, path.join(bin, 'wineserver')); fs.chmodSync(path.join(bin, 'wineserver'), 0o755);
  const archive = path.join(box.root, 'wine-stable-10.0-osx64.tar.xz');
  execFileSync('tar', ['-cJf', archive, '-C', pack, 'Wine Stable.app']);
  const data = fs.readFileSync(archive);
  const releases = [
    { published_at: '2026-11-01', assets: [{ name: 'wine-devel-10.9-osx64.tar.xz', browser_download_url: 'https://example.test/devel', size: 1 }] },
    { published_at: '2026-10-01', assets: [{ name: 'wine-stable-10.0-osx64.tar.xz', browser_download_url: 'https://example.test/stable', size: data.length }] },
  ];
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    if (/releases/.test(url)) return new Response(JSON.stringify(releases), { status: 200 });
    if (url.endsWith('/stable')) return new Response(data, { status: 200, headers: { 'content-length': String(data.length) } });
    return new Response('no', { status: 404 });
  };
  const was = process.env.TINTED_WINE;
  delete process.env.TINTED_WINE;
  process.env.TINTED_WINE_RELEASES = 'https://example.test/releases';
  try {
    const steps = [];
    const rt = await Wine.install((s) => steps.push(s), { fetchImpl, again: true });
    assert.equal(rt.from, 'tinted');
    assert.equal(rt.version, '10.0');
    assert.ok(rt.wine.startsWith(path.join(box.home, 'wine', 'wine-stable-10.0-osx64')));
    assert.equal(Store.settings.load().wine, rt.wine);
    assert.ok(steps.some((s) => s.total === data.length));
    assert.deepEqual(asked, ['https://example.test/releases', 'https://example.test/stable']);
    assert.deepEqual(fs.readdirSync(Store.wineDir()), ['wine-stable-10.0-osx64']); // nothing half-done left
    // already there: nothing downloaded again
    asked.length = 0;
    await Wine.install(() => {}, { fetchImpl });
    assert.deepEqual(asked, []);
  } finally {
    process.env.TINTED_WINE = was;
    delete process.env.TINTED_WINE_RELEASES;
  }
});

test('uninstalling takes tinted away but keeps your apps and bottles', async () => {
  const bin = path.join(box.root, 'bin', 'tinted');
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.writeFileSync(bin, '#!/bin/sh\n');
  fs.writeFileSync(path.join(box.home, 'launcher'), bin + '\n');
  fs.mkdirSync(path.join(box.home, 'app', 'bin'), { recursive: true });
  const before = Store.apps.list().length;
  let said = '';
  const was = process.stdout.write;
  process.stdout.write = (s) => { said += s; return true; };
  try { await Cli.main(['uninstall']); } finally { process.stdout.write = was; }
  assert.match(said, /uninstalled/);
  assert.ok(!fs.existsSync(bin));
  assert.ok(!fs.existsSync(path.join(box.home, 'app')));
  assert.ok(!fs.existsSync(path.join(box.home, 'launcher')));
  assert.equal(Store.apps.list().length, before);
  assert.ok(Wine.bottles().length > 0);
});
