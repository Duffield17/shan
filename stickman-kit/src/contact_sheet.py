"""Review sheet: one row per character, columns idle / move / react, on #111."""
from xml.sax.saxutils import escape

from . import config
from .export import svg_to_png
from .render_svg import Renderer

SLOTS = [("idle", "IDLE"), ("move", "MOVE"), ("react", "REACT")]


def build(char_ids, path):
    cfg, pal = config.sheet(), config.palette()["sheet"]
    crop, s = cfg["crop"], cfg["cell_scale"]
    cw, ch = crop["width"] * s, crop["height"] * s
    m, gap, lab, head = cfg["margin"], cfg["gap"], cfg["label_column"], cfg["header_height"]
    W = m * 2 + lab + len(SLOTS) * cw + (len(SLOTS) - 1) * gap
    H = m * 2 + head + len(char_ids) * ch + (len(char_ids) - 1) * gap
    font = cfg["font_family"]
    parts = [
        f'<rect width="{W}" height="{H}" fill="{pal["background"]}"/>',
        f'<text x="{m}" y="{m + 34}" font-family="{font}" font-size="34" font-weight="bold" '
        f'letter-spacing="2" fill="{pal["title"]}">{escape(cfg["title"])}</text>',
    ]
    for i, (_, label) in enumerate(SLOTS):
        x = m + lab + i * (cw + gap) + cw / 2
        parts.append(f'<text x="{x:.1f}" y="{m + head - 22}" text-anchor="middle" font-family="{font}" '
                     f'font-size="22" letter-spacing="4" fill="{pal["label"]}">{label}</text>')
    for r, cid in enumerate(char_ids):
        rend = Renderer(cid)
        y = m + head + r * (ch + gap)
        parts.append(f'<text x="{m}" y="{y + ch / 2 + 12:.1f}" font-family="{font}" font-size="34" '
                     f'font-weight="bold" fill="{rend.pal["body"]}">{escape(rend.char["display_name"])}</text>')
        by_slot = {p.get("slot"): p["name"] for p in rend.char["poses"]}
        for i, (slot, _) in enumerate(SLOTS):
            if slot not in by_slot:
                continue
            x = m + lab + i * (cw + gap)
            ground = ""
            if cfg["show_ground"]:
                gy = rend.sk["ground_y"]
                ground = (f'<line x1="{crop["x"]}" y1="{gy}" x2="{crop["x"] + crop["width"]}" y2="{gy}" '
                          f'stroke="{pal["ground"]}" stroke-width="4"/>')
            parts.append(
                f'<svg x="{x:.1f}" y="{y:.1f}" width="{cw:.1f}" height="{ch:.1f}" '
                f'viewBox="{crop["x"]} {crop["y"]} {crop["width"]} {crop["height"]}">'
                f'{ground}{rend.group(by_slot[slot])}</svg>')
            parts.append(f'<text x="{x + cw / 2:.1f}" y="{y + ch - 4:.1f}" text-anchor="middle" '
                         f'font-family="{font}" font-size="18" fill="{pal["label"]}">'
                         f'{escape(by_slot[slot])}</text>')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W:.0f}" height="{H:.0f}" '
           f'viewBox="0 0 {W:.1f} {H:.1f}">{"".join(parts)}</svg>')
    svg_to_png(svg, path)
    return path
