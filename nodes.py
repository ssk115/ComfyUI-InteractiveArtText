import os
from typing import Dict, List, Tuple

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFilter, ImageFont

try:
    from aiohttp import web
    from server import PromptServer
except Exception:
    web = None
    PromptServer = None

NODE_DIR = os.path.dirname(os.path.abspath(__file__))
CUSTOM_FONTS_DIR = os.path.join(NODE_DIR, "fonts")
USER_FONTS_DIR = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "Windows", "Fonts")
WINDOWS_FONTS_DIR = r"C:\Windows\Fonts"
SUPPORTED_FONT_EXTS = (".ttf", ".otf")

ART_STYLES = [
    "Clean Solid",
    "Neon Glow",
    "Gold Metallic",
    "Chrome Silver",
    "3D Extrude Shadow",
    "Cinema Subtitle Box",
    "Cyberpunk Gradient",
    "Pop Art Comic",
    "Rose Gold Metallic",
    "Sunset Vaporwave",
    "Fire & Magma",
    "Ice & Frost",
    "Emerald Hologram",
    "Retro 80s Synth",
    "Double Outline",
    "Glassmorphism Box",
    "Long Drop Shadow",
    "Glitch RGB Split",
    "Sticker Cutout",
    "Pastel Gradient",
    "Platinum Metallic",
    "Bronze Copper",
    "Titanium Dark",
    "Royal Amethyst",
    "Ruby Crimson",
    "Neon Pink",
    "Neon Lime",
    "Electric Blue",
    "Ultraviolet Pulse",
    "Laser Red",
    "Toxic Acid",
    "Ocean Wave",
    "Aurora Borealis",
    "Cherry Blossom",
    "Galaxy Nebula",
    "Forest Moss",
    "Desert Sand",
    "Rainbow Prism",
    "Midnight Indigo",
    "Netflix Red Box",
    "YouTube Highlight",
    "News Ticker Bar",
    "Minimal White Pill",
    "Neon Frame Box",
    "Vintage Sepia",
    "Matrix Digital",
    "Manga Impact",
    "Soft Cloud",
    "Dark Grunge",
    "Holographic Foil",
]

PREFERRED_FONTS = [
    "malgun.ttf",
    "malgunbd.ttf",
    "NanumGothic.ttf",
    "NanumGothicBold.ttf",
    "NanumSquare.ttf",
    "arial.ttf",
    "arialbd.ttf",
]


def _ensure_custom_fonts_dir() -> None:
    if os.path.isdir(CUSTOM_FONTS_DIR):
        return
    try:
        os.makedirs(CUSTOM_FONTS_DIR, exist_ok=True)
    except OSError:
        pass


def _scan_fonts() -> Dict[str, str]:
    """Scan local node fonts/, user Windows Fonts, and C:\\Windows\\Fonts for .ttf/.otf files."""
    _ensure_custom_fonts_dir()
    font_map: Dict[str, str] = {}

    for directory in (CUSTOM_FONTS_DIR, USER_FONTS_DIR, WINDOWS_FONTS_DIR):
        if not directory or not os.path.isdir(directory):
            continue
        try:
            entries = sorted(os.listdir(directory), key=lambda s: s.lower())
        except OSError:
            continue

        for filename in entries:
            if not filename.lower().endswith(SUPPORTED_FONT_EXTS):
                continue
            full_path = os.path.join(directory, filename)
            if not os.path.isfile(full_path):
                continue
            # Prefer node-local fonts over system fonts if filenames collide
            if filename not in font_map:
                font_map[filename] = full_path

    if not font_map:
        font_map["Default (PIL)"] = ""
    return font_map


def _get_sorted_font_names() -> List[str]:
    font_map = _scan_fonts()
    names = list(font_map.keys())
    preferred = [n for n in PREFERRED_FONTS if n in font_map]
    others = [n for n in names if n not in preferred]
    return preferred + others


def _parse_hex_color(hex_str: str, fallback: Tuple[int, int, int] = (255, 255, 255)) -> Tuple[int, int, int]:
    """Parse #RRGGBB or #RGB hex string safely into an (R, G, B) tuple."""
    if not isinstance(hex_str, str):
        return fallback
    s = hex_str.strip().lstrip("#")
    if len(s) == 3:
        s = "".join(c * 2 for c in s)
    if len(s) != 6:
        return fallback
    try:
        return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
    except ValueError:
        return fallback


def _resolve_custom_path_only(custom_font_path: str) -> str:
    """Resolve user-provided custom font file or directory path, expanding env vars."""
    if not custom_font_path:
        return ""
    cleaned = os.path.expanduser(os.path.expandvars(custom_font_path.strip().strip('"').strip("'")))
    if os.path.isfile(cleaned) and cleaned.lower().endswith(SUPPORTED_FONT_EXTS):
        return cleaned
    if os.path.isdir(cleaned):
        try:
            candidates = sorted(
                f for f in os.listdir(cleaned)
                if f.lower().endswith(SUPPORTED_FONT_EXTS) and os.path.isfile(os.path.join(cleaned, f))
            )
            if candidates:
                return os.path.join(cleaned, candidates[0])
        except OSError:
            pass
    return ""


def _resolve_font_path(font_source: str, font_name: str, custom_font_path: str) -> str:
    """Resolve the best available font path with safe fallbacks for Korean/English."""
    if font_source == "Custom Font Path" and custom_font_path and custom_font_path.strip():
        custom_resolved = _resolve_custom_path_only(custom_font_path)
        if custom_resolved:
            return custom_resolved

    font_map = _scan_fonts()
    if font_name in font_map and font_map[font_name]:
        return font_map[font_name]

    for fallback_name in PREFERRED_FONTS:
        if fallback_name in font_map and font_map[fallback_name]:
            return font_map[fallback_name]

    for path in font_map.values():
        if path:
            return path
    return ""


def _load_font(font_path: str, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    size = max(8, int(size))
    if font_path and os.path.isfile(font_path):
        try:
            return ImageFont.truetype(font_path, size=size)
        except OSError:
            pass
    for fallback_name in PREFERRED_FONTS:
        candidate = os.path.join(WINDOWS_FONTS_DIR, fallback_name)
        if os.path.isfile(candidate):
            try:
                return ImageFont.truetype(candidate, size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def _scale_rgb(rgb: Tuple[int, int, int], factor: float) -> Tuple[int, int, int]:
    return tuple(max(0, min(255, int(round(c * factor)))) for c in rgb)


def _blend_rgb(c1: Tuple[int, int, int], c2: Tuple[int, int, int], t: float) -> Tuple[int, int, int]:
    return tuple(max(0, min(255, int(round(c1[i] * (1.0 - t) + c2[i] * t)))) for i in range(3))


def _resolve_custom_gradient(
    default_stops: List[Tuple[float, Tuple[int, int, int]]],
    default_glow: Tuple[int, int, int] | None,
    primary_rgb: Tuple[int, int, int],
    secondary_rgb: Tuple[int, int, int],
    is_metallic: bool = False,
) -> Tuple[List[Tuple[float, Tuple[int, int, int]]], Tuple[int, int, int] | None]:
    """Blend user primary/secondary colors into preset stops when customized from defaults."""
    has_p = primary_rgb != (255, 255, 255)
    has_s = secondary_rgb != (0, 240, 255)
    if not has_p and not has_s:
        return default_stops, default_glow

    c1 = primary_rgb if has_p else default_stops[0][1]
    c2 = secondary_rgb if has_s else ( _scale_rgb(c1, 0.65) if has_p else default_stops[-1][1] )

    if is_metallic:
        stops = [
            (0.00, _scale_rgb(c1, 0.52)),
            (0.30, _blend_rgb(c1, (255, 255, 255), 0.30)),
            (0.49, (255, 255, 255)),
            (0.62, c2),
            (1.00, _scale_rgb(c2, 0.45)),
        ]
    else:
        stops = [
            (0.00, c1),
            (0.50, _blend_rgb(c1, c2, 0.5)),
            (1.00, c2),
        ]
    glow = (secondary_rgb if has_s else primary_rgb) if default_glow is not None else None
    return stops, glow


def _create_vertical_gradient(
    width: int, height: int, stops: List[Tuple[float, Tuple[int, int, int]]]
) -> Image.Image:
    """Create a vertical RGB gradient image from normalized color stops [(pos, (r,g,b)), ...]."""
    y = np.linspace(0.0, 1.0, max(1, height), dtype=np.float32)
    r = np.zeros_like(y)
    g = np.zeros_like(y)
    b = np.zeros_like(y)

    positions = [s[0] for s in stops]
    r_vals = [s[1][0] for s in stops]
    g_vals = [s[1][1] for s in stops]
    b_vals = [s[1][2] for s in stops]

    r = np.interp(y, positions, r_vals)
    g = np.interp(y, positions, g_vals)
    b = np.interp(y, positions, b_vals)

    col = np.stack([r, g, b], axis=1).astype(np.uint8)  # [H, 3]
    arr = np.broadcast_to(col[:, None, :], (max(1, height), max(1, width), 3)).copy()
    return Image.fromarray(arr, mode="RGB")


def _create_diagonal_gradient(
    width: int, height: int, c1: Tuple[int, int, int], c2: Tuple[int, int, int]
) -> Image.Image:
    """Create a smooth diagonal RGB gradient between two colors."""
    w = max(1, width)
    h = max(1, height)
    x = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    y = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    t = (0.7 * x + 0.3 * y)
    arr = np.zeros((h, w, 3), dtype=np.uint8)
    for ch in range(3):
        arr[:, :, ch] = np.clip((1.0 - t) * c1[ch] + t * c2[ch], 0, 255).astype(np.uint8)
    return Image.fromarray(arr, mode="RGB")


def _render_styled_text_layer(
    text: str,
    font_path: str,
    font_size: int,
    scale: float,
    art_style: str,
    primary_rgb: Tuple[int, int, int],
    secondary_rgb: Tuple[int, int, int],
    stroke_width: int,
    stroke_rgb: Tuple[int, int, int],
    shadow_offset: int,
) -> Image.Image:
    """Render styled text at supersampled resolution and downsample for crisp anti-aliasing."""
    effective_px = max(8, int(round(font_size * scale)))
    ss = 2 if effective_px <= 280 else 1

    render_size = effective_px * ss
    sw = max(0, int(round(stroke_width * scale * ss)))
    sh_off = max(0, int(round(shadow_offset * scale * ss)))
    font = _load_font(font_path, render_size)

    # Measure tight text bounding box
    dummy = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    dummy_draw = ImageDraw.Draw(dummy)
    bbox = dummy_draw.multiline_textbbox((0, 0), text, font=font, stroke_width=sw, align="center")
    text_w = max(1, int(round(bbox[2] - bbox[0])))
    text_h = max(1, int(round(bbox[3] - bbox[1])))

    box_styles = (
        "Cinema Subtitle Box",
        "Glassmorphism Box",
        "Netflix Red Box",
        "YouTube Highlight",
        "News Ticker Bar",
        "Minimal White Pill",
        "Neon Frame Box",
    )
    glow_pad = (36 * ss) if art_style not in box_styles and art_style not in ("Clean Solid", "3D Extrude Shadow", "Pop Art Comic") else 0
    box_pad_x = (28 * ss) if art_style in box_styles else 0
    box_pad_y = (16 * ss) if art_style in box_styles else 0
    extra_pad = (24 * ss) if art_style in ("Sticker Cutout", "Double Outline", "Long Drop Shadow", "Glitch RGB Split", "Manga Impact", "Dark Grunge") else 0
    pad = int(max(12 * ss, sh_off + sw + glow_pad + extra_pad, box_pad_x + box_pad_y))

    canvas_w = int(text_w + pad * 2)
    canvas_h = int(text_h + pad * 2)
    draw_x = int(round(pad - bbox[0]))
    draw_y = int(round(pad - bbox[1]))

    layer = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))

    def draw_glyph_mask(offset_x: int = 0, offset_y: int = 0, extra_stroke: int = 0) -> Image.Image:
        m = Image.new("L", (canvas_w, canvas_h), 0)
        d = ImageDraw.Draw(m)
        d.multiline_text(
            (draw_x + offset_x, draw_y + offset_y),
            text,
            font=font,
            fill=255,
            stroke_width=extra_stroke,
            stroke_fill=255 if extra_stroke > 0 else None,
            align="center",
        )
        return m

    def paste_colored_mask(target: Image.Image, mask: Image.Image, rgb: Tuple[int, int, int], alpha: int = 255) -> None:
        if alpha < 255:
            mask = mask.point(lambda p: int(p * alpha / 255))
        color_img = Image.new("RGBA", target.size, (*rgb, 255))
        color_img.putalpha(mask)
        target.alpha_composite(color_img)

    def paste_drop_shadow(extra_sw: int = sw, alpha: int = 170) -> None:
        if sh_off <= 0:
            return
        sh_mask = draw_glyph_mask(sh_off, sh_off, extra_sw).filter(ImageFilter.GaussianBlur(max(1, 2 * ss)))
        paste_colored_mask(layer, sh_mask, (0, 0, 0), alpha)

    if art_style == "Clean Solid":
        paste_drop_shadow(sw, 155)
        d = ImageDraw.Draw(layer)
        d.multiline_text(
            (draw_x, draw_y),
            text,
            font=font,
            fill=(*primary_rgb, 255),
            stroke_width=sw,
            stroke_fill=(*stroke_rgb, 255) if sw > 0 else None,
            align="center",
        )

    elif art_style == "Neon Glow":
        paste_drop_shadow(sw, 165)
        base_mask = draw_glyph_mask(0, 0, 0)
        for radius, alpha in ((22 * ss, 90), (10 * ss, 150), (4 * ss, 210)):
            glow = base_mask.filter(ImageFilter.GaussianBlur(radius))
            paste_colored_mask(layer, glow, secondary_rgb, alpha)
        d = ImageDraw.Draw(layer)
        if sw > 0:
            d.multiline_text(
                (draw_x, draw_y),
                text,
                font=font,
                fill=(*primary_rgb, 255),
                stroke_width=sw,
                stroke_fill=(*secondary_rgb, 255),
                align="center",
            )
        else:
            d.multiline_text((draw_x, draw_y), text, font=font, fill=(*primary_rgb, 255), align="center")

    elif art_style in ("Gold Metallic", "Chrome Silver"):
        default_stops = (
            [(0.00, (140, 92, 18)), (0.28, (255, 224, 120)), (0.48, (255, 248, 205)), (0.54, (198, 138, 28)), (0.82, (242, 195, 78)), (1.00, (115, 70, 12))]
            if art_style == "Gold Metallic"
            else [(0.00, (110, 125, 145)), (0.25, (235, 244, 255)), (0.48, (255, 255, 255)), (0.52, (62, 72, 88)), (0.78, (205, 215, 230)), (1.00, (140, 150, 165))]
        )
        stops, _ = _resolve_custom_gradient(default_stops, None, primary_rgb, secondary_rgb, is_metallic=True)
        if sh_off > 0:
            sh_mask = draw_glyph_mask(sh_off, sh_off, sw).filter(ImageFilter.GaussianBlur(max(1, 2 * ss)))
            paste_colored_mask(layer, sh_mask, (15, 15, 20), 175)
        if sw > 0:
            stroke_mask = draw_glyph_mask(0, 0, sw)
            paste_colored_mask(layer, stroke_mask, stroke_rgb, 255)
        grad = _create_vertical_gradient(canvas_w, canvas_h, stops).convert("RGBA")
        fill_mask = draw_glyph_mask(0, 0, 0)
        grad.putalpha(fill_mask)
        layer.alpha_composite(grad)

    elif art_style == "3D Extrude Shadow":
        depth = max(3 * ss, sh_off)
        step = max(1, ss)
        extrude_rgb = tuple(max(0, int(c * 0.45)) for c in secondary_rgb)
        for d_step in range(depth, 0, -step):
            m = draw_glyph_mask(d_step, d_step, sw)
            paste_colored_mask(layer, m, extrude_rgb, 235)
        d = ImageDraw.Draw(layer)
        d.multiline_text(
            (draw_x, draw_y),
            text,
            font=font,
            fill=(*primary_rgb, 255),
            stroke_width=sw,
            stroke_fill=(*stroke_rgb, 255) if sw > 0 else None,
            align="center",
        )

    elif art_style == "Cinema Subtitle Box":
        box_left = max(0, pad - box_pad_x)
        box_top = max(0, pad - box_pad_y)
        box_right = min(canvas_w, pad + text_w + box_pad_x)
        box_bottom = min(canvas_h, pad + text_h + box_pad_y)
        d = ImageDraw.Draw(layer)
        d.rounded_rectangle(
            [box_left, box_top, box_right, box_bottom],
            radius=max(6, 12 * ss),
            fill=(10, 12, 18, 190),
        )
        paste_drop_shadow(sw, 150)
        d.multiline_text(
            (draw_x, draw_y),
            text,
            font=font,
            fill=(*primary_rgb, 255),
            stroke_width=sw,
            stroke_fill=(*stroke_rgb, 255) if sw > 0 else None,
            align="center",
        )

    elif art_style == "Cyberpunk Gradient":
        paste_drop_shadow(sw, 165)
        c1 = secondary_rgb
        c2 = (255, 0, 175) if primary_rgb == (255, 255, 255) else primary_rgb
        base_mask = draw_glyph_mask(0, 0, 0)
        glow_outer = base_mask.filter(ImageFilter.GaussianBlur(14 * ss))
        paste_colored_mask(layer, glow_outer, c2, 130)
        glow_inner = base_mask.filter(ImageFilter.GaussianBlur(5 * ss))
        paste_colored_mask(layer, glow_inner, c1, 160)

        if sw > 0:
            stroke_mask = draw_glyph_mask(0, 0, sw)
            paste_colored_mask(layer, stroke_mask, stroke_rgb, 255)

        grad = _create_diagonal_gradient(canvas_w, canvas_h, c1, c2).convert("RGBA")
        grad.putalpha(base_mask)
        layer.alpha_composite(grad)

    elif art_style == "Pop Art Comic":
        pop_sw = max(sw, 5 * ss)
        hard_off = max(sh_off, 6 * ss)
        hard_shadow_mask = draw_glyph_mask(hard_off, hard_off, pop_sw)
        paste_colored_mask(layer, hard_shadow_mask, secondary_rgb, 255)
        d = ImageDraw.Draw(layer)
        d.multiline_text(
            (draw_x, draw_y),
            text,
            font=font,
            fill=(*primary_rgb, 255),
            stroke_width=pop_sw,
            stroke_fill=(*stroke_rgb, 255),
            align="center",
        )

    elif art_style in ("Rose Gold Metallic", "Sunset Vaporwave", "Fire & Magma", "Ice & Frost", "Emerald Hologram", "Retro 80s Synth"):
        presets = {
            "Rose Gold Metallic": (
                [(0.00, (145, 78, 86)), (0.30, (255, 198, 192)), (0.50, (255, 240, 238)), (0.65, (214, 128, 134)), (1.00, (125, 60, 68))],
                None,
            ),
            "Sunset Vaporwave": (
                [(0.00, (255, 214, 70)), (0.45, (255, 94, 142)), (1.00, (132, 52, 235))],
                (255, 94, 142),
            ),
            "Fire & Magma": (
                [(0.00, (255, 250, 190)), (0.35, (255, 180, 30)), (0.72, (245, 72, 20)), (1.00, (145, 16, 12))],
                (255, 90, 20),
            ),
            "Ice & Frost": (
                [(0.00, (255, 255, 255)), (0.38, (185, 240, 255)), (0.75, (72, 185, 245)), (1.00, (24, 92, 165))],
                (110, 215, 255),
            ),
            "Emerald Hologram": (
                [(0.00, (210, 255, 235)), (0.40, (48, 240, 175)), (0.78, (12, 165, 130)), (1.00, (8, 85, 95))],
                (48, 240, 175),
            ),
            "Retro 80s Synth": (
                [(0.00, (70, 210, 255)), (0.45, (245, 250, 255)), (0.50, (45, 25, 95)), (0.72, (255, 65, 185)), (1.00, (150, 20, 135))],
                (255, 65, 185),
            ),
        }
        stops, glow_rgb = presets[art_style]
        stops, glow_rgb = _resolve_custom_gradient(
            stops, glow_rgb, primary_rgb, secondary_rgb, is_metallic=(art_style == "Rose Gold Metallic")
        )
        base_mask = draw_glyph_mask(0, 0, 0)
        paste_drop_shadow(sw, 165)
        if glow_rgb is not None:
            glow_img = base_mask.filter(ImageFilter.GaussianBlur(12 * ss))
            paste_colored_mask(layer, glow_img, glow_rgb, 145)

        if sw > 0:
            stroke_mask = draw_glyph_mask(0, 0, sw)
            paste_colored_mask(layer, stroke_mask, stroke_rgb, 255)

        grad = _create_vertical_gradient(canvas_w, canvas_h, stops).convert("RGBA")
        grad.putalpha(base_mask)
        layer.alpha_composite(grad)

    elif art_style == "Double Outline":
        inner_sw = max(2 * ss, sw)
        outer_sw = inner_sw + max(3 * ss, sw + 2 * ss)
        if sh_off > 0:
            sh_mask = draw_glyph_mask(sh_off, sh_off, outer_sw).filter(ImageFilter.GaussianBlur(max(1, 2 * ss)))
            paste_colored_mask(layer, sh_mask, (0, 0, 0), 140)
        paste_colored_mask(layer, draw_glyph_mask(0, 0, outer_sw), secondary_rgb, 255)
        paste_colored_mask(layer, draw_glyph_mask(0, 0, inner_sw), stroke_rgb, 255)
        paste_colored_mask(layer, draw_glyph_mask(0, 0, 0), primary_rgb, 255)

    elif art_style == "Glassmorphism Box":
        box_left = max(0, pad - box_pad_x)
        box_top = max(0, pad - box_pad_y)
        box_right = min(canvas_w, pad + text_w + box_pad_x)
        box_bottom = min(canvas_h, pad + text_h + box_pad_y)
        d = ImageDraw.Draw(layer)
        d.rounded_rectangle(
            [box_left, box_top, box_right, box_bottom],
            radius=max(8, 16 * ss),
            fill=(255, 255, 255, 48),
            outline=(255, 255, 255, 145),
            width=max(1, 2 * ss),
        )
        paste_drop_shadow(sw, 150)
        d.multiline_text(
            (draw_x, draw_y),
            text,
            font=font,
            fill=(*primary_rgb, 255),
            stroke_width=sw,
            stroke_fill=(*stroke_rgb, 255) if sw > 0 else None,
            align="center",
        )

    elif art_style == "Long Drop Shadow":
        long_len = max(10 * ss, sh_off * 2)
        step = max(1, ss)
        for d_step in range(long_len, 0, -step):
            fade_alpha = int(175 * (1.0 - d_step / (long_len + 1)))
            m = draw_glyph_mask(d_step, d_step, sw)
            paste_colored_mask(layer, m, secondary_rgb, max(12, fade_alpha))
        d = ImageDraw.Draw(layer)
        d.multiline_text(
            (draw_x, draw_y),
            text,
            font=font,
            fill=(*primary_rgb, 255),
            stroke_width=sw,
            stroke_fill=(*stroke_rgb, 255) if sw > 0 else None,
            align="center",
        )

    elif art_style == "Glitch RGB Split":
        paste_drop_shadow(sw, 155)
        split_off = max(3 * ss, sh_off)
        paste_colored_mask(layer, draw_glyph_mask(-split_off, 0, sw), (0, 240, 255), 210)
        paste_colored_mask(layer, draw_glyph_mask(split_off, 0, sw), (255, 35, 95), 210)
        d = ImageDraw.Draw(layer)
        d.multiline_text(
            (draw_x, draw_y),
            text,
            font=font,
            fill=(*primary_rgb, 255),
            stroke_width=sw,
            stroke_fill=(*stroke_rgb, 255) if sw > 0 else None,
            align="center",
        )

    elif art_style == "Sticker Cutout":
        sticker_sw = max(8 * ss, sw + 6 * ss)
        if sh_off > 0:
            sh_mask = draw_glyph_mask(sh_off, sh_off, sticker_sw).filter(ImageFilter.GaussianBlur(max(2, 4 * ss)))
            paste_colored_mask(layer, sh_mask, (0, 0, 0), 150)
        paste_colored_mask(layer, draw_glyph_mask(0, 0, sticker_sw), (255, 255, 255), 255)
        if sw > 0:
            paste_colored_mask(layer, draw_glyph_mask(0, 0, sw), stroke_rgb, 255)
        paste_colored_mask(layer, draw_glyph_mask(0, 0, 0), primary_rgb, 255)

    elif art_style == "Pastel Gradient":
        c1 = (255, 196, 224) if primary_rgb == (255, 255, 255) else primary_rgb
        c2 = (168, 232, 255) if secondary_rgb == (0, 240, 255) else secondary_rgb
        if sh_off > 0:
            sh_mask = draw_glyph_mask(sh_off, sh_off, sw).filter(ImageFilter.GaussianBlur(max(2, 3 * ss)))
            paste_colored_mask(layer, sh_mask, (40, 30, 65), 110)
        if sw > 0:
            paste_colored_mask(layer, draw_glyph_mask(0, 0, sw), stroke_rgb, 255)
        grad = _create_diagonal_gradient(canvas_w, canvas_h, c1, c2).convert("RGBA")
        grad.putalpha(draw_glyph_mask(0, 0, 0))
        layer.alpha_composite(grad)

    elif art_style in (
        "Platinum Metallic", "Bronze Copper", "Titanium Dark", "Royal Amethyst", "Ruby Crimson",
        "Ocean Wave", "Aurora Borealis", "Cherry Blossom", "Galaxy Nebula", "Forest Moss",
        "Desert Sand", "Rainbow Prism", "Midnight Indigo", "Vintage Sepia", "Dark Grunge",
        "Holographic Foil",
    ):
        v_presets = {
            "Platinum Metallic": ([(0.0, (185, 192, 204)), (0.35, (250, 252, 255)), (0.52, (130, 140, 155)), (0.85, (235, 240, 248)), (1.0, (150, 160, 175))], None),
            "Bronze Copper": ([(0.0, (120, 58, 24)), (0.35, (235, 155, 95)), (0.50, (255, 220, 185)), (0.70, (175, 88, 38)), (1.0, (92, 42, 16))], None),
            "Titanium Dark": ([(0.0, (48, 54, 66)), (0.35, (145, 156, 175)), (0.52, (72, 80, 96)), (0.82, (118, 128, 145)), (1.0, (32, 36, 44))], None),
            "Royal Amethyst": ([(0.0, (82, 24, 130)), (0.35, (205, 135, 255)), (0.52, (245, 215, 255)), (0.75, (135, 45, 200)), (1.0, (60, 16, 98))], (175, 95, 255)),
            "Ruby Crimson": ([(0.0, (115, 12, 28)), (0.35, (255, 95, 120)), (0.52, (255, 200, 210)), (0.75, (195, 20, 48)), (1.0, (88, 8, 20))], (255, 50, 85)),
            "Ocean Wave": ([(0.0, (190, 250, 255)), (0.40, (24, 195, 230)), (0.80, (12, 95, 175)), (1.0, (6, 42, 105))], (30, 200, 235)),
            "Aurora Borealis": ([(0.0, (120, 255, 195)), (0.45, (35, 220, 235)), (0.80, (145, 85, 255)), (1.0, (85, 35, 175))], (80, 240, 205)),
            "Cherry Blossom": ([(0.0, (255, 245, 250)), (0.45, (255, 175, 208)), (0.85, (240, 110, 165)), (1.0, (195, 65, 125))], (255, 165, 200)),
            "Galaxy Nebula": ([(0.0, (255, 135, 235)), (0.42, (125, 65, 245)), (0.78, (35, 85, 210)), (1.0, (18, 22, 75))], (155, 85, 255)),
            "Forest Moss": ([(0.0, (205, 250, 155)), (0.45, (72, 195, 92)), (0.85, (24, 115, 55)), (1.0, (12, 58, 28))], None),
            "Desert Sand": ([(0.0, (255, 240, 200)), (0.45, (235, 185, 110)), (0.85, (195, 110, 58)), (1.0, (125, 58, 28))], None),
            "Rainbow Prism": ([(0.0, (255, 75, 75)), (0.20, (255, 195, 45)), (0.40, (85, 235, 95)), (0.60, (45, 215, 255)), (0.80, (125, 95, 255)), (1.0, (255, 75, 205))], (180, 200, 255)),
            "Midnight Indigo": ([(0.0, (195, 210, 245)), (0.40, (75, 105, 195)), (0.80, (28, 38, 105)), (1.0, (12, 16, 48))], (95, 125, 225)),
            "Vintage Sepia": ([(0.0, (250, 236, 205)), (0.50, (205, 165, 115)), (1.0, (115, 78, 45))], None),
            "Dark Grunge": ([(0.0, (165, 170, 178)), (0.50, (82, 86, 94)), (1.0, (28, 30, 34))], None),
            "Holographic Foil": ([(0.0, (255, 195, 240)), (0.28, (175, 245, 255)), (0.55, (225, 255, 195)), (0.80, (215, 185, 255)), (1.0, (255, 215, 230))], (200, 235, 255)),
        }
        stops, glow_rgb = v_presets[art_style]
        metallic_set = {"Platinum Metallic", "Bronze Copper", "Titanium Dark", "Royal Amethyst", "Ruby Crimson"}
        stops, glow_rgb = _resolve_custom_gradient(
            stops, glow_rgb, primary_rgb, secondary_rgb, is_metallic=(art_style in metallic_set)
        )
        base_mask = draw_glyph_mask(0, 0, 0)
        paste_drop_shadow(sw, 165)
        if glow_rgb is not None:
            paste_colored_mask(layer, base_mask.filter(ImageFilter.GaussianBlur(10 * ss)), glow_rgb, 135)
        if sw > 0:
            paste_colored_mask(layer, draw_glyph_mask(0, 0, sw), stroke_rgb, 255)
        grad = _create_vertical_gradient(canvas_w, canvas_h, stops).convert("RGBA")
        grad.putalpha(base_mask)
        layer.alpha_composite(grad)

    elif art_style in ("Neon Pink", "Neon Lime", "Electric Blue", "Ultraviolet Pulse", "Laser Red", "Toxic Acid", "Matrix Digital", "Soft Cloud"):
        n_presets = {
            "Neon Pink": ((255, 235, 248), (255, 35, 165)),
            "Neon Lime": ((240, 255, 210), (120, 255, 35)),
            "Electric Blue": ((225, 248, 255), (30, 145, 255)),
            "Ultraviolet Pulse": ((245, 225, 255), (165, 45, 255)),
            "Laser Red": ((255, 225, 225), (255, 25, 45)),
            "Toxic Acid": ((245, 255, 190), (185, 255, 20)),
            "Matrix Digital": ((205, 255, 215), (0, 230, 75)),
            "Soft Cloud": ((255, 255, 255), (135, 205, 255)),
        }
        core_rgb, glow_rgb = n_presets[art_style]
        if primary_rgb != (255, 255, 255):
            core_rgb = primary_rgb
        if secondary_rgb != (0, 240, 255):
            glow_rgb = secondary_rgb
        base_mask = draw_glyph_mask(0, 0, 0)
        paste_drop_shadow(sw, 165)
        for radius, alpha in ((20 * ss, 90), (9 * ss, 150), (3 * ss, 200)):
            paste_colored_mask(layer, base_mask.filter(ImageFilter.GaussianBlur(radius)), glow_rgb, alpha)
        d = ImageDraw.Draw(layer)
        d.multiline_text(
            (draw_x, draw_y), text, font=font,
            fill=(*core_rgb, 255),
            stroke_width=sw,
            stroke_fill=(*glow_rgb, 255) if sw > 0 else None,
            align="center",
        )

    elif art_style in ("Netflix Red Box", "YouTube Highlight", "News Ticker Bar", "Minimal White Pill", "Neon Frame Box"):
        b_presets = {
            "Netflix Red Box": ((215, 15, 28, 235), None, (255, 255, 255)),
            "YouTube Highlight": ((255, 214, 10, 240), None, (15, 15, 18)),
            "News Ticker Bar": ((14, 32, 78, 235), (255, 195, 35, 220), (255, 255, 255)),
            "Minimal White Pill": ((255, 255, 255, 235), (210, 215, 225, 255), (20, 24, 32)),
            "Neon Frame Box": ((10, 14, 24, 185), (*secondary_rgb, 255), primary_rgb),
        }
        fill_rgba, outline_rgba, txt_rgb = b_presets[art_style]
        if primary_rgb != (255, 255, 255):
            txt_rgb = primary_rgb
        if secondary_rgb != (0, 240, 255) and outline_rgba is not None:
            outline_rgba = (*secondary_rgb, 255)
        box_left = max(0, pad - box_pad_x)
        box_top = max(0, pad - box_pad_y)
        box_right = min(canvas_w, pad + text_w + box_pad_x)
        box_bottom = min(canvas_h, pad + text_h + box_pad_y)
        d = ImageDraw.Draw(layer)
        d.rounded_rectangle(
            [box_left, box_top, box_right, box_bottom],
            radius=max(8, 16 * ss) if art_style in ("Minimal White Pill", "Neon Frame Box") else max(4, 8 * ss),
            fill=fill_rgba,
            outline=outline_rgba,
            width=max(2, 3 * ss) if outline_rgba else 0,
        )
        paste_drop_shadow(sw if art_style not in ("Minimal White Pill", "YouTube Highlight") else 0, 140)
        d.multiline_text(
            (draw_x, draw_y), text, font=font,
            fill=(*txt_rgb, 255),
            stroke_width=sw if art_style not in ("Minimal White Pill", "YouTube Highlight") else 0,
            stroke_fill=(*stroke_rgb, 255) if sw > 0 else None,
            align="center",
        )

    elif art_style == "Manga Impact":
        m_sw = max(sw, 5 * ss)
        hard_off = max(sh_off, 7 * ss)
        paste_colored_mask(layer, draw_glyph_mask(hard_off, hard_off, m_sw + 2 * ss), (0, 0, 0), 255)
        paste_colored_mask(layer, draw_glyph_mask(0, 0, m_sw + 3 * ss), (255, 255, 255), 255)
        paste_colored_mask(layer, draw_glyph_mask(0, 0, m_sw), (0, 0, 0), 255)
        paste_colored_mask(layer, draw_glyph_mask(0, 0, 0), primary_rgb, 255)

    if ss > 1:
        target_w = max(1, canvas_w // ss)
        target_h = max(1, canvas_h // ss)
        layer = layer.resize((target_w, target_h), resample=Image.Resampling.LANCZOS)

    return layer


class InteractiveArtTextOverlay:
    """ComfyUI node for interactive styled art text overlay on images and video batches."""

    @classmethod
    def INPUT_TYPES(cls):
        font_names = _get_sorted_font_names()
        return {
            "required": {
                "image": ("IMAGE",),
                "text": ("STRING", {"multiline": True, "default": "ART"}),
                "font_source": (["System & Custom Fonts", "Custom Font Path"],),
                "font_name": (font_names,),
                "custom_font_path": ("STRING", {"default": ""}),
                "font_size": ("INT", {"default": 90, "min": 10, "max": 1000, "step": 1}),
                "art_style": (ART_STYLES,),
                "primary_color": ("STRING", {"default": "#FFFFFF"}),
                "secondary_color": ("STRING", {"default": "#00F0FF"}),
                "stroke_width": ("INT", {"default": 3, "min": 0, "max": 50, "step": 1}),
                "stroke_color": ("STRING", {"default": "#000000"}),
                "shadow_offset": ("INT", {"default": 6, "min": 0, "max": 100, "step": 1}),
                "opacity": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.05}),
                "pos_x": ("FLOAT", {"default": 0.5, "min": 0.0, "max": 1.0, "step": 0.001}),
                "pos_y": ("FLOAT", {"default": 0.5, "min": 0.0, "max": 1.0, "step": 0.001}),
                "scale": ("FLOAT", {"default": 1.0, "min": 0.1, "max": 10.0, "step": 0.01}),
                "rotation": ("FLOAT", {"default": 0.0, "min": -180.0, "max": 180.0, "step": 0.5}),
            }
        }

    RETURN_TYPES = ("IMAGE", "MASK")
    RETURN_NAMES = ("image", "mask")
    FUNCTION = "render_text"
    CATEGORY = "image/text"

    def render_text(
        self,
        image: torch.Tensor,
        text: str,
        font_source: str,
        font_name: str,
        custom_font_path: str,
        font_size: int,
        art_style: str,
        primary_color: str,
        secondary_color: str,
        stroke_width: int,
        stroke_color: str,
        shadow_offset: int,
        opacity: float,
        pos_x: float,
        pos_y: float,
        scale: float,
        rotation: float,
    ):
        batch_size, img_h, img_w, _ = image.shape

        if not text or not text.strip():
            empty_mask = torch.zeros((batch_size, img_h, img_w), dtype=torch.float32, device=image.device)
            return (image, empty_mask)

        font_path = _resolve_font_path(font_source, font_name, custom_font_path)
        primary_rgb = _parse_hex_color(primary_color, (255, 255, 255))
        secondary_rgb = _parse_hex_color(secondary_color, (0, 240, 255))
        stroke_rgb = _parse_hex_color(stroke_color, (0, 0, 0))

        styled_layer = _render_styled_text_layer(
            text=text,
            font_path=font_path,
            font_size=font_size,
            scale=scale,
            art_style=art_style,
            primary_rgb=primary_rgb,
            secondary_rgb=secondary_rgb,
            stroke_width=stroke_width,
            stroke_rgb=stroke_rgb,
            shadow_offset=shadow_offset,
        )

        if abs(rotation) > 1e-3:
            # Negative angle matches clockwise positive rotation on HTML5 Canvas
            styled_layer = styled_layer.rotate(-rotation, resample=Image.Resampling.BICUBIC, expand=True)

        if opacity < 1.0:
            alpha = styled_layer.getchannel("A").point(lambda p: int(round(p * max(0.0, min(1.0, opacity)))))
            styled_layer.putalpha(alpha)

        # Build full-frame RGBA overlay once for the entire batch
        full_overlay = Image.new("RGBA", (img_w, img_h), (0, 0, 0, 0))
        paste_x = int(round(pos_x * img_w - styled_layer.width / 2.0))
        paste_y = int(round(pos_y * img_h - styled_layer.height / 2.0))
        full_overlay.paste(styled_layer, (paste_x, paste_y), styled_layer)

        overlay_np = np.asarray(full_overlay, dtype=np.float32) / 255.0  # [H, W, 4]
        overlay_rgb = overlay_np[:, :, :3]  # [H, W, 3]
        overlay_alpha = overlay_np[:, :, 3:4]  # [H, W, 1]

        img_np = image.detach().cpu().numpy().astype(np.float32)
        if img_np.shape[-1] == 4:
            base_rgb = img_np[:, :, :, :3]
            comp_rgb = base_rgb * (1.0 - overlay_alpha[None, ...]) + overlay_rgb[None, ...] * overlay_alpha[None, ...]
            comp = np.concatenate([comp_rgb, img_np[:, :, :, 3:4]], axis=-1)
        else:
            comp = img_np * (1.0 - overlay_alpha[None, ...]) + overlay_rgb[None, ...] * overlay_alpha[None, ...]

        out_image = torch.from_numpy(np.clip(comp, 0.0, 1.0)).to(dtype=image.dtype, device=image.device)
        mask_single = torch.from_numpy(overlay_alpha[:, :, 0]).to(dtype=torch.float32, device=image.device)
        out_mask = mask_single.unsqueeze(0).expand(batch_size, -1, -1).contiguous()

        return (out_image, out_mask)


if PromptServer is not None and getattr(PromptServer, "instance", None) is not None and web is not None:
    @PromptServer.instance.routes.get("/interactive_art_text/font")
    async def serve_interactive_art_font(request):
        font_source = request.query.get("font_source", "System & Custom Fonts")
        font_name = request.query.get("font_name", "")
        custom_font_path = request.query.get("custom_font_path", "")
        if font_source == "Custom Font Path" and custom_font_path.strip():
            resolved = _resolve_custom_path_only(custom_font_path)
            if not resolved:
                return web.Response(status=404, text="Custom font path not found")
        else:
            resolved = _resolve_font_path(font_source, font_name, custom_font_path)
        if not resolved or not os.path.isfile(resolved):
            return web.Response(status=404, text="Font not found")
        mime = "font/otf" if resolved.lower().endswith(".otf") else "font/ttf"
        return web.FileResponse(resolved, headers={"Content-Type": mime, "Cache-Control": "no-cache"})


NODE_CLASS_MAPPINGS = {
    "InteractiveArtTextOverlay": InteractiveArtTextOverlay,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "InteractiveArtTextOverlay": "Interactive Art Text Overlay",
}
