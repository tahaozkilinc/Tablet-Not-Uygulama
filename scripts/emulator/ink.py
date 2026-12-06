"""Ekranda verilen iki nokta arasinda murekkep (koyu cizgi) var mi?

Kullanim: ink.py X1 Y1 X2 Y2   (ekran pikseli)
Cizgi boyunca 41 noktaya bakar; her noktanin yakininda koyu piksel arar.
Kapsama %85'in altindaysa cizgi eksik sayilir (cikis kodu 1).
"""
import io
import subprocess
import sys

from PIL import Image

x1, y1, x2, y2 = map(float, sys.argv[1:5])
png = subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout
im = Image.open(io.BytesIO(png)).convert('L')
W, H = im.size
px = im.load()
n = 40
hits = 0
for i in range(n + 1):
    x = x1 + (x2 - x1) * i / n
    y = y1 + (y2 - y1) * i / n
    found = False
    for dx in range(-6, 7, 2):
        for dy in range(-6, 7, 2):
            xx, yy = int(x + dx), int(y + dy)
            if 0 <= xx < W and 0 <= yy < H and px[xx, yy] < 90:
                found = True
                break
        if found:
            break
    hits += found
cov = hits * 100 // (n + 1)
print(f'MUREKKEP %{cov} ({int(x1)},{int(y1)})->({int(x2)},{int(y2)}) ekran {W}x{H}')
sys.exit(0 if cov >= 85 else 1)
