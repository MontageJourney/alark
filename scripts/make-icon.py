#!/usr/bin/env python3
"""Build assets/icon.png (1024) and assets/icon.icns from assets/alark-source.jpg.

The source artwork sits on a white background; we clip it to a macOS-style
rounded square so it looks like a native app icon.
"""
import os
import subprocess
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ASSETS = os.path.join(ROOT, "assets")
SRC = os.path.join(ASSETS, "alark-source.jpg")
os.makedirs(ASSETS, exist_ok=True)

S = 1024
RADIUS = 230

art = Image.open(SRC).convert("RGB").resize((S, S), Image.LANCZOS)
canvas = Image.new("RGBA", (S, S), (255, 255, 255, 0))
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=RADIUS, fill=255)
canvas.paste(art, (0, 0), mask)

icon_png = os.path.join(ASSETS, "icon.png")
canvas.save(icon_png)

# .icns via iconset + iconutil
iconset = os.path.join(ASSETS, "icon.iconset")
subprocess.run(["rm", "-rf", iconset], check=True)
os.makedirs(iconset, exist_ok=True)
reps = [
    (16, "icon_16x16.png"), (32, "icon_16x16@2x.png"), (32, "icon_32x32.png"), (64, "icon_32x32@2x.png"),
    (128, "icon_128x128.png"), (256, "icon_128x128@2x.png"), (256, "icon_256x256.png"),
    (512, "icon_256x256@2x.png"), (512, "icon_512x512.png"), (1024, "icon_512x512@2x.png"),
]
for px, name in reps:
    subprocess.run(["sips", "-z", str(px), str(px), icon_png, "--out", os.path.join(iconset, name)], check=True, capture_output=True)
subprocess.run(["iconutil", "-c", "icns", iconset, "-o", os.path.join(ASSETS, "icon.icns")], check=True)
subprocess.run(["rm", "-rf", iconset], check=True)
print("icon written:", icon_png, os.path.join(ASSETS, "icon.icns"))
