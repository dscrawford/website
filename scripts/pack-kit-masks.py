"""Mask the uniform in each packed player strip so the replay can paint team colors.

Writes <sport>-player-kit.png next to each strip: red marks uniform cloth,
green marks its trim (collar, cuffs, stripes). Run after pack-replay-sprites.py:
    python3 scripts/pack-kit-masks.py src/components/sports/replay/art
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

DIR = Path(sys.argv[1])
MIN_PIECE = 45  # px; shoes, socks, wristbands and facemasks are smaller
# Football and basketball kits end above the knee: below this, white is socks and shoes
SHOE_LINE = {"football-player": 0.8, "basketball-player": 0.8}


def hls(rgb):
    mx, mn = rgb.max(-1), rgb.min(-1)
    light = (mx + mn) / 2
    d = mx - mn
    sat = np.where(d == 0, 0, d / np.where(light < 0.5, mx + mn, 2 - mx - mn).clip(1e-9))
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    dd = np.where(d == 0, 1, d)
    hue = np.select([mx == r, mx == g], [((g - b) / dd) % 6, (b - r) / dd + 2], (r - g) / dd + 4) * 60
    return np.where(d == 0, 0, hue), light, sat


def kit_mask(img, shoe_line=1.0):
    a = np.asarray(img.convert("RGBA")).astype(float) / 255
    opaque = a[..., 3] > 0
    hue, light, sat = hls(a[..., :3])
    skin = opaque & (hue >= 5) & (hue <= 50) & (sat > 0.15) & (light < 0.85)
    # white cloth, plus the blue-grey the art shades it with
    # (HLS saturation blows up next to white, so near-white is cloth whatever its tint)
    cloth = opaque & ~skin & (np.arange(opaque.shape[0])[:, None] < shoe_line * opaque.shape[0]) & (light > 0.4) & ((sat < 0.2) | (light > 0.9) | ((hue >= 180) & (hue <= 260) & (sat < 0.5)))
    lab, n = ndimage.label(cloth)
    sizes = ndimage.sum(cloth, lab, range(1, n + 1))
    kit = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= MIN_PIECE])
    # fold lines cut small pieces off the cloth; take back any close to it
    near = ndimage.binary_dilation(kit, iterations=2)
    kit |= np.isin(lab, np.unique(lab[near & cloth]))
    # folds and shadow touching the cloth belong to it too
    shadow = opaque & ~skin & ~kit & (light >= 0.2) & (light <= 0.42) & ((sat < 0.3) | ((hue >= 200) & (hue <= 270) & (sat < 0.6)))
    for _ in range(3):
        kit |= shadow & ndimage.binary_dilation(kit)
    kit |= ndimage.binary_fill_holes(kit) & opaque & ~skin & (light > 0.15)
    # red or blue accents at the cloth's edge; the magenta key fringe is excluded
    accent = (hue < 12) | (hue > 345) | ((hue >= 195) & (hue <= 255))
    trim = opaque & ~skin & ~kit & ndimage.binary_dilation(kit, iterations=2) & (sat > 0.3) & (light > 0.15) & (light < 0.8) & accent
    out = np.zeros((*opaque.shape, 4), np.uint8)
    out[kit] = (255, 0, 0, 255)
    out[trim] = (0, 255, 0, 255)
    return Image.fromarray(out)


for name in ["football-player", "basketball-player", "baseball-player"]:
    src = DIR / f"{name}.png"
    if src.exists():
        kit_mask(Image.open(src), SHOE_LINE.get(name, 1.0)).save(DIR / f"{name}-kit.png", optimize=True)
