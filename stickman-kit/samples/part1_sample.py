"""Part 1 sample: "Last One Out". YOU only, ~19 s, 1080x1920, 24 fps, no audio.

A proof of the rig in motion, not the final animation pipeline.
Run from stickman-kit/:  python -m samples.part1_sample [--preview]
"""
import argparse
import math
import shutil
import subprocess
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cairosvg

from src import config
from src.render_svg import Renderer
from src.rig import rest_joints, world_joints, world_matrices, apply

W, H, FPS = 1080, 1920, 24
SCALE = 0.7                      # character size in the scene
GROUND = 1560                    # scene ground line (px)
STROKE_ON_SCREEN = 6             # keep 6 px on the final 1080 frame
FONT = "DejaVu Sans"
INK = "#F2F2F2"
RED = "#E24B4A"
EXIT_GREEN = "#3DBE6E"
OUT = config.OUTPUT / "samples"

R = Renderer("you")
R.sk["stroke_width"] = STROKE_ON_SCREEN / SCALE
POSES = {p["name"]: p["angles"] for p in R.char["poses"]}
BONES = list(POSES["idle"].keys())
TX = W / 2 - SCALE * R.sk["center_x"]
TY = GROUND - SCALE * R.sk["ground_y"]

TAP = {**POSES["idle"], "torso": 16, "head": 10, "upperArmL": -35, "lowerArmL": -80,
       "upperArmR": 18, "lowerArmR": -10, "upperLegL": -12, "lowerLegL": 6,
       "upperLegR": 12, "lowerLegR": 4}
LISTEN = {**POSES["idle"], "torso": -3, "head": -12, "upperArmL": -4, "lowerArmL": -20,
          "upperArmR": 6, "lowerArmR": -18}
SCARED = POSES["scared"]


# ---------- easing / blending ----------

def ease(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return {k: a.get(k, 0) + (b.get(k, 0) - a.get(k, 0)) * t for k in BONES}


def walk_angles(phase, amp=20):
    s, c = math.sin(phase), math.cos(phase)
    return {"torso": 5, "head": 3,
            "upperLegL": -amp * s, "lowerLegL": 4 + 32 * max(0.0, c),
            "upperLegR": amp * s, "lowerLegR": 4 + 32 * max(0.0, -c),
            "upperArmL": amp * 0.9 * s, "lowerArmL": -22,
            "upperArmR": -amp * 0.9 * s, "lowerArmR": -26}


def ankle_x(angles):
    wj = world_joints(R.sk, angles)
    lo = "ankleL" if wj["ankleL"][1] >= wj["ankleR"][1] else "ankleR"
    return lo, wj


# ---------- timeline ----------

T_WALK0, T_WALK1 = 2.4, 6.0
START_DX = -330


def build_timeline():
    """Precompute per-frame (angles, dx, facing). Walk uses foot-locking so feet don't slide."""
    n = int(19.5 * FPS)
    frames, dx = [], START_DX
    prev = None
    walk_end_dx = None
    for i in range(n):
        t = i / FPS
        facing = 1
        tremble = 0.0
        if t < T_WALK0:                                   # idle, breathing
            a = mix(POSES["idle"], POSES["idle"], 0)
            a["torso"] += 1.2 * math.sin(t * 2.2)
            a["head"] += 1.5 * math.sin(t * 2.2 - 0.6)
            if t > T_WALK0 - 0.35:                        # ease into first stride
                a = mix(a, walk_angles(0), ease((t - (T_WALK0 - 0.35)) / 0.35))
        elif t < T_WALK1:                                 # walk to the door
            a = walk_angles((t - T_WALK0) * 2 * math.pi * 0.85)
        else:
            if walk_end_dx is None:
                walk_end_dx = dx
            if t < 6.5:
                a = mix(frames[-1][0] if t < T_WALK1 + 1 / FPS else last_walk, TAP, ease((t - T_WALK1) / 0.5))
            elif t < 7.4:
                a = dict(TAP)                             # first tap: denied
            elif t < 7.8:
                a = mix(TAP, POSES["idle"], ease((t - 7.4) / 0.4))
            elif t < 8.2:
                a = mix(POSES["idle"], TAP, ease((t - 7.8) / 0.4))
            elif t < 9.0:
                a = dict(TAP)                             # second tap: denied
            elif t < 9.5:
                a = mix(TAP, POSES["idle"], ease((t - 9.0) / 0.5))
            elif t < 10.6:
                a = dict(POSES["idle"])                   # lights die
            elif t < 11.2:
                a = mix(POSES["idle"], LISTEN, ease((t - 10.6) / 0.6))
            elif t < 12.6:
                a = dict(LISTEN)                          # listening back down the hall
                a["head"] += 2 * math.sin(t * 6)
            else:                                         # turn, recoil, back toward the door
                facing = -1
                a = mix(LISTEN, SCARED, ease((t - 12.6) / 0.3))
                tremble = 1.0
            if tremble:
                for j, k in enumerate(("upperArmL", "upperArmR", "head")):
                    a[k] += 1.6 * math.sin(t * 47 + j * 2.3)
        if T_WALK0 - 0.35 <= t < T_WALK1 + 1 / FPS and prev is not None:
            # foot lock: the planted foot stays put in world space
            lo, wj = ankle_x(a)
            _, pwj = ankle_x(prev)
            dx += pwj[lo][0] - wj[lo][0]
        if t >= T_WALK1:
            last_walk = frames[-1][0] if t < T_WALK1 + 1 / FPS else last_walk
        prev = a
        frames.append((a, dx, facing))
    # Backing up when scared: slide toward the door a little, facing away from it.
    out = []
    for i, (a, d, f) in enumerate(frames):
        t = i / FPS
        if t > 12.8:
            d += 60 * ease((t - 12.8) / 2.2)
        out.append((a, d, f))
    return out, walk_end_dx


# ---------- scene pieces ----------

def char_svg(angles, dx, facing):
    pose = {"angles": angles, "root_offset": [dx, 0]}
    g = R.group(pose)
    cx = R.sk["center_x"] + dx
    if facing < 0:
        g = f'<g transform="translate({2 * cx:.2f} 0) scale(-1 1)">{g}</g>'
    return f'<g transform="translate({TX:.2f} {TY:.2f}) scale({SCALE})">{g}</g>'


def card_point(angles, dx):
    """World (scene) position of the lanyard card's center, for placing the reader."""
    spec = R.char["accessories"][0]
    nx, ny = rest_joints(R.sk)["neck"]
    clip = (nx + spec["card_forward"] * 0.55, ny + spec["strap_drop"])
    r = R.root_offset({"angles": angles, "root_offset": [dx, 0]})
    m = world_matrices(R.sk, angles, r)["torso"]
    x, y = apply(m, clip)
    return TX + SCALE * x, TY + SCALE * (y + spec["card_height"] / 2)


def caption(text, y=430, size=56, color=INK, opacity=1.0):
    lines = text.split("\n")
    spans = "".join(f'<tspan x="{W / 2}" dy="{0 if i == 0 else size * 1.22:.0f}">{l}</tspan>'
                    for i, l in enumerate(lines))
    return (f'<text x="{W / 2}" y="{y}" text-anchor="middle" font-family="{FONT}" '
            f'font-weight="bold" font-size="{size}" fill="{color}" opacity="{opacity:.2f}">{spans}</text>')


def fade(t, t0, t1, f=0.25):
    if t < t0 or t > t1:
        return 0.0
    return min(1.0, (t - t0) / f, (t1 - t) / f)


def light_on(t):
    if t < 8.9:
        return True
    flick = [(8.9, 9.0), (9.15, 9.22), (9.45, 9.7), (9.85, 9.9)]
    if t < 10.0:
        return not any(a <= t < b for a, b in flick)
    return False


def scene(t, angles, dx, facing, reader_xy):
    lit = light_on(t)
    rx, ry = reader_xy
    door_x = rx + 46
    parts = [f'<rect width="{W}" height="{H}" fill="#111111"/>']
    # ceiling light + cone
    bx = 330
    parts.append(f'<line x1="{bx}" y1="0" x2="{bx}" y2="520" stroke="#3A3A3A" stroke-width="6"/>')
    if lit:
        parts.append(f'<polygon points="{bx - 30},560 {bx + 30},560 {bx + 330},{GROUND} {bx - 330},{GROUND}" '
                     f'fill="#F2E6B0" opacity="0.07"/>')
    parts.append(f'<circle cx="{bx}" cy="545" r="26" fill="{"#F2E6B0" if lit else "#2A2A2A"}"/>')
    # floor, door, exit sign
    parts.append(f'<line x1="0" y1="{GROUND}" x2="{W}" y2="{GROUND}" stroke="#2E2E2E" stroke-width="6"/>')
    parts.append(f'<rect x="{door_x}" y="{GROUND - 790}" width="260" height="790" fill="#181818" '
                 f'stroke="#3A3A3A" stroke-width="6"/>'
                 f'<line x1="{door_x + 30}" y1="{GROUND - 400}" x2="{door_x + 70}" y2="{GROUND - 400}" '
                 f'stroke="#3A3A3A" stroke-width="6" stroke-linecap="round"/>')
    # reader body
    parts.append(f'<rect x="{rx - 22}" y="{ry - 40}" width="44" height="80" rx="8" fill="#1E1E1E" '
                 f'stroke="#4A4A4A" stroke-width="5"/>')
    if not lit:   # the set goes nearly black; YOU stays a dim silhouette
        parts.append(f'<rect width="{W}" height="{H}" fill="#000" opacity="0.78"/>')
    parts.append(char_svg(angles, dx, facing))
    if not lit:
        parts.append(f'<rect width="{W}" height="{H}" fill="#000" opacity="0.45"/>')
    # things that glow in the dark sit above the darkness
    parts.append(f'<rect x="{door_x + 55}" y="{GROUND - 880}" width="150" height="58" rx="6" fill="#0E2416" '
                 f'stroke="{EXIT_GREEN}" stroke-width="5"/>'
                 f'<text x="{door_x + 130}" y="{GROUND - 838}" text-anchor="middle" font-family="{FONT}" '
                 f'font-weight="bold" font-size="34" fill="{EXIT_GREEN}">EXIT</text>')
    denied = (6.5 <= t < 7.4) or (8.2 <= t < 9.0)
    twist = t >= 15.2
    blink = twist and int(t * 4) % 2 == 0
    led = RED if (denied or blink) else "#3A3A3A"
    parts.append(f'<circle cx="{rx}" cy="{ry - 18}" r="9" fill="{led}"/>')
    if denied:
        parts.append(f'<text x="{door_x + 130}" y="{ry - 60}" text-anchor="middle" font-family="{FONT}" '
                     f'font-weight="bold" font-size="30" fill="{RED}">ACCESS DENIED</text>')
    if twist:
        o = fade(t, 15.2, 30, 0.4)
        parts.append(f'<text x="{door_x + 130}" y="{ry - 150}" text-anchor="middle" font-family="{FONT}" '
                     f'font-weight="bold" font-size="30" fill="{RED}" opacity="{o:.2f}">OCCUPANCY</text>'
                     f'<text x="{door_x + 130}" y="{ry - 40}" text-anchor="middle" font-family="{FONT}" '
                     f'font-weight="bold" font-size="110" fill="{RED}" opacity="{o:.2f}">2</text>')
    # dragging footsteps, from the dark end of the hall (left)
    for t0, x, y, size in ((10.7, 150, 1180, 34), (11.6, 120, 1300, 42), (12.4, 170, 1420, 52), (13.8, 210, 1360, 62)):
        o = fade(t, t0, t0 + 1.3, 0.2) * 0.75
        if o:
            parts.append(f'<text x="{x}" y="{y}" font-family="{FONT}" font-style="italic" '
                         f'font-size="{size}" fill="#8A8A8A" opacity="{o:.2f}">shhk…</text>')
    # captions
    for t0, t1, txt in ((0.3, 2.5, "POV: you're the last one\nleft at the office"),
                        (2.7, 6.2, "11:47 PM.\nBadge out. Go home."),
                        (6.6, 9.4, "…access denied?"),
                        (10.6, 13.4, "something is dragging its feet\ndown the hall"),
                        (15.6, 18.0, "you're the only one here.\nright?")):
        o = fade(t, t0, t1)
        if o:
            parts.append(caption(txt, opacity=o))
    # end card
    if t >= 18.0:
        o = ease((t - 18.0) / 0.4)
        parts.append(f'<rect width="{W}" height="{H}" fill="#000" opacity="{o:.2f}"/>')
        parts.append(caption("PART 1", y=860, size=40, color="#8A8A8A", opacity=o))
        parts.append(caption("follow for part 2", y=950, size=64, opacity=o))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" '
            f'viewBox="0 0 {W} {H}">{"".join(parts)}</svg>')


def _render(job):
    i, svg, folder = job
    cairosvg.svg2png(bytestring=svg.encode(), write_to=f"{folder}/f{i:05d}.png")
    return i


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", action="store_true", help="only write the storyboard strip")
    args = ap.parse_args()
    frames, end_dx = build_timeline()
    reader = card_point(TAP, end_dx)
    reader = (reader[0] + 44, reader[1])
    OUT.mkdir(parents=True, exist_ok=True)

    # storyboard strip of key moments
    keys = [1.2, 4.0, 6.9, 10.3, 11.9, 14.0, 16.4, 18.8]
    tw, th = W * 0.25, H * 0.25
    cells = []
    for k, t in enumerate(keys):
        a, d, f = frames[int(t * FPS)]
        inner = scene(t, a, d, f, reader).split(">", 1)[1].rsplit("</svg>", 1)[0]
        cells.append(f'<svg x="{k * (tw + 12)}" y="0" width="{tw}" height="{th}" viewBox="0 0 {W} {H}">{inner}</svg>')
    sw = len(keys) * (tw + 12) - 12
    cairosvg.svg2png(bytestring=(f'<svg xmlns="http://www.w3.org/2000/svg" width="{sw:.0f}" height="{th:.0f}">'
                                 f'<rect width="100%" height="100%" fill="#000"/>{"".join(cells)}</svg>').encode(),
                     write_to=str(OUT / "part1_storyboard.png"))
    print("storyboard:", OUT / "part1_storyboard.png")
    if args.preview:
        return

    tmp = Path(tempfile.mkdtemp(prefix="part1_"))
    jobs = [(i, scene(i / FPS, a, d, f, reader), str(tmp)) for i, (a, d, f) in enumerate(frames)]
    with ProcessPoolExecutor() as ex:
        list(ex.map(_render, jobs, chunksize=8))
    mp4 = OUT / "part1_sample.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", f"{tmp}/f%05d.png",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart",
                    str(mp4)], check=True)
    shutil.rmtree(tmp)
    print("video:", mp4, f"({len(frames) / FPS:.1f}s)")


if __name__ == "__main__":
    main()
