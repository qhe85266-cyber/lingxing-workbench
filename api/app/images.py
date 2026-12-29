# -*- coding: utf-8 -*-
"""使用本地商品示意图，在独立图层排版已确认的卖点。"""

import os
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps
from app.content import CHARGER_SKU
from app.charger_art import SCENES as CHARGER_SCENES, reference

W = H = 1600


def _font(size: int):
    for path in (
        "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
    ):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size=size)


def _overlay(im: Image.Image, text: str):
    if not text:
        return im
    out = im.convert("RGBA")
    w, h = out.size
    band = 400
    fade = Image.linear_gradient("L").resize((w, band))
    alpha = fade.point(lambda px: int(px * 0.86))
    scrim = Image.new("RGBA", (w, band), (32, 24, 18, 255))
    scrim.putalpha(alpha)
    out.alpha_composite(scrim, (0, h - band))
    d = ImageDraw.Draw(out)
    font = _font(70)
    if d.textlength(text, font=font) > w - 144:
        font = _font(max(16, int(70 * (w - 144) / d.textlength(text, font=font))))
    d.text((w // 2, h - 124), text, anchor="mm", font=font, fill=(255, 250, 244, 255))
    return out.convert("RGB")


ASSETS = Path(__file__).resolve().parent / "assets"


def _cover(src: Path, anchor: float = 0.5) -> Image.Image:
    with Image.open(src) as original:
        return ImageOps.fit(
            original.convert("RGB"), (W, H), method=Image.Resampling.LANCZOS,
            centering=(0.5, anchor),
        )


def _render_image(kind: str, variant: int, overlay: str, sku: str) -> Image.Image:
    if sku == CHARGER_SKU:
        name = "hero" if kind == "hero" else CHARGER_SCENES[variant % len(CHARGER_SCENES)][0]
        photo = reference(name)
        return photo if kind == "hero" else _overlay(photo, overlay)
    if kind == "hero":
        return _cover(ASSETS / "hero.jpg", 0.45)
    photo = _cover(ASSETS / "scene.jpg", [0.35, 0.55, 0.75][variant % 3])
    return _overlay(photo, overlay)


def render(path: Path, kind: str, variant: int = 0, overlay: str = "", sku: str = "VL-PB10K") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with _render_image(kind, variant, overlay, sku) as photo:
        photo.save(path, "PNG")


def charger_scene_preview(variant: int, overlay: str) -> bytes:
    """预览与采用后的图片使用相同原图、裁切和贴字。"""
    with _render_image("scene", variant, overlay, CHARGER_SKU) as photo, BytesIO() as buffer:
        photo.thumbnail((600, 600), Image.Resampling.LANCZOS)
        photo.save(buffer, "JPEG", quality=88, optimize=True)
        return buffer.getvalue()
