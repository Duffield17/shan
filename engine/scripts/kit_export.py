"""Export stickman-kit characters and the apartment background for the scene engine.

    python3 scripts/kit_export.py            (run from engine/)

Writes:
  assets/rigs/<id>.rig.json        bones, pivots, draw order, parts, poses, clips
  assets/rigs/<id>/<part>.png      one sprite per bone part, cropped, rest-pose coordinates
  assets/bg/apartment/*.png        background layers (the baked-in phone removed from the near layer)
"""
import io
import json
import re
import sys
from pathlib import Path

import cairosvg
from PIL import Image

ENGINE = Path(__file__).resolve().parent.parent
KIT = ENGINE.parent / "stickman-kit"
sys.path.insert(0, str(KIT))

from src import config  # noqa: E402
from src.accessories import render_parts  # noqa: E402
from src.render_svg import Renderer, NEAR_FIRST_ORDER  # noqa: E402
from src.rig import BONES  # noqa: E402

PAD = 4


def raster(fragment, sk):
    w, h = sk["canvas"]["width"], sk["canvas"]["height"]
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}">'
           f'<g fill="none" stroke-width="{sk["stroke_width"]}" stroke-linecap="round" '
           f'stroke-linejoin="round">{fragment}</g></svg>')
    img = Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg.encode()))).convert("RGBA")
    box = img.getchannel("A").getbbox()
    if not box:
        return None, None
    box = (max(0, box[0] - PAD), max(0, box[1] - PAD), min(w, box[2] + PAD), min(h, box[3] + PAD))
    return img.crop(box), box


def export_character(cid, out_dir):
    r = Renderer(cid)
    sk = r.sk
    part_dir = out_dir / cid
    part_dir.mkdir(parents=True, exist_ok=True)
    parts = []

    def save(part_id, bone, frag, kind, extra=None):
        img, box = raster(frag, sk)
        if img is None:
            return
        name = f"{part_id}.png"
        img.save(part_dir / name, optimize=False)
        p = {"id": part_id, "bone": bone, "kind": kind, "src": f"{cid}/{name}",
             "x": box[0], "y": box[1], "w": box[2] - box[0], "h": box[3] - box[1]}
        p.update(extra or {})
        parts.append(p)

    for name, *_ in BONES:
        save(f"bone_{name}", name, r._bone_body(name, {}), "base")
    ctx = {"sk": sk, "pal": r.pal, "angles": {}, "pose": {}}
    for p in render_parts(ctx, r.char.get("accessories", [])):
        extra = {}
        if p.get("hang"):
            extra["hang"] = p["hang"]
        if p.get("behind"):
            extra["behind"] = True
        if p.get("show_in_slots"):
            extra["showInSlots"] = p["show_in_slots"]
        save(p["part"], p["bone"], p["svg"], "accessory", extra)

    top = r.joints["head_center"][1] - sk["head_radius"]
    cap = sk["capsule"]["lower_limb_width"] / 2 if sk.get("style") == "capsule" else sk["stroke_width"] / 2
    rig = {
        "id": cid,
        "displayName": r.char["display_name"],
        "canvas": sk["canvas"],
        "groundY": sk["ground_y"],
        "centerX": sk["center_x"],
        "height": sk["ground_y"] - top,
        "footCap": cap,
        "torsoWidth": sk["capsule"]["torso_width"] if sk.get("style") == "capsule" else sk["stroke_width"],
        "colors": {"body": r.pal["body"], "far": r.pal.get("far", r.pal["body"])},
        "joints": {k: [round(v[0], 3), round(v[1], 3)] for k, v in r.joints.items()},
        "bones": [{"name": n, "parent": par, "pivot": pv, "end": en} for n, par, pv, en in BONES],
        "order": {"root": NEAR_FIRST_ORDER["root"],
                  "torso": [x if x not in ("_line",) else "#self" for x in NEAR_FIRST_ORDER["torso"]]},
        "parts": parts,
        "poses": {p["name"]: {"slot": p.get("slot"), "angles": p["angles"]} for p in r.char["poses"]},
        "clips": {k: v for k, v in r.char.get("clips", {}).items() if not k.startswith("_")},
    }
    (out_dir / f"{cid}.rig.json").write_text(json.dumps(rig, indent=1) + "\n")
    print(f"rig {cid}: {len(parts)} parts")


def export_apartment(out_dir):
    src = KIT / "assets" / "world" / "scenes" / "apartment"
    out_dir.mkdir(parents=True, exist_ok=True)
    for layer, name in (("layer-1-far", "far"), ("layer-2-mid", "mid"), ("layer-3-near", "near")):
        svg = (src / f"{layer}.svg").read_text()
        if layer == "layer-3-near":
            # the phone and its cable become a physics prop, so remove the painted ones
            svg = re.sub(r'<rect x="930" y="1110"[^>]*/>', "", svg)
            svg = re.sub(r'<path d="M986 1116[^>]*/>', "", svg)
        if layer == "layer-1-far":
            svg = re.sub(r'<g fill="#141A1F">.*?</g>', "", svg, flags=re.S)   # distant figure off
        cairosvg.svg2png(bytestring=svg.encode(), write_to=str(out_dir / f"{name}.png"))
    print("bg apartment: far, mid, near")


if __name__ == "__main__":
    rigs = ENGINE / "public" / "assets" / "rigs"
    for cid in ("you", "shambler", "howler"):
        export_character(cid, rigs)
    export_apartment(ENGINE / "public" / "assets" / "bg" / "apartment")
