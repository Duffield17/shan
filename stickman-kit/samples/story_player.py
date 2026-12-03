"""Story player: JSON script -> 1080x1920 frames -> MP4, using the Story World
scenes and our rig (plus Capsule Cast SVGs for extras).

    python -m samples.story_player samples/part1_story.json [--preview]

Beat vocabulary (same as the Story World pack): at, stage, walkTo+speed, pose+blend,
hold, facing, enterFrom, exit, cut, and a shot-level `set: {showFigure}`.
Extras on top of the pack: shot `captions` [[t0, t1, text]] and `card` end shots.
Deterministic: same script, same frames.
"""
import argparse
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cairosvg

from src import config
from src.render_svg import Renderer
from src.rig import world_joints

ROOT = config.ROOT
WORLD_DIR = ROOT / "assets" / "world"
CAST_DIR = ROOT / "assets" / "characters" / "capsule-cast"
W, H = 1080, 1920
FONT = "DejaVu Sans"
INK = "#ECEFF1"
ACTOR_HEIGHT = 520          # on-screen height of a kit character at default scale (pack guidance)
CAPSULE_SCALE = 0.95        # pack default
ROAD_FACTOR = 1.1 / 0.95    # the road stage reads closer, so draw a little bigger
POSE_SLOT = {"idle": "idle", "walking": "move", "startled": "react"}


class ScriptError(Exception):
    pass


def ease(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return {k: a.get(k, 0) + (b.get(k, 0) - a.get(k, 0)) * t for k in set(a) | set(b)}


def strip_svg(text):
    text = re.sub(r"<\?xml[^>]*>", "", text)
    text = re.sub(r"<title>.*?</title>", "", text, flags=re.S)
    return re.sub(r"</?svg[^>]*>", "", text).strip()


# ---------------- world ----------------

class World:
    FIGURE = re.compile(r'<g fill="#141A1F">.*?</g>', re.S)

    def __init__(self):
        self.data = json.loads((WORLD_DIR / "world.json").read_text())
        self._cache = {}

    def scene(self, sid):
        if sid not in self.data["scenes"]:
            raise ScriptError(f"unknown scene '{sid}'")
        return self.data["scenes"][sid]

    def layers(self, sid, show_figure=True):
        key = (sid, show_figure)
        if key not in self._cache:
            out = []
            for png in self.scene(sid)["layers"]:
                svg = strip_svg((WORLD_DIR / png.replace(".png", ".svg")).read_text())
                if not show_figure and "layer-1" in png:
                    svg = self.FIGURE.sub("", svg)
                out.append(svg)
            self._cache[key] = out
        return self._cache[key]


# ---------------- actors ----------------

class KitActor:
    """A character from our rig. Faces right natively; walk cycle is procedural."""

    def __init__(self, cid):
        self.r = Renderer(cid)
        sk = self.r.sk
        top = self.r.joints["head_center"][1] - sk["head_radius"]
        self.base_scale = ACTOR_HEIGHT / (sk["ground_y"] - top)
        self.poses = {slot: p["angles"] for p in self.r.char["poses"] for slot in [p.get("slot")]}
        wj = world_joints(sk, self.walk_angles(math.pi / 2))
        self.stride = abs(wj["ankleL"][0] - wj["ankleR"][0])        # one step, rig px

    @staticmethod
    def walk_angles(phase, amp=22):
        s, c = math.sin(phase), math.cos(phase)
        return {"torso": 6, "head": 3,
                "upperLegL": -amp * s, "lowerLegL": 4 + 34 * max(0.0, c),
                "upperLegR": amp * s, "lowerLegR": 4 + 34 * max(0.0, -c),
                "upperArmL": amp * 0.9 * s, "lowerArmL": -24,
                "upperArmR": -amp * 0.9 * s, "lowerArmR": -28}

    def pose_angles(self, pose, t):
        a = dict(self.poses[POSE_SLOT[pose]])
        if pose == "startled":                       # tremble
            for j, k in enumerate(("upperArmL", "upperArmR", "head", "torso")):
                a[k] += 1.4 * math.sin(t * 45 + j * 2.3)
        return a

    def walk_phase(self, dist_px, scale):
        return math.pi / 2 + dist_px / (scale * self.stride) * math.pi

    def svg(self, st, scale):
        sk = self.r.sk
        g = self.r.group({"angles": st["angles"]})
        if st["facing"] == "left":
            g = f'<g transform="translate({2 * sk["center_x"]} 0) scale(-1 1)">{g}</g>'
        tx, ty = st["x"] - scale * sk["center_x"], st["y"] - scale * sk["ground_y"]
        return f'<g transform="translate({tx:.2f} {ty:.2f}) scale({scale:.4f})">{g}</g>'


class CapsuleActor:
    """A Capsule Cast character drawn from the pack's reference SVGs (pose swaps, no tweening)."""
    BOX_W, GROUND = 300, 560

    def __init__(self, cid):
        self.svgs = {p: strip_svg((CAST_DIR / "svg" / cid / f"{p}.svg").read_text())
                     for p in ("idle", "walking", "startled")}
        self.base_scale = CAPSULE_SCALE
        self.stride = None

    def svg(self, st, scale):
        pose = "walking" if st["walking"] else st["pose"]
        g = self.svgs[pose]
        if st["facing"] == "left":
            g = f'<g transform="translate({self.BOX_W} 0) scale(-1 1)">{g}</g>'
        tx, ty = st["x"] - scale * self.BOX_W / 2, st["y"] - scale * self.GROUND
        return f'<g transform="translate({tx:.2f} {ty:.2f}) scale({scale:.4f})">{g}</g>'


def make_actor(spec):
    if spec["kind"] == "kit":
        return KitActor(spec["id"])
    if spec["kind"] == "capsule":
        return CapsuleActor(spec["id"])
    raise ScriptError(f"unknown cast kind '{spec['kind']}'")


# ---------------- timeline ----------------

def validate(script, world, cast):
    for shot in script["shots"]:
        if "card" in shot:
            continue
        sc = world.scene(shot["scene"])
        for i, b in enumerate(shot["beats"]):
            where = f"shot {shot['id']} beat {i + 1}"
            if b["who"] not in cast:
                raise ScriptError(f"{where}: unknown actor '{b['who']}'")
            for key in ("at", "walkTo"):
                if key in b and b[key] not in sc["marks"]:
                    raise ScriptError(f"{where}: unknown mark '{b[key]}' in scene '{shot['scene']}'")
            if "enterFrom" in b and b["enterFrom"] not in sc["exits"]:
                raise ScriptError(f"{where}: unknown exit '{b['enterFrom']}'")
            if "stage" in b and b["stage"] not in sc["stage_y"]:
                raise ScriptError(f"{where}: unknown stage '{b['stage']}'")
            if "pose" in b and b["pose"] not in POSE_SLOT:
                raise ScriptError(f"{where}: unknown pose '{b['pose']}'")


def compile_shot(shot, world, cast, fps):
    """Step through the shot frame by frame; return a list of frame states."""
    sc = world.scene(shot["scene"])
    stages = sc["stage_y"]
    default_stage = next(iter(stages))
    beats = sorted(enumerate(shot["beats"]), key=lambda ib: (ib[1]["t"], ib[0]))
    st = {k: {"visible": False, "x": 0.0, "y": stages[default_stage], "stage": default_stage,
              "facing": "right", "pose": "idle", "walk": None, "walking": False,
              "angles": None, "blend": None} for k in cast}
    frames, bi = [], 0
    n = round(shot["duration"] * fps)
    for f in range(n):
        t = f / fps
        while bi < len(beats) and beats[bi][1]["t"] <= t + 1e-9:
            b = beats[bi][1]
            a, actor = st[b["who"]], cast[b["who"]]
            if "stage" in b:
                a["stage"], a["y"] = b["stage"], stages[b["stage"]]
            if "at" in b:
                a["x"] = sc["marks"][b["at"]][0]
                if "stage" not in b:
                    a["y"] = sc["marks"][b["at"]][1]
                a["visible"] = True
            if "enterFrom" in b:
                ex = sc["exits"][b["enterFrom"]]["x"]
                a["x"] = -140.0 if ex < W / 2 else W + 140.0
                a["visible"] = True
            if "facing" in b:
                a["facing"] = b["facing"]
            if "walkTo" in b:
                x1 = sc["marks"][b["walkTo"]][0]
                a["walk"] = {"x0": a["x"], "x1": x1, "t0": t, "speed": b.get("speed", 140),
                             "exit": b.get("exit", False)}
                a["facing"] = "right" if x1 >= a["x"] else "left"
                a["blend"] = (a["angles"], t, 0.15)
            if "pose" in b:
                a["pose"] = b["pose"]
                a["walk"] = None
                a["blend"] = (None, t, 0.0) if b.get("cut") else (a["angles"], t, b.get("blend", 0.2))
            if b.get("cut"):
                a["visible"] = True
            bi += 1
        snap = {}
        for k, a in st.items():
            actor = cast[k]
            scale = actor.base_scale * (ROAD_FACTOR if a["stage"] == "road" else 1.0)
            target, a["walking"] = None, False
            if a["walk"]:
                w = a["walk"]
                d = w["speed"] * (t - w["t0"])
                dist = abs(w["x1"] - w["x0"])
                if d >= dist:
                    a["x"], a["walk"] = w["x1"], None
                    if w["exit"]:
                        a["visible"] = False
                    a["pose"] = "idle"
                    a["blend"] = (a["angles"], t, 0.2)
                else:
                    a["x"] = w["x0"] + math.copysign(d, w["x1"] - w["x0"])
                    a["walking"] = True
                    if isinstance(actor, KitActor):
                        target = actor.walk_angles(actor.walk_phase(d, scale))
            if isinstance(actor, KitActor):
                if target is None:
                    target = actor.pose_angles(a["pose"], t)
                src, t0, dur = a["blend"] or (None, 0, 0)
                if src is not None and dur > 0 and t - t0 < dur:
                    target = mix(src, target, ease((t - t0) / dur))
                a["angles"] = target
            snap[k] = {"visible": a["visible"], "x": a["x"], "y": a["y"], "facing": a["facing"],
                       "pose": a["pose"], "walking": a["walking"], "angles": a["angles"], "scale": scale}
        frames.append({"t": t, "actors": snap})
    return frames


# ---------------- drawing ----------------

def caption(text, opacity, y=330, size=54):
    out = []
    for i, line in enumerate(text.split("\n")):
        ly = y + i * size * 1.45
        w = len(line) * size * 0.6 + 56
        out.append(f'<rect x="{W / 2 - w / 2:.0f}" y="{ly - size * 0.95:.0f}" width="{w:.0f}" '
                   f'height="{size * 1.32:.0f}" rx="14" fill="#0B0F13" opacity="{0.72 * opacity:.2f}"/>'
                   f'<text x="{W / 2}" y="{ly:.0f}" text-anchor="middle" font-family="{FONT}" '
                   f'font-weight="bold" font-size="{size}" fill="{INK}" opacity="{opacity:.2f}">{line}</text>')
    return "".join(out)


def fade(t, t0, t1, f=0.2):
    if t < t0 or t > t1:
        return 0.0
    return min(1.0, (t - t0) / f, (t1 - t) / f)


def draw_frame(shot, frame, world, cast):
    t = frame["t"]
    if "card" in shot:
        small, big = shot["card"]
        o = ease(t / 0.4)
        return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}">'
                f'<rect width="{W}" height="{H}" fill="#0B0F13"/>'
                f'<text x="{W / 2}" y="880" text-anchor="middle" font-family="{FONT}" font-size="40" '
                f'fill="#8A949C" opacity="{o:.2f}">{small}</text>'
                f'<text x="{W / 2}" y="970" text-anchor="middle" font-family="{FONT}" font-weight="bold" '
                f'font-size="64" fill="{INK}" opacity="{o:.2f}">{big}</text></svg>')
    show = shot.get("set", {}).get("showFigure", True)
    l1, l2, l3, l4 = world.layers(shot["scene"], show)
    actors = sorted(((k, a) for k, a in frame["actors"].items() if a["visible"]), key=lambda ka: ka[1]["y"])
    chars = "".join(cast[k].svg(a, a["scale"]) for k, a in actors)
    caps = "".join(caption(txt, fade(t, t0, t1)) for t0, t1, txt in shot.get("captions", [])
                   if fade(t, t0, t1) > 0)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">'
            f'{l1}{l2}{chars}{l3}{l4}{caps}</svg>')


def _render(job):
    path, svg = job
    cairosvg.svg2png(bytestring=svg.encode(), write_to=path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("script")
    ap.add_argument("--preview", action="store_true", help="storyboard only")
    ap.add_argument("--out", default=None)
    args = ap.parse_args()
    script = json.loads(Path(args.script).read_text())
    fps = script.get("fps", 24)
    world = World()
    cast = {k: make_actor(v) for k, v in script["cast"].items()}
    try:
        validate(script, world, cast)
    except ScriptError as e:
        sys.exit(f"script error: {e}")
    shots = []
    for shot in script["shots"]:
        if "card" in shot:
            n = round(shot["duration"] * fps)
            shots.append((shot, [{"t": f / fps, "actors": {}} for f in range(n)]))
        else:
            shots.append((shot, compile_shot(shot, world, cast, fps)))

    stem = Path(args.out or Path(args.script).stem)
    out_dir = config.OUTPUT / "samples"
    out_dir.mkdir(parents=True, exist_ok=True)

    # storyboard: a few moments per shot
    picks = []
    for shot, frames in shots:
        k = 1 if "card" in shot else 3
        picks += [(shot, frames[int(len(frames) * (i + 0.6) / (k + 0.2))]) for i in range(k)]
    tw, th, gap = W * 0.2, H * 0.2, 10
    cells = "".join(
        f'<svg x="{i * (tw + gap):.0f}" y="0" width="{tw:.0f}" height="{th:.0f}" viewBox="0 0 {W} {H}">'
        f'{strip_svg(draw_frame(s, fr, world, cast))}</svg>' for i, (s, fr) in enumerate(picks))
    sw = len(picks) * (tw + gap) - gap
    board = out_dir / f"{stem.name}_storyboard.png"
    cairosvg.svg2png(bytestring=(f'<svg xmlns="http://www.w3.org/2000/svg" width="{sw:.0f}" height="{th:.0f}">'
                                 f'<rect width="100%" height="100%" fill="#000"/>{cells}</svg>').encode(),
                     write_to=str(board))
    print("storyboard:", board)
    if args.preview:
        return

    tmp = Path(tempfile.mkdtemp(prefix="story_"))
    jobs, i = [], 0
    for shot, frames in shots:
        for fr in frames:
            jobs.append((str(tmp / f"f{i:05d}.png"), draw_frame(shot, fr, world, cast)))
            i += 1
    with ProcessPoolExecutor() as ex:
        list(ex.map(_render, jobs, chunksize=6))
    mp4 = out_dir / f"{stem.name}.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fps), "-i", f"{tmp}/f%05d.png",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart",
                    str(mp4)], check=True)
    shutil.rmtree(tmp)
    print("video:", mp4, f"({i / fps:.1f}s)")


if __name__ == "__main__":
    main()
