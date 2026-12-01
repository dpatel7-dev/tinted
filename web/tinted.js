// tinted's window: your Windows apps, their bottles, and adding new ones.
(function () {
  'use strict';
  const C = JSON.parse(document.getElementById('config').textContent);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = (what, body) => fetch(C.base + '/api/' + what, { method: 'POST', headers: { 'content-type': 'application/json', 'x-tinted': C.secret }, body: JSON.stringify(body || {}) })
    .then((r) => r.json().then((j) => { if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; }));

  let S = null; // the latest state
  let view = 'apps';
  let picked = null; // the app in the inspector
  const seenJobs = new Set(), fresh = new Set(), tints = new Map(), opening = new Map();
  let dismissed = new Set();

  // ── Rosé, in the corner and on the welcome ───────────────────────────────
  let tint = 0, blink = false;
  function drawRose() {
    if (!window.ROSE) return;
    const ink = ROSE.TINTS[tint];
    for (const id of ['rose', 'roseBig']) { const c = $(id); if (c && c.offsetParent !== null) ROSE.draw(c, blink ? ROSE.BLINK : ROSE.BIG, ink); }
  }
  setInterval(() => { blink = true; drawRose(); setTimeout(() => { blink = false; drawRose(); }, 160); }, 5200);
  setInterval(() => { tint = (tint + 1) % ROSE.TINTS.length; drawRose(); }, 11000);

  // ── each app's tile takes the colour of its own icon ─────────────────────
  function tintOf(app, img) {
    if (tints.has(app.id)) return tints.get(app.id);
    try {
      const c = document.createElement('canvas'); c.width = c.height = 12;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, 12, 12);
      const d = g.getImageData(0, 0, 12, 12).data;
      let r = 0, gr = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 128) continue;
        const max = Math.max(d[i], d[i + 1], d[i + 2]), min = Math.min(d[i], d[i + 1], d[i + 2]);
        const w = 1 + (max - min) / 40; // colourful pixels count more than greys
        r += d[i] * w; gr += d[i + 1] * w; b += d[i + 2] * w; n += w;
      }
      if (!n) return null;
      const col = `rgb(${Math.round(r / n)},${Math.round(gr / n)},${Math.round(b / n)})`;
      tints.set(app.id, col);
      return col;
    } catch (e) { return null; }
  }
  // apps without an icon: a colour from their name, from the panes' colours
  const PANES = ['#e46f90', '#e59a3e', '#8a73e6', '#3fb3a4', '#c0679e', '#5f8fe0'];
  const nameTint = (name) => PANES[[...String(name)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % PANES.length];

  function plate(app, big) {
    const el = document.createElement('div');
    el.className = big ? 'iconBig' : 'plate';
    el.style.setProperty('--tint', tints.get(app.id) || nameTint(app.name));
    if (app.icon) {
      const img = new Image();
      img.alt = '';
      img.onload = () => {
        if (img.naturalWidth && img.naturalWidth <= 32) img.classList.add('tiny');
        const t = tintOf(app, img);
        if (t) { el.style.setProperty('--tint', t); if (el.parentElement && el.parentElement.classList.contains('tile')) el.parentElement.style.setProperty('--tint', t); }
        if (picked && picked.id === app.id) $('inspIcon').style.setProperty('--tint', t);
      };
      img.onerror = () => { el.innerHTML = `<span class="letter">${esc(app.name[0] || '?')}</span>`; };
      img.src = app.icon;
      el.appendChild(img);
    } else el.innerHTML = `<span class="letter">${esc((app.name || '?')[0].toUpperCase())}</span>`;
    return el;
  }

  // ── drawing it all ───────────────────────────────────────────────────────
  function render() {
    if (!S) return;
    const k = S.check;
    // Wine
    const pill = $('wine');
    pill.hidden = false;
    pill.classList.toggle('warn', !k.ready);
    $('wineText').textContent = k.ready ? `Wine ${k.wine.version}` : k.wine ? 'Wine needs attention' : 'No Wine yet';
    const settingUp = S.jobs.some((j) => j.kind === 'setup' && !j.done);
    $('setup').hidden = k.ready;
    if (!k.ready) {
      $('rosetta').hidden = !(k.appleChip && !k.rosetta);
      $('getWine').hidden = !!k.wine && !k.rosetta; // Wine is here: it only needs Rosetta
      $('getWine').disabled = settingUp;
      $('getWine').textContent = settingUp ? 'Getting Wine…' : k.wine ? 'Get Wine again' : 'Get Wine';
      if (k.wine && k.rosetta) $('setupText').textContent = k.problem;
      if (!S.mac && !k.wine) { $('setupText').innerHTML = 'tinted runs Windows apps with <b>Wine</b>. On Linux, install it with your package manager (like <code>sudo apt install wine</code>), then come back.'; $('getWine').hidden = true; $('setupNote').hidden = true; }
    }
    $('addBtn').disabled = !k.ready;
    // the two views
    for (const b of document.querySelectorAll('#views button')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    $('appsView').hidden = view !== 'apps' || (!k.ready && !S.apps.length); // nothing to add to until Wine is here
    $('bottlesView').hidden = view !== 'bottles';
    renderApps();
    renderBottles();
    renderJobs();
    if (picked) { const now = S.apps.find((a) => a.id === picked.id); if (now) { picked = now; fillInspector(); } else closeInspector(); }
    drawRose();
  }

  function renderApps() {
    const grid = $('grid');
    $('empty').hidden = S.apps.length > 0;
    const want = S.apps.map((a) => `${a.id}|${a.name}|${a.icon}|${a.running}|${picked && picked.id === a.id}`).join('\n');
    if (grid.dataset.was === want) return;
    grid.dataset.was = want;
    grid.textContent = '';
    for (const a of S.apps) {
      const li = document.createElement('li');
      li.className = 'cell';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tile' + (fresh.has(a.id) ? ' new' : '') + (opening.has(a.id) ? ' opening' : '');
      b.title = `Open ${a.name}`;
      if (tints.has(a.id)) b.style.setProperty('--tint', tints.get(a.id));
      if (picked && picked.id === a.id) b.setAttribute('aria-current', 'true');
      b.appendChild(plate(a));
      const name = document.createElement('span'); name.className = 'name'; name.textContent = a.name; b.appendChild(name);
      if (a.running) { const dot = document.createElement('i'); dot.className = 'run'; dot.title = 'Open'; b.appendChild(dot); }
      b.onclick = () => openApp(a, b);
      b.oncontextmenu = (e) => { e.preventDefault(); inspect(a); };
      const info = document.createElement('button');
      info.type = 'button'; info.className = 'info'; info.setAttribute('aria-label', `About ${a.name}`);
      info.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>';
      info.onclick = (e) => { e.stopPropagation(); inspect(a); };
      li.append(b, info);
      grid.appendChild(li);
    }
    fresh.clear();
  }

  function openApp(a, tile) {
    opening.set(a.id, Date.now());
    tile.classList.remove('opening'); void tile.offsetWidth; tile.classList.add('opening');
    api('open', { id: a.id }).then(() => setTimeout(poll, 2500)).catch((e) => toast(`${a.name} didn’t open`, e.message, true)).finally(() => setTimeout(() => opening.delete(a.id), 2800));
  }

  // ── one app ──────────────────────────────────────────────────────────────
  function inspect(a) { picked = a; $('inspector').hidden = false; fillInspector(true); $('grid').dataset.was = ''; renderApps(); }
  function closeInspector() { picked = null; $('inspector').hidden = true; if (S) { $('grid').dataset.was = ''; renderApps(); } }
  function fillInspector(again) {
    const a = picked;
    if (again) {
      const old = $('inspIcon'), p = plate(a, true); p.id = 'inspIcon'; old.replaceWith(p);
      $('inspName').value = a.name;
    }
    const b = S.bottles.find((x) => x.id === a.bottle);
    $('inspWho').textContent = [a.company, a.version && `version ${a.version}`].filter(Boolean).join(' · ') || 'A Windows app';
    $('inspOpen').textContent = a.running ? 'Open again' : 'Open';
    $('inspClose2').hidden = !a.running;
    $('inspLaunch').hidden = !S.mac;
    $('inspLaunchpad').checked = !!a.launcher;
    const shared = b ? b.apps.length - 1 : 0;
    $('inspFacts').innerHTML = `<dt>Bottle</dt><dd>${esc(b ? b.name : a.bottle)}${shared > 0 ? ` <span class="small">(with ${shared} more)</span>` : ''}</dd>`
      + (b ? `<dt>Acts like</dt><dd>${esc(S.windows[b.windows] || b.windows)}</dd>` : '')
      + `<dt>Added</dt><dd>${new Date(a.added).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</dd>`
      + (a.used ? `<dt>Last opened</dt><dd>${new Date(a.used).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</dd>` : '');
  }
  $('inspClose').onclick = closeInspector;
  $('inspOpen').onclick = () => { const t = [...document.querySelectorAll('.tile')].find((x) => x.title === `Open ${picked.name}`); openApp(picked, t || document.createElement('i')); };
  $('inspClose2').onclick = () => api('stop', { id: picked.id }).then(poll).catch((e) => toast('Couldn’t close it', e.message, true));
  $('inspName').onchange = () => api('rename', { id: picked.id, name: $('inspName').value }).then(poll).catch((e) => { toast('Couldn’t rename it', e.message, true); $('inspName').value = picked.name; });
  $('inspName').onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
  $('inspLaunchpad').onchange = (e) => api('launchpad', { id: picked.id, on: e.target.checked }).then(() => { toast(e.target.checked ? `${picked.name} is in Launchpad` : `${picked.name} is out of Launchpad`, e.target.checked ? 'Find it with Spotlight too, or drag it to the Dock from ~/Applications/Tinted Apps.' : ''); poll(); }).catch((er) => { e.target.checked = !e.target.checked; toast('Couldn’t do that', er.message, true); });
  $('inspFiles').onclick = () => api('reveal', { id: picked.id });
  $('inspBottle').onclick = () => { const id = picked.bottle; closeInspector(); view = 'bottles'; render(); const el = document.querySelector(`[data-bottle="${CSS.escape(id)}"]`); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  $('inspRemove').onclick = () => {
    const a = picked, b = S.bottles.find((x) => x.id === a.bottle), alone = !b || b.apps.length <= 1;
    ask(`Remove ${a.name}?`, alone ? 'Its bottle goes too, with everything the app saved in it (its settings and any files kept inside). Files elsewhere on your Mac stay.' : 'It comes off the list. Its bottle stays, because other apps use it.', 'Remove')
      .then((ok) => ok && api('forget', { id: a.id }).then(() => { closeInspector(); poll(); toast(`Removed ${a.name}`); }));
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('inspector').hidden && !document.querySelector('dialog[open]')) closeInspector(); });

  // ── bottles ──────────────────────────────────────────────────────────────
  function renderBottles() {
    const ul = $('bottles');
    const want = JSON.stringify(S.bottles) + JSON.stringify(S.apps.map((a) => [a.id, a.icon]));
    if (ul.dataset.was === want || ul.contains(document.activeElement) || ul.querySelector('details[open]')) return;
    ul.dataset.was = want;
    ul.textContent = '';
    if (!S.bottles.length) { ul.innerHTML = '<li class="small">No bottles yet. Each app you add gets one.</li>'; return; }
    for (const b of S.bottles) {
      const li = document.createElement('li');
      li.className = 'bottle'; li.dataset.bottle = b.id;
      const apps = S.apps.filter((a) => a.bottle === b.id);
      const made = b.created ? `made ${new Date(b.created).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : '';
      const others = apps.filter((a) => a.name !== b.name).map((a) => a.name);
      const sub = !apps.length ? 'No apps in it yet' : [others.length ? `Has ${others.join(', ')}` : '', made].filter(Boolean).join(', ');
      li.innerHTML = `<div class="who2"><span class="slot"></span><div><h3>${esc(b.name)}${b.running ? '<i title="Something is open in it"></i>' : ''}</h3><p class="sub">${esc(sub.charAt(0).toUpperCase() + sub.slice(1))}</p></div></div>
        <div class="opts">
          <select aria-label="Acts like" data-k="windows">${Object.entries(S.windows).map(([k, v]) => `<option value="${k}"${k === b.windows ? ' selected' : ''}>Acts like ${esc(v)}</option>`).join('')}</select>
          ${S.mac ? `<label class="toggle" title="Sharper text on Retina screens. Some older apps look small with it."><input type="checkbox" data-k="sharp"${b.sharp ? ' checked' : ''}><span></span>Sharp text</label>
          <label class="toggle" title="⌘C copies, ⌘V pastes, as on a Mac"><input type="checkbox" data-k="cmdIsCtrl"${b.cmdIsCtrl ? ' checked' : ''}><span></span>⌘ as Ctrl</label>
          <label class="toggle" title="Option works as Windows' Alt key (for menus and shortcuts)"><input type="checkbox" data-k="optIsAlt"${b.optIsAlt ? ' checked' : ''}><span></span>⌥ as Alt</label>` : ''}
        </div>
        <details class="tools"><summary class="btn">More</summary><div class="menu glass">
          ${Object.entries(S.tools).map(([k, v]) => `<button type="button" data-tool="${k}">${esc(v)}</button>`).join('')}
          <hr><button type="button" data-do="drive">Show its C: drive in Finder</button>
          <button type="button" data-do="more">Install something else into it…</button>
          <button type="button" data-do="rescan">Look for new apps in it</button>
          <button type="button" data-do="log">What Wine said</button>
          <hr><button type="button" data-do="stop">Close everything in it</button>
          <button type="button" class="danger" data-do="delete">Delete this bottle…</button>
        </div></details>`;
      li.querySelector('.slot').replaceWith(plate(apps[0] || { id: 'bottle:' + b.id, name: b.name, icon: '' }));
      li.querySelectorAll('[data-k]').forEach((el) => {
        el.onchange = () => {
          const patch = { [el.dataset.k]: el.type === 'checkbox' ? el.checked : el.value };
          api('bottle', { bottle: b.id, patch }).then(poll).catch((e) => toast('Couldn’t change it', e.message, true));
        };
      });
      li.querySelectorAll('[data-tool]').forEach((el) => { el.onclick = () => { el.closest('details').open = false; api('tool', { bottle: b.id, tool: el.dataset.tool }).then((r) => toast(`Opening ${r.opened}`, 'It opens in a window of its own.')).catch((e) => toast('Couldn’t open it', e.message, true)); }; });
      li.querySelectorAll('[data-do]').forEach((el) => {
        el.onclick = async () => {
          el.closest('details').open = false;
          const what = el.dataset.do;
          try {
            if (what === 'drive') await api('reveal', { bottle: b.id });
            else if (what === 'stop') { await api('stop', { bottle: b.id }); toast(`Closed everything in ${b.name}`); }
            else if (what === 'rescan') { const r = await api('rescan', { bottle: b.id }); toast(r.added.length ? `Found ${r.added.length} new app${r.added.length > 1 ? 's' : ''}` : 'Nothing new in it'); r.added.forEach((id) => fresh.add(id)); }
            else if (what === 'log') { const r = await api('log', { bottle: b.id }); $('logTitle').textContent = `What Wine said: ${b.name}`; $('logText').textContent = r.text || 'Nothing yet.'; $('logDlg').showModal(); $('logText').scrollTop = 1e9; }
            else if (what === 'more') { const f = await chooseFile(); if (f) { await api('install-more', { bottle: b.id, file: f }); poll(); } }
            else if (what === 'delete') {
              if (await ask(`Delete ${b.name}?`, `Everything in it goes: ${apps.length ? apps.map((a) => a.name).join(', ') + ', and ' : ''}all it saved. Files elsewhere on your Mac stay.`, 'Delete')) { await api('delete-bottle', { bottle: b.id }); toast(`Deleted ${b.name}`); }
            }
            poll();
          } catch (e) { toast('That didn’t work', e.message, true); }
        };
      });
      ul.appendChild(li);
    }
  }
  $('logClose').onclick = () => $('logDlg').close();

  // ── adding an app ────────────────────────────────────────────────────────
  let adding = null;
  async function chooseFile() {
    if (S && S.mac) { const r = await api('choose'); return r.file || ''; }
    return new Promise((resolve) => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.exe,.msi';
      inp.onchange = () => (inp.files[0] ? upload(inp.files[0]).then(resolve) : resolve(''));
      inp.click();
    });
  }
  function upload(file) {
    const job = toast(`Bringing in ${file.name}`, 'One moment…', false, true);
    return fetch(`${C.base}/upload?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'x-tinted': C.secret }, body: file })
      .then((r) => r.json().then((j) => { if (!r.ok) throw new Error(j.error); return j.file; }))
      .catch((e) => { toast('Couldn’t bring it in', e.message, true); return ''; })
      .finally(() => job.remove());
  }
  async function begin(file) {
    if (!file) return;
    try {
      const info = await api('inspect', { file });
      adding = info;
      const old = $('addIcon');
      const p = plate({ id: 'new:' + file, name: info.name, icon: info.icon }, true); p.id = 'addIcon'; old.replaceWith(p);
      $('addName').value = info.name;
      $('addWho').textContent = [info.company, `${(info.size / 1048576).toFixed(info.size > 10485760 ? 0 : 1)} MB`, file.split('/').pop()].filter(Boolean).join(' · ');
      document.querySelector(`#addHow input[value="${info.installer ? 'install' : 'open'}"]`).checked = true;
      $('addHow').hidden = info.msi;
      $('addDlg').showModal();
    } catch (e) { toast('tinted can’t open that', e.message, true); }
  }
  $('addBtn').onclick = () => chooseFile().then(begin).catch((e) => toast('Couldn’t choose a file', e.message, true));
  $('addCancel').onclick = () => $('addDlg').close();
  $('addGo').onclick = () => {
    const how = adding.msi ? 'install' : document.querySelector('#addHow input:checked').value;
    $('addDlg').close();
    api('add', { file: adding.file, how, name: $('addName').value.trim() || adding.name }).then(poll).catch((e) => toast('Couldn’t add it', e.message, true));
  };

  // drop a file anywhere
  let depth = 0;
  const hasFile = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragenter', (e) => { if (!hasFile(e) || !S || !S.check.ready) return; depth++; $('dropping').hidden = false; });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) $('dropping').hidden = true; });
  window.addEventListener('dragover', (e) => { if (hasFile(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!hasFile(e)) return;
    e.preventDefault(); depth = 0; $('dropping').hidden = true;
    const f = [...e.dataTransfer.files].find((x) => /\.(exe|msi)$/i.test(x.name));
    if (!f) return toast('That isn’t a Windows program', 'tinted opens .exe and .msi files.', true);
    upload(f).then(begin);
  });

  // ── things in progress, and short notes ──────────────────────────────────
  function renderJobs() {
    const ol = $('jobs');
    for (const el of [...ol.querySelectorAll('.job[data-job]')]) if (!S.jobs.some((j) => j.id === el.dataset.job) || dismissed.has(el.dataset.job)) el.remove();
    for (const j of S.jobs) {
      if (dismissed.has(j.id)) continue;
      let el = ol.querySelector(`[data-job="${j.id}"]`);
      if (!el) { el = document.createElement('li'); el.className = 'job glass'; el.dataset.job = j.id; ol.appendChild(el); }
      const pct = j.total ? Math.min(100, Math.round((j.got / j.total) * 100)) : 0;
      const r = j.result || {};
      const step = j.error ? j.error : j.done ? (r.added ? (r.added.length ? 'Added. It’s in your apps now.' : 'Done.') : r.version ? `Wine ${r.version} is ready.` : j.kind === 'bottle' ? 'Saved. It applies the next time an app in it opens.' : 'Done.') : (j.step || 'Starting…') + (j.total ? ` · ${pct}% (${(j.got / 1048576).toFixed(0)} of ${(j.total / 1048576).toFixed(0)} MB)` : '');
      el.className = 'job glass' + (j.error ? ' err' : j.done ? ' ok' : '');
      el.innerHTML = `<b>${esc(j.title)}</b><span class="step">${esc(step)}</span>${j.done ? '<button type="button" class="icon x" aria-label="Dismiss"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' : `<span class="meter${j.total ? '' : ' wait'}"><i style="${j.total ? `width:${pct}%` : ''}"></i></span>`}`;
      const x = el.querySelector('.x');
      if (x) x.onclick = () => { dismissed.add(j.id); el.remove(); };
      if (j.done && !seenJobs.has(j.id)) {
        seenJobs.add(j.id);
        if (j.result && j.result.added) { j.result.added.forEach((id) => fresh.add(id)); $('grid').dataset.was = ''; view = 'apps'; }
        if (!j.error) setTimeout(() => { dismissed.add(j.id); el.remove(); }, 6000);
      }
    }
  }
  function toast(title, text, bad, sticky) {
    const el = document.createElement('li');
    el.className = 'job glass' + (bad ? ' err' : ' ok');
    el.innerHTML = `<b>${esc(title)}</b>${text ? `<span class="step">${esc(text)}</span>` : ''}<button type="button" class="icon x" aria-label="Dismiss"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
    el.querySelector('.x').onclick = () => el.remove();
    $('jobs').appendChild(el);
    if (!sticky) setTimeout(() => el.remove(), bad ? 9000 : 4500);
    return el;
  }
  function ask(title, text, yes) {
    $('askTitle').textContent = title; $('askText').textContent = text; $('askYes').textContent = yes;
    $('askDlg').showModal();
    return new Promise((resolve) => {
      $('askYes').onclick = () => { $('askDlg').close(); resolve(true); };
      $('askNo').onclick = () => { $('askDlg').close(); resolve(false); };
    });
  }

  // ── getting Wine ─────────────────────────────────────────────────────────
  $('getWine').onclick = () => api('setup', { again: !!(S && S.check.wine) }).then(poll).catch((e) => toast('Couldn’t start', e.message, true));
  $('copyRosetta').onclick = () => navigator.clipboard.writeText('softwareupdate --install-rosetta --agree-to-license').then(() => toast('Copied', 'Paste it in Terminal (it asks for an administrator’s password).'));
  for (const b of document.querySelectorAll('#views button')) b.onclick = () => { view = b.dataset.view; closeInspector(); render(); };

  // ── keeping up to date ───────────────────────────────────────────────────
  let timer = null;
  function poll() {
    clearTimeout(timer);
    return api('state').then((s) => { S = s; render(); }).catch(() => {}).finally(() => {
      const busy = S && (S.jobs.some((j) => !j.done) || opening.size);
      timer = setTimeout(poll, document.hidden ? 15000 : busy ? 900 : 3500);
    });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  poll();
})();
