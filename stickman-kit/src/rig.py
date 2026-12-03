"""Skeleton definition and forward kinematics.

Coordinates are canvas pixels with y pointing down. Every bone rotates about
a pivot given in REST-POSE canvas space (all angles zero, hip above center_x).
In the SVG, each bone is a nested <g> with transform="rotate(angle px py)",
so rotating a parent carries its children. Angles follow the SVG convention:
positive = clockwise on screen.
"""
import math

# name, parent group, pivot joint, end joint. Order = hierarchy, parents first.
BONES = [
    ("torso", "root", "hip", "neck"),
    ("head", "torso", "neck", "head_center"),
    ("upperArmL", "torso", "shoulder", "elbowL"),
    ("lowerArmL", "upperArmL", "elbowL", "wristL"),
    ("upperArmR", "torso", "shoulder", "elbowR"),
    ("lowerArmR", "upperArmR", "elbowR", "wristR"),
    ("upperLegL", "root", "hip", "kneeL"),
    ("lowerLegL", "upperLegL", "kneeL", "ankleL"),
    ("upperLegR", "root", "hip", "kneeR"),
    ("lowerLegR", "upperLegR", "kneeR", "ankleR"),
]
BONE = {b[0]: b for b in BONES}


def rest_joints(sk):
    """Joint positions in rest pose, feet resting on the ground line."""
    cx = sk["center_x"]
    legs = sk["upper_leg"] + sk["lower_leg"]
    hip_y = sk["ground_y"] - sk["stroke_width"] / 2 - legs
    neck_y = hip_y - sk["torso_length"]
    sh_y = neck_y + sk["shoulder_drop"]
    j = {
        "hip": (cx, hip_y),
        "neck": (cx, neck_y),
        "head_center": (cx, neck_y - sk["neck_length"] - sk["head_radius"]),
        "shoulder": (cx, sh_y),
    }
    for s in "LR":
        j["elbow" + s] = (cx, sh_y + sk["upper_arm"])
        j["wrist" + s] = (cx, sh_y + sk["upper_arm"] + sk["lower_arm"])
        j["knee" + s] = (cx, hip_y + sk["upper_leg"])
        j["ankle" + s] = (cx, hip_y + legs)
    return j


def bone_length(sk, name):
    j = rest_joints(sk)
    _, _, a, b = BONE[name]
    return math.dist(j[a], j[b])


# --- 2D affine helpers: matrix = (a, b, c, d, e, f) as in SVG matrix() ---

def _mul(m, n):
    a, b, c, d, e, f = m
    A, B, C, D, E, F = n
    return (a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D,
            a * E + c * F + e, b * E + d * F + f)


def _rot(deg, px, py):
    r = math.radians(deg)
    co, si = math.cos(r), math.sin(r)
    return (co, si, -si, co, px - co * px + si * py, py - si * px - co * py)


def apply(m, p):
    a, b, c, d, e, f = m
    return (a * p[0] + c * p[1] + e, b * p[0] + d * p[1] + f)


def world_matrices(sk, angles, root_offset=(0.0, 0.0)):
    joints = rest_joints(sk)
    mats = {"root": (1, 0, 0, 1, root_offset[0], root_offset[1])}
    for name, parent, pivot, _ in BONES:
        px, py = joints[pivot]
        mats[name] = _mul(mats[parent], _rot(angles.get(name, 0.0), px, py))
    return mats


def world_joints(sk, angles, root_offset=(0.0, 0.0)):
    joints = rest_joints(sk)
    mats = world_matrices(sk, angles, root_offset)
    out = {"hip": apply(mats["root"], joints["hip"])}
    for name, _, pivot, end in BONES:
        out[end] = apply(mats[name], joints[end])
        out.setdefault(pivot, apply(mats[name], joints[pivot]))
    return out


def grounded_offset(sk, angles, extra=(0.0, 0.0)):
    """Root translation that puts the lowest foot exactly on the ground line."""
    wj = world_joints(sk, angles)
    lowest = max(wj["ankleL"][1], wj["ankleR"][1])
    cap = (sk["capsule"]["lower_limb_width"] if sk.get("style") == "capsule" else sk["stroke_width"]) / 2
    target = sk["ground_y"] - cap
    return (extra[0], target - lowest + extra[1])
