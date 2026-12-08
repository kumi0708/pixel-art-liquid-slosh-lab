# 扉絵に文字を重ねる。
#   python3 tools/cover_text.py  →  docs/img/note-cover.png（1280x670）
# 文字はアンチエイリアスなしで半分の解像度に描き、2 倍に拡大してドット絵らしくする。
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
art = Image.open(ROOT / "docs/img/cover-art.png").convert("RGBA")
W, H = art.size
FONT = "/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc"

# 半分の解像度で文字レイヤーを作る
lw, lh = W // 2, H // 2
layer = Image.new("RGBA", (lw, lh), (0, 0, 0, 0))
d = ImageDraw.Draw(layer)
d.fontmode = "1"  # アンチエイリアスなし

OUTLINE = (27, 19, 37, 255)
SHADOW = (74, 30, 58, 255)


def text(x, y, s, size, fill, outline=True, shadow=True):
    f = ImageFont.truetype(FONT, size)
    if shadow:
        d.text((x + 2, y + 2), s, font=f, fill=SHADOW)
    if outline:
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                if dx or dy:
                    d.text((x + dx, y + dy), s, font=f, fill=OUTLINE)
    d.text((x, y), s, font=f, fill=fill)


x0 = 32
text(x0, 62, "PIXEL ART  ×  LIQUID SLOSH", 13, (184, 120, 255, 255), shadow=False)
text(x0, 84, "ポーションの液体を", 34, (255, 180, 86, 255))
text(x0, 126, "ドット絵のまま揺らす", 34, (255, 180, 86, 255))
text(x0, 178, "瓶は回さない、液体の絵も描かない", 15, (234, 223, 206, 255), shadow=False)
# 区切りのドット線
for i in range(0, 150, 4):
    d.rectangle((x0 + i, 170, x0 + i + 1, 171), fill=(184, 120, 255, 200))

big = layer.resize((W, H), Image.NEAREST)
out = Image.alpha_composite(art, big).convert("RGB")
out.save(ROOT / "docs/img/note-cover.png", optimize=True)
print("wrote note-cover.png", out.size)
