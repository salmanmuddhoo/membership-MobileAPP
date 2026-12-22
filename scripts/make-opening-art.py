#!/usr/bin/env python3
"""Cut the opening screen's artwork from the Society's emblem.

    python3 scripts/make-opening-art.py      (needs Pillow and numpy)

The one input is the emblem on its white tile, assets/logo.png. Writes

    assets/splash-icon.png        the emblem with no tile, for the native splash
    assets/opening/*.png          the emblem without its maize, each leaf, each
                                  row of kernels, the pattern tile, spark, glow
    src/ui/opening-layers.ts      where each layer sits, as fractions of the
                                  1024 canvas the native splash uses

so the layers, put back together, are the native splash's picture exactly.
"""
import math
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets' / 'opening'
CANVAS = 1024
# The emblem's place on the canvas: inside the circle Android 12 masks to.
EMBLEM = 756
GOLD = (200, 162, 76)
EMERALD = (15, 92, 76)
PAPER = (245, 244, 239)
# The eleven rows of kernels on the canvas, from the leaves up.
ROW_HEIGHTS = [364, 346, 329, 312, 296, 280, 264, 249, 235, 222, 210]


def without_white(im):
    """Ink over white, back to ink with transparency."""
    rgba = np.asarray(im.convert('RGBA')).astype(float)
    white = np.full_like(rgba[..., :3], 255.0)
    a = rgba[..., 3:4] / 255
    rgb = rgba[..., :3] * a + white * (1 - a)
    ink = 255 - rgb.min(axis=2)
    # The lightest ink (the gold) still leaves its darkest channel near 30.
    alpha = np.clip((ink - 9) / 205, 0, 1)
    safe = np.maximum(alpha, 1e-3)[..., None]
    colour = np.clip((rgb - 255 * (1 - safe)) / safe, 0, 255)
    return np.dstack([colour, alpha * 255])


def components(mask):
    h, w = mask.shape
    label = np.zeros((h, w), int)
    n = 0
    for y, x in zip(*np.where(mask)):
        if label[y, x]:
            continue
        n += 1
        label[y, x] = n
        q = deque([(y, x)])
        while q:
            cy, cx = q.popleft()
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not label[ny, nx]:
                    label[ny, nx] = n
                    q.append((ny, nx))
    return label, n


def shrink(mask, times):
    for _ in range(times):
        m = np.pad(mask, 1)
        mask = m[1:-1, 1:-1] & m[:-2, 1:-1] & m[2:, 1:-1] & m[1:-1, :-2] & m[1:-1, 2:]
    return mask


def spread(label, mask):
    """Give every pixel of the mask to the nearest labelled one."""
    label = label.copy()
    q = deque(zip(*np.where(label > 0)))
    h, w = mask.shape
    while q:
        y, x = q.popleft()
        for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
            if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not label[ny, nx]:
                label[ny, nx] = label[y, x]
                q.append((ny, nx))
    return label


layers = {}


def save(name, rgba, keep):
    """Crop to what is kept, save, and note where it belongs."""
    out = rgba.copy()
    out[..., 3] = np.where(keep, out[..., 3], 0)
    ys, xs = np.where(out[..., 3] > 0)
    x0, y0, x1, y1 = xs.min() - 1, ys.min() - 1, xs.max() + 2, ys.max() + 2
    x0, y0 = max(x0, 0), max(y0, 0)
    Image.fromarray(out[y0:y1, x0:x1].round().astype('uint8')).save(OUT / f'{name}.png', optimize=True)
    layers[name] = [round(v / CANVAS, 5) for v in (x0, y0, min(x1, CANVAS) - x0, min(y1, CANVAS) - y0)]


def emblem_layers():
    logo = Image.open(ROOT / 'assets' / 'logo.png').convert('RGBA')
    flat = Image.new('RGBA', logo.size, (255, 255, 255, 255))
    flat.alpha_composite(logo)
    big = flat.resize((EMBLEM, EMBLEM), Image.LANCZOS)
    canvas = Image.new('RGBA', (CANVAS, CANVAS), (255, 255, 255, 255))
    at = (CANVAS - EMBLEM) // 2
    canvas.paste(big, (at, at))
    art = without_white(canvas)
    Image.fromarray(art.round().astype('uint8')).save(ROOT / 'assets' / 'splash-icon.png', optimize=True)

    r, g, b, a = (art[..., i] for i in range(4))
    inked = a > 0
    yy, xx = np.mgrid[0:CANVAS, 0:CANVAS]
    # The maize, clear of the lettering beneath it and the crescent beside it.
    box = (xx > 445) & (xx < 640) & (yy > 190) & (yy < 476)
    solid, _ = components(inked & box & (a > 90))
    tip = max((np.where(solid == n)[0].max(), n) for n in set(solid[300:460, 460:620].ravel()) - {0} if (solid == n).sum() > 3000)[1]
    green_core = (solid == tip) & (r < 150)
    yellow = inked & box & (r > 190) & (r - b > 40) & (g > 120)

    # Leaves: everything of the maize that is not a kernel.
    # Neighbours touch, so they are told apart by what is left of each one
    # once it has been shrunk.
    core = shrink(yellow & (a > 205), 3)
    kernels_core, n = components(core)
    for k in range(1, n + 1):
        if (kernels_core == k).sum() < 4:
            kernels_core[kernels_core == k] = 0
    owner = spread(kernels_core, yellow)
    kernel = owner > 0
    leaf = (spread(np.where(green_core, 1, 0), inked & box & ~yellow) > 0)

    # Rows of kernels, by height.
    ids = [k for k in np.unique(owner[kernel])]
    centres = sorted((float(np.where(owner == k)[0].mean()), k) for k in ids)
    rows = [[] for _ in ROW_HEIGHTS]
    for cy, k in centres:
        rows[min(range(len(rows)), key=lambda i: abs(ROW_HEIGHTS[i] - cy))].append(k)
    # A sliver too small to survive the shrinking goes with its own height.
    stray = yellow & ~kernel & (a > 40)
    heights = np.array(ROW_HEIGHTS)
    nearest = np.abs(yy[..., None] - heights).argmin(axis=2)
    for i, row in enumerate(rows):
        save(f'row{i:02d}', art, np.isin(owner, row) | (stray & (nearest == i)))
    kernel = kernel | yellow

    # The two leaves part along the pale slit between them. The left one,
    # which lies beneath, keeps a little of the stem past the seam so that no
    # gap opens there as they turn.
    ys, xs = np.where(leaf)
    base_y, base_x = ys.max(), xs[ys == ys.max()].mean()
    slit = {}
    for y in range(ys.min(), base_y + 1):
        line = np.where(leaf[y] & (a[y] > 120))[0]
        gaps = [(b2 - a2, (a2 + b2) / 2) for a2, b2 in zip(line, line[1:]) if b2 - a2 > 1 and 495 < (a2 + b2) / 2 < 530]
        if gaps:
            slit[y] = max(gaps)[1]
    end = max(slit)
    def seam(y):
        if y in slit:
            return slit[y]
        if y > end:
            return slit[end] + (base_x - slit[end]) * (y - end) / max(base_y - end, 1)
        return slit[min(k for k in slit if k >= y)]
    seams = np.array([seam(y) if ys.min() <= y <= base_y else 0 for y in range(CANVAS)])[:, None]
    save('leafLeft', art, leaf & ((xx <= seams) | ((yy > end + 5) & (xx <= seams + 8))))
    save('leafRight', art, leaf & (xx > seams))
    save('base', art, ~(leaf | kernel))
    return len(rows), [round(base_x / CANVAS, 5), round(base_y / CANVAS, 5)]


def pattern_tile(dp=104, scale=3, over=6):
    """Star and cross: an eight-pointed star whose points meet its neighbours'."""
    size = dp * scale
    n = size * over
    c, radius = n / 2, n / 2
    im = Image.new('RGBA', (n * 3, n * 3), (*GOLD, 0))
    d = ImageDraw.Draw(im)

    def star(cx, cy, rad, inner, turn=0.0):
        pts = []
        for i in range(16):
            ang = math.pi / 8 * i + turn
            rr = rad if i % 2 == 0 else rad * inner
            pts.append((cx + rr * math.cos(ang), cy + rr * math.sin(ang)))
        return pts + pts[:2]

    # Where two squares of the same size cross.
    khatam = math.cos(math.pi / 4) / math.cos(math.pi / 8)
    w = scale * over
    for ox in range(3):
        for oy in range(3):
            cx, cy = c + ox * n, c + oy * n
            d.line(star(cx, cy, radius, khatam), fill=(*GOLD, 255), width=round(1.15 * w), joint='curve')
            d.line(star(cx, cy, radius * 0.62, khatam, math.pi / 8), fill=(*GOLD, 150), width=round(0.8 * w), joint='curve')
            d.line(star(cx, cy, radius * 0.3, khatam), fill=(*EMERALD, 120), width=round(0.8 * w), joint='curve')
    tile = im.crop((n, n, 2 * n, 2 * n)).resize((size, size), Image.LANCZOS)
    tile.save(OUT / 'tile.png', optimize=True)


def light():
    n = 96
    y, x = np.mgrid[0:n * 4, 0:n * 4] / (n * 2) - 1
    # A four-pointed spark: long thin points, white-hot in the middle.
    f = np.sqrt(np.abs(x)) + np.sqrt(np.abs(y))
    core = np.clip((0.97 - f) * 14, 0, 1)
    dist = np.sqrt(x * x + y * y)
    halo = np.clip(1 - dist / 0.5, 0, 1) ** 2 * 0.45
    alpha = np.maximum(core, halo)
    hot = np.clip(1 - dist / 0.22, 0, 1)[..., None]
    rgb = np.array([236, 178, 32]) * (1 - hot) + np.array([255, 250, 226]) * hot
    im = np.dstack([rgb, alpha * 255]).astype('uint8')
    Image.fromarray(im).resize((n, n), Image.LANCZOS).save(OUT / 'spark.png', optimize=True)

    m = 256
    y, x = np.mgrid[0:m, 0:m] / (m / 2) - 1
    dist = np.sqrt(x * x + y * y)
    fall = np.clip(1 - dist, 0, 1)
    glow = np.dstack([np.full((m, m, 3), (255, 206, 74)), (fall ** 1.8 * 255)])
    Image.fromarray(glow.astype('uint8')).save(OUT / 'glow.png', optimize=True)
    # Paper over the middle of the pattern, so the emblem has quiet around it.
    calm = np.clip((1 - dist) / 0.42, 0, 1)
    calm = calm * calm * (3 - 2 * calm)
    # And over its lower edge, where it gives way to the page (Home).
    fade = np.linspace(0, 1, 64)[:, None].repeat(4, axis=1)
    fade = fade * fade * (3 - 2 * fade)
    Image.fromarray(np.dstack([np.full((64, 4, 3), PAPER), fade * 255]).astype('uint8')).save(OUT / 'fade.png', optimize=True)
    Image.fromarray(np.dstack([np.full((m, m, 3), PAPER), calm * 255]).astype('uint8')).save(OUT / 'calm.png', optimize=True)


OUT.mkdir(parents=True, exist_ok=True)
for old in OUT.glob('*.png'):
    old.unlink()
rows, stem = emblem_layers()
pattern_tile()
light()


def ts(name):
    return f"  {name}: {{ source: require('../../assets/opening/{name}.png'), at: [{', '.join(map(str, layers[name]))}] }},"


(ROOT / 'src' / 'ui' / 'opening-layers.ts').write_text('\n'.join([
    '// Written by scripts/make-opening-art.py: do not edit by hand.',
    '//',
    '// Each layer of the emblem and where it sits, as left, top, width and',
    '// height in fractions of the canvas assets/splash-icon.png is drawn on.',
    "import type { ImageSourcePropType } from 'react-native';",
    '',
    'export type Layer = { source: ImageSourcePropType; at: [number, number, number, number] };',
    '',
    "export const LAYERS: Record<'base' | 'leafLeft' | 'leafRight', Layer> = {",
    *[ts(n) for n in ('base', 'leafLeft', 'leafRight')],
    '};',
    '',
    '// The rows of kernels, from the leaves up.',
    'export const ROWS: Layer[] = [',
    *[ts(f'row{i:02d}').split(': ', 1)[1].join(['  ', '']) for i in range(rows)],
    '];',
    '',
    "// The stem's point, which the leaves turn about.",
    f'export const STEM = [{stem[0]:.5f}, {stem[1]:.5f}] as const;',
    '',
]))
print('rows', rows)
