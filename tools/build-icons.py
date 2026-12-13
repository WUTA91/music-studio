"""生成 favicon.ico 与 apple-touch-icon.png。

图形与 favicon.svg 一致：深色圆角底 + 琥珀色切角方块 + 四根深色竖条。
运行：py tools/build-icons.py
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SCALE = 8  # 先画大图再缩小，得到平滑边缘

AMBER = (243, 176, 106, 255)
DARK = (11, 10, 13, 255)


def draw_mark(size: int, rounded_bg: bool) -> Image.Image:
    s = size * SCALE
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    if rounded_bg:
        radius = int(s * 0.22)
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=radius, fill=DARK)

    # 切角方块：内缩 12%，四角切 9% 的斜边
    inset = s * 0.12
    cut = s * 0.09
    x0, y0, x1, y1 = inset, inset, s - inset, s - inset
    d.polygon(
        [(x0 + cut, y0), (x1 - cut, y0), (x1, y0 + cut), (x1, y1 - cut),
         (x1 - cut, y1), (x0 + cut, y1), (x0, y1 - cut), (x0, y0 + cut)],
        fill=AMBER,
    )

    # 四根竖条，比例照抄 SVG 的 200 坐标系
    bars = [(44, 92, 22, 64), (74, 62, 22, 94), (104, 80, 22, 76), (134, 46, 22, 110)]
    k = (x1 - x0) / 200.0
    for bx, by, bw, bh in bars:
        d.rectangle(
            [x0 + bx * k, y0 + by * k, x0 + (bx + bw) * k, y0 + (by + bh) * k],
            fill=DARK,
        )

    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    icon = draw_mark(256, rounded_bg=True)

    # apple-touch-icon 必须是不透明的方图，圆角由系统裁
    touch = Image.new("RGBA", (180 * SCALE, 180 * SCALE), DARK)
    touch.alpha_composite(draw_mark(180, rounded_bg=False).resize(
        (180 * SCALE, 180 * SCALE), Image.LANCZOS))
    touch = touch.resize((180, 180), Image.LANCZOS)
    touch.convert("RGB").save(ROOT / "apple-touch-icon.png", optimize=True)

    icon.save(ROOT / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    print("favicon.ico / apple-touch-icon.png 已生成")


if __name__ == "__main__":
    main()
