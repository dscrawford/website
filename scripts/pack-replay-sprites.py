"""Pack raw Gemini art into keyed sprite strips and downscaled surfaces."""
import json
import sys
from pathlib import Path

from PIL import Image
from scipy import ndimage
import numpy as np

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)
FRAME_H = 96  # strip frame height, px (art is drawn at ~4x this)


def key_magenta(img):
    a = np.array(img.convert("RGBA")).astype(int)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    # loose bounds also catch the pink anti-aliased fringe around each pose
    bg = (r > 140) & (b > 140) & (g < 150) & (r - g > 60) & (b - g > 60)
    a[..., 3] = np.where(bg, 0, 255)
    return a.astype(np.uint8)


def frames(arr, want):
    mask = arr[..., 3] > 0
    # merge parts of one pose (a ball near a hand) by dilating before labelling
    lab, n = ndimage.label(ndimage.binary_dilation(mask, iterations=12))
    boxes = ndimage.find_objects(lab)
    order = sorted(range(n), key=lambda i: -(boxes[i][0].stop - boxes[i][0].start) * (boxes[i][1].stop - boxes[i][1].start))[:want]
    order.sort(key=lambda i: boxes[i][1].start)
    # boxes can overlap (a bat reaching over the next pose), so each frame keeps only its own pixels
    return [(boxes[i], (lab == i + 1) & mask) for i in order]


meta = {}
for name in ["football-player", "basketball-player", "baseball-player"]:
    arr = key_magenta(Image.open(SRC / f"{name}.png"))
    boxes = frames(arr, 5)
    assert len(boxes) == 5, (name, len(boxes))
    top = min(b[0].start for b, _ in boxes)
    bottom = max(b[0].stop for b, _ in boxes)
    width = max(b[1].stop - b[1].start for b, _ in boxes)
    scale = FRAME_H / (bottom - top)
    fw = int(round(width * scale)) + 2
    strip = Image.new("RGBA", (fw * 5, FRAME_H))
    for i, (b, own) in enumerate(boxes):
        # shared top/bottom keeps feet on one baseline across poses
        px = arr.copy()
        px[..., 3] = np.where(own, px[..., 3], 0)
        crop = Image.fromarray(px[top:bottom, b[1].start : b[1].stop])
        w = max(1, int(round(crop.width * scale)))
        crop = crop.resize((w, FRAME_H), Image.NEAREST)
        strip.alpha_composite(crop, (i * fw + (fw - w) // 2, 0))
    strip.save(OUT / f"{name}.png", optimize=True)
    meta[name] = {"frameWidth": fw, "frameHeight": FRAME_H, "frames": 5}

for name, width in [("football-field", 960), ("basketball-court", 800), ("baseball-field", 640)]:
    img = Image.open(SRC / f"{name}.png").convert("RGB")
    h = int(round(img.height * width / img.width))
    img.resize((width, h), Image.NEAREST).save(OUT / f"{name}.webp", quality=82, method=6)
    meta[name] = {"width": width, "height": h}

print(json.dumps(meta, indent=1))
