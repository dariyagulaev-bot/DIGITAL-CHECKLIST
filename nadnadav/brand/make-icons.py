"""Builds every logo / icon size from brand/logo-original.png (the illustration is only resized, never edited).
Run from nadnadav/:  python3 brand/make-icons.py"""
from PIL import Image, ImageDraw

SRC = 'brand/logo-original.png'
BG = (242, 231, 252)          # the lavender around the circle in the original
CX, CY, R = 624, 628, 617      # the purple ring's centre and outer radius in the original

im = Image.open(SRC).convert('RGBA')

def round_logo(size):
    """The circle (with its purple ring), transparent outside."""
    box = (CX - R, CY - R, CX + R, CY + R)
    crop = im.crop(box)
    big = 2048
    crop = crop.resize((big, big), Image.LANCZOS)
    mask = Image.new('L', (big * 2, big * 2), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, big * 2 - 1, big * 2 - 1), fill=255)
    mask = mask.resize((big, big), Image.LANCZOS)
    crop.putalpha(mask)
    return crop.resize((size, size), Image.LANCZOS)

def square(size, scale=1.0):
    """Full-bleed square icon: lavender background, the round logo at `scale` of the width."""
    out = Image.new('RGBA', (size, size), BG + (255,))
    inner = round(size * scale)
    logo = round_logo(inner)
    out.alpha_composite(logo, ((size - inner) // 2, (size - inner) // 2))
    return out.convert('RGB')

# In-app logo (transparent round)
for s in (128, 256, 512):
    round_logo(s).save(f'public/brand/logo-{s}.webp', 'WEBP', quality=90, method=6)
round_logo(512).save('public/brand/logo-512.png', optimize=True)

# PWA / Android ("any": the logo fills the icon, like the original)
for s in (48, 72, 96, 144, 192, 512):
    square(s, 0.98).save(f'public/icons/android/icon-{s}.png' if s < 192 else f'public/icons/icon-{s}.png', optimize=True)
# Android adaptive / maskable: the whole circle inside the 80% safe zone
for s in (192, 512):
    square(s, 0.80).save(f'public/icons/icon-maskable-{s}.png', optimize=True)
# Android play-store style + favicon
square(32, 1.0).save('public/icons/favicon-32.png', optimize=True)
square(64, 1.0).save('public/icons/favicon-64.png', optimize=True)

# iOS (iOS rounds the corners itself; no transparency allowed)
for s in (20, 29, 40, 58, 60, 76, 80, 87, 120, 152, 167, 180, 1024):
    square(s, 0.94).save(f'public/icons/ios/icon-{s}.png', optimize=True)
square(180, 0.94).save('public/icons/apple-touch-icon.png', optimize=True)

# Notification badge (Android shows only the shape, in one colour): the logo's round frame.
b = Image.new('RGBA', (96 * 4, 96 * 4), (0, 0, 0, 0))
d = ImageDraw.Draw(b)
d.ellipse((24, 24, 384 - 24, 384 - 24), outline=(255, 255, 255, 255), width=36)
d.ellipse((132, 132, 252, 252), fill=(255, 255, 255, 255))
b.resize((96, 96), Image.LANCZOS).save('public/icons/badge-96.png', optimize=True)
print('ok')
