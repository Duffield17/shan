# Stickman character kit

Rig-ready stickman characters for a vertical (1080x1920) horror shorts series.
Python + raw SVG strings, PNG export via cairosvg. No frameworks.

## Build

```bash
pip install -r requirements.txt
python -m src.build              # every character in config/characters/
python -m src.build --only you   # one character (contact sheet still includes all built ones)
```

## Outputs (`output/`)

| File | What it is |
|---|---|
| `<id>/<id>_rig.svg` | Layered rig in its first pose (idle). Named nested groups, see below. |
| `<id>/<id>_pivots.json` | Pivot points, hierarchy, bone lengths, angle convention, and the angles + root translate of every pose. |
| `<id>/<id>_<pose>.png` | Each pose, 1080x1920, transparent. |
| `<id>/<id>_rig_check.png` | Idle pose on #111 with the pivots marked, for checking the rig. |
| `contact_sheet.png` | All built characters x (idle / move / react) on #111. |

## Rig structure

```
<id>
└─ root                      translate(x y): grounding / bobbing
   ├─ upperLegR ─ lowerLegR  far leg (drawn behind, darker)
   ├─ torso                  pivot: hip
   │  ├─ upperArmR ─ lowerArmR
   │  ├─ accessories         torso-attached items (lanyard, scarf...)
   │  ├─ head                pivot: neck. Holds the face features.
   │  └─ upperArmL ─ lowerArmL
   └─ upperLegL ─ lowerLegL  near leg
```

Every bone group has `transform="rotate(angle px py)"` around its pivot, plus a
`data-pivot` attribute. Children are nested, so rotating a shoulder carries the
forearm. To animate, change only the `rotate` angle on each group, and the
`translate` on `root`.

**Angle convention:** degrees, positive = clockwise on screen (same as SVG and
After Effects). Characters face right. Limbs hang straight down at 0, so a
negative angle swings forward and a positive angle swings back. Torso and head:
positive leans forward. Lower limbs are relative to their parent.
L = near side (toward camera), R = far side.

## Tweaking

Everything lives in `config/`. Nothing is hardcoded in `src/`.

- `palette.json`: every color, per character, plus the contact-sheet colors.
- `skeleton.json`: canvas, ground line, stroke width, head radius, bone lengths.
  A character can override any of these via `skeleton_overrides`.
- `characters/<id>.json`: accessories and their measurements, and each pose as
  joint angles. Feet are auto-planted on the ground line, unless the pose sets
  `"ground": false`. An optional `root_offset` shifts the whole body.
- `sheet.json`: contact-sheet crop, scale and layout.

Adding a character means adding one JSON file, plus a drawer in
`src/accessories.py` if it needs a new accessory type.

## Style

`skeleton.json` → `"style"`:
- `capsule` (default): chunky round limbs that match the Capsule Cast pack in `assets/characters/`.
  Widths are in `skeleton.json` → `capsule`.
- `line`: every bone is drawn at `stroke_width` (the original 6 px line-art look).

## Imported packs (`assets/`)

- `assets/world/`: Story World scenes (apartment, apartment-dark, apartment-green, street,
  store). Each scene has 4 layers and a `world.json` that lists its marks, stages and exits.
- `assets/characters/capsule-cast/`: six Capsule Cast extras, as reference SVGs and rigs.

The packs' own `CLAUDE_CODE_PROMPT.md` files (a Vite/TypeScript rebuild) were left out on
purpose. This kit keeps the Python pipeline.

## Samples (`samples/`)

```bash
python -m samples.story_player samples/part1_story.json            # Part 1 in the Story World (MP4 + storyboard)
python -m samples.story_player samples/part1_story.json --preview  # storyboard only
python -m samples.part1_office                                     # alternate Part 1, set in the office
```

The story player supports the Story World beat vocabulary: `at`, `stage`, `walkTo` + `speed`,
`pose` + `blend`, `facing`, `enterFrom`, `exit`, `cut`, and per-shot `set.showFigure`. It adds
`captions` and end `card` shots on top. Scripts are validated before rendering: an unknown
mark, scene, exit, stage or pose stops the run, and the error names the shot and the beat.

Cast entries are written as `{"kind": "kit", "id": "you"}` (our rig: tweened and with a walk
cycle) or `{"kind": "capsule", "id": "neighbour"}` (the pack's SVGs, which swap whole poses).
