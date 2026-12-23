# Draws the Pouch app icons: a purple pouch (bag) with a zipper on a dark tile.
# Usage: python3 tools/icons.py app/img
import sys
from PIL import Image, ImageDraw

def icon(size, out):
    S = size * 4
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=(15, 20, 25, 255))
    # bag body
    d.rounded_rectangle([int(S*.17), int(S*.30), int(S*.83), int(S*.84)], radius=int(S*.16), fill=(167, 123, 243, 255))
    # flap
    d.rounded_rectangle([int(S*.17), int(S*.24), int(S*.83), int(S*.44)], radius=int(S*.09), fill=(130, 88, 214, 255))
    # zipper teeth
    y = int(S*.34); x = int(S*.24); step = int(S*.06); h = int(S*.025)
    while x < int(S*.76):
        d.rectangle([x, y - h, x + step // 2, y + h], fill=(233, 220, 255, 255))
        x += step
    # pull tab
    d.rounded_rectangle([int(S*.62), int(S*.36), int(S*.70), int(S*.52)], radius=int(S*.02), fill=(245, 197, 24, 255))
    im.resize((size, size), Image.LANCZOS).save(out)

for s, o in [(80, 'icon-80.png'), (130, 'icon-130.png'), (256, 'logo-256.png')]:
    icon(s, sys.argv[1] + '/' + o)
