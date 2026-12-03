"""Night office set for the Part 1 sample. Flat colors, no gradients, 1080x1920.

Layers:
  room(door_x)   static set, drawn first (darkened when the lights die)
  fixture(lit)   ceiling fluorescent + light cone
  night_glow()   what still reads in the dark: moonlit windows, city lights, the
                 monitor someone left on. Drawn above the darkness overlay.
"""
import math
import random

W, H, GROUND = 1080, 1920, 1560
C = {
    "ceiling": "#0B0D10", "ceiling_line": "#181B20", "wall": "#161A20", "baseboard": "#0E1013",
    "floor": "#0D0F12", "floor_line": "#2E2E2E", "frame": "#262B33", "sky": "#18212F",
    "building": "#0F131A", "city_light": "#D9B85A", "partition": "#1C2128", "partition_cap": "#2A303A",
    "monitor": "#0E1116", "screen_on": "#2D6A9F", "screen_off": "#14181E", "chair": "#121519",
    "pot": "#2A2420", "leaf": "#1F3A26", "clock_face": "#C9C9C0", "clock_ink": "#1A1A1A",
    "hall": "#040405", "door": "#181818", "door_line": "#3A3A3A", "fixture_on": "#EDEFD8",
    "fixture_off": "#2A2C30", "cone": "#F2E6B0",
}
WIN = (170, 610, 660, 1010)          # x0, y0, x1, y1
MON_ON = (420, 1168, 140, 88)        # x, y, w, h


def _skyline():
    rnd = random.Random(7)
    x0, y0, x1, y1 = WIN
    bld, lights, x = [], [], x0
    while x < x1:
        w, h = rnd.randint(45, 95), rnd.randint(90, 330)
        bld.append((x, y1 - h, w, h))
        for wy in range(y1 - h + 14, y1 - 10, 24):
            for wx in range(x + 9, x + w - 10, 18):
                if rnd.random() < 0.17:
                    lights.append((wx, wy))
        x += w + rnd.randint(-8, 6)
    return bld, lights


BUILDINGS, LIGHTS = _skyline()


def _windows(light_opacity=0.85):
    x0, y0, x1, y1 = WIN
    out = [f'<rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}" fill="{C["sky"]}"/>',
           f'<circle cx="{x1 - 90}" cy="{y0 + 80}" r="30" fill="#C9CCD4" opacity="0.5"/>']
    out += [f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{C["building"]}"/>'
            for x, y, w, h in BUILDINGS]
    out += [f'<rect x="{x}" y="{y}" width="7" height="10" fill="{C["city_light"]}" opacity="{light_opacity}"/>'
            for x, y in LIGHTS]
    out.append(f'<rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}" fill="none" '
               f'stroke="{C["frame"]}" stroke-width="12"/>')
    for k in (1, 2):
        mx = x0 + (x1 - x0) * k / 3
        out.append(f'<line x1="{mx:.0f}" y1="{y0}" x2="{mx:.0f}" y2="{y1}" stroke="{C["frame"]}" stroke-width="8"/>')
    out.append(f'<rect x="{x0 - 16}" y="{y1}" width="{x1 - x0 + 32}" height="14" fill="{C["frame"]}"/>')
    return "".join(out)


def _monitor(x, y, w, h, on):
    screen = C["screen_on"] if on else C["screen_off"]
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="6" fill="{C["monitor"]}"/>'
            f'<rect x="{x + 8}" y="{y + 8}" width="{w - 16}" height="{h - 16}" rx="3" fill="{screen}"/>')


def _clock(cx, cy, r, hh=11, mm=47):
    out = [f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{C["clock_face"]}" stroke="{C["frame"]}" stroke-width="6"/>']
    for i in range(12):
        a = math.radians(i * 30)
        out.append(f'<line x1="{cx + math.sin(a) * r * .78:.1f}" y1="{cy - math.cos(a) * r * .78:.1f}" '
                   f'x2="{cx + math.sin(a) * r * .9:.1f}" y2="{cy - math.cos(a) * r * .9:.1f}" '
                   f'stroke="{C["clock_ink"]}" stroke-width="3"/>')
    for ang, ln, sw in (((hh % 12 + mm / 60) * 30, .5, 6), (mm * 6, .75, 4)):
        a = math.radians(ang)
        out.append(f'<line x1="{cx}" y1="{cy}" x2="{cx + math.sin(a) * r * ln:.1f}" '
                   f'y2="{cy - math.cos(a) * r * ln:.1f}" stroke="{C["clock_ink"]}" stroke-width="{sw}" '
                   f'stroke-linecap="round"/>')
    return "".join(out)


def room(door_x):
    p = [f'<rect width="{W}" height="{H}" fill="{C["wall"]}"/>',
         f'<rect width="{W}" height="230" fill="{C["ceiling"]}"/>']
    p += [f'<line x1="{x}" y1="0" x2="{x}" y2="230" stroke="{C["ceiling_line"]}" stroke-width="4"/>'
          for x in range(90, W, 180)]
    p.append(f'<line x1="0" y1="115" x2="{W}" y2="115" stroke="{C["ceiling_line"]}" stroke-width="4"/>')
    p.append(f'<line x1="0" y1="230" x2="{W}" y2="230" stroke="{C["frame"]}" stroke-width="6"/>')
    # dark hallway opening on the left: where the sound comes from
    p.append(f'<rect x="-10" y="{GROUND - 800}" width="120" height="800" fill="{C["hall"]}" '
             f'stroke="{C["frame"]}" stroke-width="8"/>')
    p.append(_clock(95, 640, 46))
    p.append(_windows())
    # desks behind the partition: one monitor off, one left on, a chair back
    p.append(_monitor(205, 1172, 120, 84, False))
    p.append(_monitor(*MON_ON, True))
    p.append(f'<rect x="318" y="1196" width="78" height="80" rx="16" fill="{C["chair"]}"/>')
    p.append(f'<rect x="140" y="{GROUND - 300}" width="430" height="300" fill="{C["partition"]}"/>')
    p.append(f'<line x1="140" y1="{GROUND - 300}" x2="570" y2="{GROUND - 300}" stroke="{C["partition_cap"]}" '
             f'stroke-width="10" stroke-linecap="round"/>')
    p += [f'<line x1="{x}" y1="{GROUND - 295}" x2="{x}" y2="{GROUND}" stroke="{C["wall"]}" stroke-width="4"/>'
          for x in (283, 426)]
    # plant
    p.append(f'<polygon points="590,{GROUND} 650,{GROUND} 660,{GROUND - 95} 580,{GROUND - 95}" fill="{C["pot"]}"/>')
    for dx, dy, rx, ry, rot in ((-28, -150, 22, 58, -25), (24, -160, 22, 62, 22), (0, -185, 20, 66, 0),
                                (-40, -120, 18, 44, -50), (40, -125, 18, 44, 50)):
        cx, cy = 620 + dx, GROUND + dy
        p.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{C["leaf"]}" '
                 f'transform="rotate({rot} {cx} {cy})"/>')
    # floor + baseboard
    p.append(f'<rect x="0" y="{GROUND}" width="{W}" height="{H - GROUND}" fill="{C["floor"]}"/>')
    p.append(f'<rect x="110" y="{GROUND - 18}" width="{W}" height="18" fill="{C["baseboard"]}"/>')
    p.append(f'<line x1="0" y1="{GROUND}" x2="{W}" y2="{GROUND}" stroke="{C["floor_line"]}" stroke-width="6"/>')
    # exit door
    p.append(f'<rect x="{door_x}" y="{GROUND - 790}" width="260" height="790" fill="{C["door"]}" '
             f'stroke="{C["door_line"]}" stroke-width="6"/>'
             f'<rect x="{door_x + 60}" y="{GROUND - 700}" width="140" height="170" fill="{C["sky"]}" '
             f'stroke="{C["door_line"]}" stroke-width="5"/>'
             f'<line x1="{door_x + 30}" y1="{GROUND - 400}" x2="{door_x + 70}" y2="{GROUND - 400}" '
             f'stroke="{C["door_line"]}" stroke-width="6" stroke-linecap="round"/>')
    return "".join(p)


def fixture(lit):
    x0, x1, y = 230, 560, 232
    out = []
    if lit:
        out.append(f'<polygon points="{x0},{y + 18} {x1},{y + 18} {x1 + 260},{GROUND} {x0 - 260},{GROUND}" '
                   f'fill="{C["cone"]}" opacity="0.06"/>')
    out.append(f'<rect x="{x0}" y="{y}" width="{x1 - x0}" height="20" rx="4" '
               f'fill="{C["fixture_on"] if lit else C["fixture_off"]}"/>')
    return "".join(out)


def night_glow():
    x, y, w, h = MON_ON
    return (f'<g opacity="0.38">{_windows(light_opacity=1)}</g>'
            f'<polygon points="{x + 8},{y + h - 8} {x + w - 8},{y + h - 8} {x + w + 40},{GROUND - 300} '
            f'{x - 40},{GROUND - 300}" fill="{C["screen_on"]}" opacity="0.10"/>'
            + _monitor(x, y, w, h, True).replace(C["monitor"], "#05070A"))
