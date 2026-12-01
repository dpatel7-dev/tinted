"""Draws assets/tinted.png, tinted's app icon: Rosé sitting in front of a tinted-glass
window. Run it again after changing Rosé in src/rose.js. Needs Pillow (a dev tool only;
tinted itself needs nothing)."""
import json, os, re, subprocess, sys
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# Rosé, straight from src/rose.js
rose = json.loads(subprocess.check_output(['node', '-e', "const R=require('./src/rose');process.stdout.write(JSON.stringify({big:R.BIG,ink:R.INK}))"], cwd=ROOT))
BIG, INK = rose['big'], rose['ink']

S = 1024
TILE = 824          # Apple's icon grid: the tile is 824 of 1024, with room for its shadow
X0 = Y0 = (S - TILE) // 2
R = 185


def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


img = Image.new('RGBA', (S, S), (0, 0, 0, 0))

# the shadow under the tile
sh = Image.new('L', (S, S), 0)
ImageDraw.Draw(sh).rounded_rectangle((X0, Y0 + 18, X0 + TILE, Y0 + TILE + 18), R, fill=110)
img.paste((40, 10, 40, 255), (0, 0), sh.filter(ImageFilter.GaussianBlur(22)))

# the tile: dusk light through the glass, deep plum at the bottom
tile = Image.new('RGBA', (TILE, TILE))
top, mid, bot = hexrgb('#ffd9e2'), hexrgb('#c8a6f2'), hexrgb('#3b1f4a')
px = tile.load()
for y in range(TILE):
    t = y / (TILE - 1)
    c = mix(top, mid, t / 0.55) if t < 0.55 else mix(mid, bot, (t - 0.55) / 0.45)
    for x in range(TILE):
        px[x, y] = c + (255,)
d = ImageDraw.Draw(tile)

# the tinted window: an arch of coloured panes
P = 30  # one pixel of the window
panes = [['#ee7f9c', '#f2b35b', '#9d86f0', '#4fc3b4'],
         ['#9d86f0', '#ffe9c9', '#ee7f9c', '#f2b35b'],
         ['#4fc3b4', '#ee7f9c', '#ffe9c9', '#9d86f0'],
         ['#f2b35b', '#4fc3b4', '#9d86f0', '#ee7f9c']]
pw, ph = 100, 86
wx, wy = (TILE - 4 * pw) // 2, 262
lead = hexrgb('#3b1f4a')
arch = Image.new('L', (TILE, TILE), 0)
ad = ImageDraw.Draw(arch)
ad.rounded_rectangle((wx - 16, wy - 16, wx + 4 * pw + 16, wy + 4 * ph + 40), 30, fill=255)
ad.pieslice((wx - 16, wy - 16 - 2 * pw, wx + 4 * pw + 16, wy + 2 * pw + 16), 180, 360, fill=255)
frame = Image.new('RGBA', (TILE, TILE), lead + (235,))
tile.alpha_composite(Image.composite(frame, Image.new('RGBA', (TILE, TILE), (0, 0, 0, 0)), arch))
glass = Image.new('RGBA', (TILE, TILE), (0, 0, 0, 0))
gd = ImageDraw.Draw(glass)
# the arch's top: one big pane split in two
gd.pieslice((wx, wy - 2 * pw, wx + 4 * pw, wy + 2 * pw), 180, 270, fill=hexrgb('#f2b35b') + (255,))
gd.pieslice((wx, wy - 2 * pw, wx + 4 * pw, wy + 2 * pw), 270, 360, fill=hexrgb('#ee7f9c') + (255,))
gd.line((wx + 2 * pw, wy - 2 * pw, wx + 2 * pw, wy), fill=lead + (255,), width=12)
for r_, row in enumerate(panes):
    for c_, col in enumerate(row):
        x1, y1 = wx + c_ * pw + 6, wy + r_ * ph + 6
        gd.rectangle((x1, y1, x1 + pw - 12, y1 + ph - 12), fill=hexrgb(col) + (255,))
tile.alpha_composite(glass)
# a sheen on each pane (its own layer, so it blends instead of replacing the colour)
sheen = Image.new('RGBA', (TILE, TILE), (0, 0, 0, 0))
sd = ImageDraw.Draw(sheen)
for r_ in range(4):
    for c_ in range(4):
        x1, y1 = wx + c_ * pw + 6, wy + r_ * ph + 6
        sd.polygon([(x1, y1), (x1 + 30, y1), (x1, y1 + 30)], fill=(255, 255, 255, 80))
tile.alpha_composite(sheen)

# the sill
d.rectangle((0, 610, TILE, TILE), fill=hexrgb('#2b1630') + (255,))
d.rectangle((0, 600, TILE, 622), fill=hexrgb('#5a3352') + (255,))

# Rosé on the sill, drawn in big square pixels
k = 20
rw, rh = len(BIG[0]) * k, len(BIG) * k
rx, ry = (TILE - rw) // 2 + 10, 622 - rh + k * 2
# soft coloured light Rosé casts on the sill
glow = Image.new('L', (TILE, TILE), 0)
ImageDraw.Draw(glow).ellipse((rx, 590, rx + rw, 690), fill=120)
tile.paste(hexrgb('#ee7f9c') + (255,), (0, 0), glow.filter(ImageFilter.GaussianBlur(28)))
for yy, line in enumerate(BIG):
    if yy >= len(BIG) - 2:
        continue  # leave out the branch: the sill is the branch here
    for xx, ch in enumerate(line):
        if ch == '.' or ch not in INK:
            continue
        d.rectangle((rx + xx * k, ry + yy * k, rx + xx * k + k - 1, ry + yy * k + k - 1), fill=hexrgb(INK[ch]) + (255,))

# a highlight along the top edge, like glass
hl = Image.new('RGBA', (TILE, TILE), (0, 0, 0, 0))
ImageDraw.Draw(hl).rounded_rectangle((3, 3, TILE - 4, TILE - 4), R - 3, outline=(255, 255, 255, 90), width=4)
tile.alpha_composite(hl)

mask = Image.new('L', (TILE, TILE), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, TILE - 1, TILE - 1), R, fill=255)
img.paste(tile, (X0, Y0), mask)

os.makedirs(os.path.join(ROOT, 'assets'), exist_ok=True)
out = os.path.join(ROOT, 'assets', 'tinted.png')
img.save(out, optimize=True)
print('wrote', os.path.relpath(out, ROOT))
