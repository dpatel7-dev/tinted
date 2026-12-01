// The room behind tinted's window: a tall window of tinted glass (rose, amber,
// violet, teal and a few clear panes), with the light it throws across the floor.
// By day the sky behind it is bright and the colours fall strongly; at night it's
// the moon, and the panes only glow. Drawn as pixel art, small, then made bigger.
(function () {
  'use strict';
  const cv = document.getElementById('scene');
  if (!cv) return;
  const g = cv.getContext('2d');
  const PX = 4; // one pixel of the picture is 4×4 on screen
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;
  // the panes: a fixed pattern, so the window looks the same every time
  const DAY = { rose: [238, 127, 156], amber: [242, 179, 91], violet: [157, 134, 240], teal: [79, 195, 180], clear: [236, 242, 250] };
  const NIGHT = { rose: [150, 60, 90], amber: [150, 100, 45], violet: [90, 70, 160], teal: [40, 110, 105], clear: [70, 80, 110] };
  const PATTERN = [
    'vcrcv', 'rarta', 'ctvcr', 'avrta', 'trcav', 'rvatc', 'cartv',
  ].map((r) => r.split('').map((c) => ({ r: 'rose', a: 'amber', v: 'violet', t: 'teal', c: 'clear' }[c])));
  let W = 0, H = 0, motes = [];

  function size() {
    W = Math.ceil(window.innerWidth / PX); H = Math.ceil(window.innerHeight / PX);
    cv.width = W; cv.height = H;
    motes = Array.from({ length: 26 }, (_, i) => ({ x: (i * 97) % W, y: (i * 53) % H, s: 0.05 + ((i * 37) % 10) / 100 }));
  }

  const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  function draw(t) {
    const night = dark(), P = night ? NIGHT : DAY;
    // the wall and the floor
    const wall = g.createLinearGradient(0, 0, 0, H);
    if (night) { wall.addColorStop(0, '#0f0c15'); wall.addColorStop(0.72, '#0c0a11'); wall.addColorStop(0.72, '#120e17'); wall.addColorStop(1, '#09070c'); }
    else { wall.addColorStop(0, '#ece8f1'); wall.addColorStop(0.72, '#e3dde9'); wall.addColorStop(0.72, '#d9d0dc'); wall.addColorStop(1, '#cfc4d1'); }
    g.fillStyle = wall; g.fillRect(0, 0, W, H);

    // the window: tall, with a round top, on the left
    const cols = 5, rows = 7, pw = Math.max(9, Math.round(W * 0.052)), ph = Math.max(10, Math.round(H * 0.075));
    const ww = cols * pw + (cols + 1), wh = rows * ph + (rows + 1);
    const wx = Math.round(W * 0.07), wy = Math.round(H * 0.06) + Math.round(pw * 2.2);
    const floor = Math.round(H * 0.72);
    // the sky through it
    const sky = g.createLinearGradient(0, wy - pw * 2.5, 0, wy + wh);
    if (night) { sky.addColorStop(0, '#0b1230'); sky.addColorStop(1, '#22184a'); } else { sky.addColorStop(0, '#8fc3f2'); sky.addColorStop(1, '#ffd2b0'); }
    // the light it throws: each pane's colour, stretched across the floor and up the far wall
    const drift = still ? 0 : Math.sin(t / 60000) * W * 0.03;
    const sun = night ? 0.1 : 0.2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const col = P[PATTERN[r][c]];
        const x0 = wx + 1 + c * (pw + 1), y0 = wy + 1 + r * (ph + 1);
        const fx = x0 + W * 0.33 + drift + (rows - r) * pw * 0.9, fy = floor + 2 + r * 3;
        g.fillStyle = rgb(col, sun * (PATTERN[r][c] === 'clear' ? 0.6 : 1));
        g.beginPath();
        g.moveTo(fx, fy); g.lineTo(fx + pw * 1.7, fy); g.lineTo(fx + pw * 1.7 + W * 0.05, fy + ph * 0.55); g.lineTo(fx + W * 0.05, fy + ph * 0.55);
        g.closePath(); g.fill();
        // and a softer patch on the wall beside it
        g.fillStyle = rgb(col, sun * 0.45);
        g.fillRect(Math.round(x0 + ww + W * 0.04 + drift * 0.5), y0 + Math.round(ph * 0.4), pw, ph);
      }
    }
    // the frame, then the panes
    g.fillStyle = night ? '#2a2233' : '#5a4a5e';
    g.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
    g.beginPath(); g.arc(wx + ww / 2, wy, ww / 2 + 2, Math.PI, 0); g.fill();
    g.save();
    g.beginPath(); g.rect(wx, wy, ww, wh); g.arc(wx + ww / 2, wy, ww / 2, Math.PI, 0); g.clip();
    g.fillStyle = sky; g.fillRect(wx, wy - ww / 2, ww, wh + ww / 2);
    if (night) { g.fillStyle = '#f4f0dc'; g.beginPath(); g.arc(wx + ww * 0.68, wy - ww * 0.18, Math.max(2, pw * 0.35), 0, Math.PI * 2); g.fill(); }
    else { g.fillStyle = 'rgba(255,240,200,0.9)'; g.beginPath(); g.arc(wx + ww * 0.3, wy - ww * 0.15, Math.max(2, pw * 0.45), 0, Math.PI * 2); g.fill(); }
    // the round top: a fan of panes
    const fan = ['rose', 'amber', 'violet', 'teal', 'rose', 'amber'];
    for (let i = 0; i < fan.length; i++) {
      const a0 = Math.PI + (i / fan.length) * Math.PI, a1 = Math.PI + ((i + 1) / fan.length) * Math.PI;
      g.fillStyle = rgb(P[fan[i]], night ? 0.55 : 0.62);
      g.beginPath(); g.moveTo(wx + ww / 2, wy); g.arc(wx + ww / 2, wy, ww / 2 - 1, a0 + 0.02, a1 - 0.02); g.closePath(); g.fill();
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const k = PATTERN[r][c];
        g.fillStyle = rgb(P[k], k === 'clear' ? (night ? 0.12 : 0.18) : night ? 0.55 : 0.66);
        g.fillRect(wx + 1 + c * (pw + 1), wy + 1 + r * (ph + 1), pw, ph);
      }
    }
    g.restore();
    // a few motes of dust in the light
    if (!night) {
      g.fillStyle = 'rgba(255,255,255,0.7)';
      for (const m of motes) {
        const x = (m.x + (still ? 0 : t * m.s * 0.004)) % W, y = (m.y + (still ? 0 : Math.sin(t / 3000 + m.x) * 2) + H) % H;
        if (x > wx + ww && y < floor) g.fillRect(Math.round(x), Math.round(y), 1, 1);
      }
    }
  }

  let last = 0;
  function frame(t) {
    if (t - last > 120) { last = t; draw(t); }
    if (!still) requestAnimationFrame(frame);
  }
  size();
  window.addEventListener('resize', () => { size(); draw(performance.now()); });
  window.addEventListener('lookchange', () => draw(performance.now()));
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => draw(performance.now()));
  if (still) draw(0); else requestAnimationFrame(frame);
})();
