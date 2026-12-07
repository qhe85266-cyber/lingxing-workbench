# -*- coding: utf-8 -*-
"""主体层和背景层分开画，再把主体贴回去。卖点文字最后由排版贴上。"""

import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W = H = 1600


def _font(size: int):
    for path in (
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
    ):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def _lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def _hex(value: str):
    value = value.lstrip("#")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))


def _gradient(top: str, bottom: str) -> Image.Image:
    im = Image.new("RGB", (W, H), _hex(top))
    px = im.load()
    c1, c2 = _hex(top), _hex(bottom)
    for y in range(H):
        color = _lerp(c1, c2, y / (H - 1))
        for x in range(W):
            px[x, y] = color
    return im


def _product(box: tuple[int, int, int, int]) -> Image.Image:
    """商品主体。换背景、改文字都复用这一层，不让模型重画 Logo 和接口。"""
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    x0, y0, x1, y1 = box
    d.rounded_rectangle(box, 56, fill=(43, 46, 51, 255))
    d.rounded_rectangle((x0 + 48, y0 + 56, x1 - 48, y0 + 168), 18, fill=(61, 66, 72, 255))
    # USB-C
    d.rounded_rectangle((x0 + 78, y1 - 118, x0 + 168, y1 - 72), 10, fill=(215, 196, 163, 255))
    # USB-A
    d.rounded_rectangle((x0 + 196, y1 - 118, x0 + 300, y1 - 72), 8, fill=(232, 232, 232, 255))
    # Logo
    cx, cy, r = x0 + 150, y0 + 280, 46
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(242, 239, 233, 255))
    d.text((cx - 16, cy - 28), "V", font=_font(48), fill=(43, 46, 51, 255))
    return im


def _scene_bg(variant: int) -> Image.Image:
    palettes = {
        0: ("#f0e2d2", "#c9a27c"),
        1: ("#e7eef0", "#b7c6cc"),
        2: ("#e4e0d8", "#b9b2a4"),
    }
    top, bottom = palettes.get(variant, palettes[0])
    im = _gradient(top, bottom)
    d = ImageDraw.Draw(im)
    d.ellipse((60, 1080, 1540, 1680), fill="#d7b48a" if variant == 0 else "#d5ddd8")
    # 背景道具。局部重绘只动这一层。
    cup_x = 180 + (variant % 3) * 70
    d.rounded_rectangle((cup_x, 980, cup_x + 90, 1120), 16, fill="#f7f4ef")
    d.ellipse((cup_x - 8, 960, cup_x + 98, 1020), fill="#8d5a45")
    return im


def _overlay(im: Image.Image, text: str):
    if not text:
        return im
    out = im.convert("RGBA")
    w, h = out.size
    band = 320
    fade = Image.linear_gradient("L").resize((w, band))
    alpha = fade.point(lambda px: int(px * 0.62))
    scrim = Image.new("RGBA", (w, band), (32, 24, 18, 255))
    scrim.putalpha(alpha)
    out.alpha_composite(scrim, (0, h - band))
    d = ImageDraw.Draw(out)
    d.text((72, h - 118), text, font=_font(46), fill=(255, 250, 244, 235))
    return out.convert("RGB")


ASSETS = Path(__file__).resolve().parent / "assets"


def _cover(src: Path, anchor: float = 0.5) -> Image.Image:
    im = Image.open(src).convert("RGB")
    w, h = im.size
    scale = max(W / w, H / h)
    im = im.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)
    nw, nh = im.size
    left = max(0, (nw - W) // 2)
    top = max(0, min(nh - H, int((nh - H) * anchor)))
    return im.crop((left, top, left + W, top + H))


def render(path: Path, kind: str, variant: int = 0, overlay: str = "30W Fast Charging") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    hero_src = ASSETS / "hero.jpg"
    scene_src = ASSETS / "scene.jpg"
    if kind == "hero" and hero_src.exists():
        _cover(hero_src, 0.45).save(path, "PNG")
        return
    if kind != "hero" and scene_src.exists():
        photo = _cover(scene_src, [0.35, 0.55, 0.75][variant % 3])
        if variant % 3 == 1:
            warm = Image.new("RGB", photo.size, "#f2e2cf")
            photo = Image.blend(photo, warm, 0.12)
        elif variant % 3 == 2:
            cool = Image.new("RGB", photo.size, "#d5e4ea")
            photo = Image.blend(photo, cool, 0.12)
        _overlay(photo, overlay).save(path, "PNG")
        return
    if kind == "hero":
        bg = Image.new("RGB", (W, H), "#f7f6f3")
        d = ImageDraw.Draw(bg)
        d.rounded_rectangle((180, 180, 1420, 1420), 40, outline="#e4ddd4", width=2)
        fg = _product((470, 300, 1130, 1320))
        bg.paste(fg, (0, 0), fg)
        bg.save(path, "PNG")
        return
    bg = _scene_bg(variant)
    fg = _product((220, 380, 980, 1360))
    bg.paste(fg, (0, 0), fg)
    bg = _overlay(bg, overlay)
    bg.save(path, "PNG")
