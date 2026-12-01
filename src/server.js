'use strict';
// tinted's window: a small web server on this computer only (127.0.0.1, behind a
// secret address), which the window talks to. It starts when you open the window
// and stops by itself a while after the window closes (Windows apps keep running).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Store = require('./store');
const Wine = require('./wine');
const Apps = require('./apps');
const Mac = require('./mac');
const PE = require('./pe');
const Local = require('./local');
const Open = require('./open');
const pkg = require('../package.json');

const WEB = path.join(__dirname, '..', 'web');
const HEADER = 'x-tinted';
const secret = () => Local.secretIn(path.join(Store.home(), 'secret'));
const portFile = () => path.join(Store.home(), 'port');
const runningPort = () => { try { return Number(fs.readFileSync(portFile(), 'utf8')) || 0; } catch { return 0; } };

/** Things that take a while (getting Wine, installing an app), so the window can show how they're going. */
class Jobs {
  constructor() { this.list = []; }
  start(title, work) {
    const job = { id: crypto.randomBytes(4).toString('hex'), title, step: '', got: 0, total: 0, done: false, error: '', result: null, at: Date.now() };
    this.list.unshift(job);
    this.list = this.list.slice(0, 20);
    const step = (s) => Object.assign(job, s);
    Promise.resolve().then(() => work(step)).then((r) => { job.result = r || null; }).catch((e) => { job.error = e.message || String(e); }).finally(() => { job.done = true; job.ended = Date.now(); });
    return job;
  }
  busy() { return this.list.some((j) => !j.done); }
  view() { return this.list.filter((j) => !j.done || Date.now() - j.ended < 60000); }
}

/** An app as the window sees it. */
function view(a, base, running) {
  return { id: a.id, name: a.name, bottle: a.bottle, kind: a.kind, icon: a.icon ? `${base}/icon/${a.icon}` : '', used: a.used, added: a.added, launcher: !!a.launcher, running: running.has(a.bottle), company: (a.about && a.about.CompanyName) || '', version: (a.about && (a.about.ProductVersion || a.about.FileVersion)) || '' };
}

async function start({ port, idleMinutes = 0, log = () => {} } = {}) {
  const jobs = new Jobs();
  const sec = secret();
  const base = `/${sec}`;
  let last = Date.now();
  let server;
  const s0 = Store.settings.load();
  for (const p of port ? [port] : [s0.port, s0.port + 1, s0.port + 2, 0]) {
    try {
      server = await Local.serve({
        port: p, secret: sec, web: WEB, header: HEADER,
        config: () => ({ version: pkg.version, mac: Wine.MAC }),
        api: async (what, body) => { last = Date.now(); return api(what, body); },
        raw: (req, res, rest, url, send) => { last = Date.now(); return raw(req, res, rest, url, send); },
      });
      break;
    } catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
  }
  if (!server) throw new Error('tinted couldn\'t find a free port for its window.');
  fs.writeFileSync(portFile(), String(server.port));

  const need = (id) => { const a = Store.apps.get(id); if (!a) throw Object.assign(new Error('That app isn\'t in tinted any more.'), { status: 404 }); return a; };
  const needBottle = (id) => { const b = Wine.bottle(id); if (!b) throw Object.assign(new Error('That bottle isn\'t there any more.'), { status: 404 }); return b; };

  function state() {
    const bottles = Wine.bottles();
    const running = new Set(bottles.filter((b) => Wine.busy(b)).map((b) => b.id));
    const apps = Store.apps.list();
    return {
      version: pkg.version, mac: Wine.MAC, check: Wine.check(),
      apps: apps.map((a) => view(a, base, running)).sort((x, y) => x.name.localeCompare(y.name)),
      bottles: bottles.map((b) => ({ id: b.id, name: b.name, windows: b.windows, sharp: b.sharp, cmdIsCtrl: b.cmdIsCtrl, optIsAlt: b.optIsAlt, running: running.has(b.id), ready: b.ready, apps: apps.filter((a) => a.bottle === b.id).map((a) => a.id), created: b.created })),
      windows: Wine.WINDOWS, tools: Object.fromEntries(Object.entries(Wine.TOOLS).map(([k, t]) => [k, t.name])),
      jobs: jobs.view(),
    };
  }

  async function api(what, b) {
    switch (what) {
      case 'state': return state();
      case 'setup': {
        const j = jobs.list.find((x) => !x.done && x.kind === 'setup');
        if (j) return { job: j.id };
        const job = jobs.start('Getting Wine', (step) => Wine.install(step, { again: !!b.again }).then((rt) => ({ version: rt.version })));
        job.kind = 'setup';
        return { job: job.id };
      }
      case 'choose': return { file: Mac.chooseFile() };
      case 'inspect': {
        const file = String(b.file || '');
        if (!fs.existsSync(file)) throw new Error('That file isn\'t there any more.');
        const info = /\.exe$/i.test(file) ? PE.inspect(file) : null;
        const icon = info && info.icon ? `data:${info.icon.type === 'png' ? 'image/png' : 'image/x-icon'};base64,${info.icon.data.toString('base64')}` : '';
        return { file, name: info ? info.name : path.basename(file).replace(/\.\w+$/, ''), installer: Apps.looksLikeInstaller(file, info), icon, company: info && info.about.CompanyName || '', size: fs.statSync(file).size, msi: /\.msi$/i.test(file) };
      }
      case 'add': {
        const file = String(b.file || '');
        const job = jobs.start(`Adding ${b.name || path.basename(file)}`, (step) => Apps.add(file, { how: b.how, name: b.name, bottle: b.bottle }, step).then((r) => ({ added: r.added.map((a) => a.id), bottle: r.bottle.id })));
        return { job: job.id };
      }
      case 'open': { const a = need(b.id); await Apps.open(a); return { ok: true }; }
      case 'stop': { const a = b.id ? need(b.id) : null; const bt = needBottle(a ? a.bottle : b.bottle); Wine.stop(bt); return { ok: true }; }
      case 'rename': { need(b.id); const name = String(b.name || '').trim().slice(0, 60); if (!name) throw new Error('Give it a name.'); return { app: Store.apps.update(b.id, { name }) }; }
      case 'forget': { const a = need(b.id); if (a.launcher) Mac.removeFromLaunchpad(a); return Apps.forget(a, { keepBottle: !!b.keepBottle }); }
      case 'launchpad': { const a = need(b.id); return b.on === false ? { app: Mac.removeFromLaunchpad(a) } : { path: Mac.addToLaunchpad(a) }; }
      case 'reveal': {
        if (b.id) { const a = need(b.id); return { ok: Mac.reveal(fs.existsSync(a.target) ? a.target : Wine.bottlePath(a.bottle)) }; }
        const bt = needBottle(b.bottle);
        return { ok: Mac.reveal(path.join(bt.dir, 'drive_c')) };
      }
      case 'bottle': {
        const bt = needBottle(b.bottle);
        const job = jobs.start(`Changing ${bt.name}`, () => Wine.configure(bt.id, b.patch || {}).then((x) => ({ bottle: x.id })));
        job.kind = 'bottle';
        return { job: job.id };
      }
      case 'tool': return { opened: Wine.tool(needBottle(b.bottle), b.tool) };
      case 'rescan': return { added: Apps.rescan(needBottle(b.bottle)).map((a) => a.id) };
      case 'install-more': {
        // run another installer inside an app's bottle (a runtime it needs, or an add-on)
        const bt = needBottle(b.bottle);
        const job = jobs.start(`Installing into ${bt.name}`, (step) => Apps.add(String(b.file || ''), { how: 'install', bottle: bt.id }, step).then((r) => ({ added: r.added.map((a) => a.id) })));
        return { job: job.id };
      }
      case 'delete-bottle': {
        const bt = needBottle(b.bottle);
        for (const a of Store.apps.list().filter((x) => x.bottle === bt.id)) { if (a.launcher) Mac.removeFromLaunchpad(a); Apps.forget(a, { keepBottle: true }); }
        Wine.remove(bt.id);
        return { ok: true };
      }
      case 'log': {
        const f = Wine.logFile(needBottle(b.bottle).id);
        let text = '';
        try { text = fs.readFileSync(f, 'utf8'); } catch { /* none yet */ }
        return { text: text.split('\n').slice(-300).join('\n') };
      }
      case 'window': Open.openWindow(server.url, { width: 1180, height: 780 }); return { ok: true };
      case 'quit': setTimeout(() => close().then(() => { if (idleMinutes > 0) process.exit(0); }), 50); return { ok: true };
      default: throw Object.assign(new Error(`tinted doesn't know "${what}".`), { status: 404 });
    }
  }

  async function raw(req, res, rest, url, send) {
    const icon = /^\/icon\/([a-z0-9-]+\.(png|ico))$/.exec(rest);
    if (icon) {
      const f = path.join(Store.iconsDir(), icon[1]);
      if (!fs.existsSync(f)) { send(404, { error: 'no icon' }); return true; }
      send(200, fs.readFileSync(f), icon[2] === 'png' ? 'image/png' : 'image/x-icon');
      return true;
    }
    // a file dropped on the window: kept in ~/.tinted/downloads, then added like any other
    if (rest === '/upload') {
      if (req.method !== 'POST' || req.headers[HEADER] !== sec) { send(403, { error: 'not allowed' }); return true; }
      const name = path.basename(String(url.searchParams.get('name') || '')).replace(/[^\w .()+-]/g, '_');
      if (!/\.(exe|msi)$/i.test(name)) { send(400, { error: 'tinted opens .exe and .msi files.' }); return true; }
      const file = path.join(Store.dir('downloads'), name);
      const out = fs.createWriteStream(file);
      for await (const c of req) if (!out.write(c)) await new Promise((r) => out.once('drain', r));
      await new Promise((r) => out.end(r));
      send(200, { file });
      return true;
    }
    return false;
  }

  let timer = null;
  if (idleMinutes > 0) {
    timer = setInterval(() => {
      if (jobs.busy()) { last = Date.now(); return; }
      if (Date.now() - last > idleMinutes * 60000) { log('nobody has looked for a while: stopping (your Windows apps keep running)'); close().then(() => process.exit(0)); }
    }, 30000);
    timer.unref();
  }
  async function close() { if (timer) clearInterval(timer); await server.close(); try { if (runningPort() === server.port) fs.rmSync(portFile()); } catch { /* fine */ } }
  log(`tinted ${pkg.version}: its window is at ${server.url}`);
  return { url: server.url, port: server.port, secret: sec, api, jobs, close };
}

/** The address of tinted's window if it's running (null if it isn't). */
async function runningUrl() {
  const port = runningPort();
  if (!port || !(await Local.alive(port))) return null;
  return `http://127.0.0.1:${port}/${secret()}/`;
}

module.exports = { start, runningUrl, runningPort, secret, Jobs, HEADER };
