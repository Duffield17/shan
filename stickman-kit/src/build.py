"""Build everything:  python -m src.build            (all characters)
                     python -m src.build --only you
Outputs land in output/<character>/ plus output/contact_sheet.png."""
import argparse
import json

from . import config, contact_sheet
from .export import svg_to_png
from .render_svg import Renderer
from .rig import world_joints


def rig_check_overlay(rend, pose_name):
    """Pivot dots + bone lines in world space, for eyeballing the rig."""
    pal = config.palette()["sheet"]
    pose = rend.pose(pose_name)
    wj = world_joints(rend.sk, pose["angles"], rend.root_offset(pose))
    out = []
    for name in ("hip", "neck", "shoulder", "elbowL", "elbowR", "kneeL", "kneeR"):
        x, y = wj[name]
        far = name.endswith("R")
        tx, anchor = (x - 16, "end") if far else (x + 16, "start")
        out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="11" fill="{pal["pivot"]}"/>'
                   f'<text x="{tx:.1f}" y="{y - 10:.1f}" text-anchor="{anchor}" font-family="DejaVu Sans" '
                   f'font-size="22" fill="{pal["pivot"]}">{name}</text>')
    return "".join(out)


def build_character(cid):
    rend = Renderer(cid)
    out = config.OUTPUT / cid
    out.mkdir(parents=True, exist_ok=True)
    rig_pose = rend.char["poses"][0]["name"]
    (out / f"{cid}_rig.svg").write_text(rend.svg(rig_pose))
    (out / f"{cid}_pivots.json").write_text(json.dumps(rend.pivots(rig_pose), indent=2) + "\n")
    w, h = rend.sk["canvas"]["width"], rend.sk["canvas"]["height"]
    for p in rend.char["poses"]:
        svg_to_png(rend.svg(p["name"]), out / f"{cid}_{p['name']}.png", w, h)
    bg = config.palette()["sheet"]["background"]
    check = rend.svg(rig_pose, overlay=rig_check_overlay(rend, rig_pose)).replace(
        '-->\n', f'-->\n<rect width="{w}" height="{h}" fill="{bg}"/>', 1)
    svg_to_png(check, out / f"{cid}_rig_check.png", w, h)
    print(f"built {cid}: {len(rend.char['poses'])} poses -> {out}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", help="character ids to build")
    args = ap.parse_args()
    ids = args.only or config.character_ids()
    for cid in ids:
        build_character(cid)
    built = [c for c in config.character_ids() if (config.OUTPUT / c / f"{c}_rig.svg").exists()]
    print("contact sheet:", contact_sheet.build(built, config.OUTPUT / "contact_sheet.png"))


if __name__ == "__main__":
    main()
