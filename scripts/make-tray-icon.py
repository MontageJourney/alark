#!/usr/bin/env python3
"""Generate a monochrome macOS menu-bar template icon from assets/alark-source.jpg."""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(os.path.dirname(HERE), "assets")
src = Image.open(os.path.join(ASSETS, "alark-source.jpg")).convert("RGB")
w, h = src.size
art = Image.new("RGBA", (w, h), (0, 0, 0, 0))
sp, ap = src.load(), art.load()
for y in range(h):
    for x in range(w):
        r, g, b = sp[x, y]
        # white background -> transparent; colored mark -> black with alpha
        a = 255 - min(r, g, b)
        a = 0 if a < 8 else min(255, int(a * 1.5))
        ap[x, y] = (0, 0, 0, a)
art = art.crop(art.getbbox())


def render(size):
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inner = size - 2
    art_local = art.copy()
    art_local.thumbnail((inner, inner), Image.LANCZOS)
    canvas.paste(art_local, ((size - art_local.width) // 2, (size - art_local.height) // 2), art_local)
    return canvas


render(36).save(os.path.join(ASSETS, "trayTemplate@2x.png"))
render(18).save(os.path.join(ASSETS, "trayTemplate.png"))
print("tray icons written")
