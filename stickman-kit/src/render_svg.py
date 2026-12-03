"""Build the layered, rig-ready SVG for one character in one pose."""
from . import config
from .accessories import render_all
from .rig import BONES, rest_joints, grounded_offset

NEAR_FIRST_ORDER = {
    # Draw order inside each group. Far side (R) behind, near side (L) in front.
    "root": ["upperLegR", "torso", "upperLegL"],
    "torso": ["upperArmR", "_line", "accessories", "head", "upperArmL"],
}


def _f(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


class Renderer:
    def __init__(self, char_id):
        self.char = config.character(char_id)
        self.sk = config.skeleton(self.char.get("skeleton_overrides"))
        self.pal = config.palette()[self.char["palette"]]
        self.joints = rest_joints(self.sk)

    def pose(self, name):
        for p in self.char["poses"]:
            if p["name"] == name:
                return p
        raise KeyError(name)

    def root_offset(self, pose):
        extra = tuple(pose.get("root_offset", (0, 0)))
        if pose.get("ground", True):
            return grounded_offset(self.sk, pose["angles"], extra)
        return extra

    def width(self, bone):
        """Stroke width for a bone. 'line' style: one width. 'capsule': chunky tapered limbs."""
        sk = self.sk
        if sk.get("style") != "capsule":
            return sk["stroke_width"]
        cap = sk["capsule"]
        if bone in ("torso", "_line"):
            return cap["torso_width"]
        return cap["lower_limb_width"] if bone.startswith("lower") else cap["upper_limb_width"]

    def _line(self, a, b, color, bone):
        (x1, y1), (x2, y2) = self.joints[a], self.joints[b]
        return (f'<line x1="{_f(x1)}" y1="{_f(y1)}" x2="{_f(x2)}" y2="{_f(y2)}" '
                f'stroke="{color}" stroke-width="{_f(self.width(bone))}"/>')

    def _color(self, bone):
        return self.pal.get("far", self.pal["body"]) if bone.endswith("R") else self.pal["body"]

    def _bone_body(self, name, acc):
        _, _, pivot, end = next(b for b in BONES if b[0] == name)
        sk = self.sk
        if name == "head":
            hx, hy = self.joints["head_center"]
            nx, ny = self.joints["neck"]
            fill = self.pal["body"] if sk["head_fill"] else "none"
            body = (f'<line x1="{_f(nx)}" y1="{_f(ny)}" x2="{_f(nx)}" '
                    f'y2="{_f(hy + sk["head_radius"])}" stroke="{self.pal["body"]}" '
                    f'stroke-width="{_f(self.width("upperArmL"))}"/>'
                    f'<circle cx="{_f(hx)}" cy="{_f(hy)}" r="{_f(sk["head_radius"])}" '
                    f'fill="{fill}" stroke="{self.pal["body"]}"/>')
            face = "".join(acc.get("head", []))
            return body + (f'<g id="face">{face}</g>' if face else "")
        return self._line(pivot, end, self._color(name), name) + "".join(acc.get(name, []))

    def _group(self, name, angles, acc):
        px, py = self.joints[next(b for b in BONES if b[0] == name)[2]]
        children = [b[0] for b in BONES if b[1] == name]
        if name == "torso":
            parts = []
            for item in NEAR_FIRST_ORDER["torso"]:
                if item == "_line":
                    parts.append(self._line("hip", "neck", self.pal["body"], "torso"))
                elif item == "accessories":
                    parts.append(f'<g id="accessories">{"".join(acc.get("torso", []))}</g>')
                else:
                    parts.append(self._group(item, angles, acc))
            inner = "".join(parts)
        else:
            inner = self._bone_body(name, acc) + "".join(
                self._group(c, angles, acc) for c in children)
        a = angles.get(name, 0.0)
        return (f'<g id="{name}" data-pivot="{_f(px)},{_f(py)}" '
                f'transform="rotate({_f(a)} {_f(px)} {_f(py)})">{inner}</g>')

    def group(self, pose):
        """The character's top-level <g>, ready to drop into any SVG.
        `pose` is a pose name or a pose dict ({"angles": {...}, "root_offset": [x, y]})."""
        pose = self.pose(pose) if isinstance(pose, str) else pose
        angles = pose["angles"]
        dx, dy = self.root_offset(pose)
        ctx = {"sk": self.sk, "pal": self.pal, "angles": angles, "pose": pose}
        acc = render_all(ctx, self.char.get("accessories", []), pose.get("slot"))
        body = "".join(self._group(n, angles, acc) for n in NEAR_FIRST_ORDER["root"])
        hx, hy = self.joints["hip"]
        return (f'<g id="{self.char["id"]}" fill="none" stroke-width="{self.sk["stroke_width"]}" '
                f'stroke-linecap="round" stroke-linejoin="round">'
                f'<g id="root" data-pivot="{_f(hx)},{_f(hy)}" '
                f'transform="translate({_f(dx)} {_f(dy)})">{body}</g></g>')

    def svg(self, pose_name, overlay=""):
        w, h = self.sk["canvas"]["width"], self.sk["canvas"]["height"]
        return (
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
            f'viewBox="0 0 {w} {h}">\n'
            f'<!-- {self.char["display_name"]} / pose: {pose_name}. '
            f'Pivots and angle convention: see {self.char["id"]}_pivots.json -->\n'
            f'{self.group(pose_name)}{overlay}\n</svg>\n'
        )

    def pivots(self, rig_pose):
        sk = self.sk
        joints = {}
        for name, parent, pivot, end in BONES:
            joints[name] = {
                "group_id": name,
                "parent": parent,
                "pivot_joint": pivot,
                "pivot": [round(v, 2) for v in self.joints[pivot]],
                "end": [round(v, 2) for v in self.joints[end]],
                "length": round(abs(self.joints[end][1] - self.joints[pivot][1]), 2),
                "rest_angle": self.pose(rig_pose)["angles"].get(name, 0.0),
            }
        poses = {}
        for p in self.char["poses"]:
            dx, dy = self.root_offset(p)
            poses[p["name"]] = {"slot": p.get("slot"),
                                "root_translate": [round(dx, 2), round(dy, 2)],
                                "angles": {b[0]: p["angles"].get(b[0], 0.0) for b in BONES}}
        hx, hy = self.joints["hip"]
        return {
            "character": self.char["id"],
            "display_name": self.char["display_name"],
            "canvas": sk["canvas"],
            "ground_y": sk["ground_y"],
            "stroke_width": sk["stroke_width"],
            "facing": "right",
            "convention": {
                "space": "Pivots are in rest-pose canvas pixels (y down). Rest pose = every angle 0, hip above center_x, feet on ground_y.",
                "transform": "Each bone group: transform=\"rotate(angle pivot_x pivot_y)\". Root group: transform=\"translate(x y)\".",
                "angle": "Degrees, positive = clockwise on screen (SVG / After Effects). Limbs hang straight down at 0: negative swings forward, positive swings back. Torso/head: positive leans forward.",
                "hierarchy": "Child angles are relative to the parent (nested groups).",
                "sides": "L = near side (toward camera, drawn in front). R = far side (behind, darker).",
            },
            "rig_svg_pose": rig_pose,
            "root": {"group_id": "root", "pivot": [round(hx, 2), round(hy, 2)],
                     "rest_translate": poses[rig_pose]["root_translate"]},
            "joints": joints,
            "accessories": [a["type"] for a in self.char.get("accessories", [])],
            "poses": poses,
        }
