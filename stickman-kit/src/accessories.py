"""Accessory and face-feature drawers.

Each drawer takes (ctx, spec) and returns (bone_name, svg_fragment). The
fragment is drawn in that bone's REST-POSE coordinates and inserted inside the
bone's group, so it follows the bone automatically. Torso-attached items go in
the torso's <g id="accessories">; others get <g id="acc_<type>">.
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
    # The card hangs by gravity: undo the torso lean around the clip point.
    hang = -angles.get("torso", 0.0)
    card = (
        f'<g id="lanyard_card" transform="rotate({_f(hang)} {_f(clip[0])} {_f(clip[1])})">'
        f'<rect x="{_f(clip[0] - w / 2)}" y="{_f(clip[1])}" width="{_f(w)}" height="{_f(h)}" '
        f'rx="{_f(sw)}" fill="{pal["lanyard_card"]}" stroke="{pal["lanyard_strap"]}" '
        f'stroke-width="{sw}" stroke-linejoin="round"/></g>'
    )
    return "torso", f'<g id="acc_lanyard">{straps}{card}</g>'


def render_all(ctx, specs):
    """Return {bone_name: [fragments]}."""
    out = {}
    for spec in specs:
        bone, frag = DRAWERS[spec["type"]](ctx, spec)
        out.setdefault(bone, []).append(frag)
    return out
