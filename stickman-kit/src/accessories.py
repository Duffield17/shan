"""Accessory and face-feature drawers.

Each drawer takes (ctx, spec) and returns a list of PARTS:
    {"bone": <bone name>, "part": <part id>, "svg": <fragment>, "hang": [x, y] (optional)}
Fragments are drawn in REST-POSE canvas coordinates and are inserted inside the
bone's group, so they follow the bone. A part with "hang" counter-rotates the
torso lean around that point (it dangles by gravity), e.g. the lanyard card.

A spec may carry "show_in_slots": ["move", "react"] to appear only in poses whose
slot is listed (the engine maps this to the character's current mood).
"""
from .rig import rest_joints

DRAWERS = {}


def drawer(name):
    def wrap(fn):
        DRAWERS[name] = fn
        return fn
    return wrap


def _f(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


@drawer("lanyard")
def lanyard(ctx, spec):
    sk, pal, angles = ctx["sk"], ctx["pal"], ctx["angles"]
    sw = spec.get("strap_width", sk["stroke_width"])
    nx, ny = rest_joints(sk)["neck"]
    clip = (nx + spec["card_forward"] * 0.55, ny + spec["strap_drop"])
    spread = spec["strap_spread"]
    straps = (
        f'<path d="M {_f(nx - spread)} {_f(ny + 4)} L {_f(clip[0])} {_f(clip[1])} '
        f'L {_f(nx + spread)} {_f(ny + 4)}" fill="none" stroke="{pal["lanyard_strap"]}" '
        f'stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>'
    )
    w, h = spec["card_width"], spec["card_height"]
    hang = -angles.get("torso", 0.0)
    card = (
        f'<g id="lanyard_card" transform="rotate({_f(hang)} {_f(clip[0])} {_f(clip[1])})">'
        f'<rect x="{_f(clip[0] - w / 2)}" y="{_f(clip[1])}" width="{_f(w)}" height="{_f(h)}" '
        f'rx="{_f(sw)}" fill="{pal["lanyard_card"]}" stroke="{pal["lanyard_strap"]}" '
        f'stroke-width="{sw}" stroke-linejoin="round"/></g>'
    )
    return [{"bone": "torso", "part": "lanyard_strap", "svg": straps},
            {"bone": "torso", "part": "lanyard_card", "svg": card, "hang": [clip[0], clip[1]]}]


@drawer("sleeve_strips")
def sleeve_strips(ctx, spec):
    """Tattered strips hanging off the back edge of each forearm. Each strip is its own part with a
    hang point, so the engine can swing it on a spring (secondary motion)."""
    sk, pal, angles = ctx["sk"], ctx["pal"], ctx["angles"]
    j = rest_joints(sk)
    half = sk["capsule"]["lower_limb_width"] / 2 if sk.get("style") == "capsule" else sk["stroke_width"] / 2
    out = []
    for side in ("L", "R"):
        (ex, ey), (wx, wy) = j["elbow" + side], j["wrist" + side]
        col = pal["sleeve"] if side == "L" else pal.get("sleeve_far", pal["sleeve"])
        absang = angles.get("torso", 0) + angles.get("upperArm" + side, 0) + angles.get("lowerArm" + side, 0)
        for i, (t, ln, w) in enumerate(spec["strips"]):
            ax, ay = ex - half + spec["inset"], ey + (wy - ey) * t
            jag = spec["jag"] * (1 if i % 2 else -1)
            d = (f"M {_f(ax - w / 2)} {_f(ay)} L {_f(ax + w / 2)} {_f(ay)} "
                 f"L {_f(ax + w * 0.2 + jag)} {_f(ay + ln * 0.7)} L {_f(ax + jag * 0.5)} {_f(ay + ln)} "
                 f"L {_f(ax - w * 0.35)} {_f(ay + ln * 0.62)} Z")
            svg = (f'<g transform="rotate({_f(-absang)} {_f(ax)} {_f(ay)})"><path d="{d}" fill="{col}" '
                   f'stroke="{col}" stroke-width="3" stroke-linejoin="round"/></g>')
            out.append({"bone": "lowerArm" + side, "part": f"sleeve_{side}{i}", "svg": svg,
                        "hang": [ax, ay], "behind": True})
    return out


def _head(ctx):
    sk = ctx["sk"]
    hx, hy = rest_joints(sk)["head_center"]
    return hx, hy, sk["head_radius"]


@drawer("x_eyes")
def x_eyes(ctx, spec):
    hx, hy, r = _head(ctx)
    s, w, col = spec["size"], spec["width"], ctx["pal"][spec.get("color", "eyes")]
    out = []
    for fx, fy in spec["at"]:                       # fractions of head radius
        cx, cy = hx + fx * r, hy + fy * r
        out.append(f'<path d="M {_f(cx - s)} {_f(cy - s)} L {_f(cx + s)} {_f(cy + s)} '
                   f'M {_f(cx + s)} {_f(cy - s)} L {_f(cx - s)} {_f(cy + s)}" stroke="{col}" '
                   f'stroke-width="{w}" stroke-linecap="round" fill="none"/>')
    return [{"bone": "head", "part": "x_eyes", "svg": "".join(out)}]


@drawer("dot_eyes")
def dot_eyes(ctx, spec):
    hx, hy, r = _head(ctx)
    col = ctx["pal"][spec.get("color", "eyes")]
    out = "".join(f'<circle cx="{_f(hx + fx * r)}" cy="{_f(hy + fy * r)}" r="{_f(spec["size"])}" fill="{col}"/>'
                  for fx, fy in spec["at"])
    return [{"bone": "head", "part": "dot_eyes", "svg": out}]


@drawer("open_mouth")
def open_mouth(ctx, spec):
    hx, hy, r = _head(ctx)
    cx, cy = hx + spec["at"][0] * r, hy + spec["at"][1] * r
    col = ctx["pal"][spec.get("color", "mouth")]
    return [{"bone": "head", "part": "mouth",
             "svg": f'<ellipse cx="{_f(cx)}" cy="{_f(cy)}" rx="{_f(spec["rx"] * r)}" '
                    f'ry="{_f(spec["ry"] * r)}" fill="{col}" '
                    f'transform="rotate({_f(spec.get("tilt", 0))} {_f(cx)} {_f(cy)})"/>'}]


@drawer("sound_arcs")
def sound_arcs(ctx, spec):
    hx, hy, r = _head(ctx)
    ox, oy = hx + spec["at"][0] * r, hy + spec["at"][1] * r
    col = ctx["pal"][spec.get("color", "sound")]
    out = []
    for i, rad in enumerate(spec["radii"]):
        a = spec["spread_deg"] / 2
        import math
        x1 = ox + rad * math.cos(math.radians(-a)); y1 = oy + rad * math.sin(math.radians(-a))
        x2 = ox + rad * math.cos(math.radians(a)); y2 = oy + rad * math.sin(math.radians(a))
        out.append(f'<path d="M {_f(x1)} {_f(y1)} A {_f(rad)} {_f(rad)} 0 0 1 {_f(x2)} {_f(y2)}" '
                   f'fill="none" stroke="{col}" stroke-width="{spec["width"]}" stroke-linecap="round" '
                   f'opacity="{1 - i * spec.get("fade", 0.22):.2f}"/>')
    return [{"bone": "head", "part": "sound_arcs", "svg": "".join(out)}]


def render_parts(ctx, specs, slot=None):
    """All parts visible in this pose slot (slot=None: every part)."""
    out = []
    for spec in specs:
        if slot is not None and "show_in_slots" in spec and slot not in spec["show_in_slots"]:
            continue
        for p in DRAWERS[spec["type"]](ctx, spec):
            p["show_in_slots"] = spec.get("show_in_slots")
            out.append(p)
    return out


def render_all(ctx, specs, slot=None):
    """{bone: [fragments]} for the SVG renderer."""
    out = {}
    for p in render_parts(ctx, specs, slot):
        out.setdefault(p["bone"], []).append(p["svg"])
    return out
