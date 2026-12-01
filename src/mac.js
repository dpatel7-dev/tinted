'use strict';
// tinted on a Mac: Windows apps in Launchpad, choosing a file, and showing things in Finder.
//
// "Add to Launchpad" makes a small Mac app for a Windows app, in ~/Applications/Tinted Apps.
// It has the Windows app's own icon and opens it through tinted, so you can keep it in
// the Dock, find it with Spotlight, or open it from Launchpad like any Mac app. Nothing
// here needs an administrator: it's all in your home folder.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const Store = require('./store');

const MAC = process.platform === 'darwin';
const SCRIPT = path.join(__dirname, '..', 'bin', 'tinted.js');
const appsFolder = () => process.env.TINTED_APPS_FOLDER || path.join(os.homedir(), 'Applications', 'Tinted Apps');
const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;
const safe = (s) => String(s).replace(/[/:]+/g, '-').replace(/^\.+/, '').trim().slice(0, 60) || 'Windows app';

/** The Node.js and tinted that the little Mac apps should call (tinted's own launcher if there is one). */
function command() {
  try {
    const l = fs.readFileSync(path.join(Store.home(), 'launcher'), 'utf8').trim();
    if (l && fs.existsSync(l)) return q(l);
  } catch { /* installed some other way */ }
  return `${q(process.execPath)} ${q(SCRIPT)}`;
}

function plist({ name, id, exec, icon }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleName</key><string>${x(name)}</string>
	<key>CFBundleDisplayName</key><string>${x(name)}</string>
	<key>CFBundleIdentifier</key><string>dev.dpatel7.tinted.${x(id)}</string>
	<key>CFBundleExecutable</key><string>${x(exec)}</string>
	<key>CFBundlePackageType</key><string>APPL</string>
	<key>CFBundleVersion</key><string>1</string>
	${icon ? `<key>CFBundleIconFile</key><string>${x(icon)}</string>` : ''}
	<key>LSUIElement</key><true/>
	<key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`;
}

/** An icon file Macs understand (.icns), from a .png or .ico. Needs sips (every Mac has it). */
function icns(from, to) {
  if (!MAC || !from || !fs.existsSync(from)) return false;
  const png = `${to}.png`;
  const a = spawnSync('sips', ['-s', 'format', 'png', '-z', '512', '512', from, '--out', png], { stdio: 'ignore', timeout: 20000 });
  if (a.status !== 0) return false;
  const b = spawnSync('sips', ['-s', 'format', 'icns', png, '--out', to], { stdio: 'ignore', timeout: 20000 });
  fs.rmSync(png, { force: true });
  return b.status === 0 && fs.existsSync(to);
}

/** Make a Mac app (folder) that runs a shell line. Returns its path. */
function bundle(where, { name, id, line, icon }) {
  const app = path.join(where, `${safe(name)}.app`);
  fs.rmSync(app, { recursive: true, force: true });
  const macos = path.join(app, 'Contents', 'MacOS');
  const res = path.join(app, 'Contents', 'Resources');
  fs.mkdirSync(macos, { recursive: true });
  fs.mkdirSync(res, { recursive: true });
  const exec = 'run';
  fs.writeFileSync(path.join(macos, exec), `#!/bin/sh\n# Made by tinted. Opens through tinted, so it always uses the app's own bottle.\nexport LC_ALL=en_US.UTF-8 LANG=en_US.UTF-8\nexec ${line} >/dev/null 2>&1\n`, { mode: 0o755 });
  const hasIcon = icon && icns(icon, path.join(res, 'icon.icns'));
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), plist({ name, id, exec, icon: hasIcon ? 'icon.icns' : '' }));
  // ask Finder and Launchpad to look again, so the icon shows straight away
  if (MAC) spawnSync('touch', [app]);
  return app;
}

/** A Mac app for one Windows app (Launchpad, Spotlight, the Dock). */
function addToLaunchpad(app) {
  if (!MAC) throw new Error('Launchpad is on Macs. On Linux, run it with: tinted open "' + app.name + '"');
  const icon = app.icon ? path.join(Store.iconsDir(), app.icon) : null;
  const made = bundle(appsFolder(), { name: app.name, id: app.id, line: `${command()} open ${q(app.id)}`, icon });
  Store.apps.update(app.id, { launcher: made });
  return made;
}

function removeFromLaunchpad(app) {
  if (app.launcher && app.launcher.startsWith(appsFolder())) fs.rmSync(app.launcher, { recursive: true, force: true });
  return Store.apps.update(app.id, { launcher: '' });
}

/** tinted itself as a Mac app (~/Applications/Tinted.app): opens tinted's window. */
function mainApp(iconFile) {
  if (!MAC) return null;
  return bundle(path.join(os.homedir(), 'Applications'), { name: 'Tinted', id: 'app', line: `${command()} window`, icon: iconFile });
}

/** macOS's own "choose a file" box, for a Windows program. Returns the path, or '' if you cancel. */
function chooseFile() {
  if (!MAC) return '';
  const r = spawnSync('osascript', ['-e', 'try', '-e', 'set f to choose file with prompt "Choose a Windows app or its installer (.exe or .msi)" of type {"exe", "msi", "com.microsoft.windows-executable", "com.microsoft.msi-installer", "public.data"}', '-e', 'return POSIX path of f', '-e', 'on error', '-e', 'return ""', '-e', 'end try'], { encoding: 'utf8', timeout: 10 * 60000 });
  return String(r.stdout || '').trim();
}

/** Show a file or folder in Finder (or the file manager). */
function reveal(p) {
  if (MAC) return spawnSync('open', fs.statSync(p).isDirectory() ? [p] : ['-R', p]).status === 0;
  return spawnSync('xdg-open', [fs.statSync(p).isDirectory() ? p : path.dirname(p)], { stdio: 'ignore' }).status === 0;
}

module.exports = { addToLaunchpad, removeFromLaunchpad, mainApp, chooseFile, reveal, bundle, icns, appsFolder, plist, MAC };
