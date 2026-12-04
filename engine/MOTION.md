# MOTION — how characters move, and every knob

Motion is data-driven. All tunables live in **`config/motion.json`** (timing, easing, overlap,
anticipation, smears, secondary, weight, camera) and **`config/characters.json`** (gaits and the
step model). Clips live in the kit (`stickman-kit/config/characters/<id>.json → clips`) and are
exported into the rig JSON.

Everything is deterministic: no wall clock, no `Math.random`. Same scene + seed = same frames.

## Units

| Unit | Meaning |
|---|---|
| **drawing** | One pose change. `stepping.characters` export frames (2 = "on 2s"). Delays, anticipation, follow-through, holds and dips are in drawings. |
| seconds | Clip key times `t`, camera `over`, timeline times. |
| screen px | Smear threshold, weight dip, camera handheld, drift. |
| rig px | Kit canvas pixels (1080×1920 rest canvas): step lift, stride, foot contact epsilon. |
| degrees | Joint angles, positive = clockwise on screen. Limbs hang down at 0, negative swings forward. |

## Pipeline (per frame, in `World.step`)

1. Timeline events (camera, cuts, actions…).
2. `Character.animate` — only on drawing frames (`f % stepping.characters == 0`):
   1. Each joint samples the animation `delay` seconds in the past (overlap).
   2. Clip curves: Catmull-Rom spline + per-key ease + holds; anticipation/follow-through keys inserted at compile.
   3. Walks: the IK step model (planned steps, stance foot fixed, swing foot on a lifted eased arc).
   4. Foot lock: planted feet pinned by leg IK; the root moves by the planted feet's raw delta; hip lowers instead of a foot sliding; weight dip applied here.
3. `World.move` commits root motion (collision checks).
4. `Character.settle`: secondary springs (own stepping) and smears (on drawings).
5. Physics, triggers, lighting, camera (`stepping.camera`).

## `config/motion.json`

### `stepping`
| Key | Default | Effect |
|---|---|---|
| `characters` | 2 | Export frames per pose drawing. 1 = on 1s, 2 = on 2s. |
| `secondary` | 2 | Frames per spring update for loose parts. |
| `camera` | 1 | Frames per camera update (1 = smooth camera over stepped characters — the classic look). |
| `props` | 1 | Physics display. Must be 1 (props are simulated every frame); anything else is rejected. |

### `easing`
| Key | Default | Effect |
|---|---|---|
| `default` | `easeInOut` | Ease for any key that doesn't name one. Never linear. |
| `defaultStrength` | 0.5 | Strength for `easeIn/easeOut/easeInOut`. Exponent = 1.5 + 3×strength (0 → 1.5, still eased; 1 → 4.5). |
| `presets.snappy` | bezier .15,.85,.35,1 | Fast out, soft landing. Hits, grabs, throws. |
| `presets.heavy` | bezier .65,0,.35,1 | Slow start, slow end. Weight, settles, crouches. |
| `presets.panic` | bezier .3,1.55,.5,1 | Overshoots past the pose then settles. Flinches, scares. |
| `presets.creep` | bezier .35,.15,.65,.85 | Even, reluctant. Sneaking, dread. |
| `presets.snap` | step | Holds then pops on the key (a deliberate cut-pose). |

Ease spec forms accepted anywhere an ease is named: preset name, `{type: easeIn|easeOut|easeInOut, strength}`,
`{bezier: [x1,y1,x2,y2]}`, `{step: true}`. **Linear** (`"linear"`, `{type:"linear"}` or a straight-line bezier)
is refused unless the key sets `allowLinear: true`.

### `spline`
| Key | Default | Effect |
|---|---|---|
| `tension` | 0.5 | Catmull-Rom tangent scale (0.5 = standard). Higher = rounder passes through keys. |
| `flattenExtremes` | true | Zero tangent at a key that is a peak/valley, so the spline never overshoots a pose on its own (overshoot is follow-through's job). |

### `overlap` — joints trail their parents
| Key | Default | Effect |
|---|---|---|
| `enabled` | true | Off = all joints move together (the BEFORE look). |
| `local.torso` | 0 | Drawings the torso lags the root. |
| `local.head` | 2 | Added to the torso's delay. |
| `local.upperArm` | 1 | Added to the torso's delay. |
| `local.lowerArm` | 1 | Added to the upper arm's delay. |
| `local.hand` | 1 | Added to the forearm's delay. Clip **events** (attach, throw, use…) fire on the hand's delay, so a pickup happens when the hand gets there. |
| `local.legs` | 0 | Legs carry weight: no delay. |

Effective delays (defaults): torso 0 · upper arm 1 · head 2 · forearm 2 · hand 3 drawings.
Per-rig overrides: `rigs.<id>.overlap.local` (Howler: head 1, it snaps).

### `anticipation` / `followThrough` (applied around clip keys marked `main: true`)
| Key | Default | Effect |
|---|---|---|
| `anticipation.enabled` | true | Global default; a clip may set `anticipation: false`. |
| `anticipation.drawings` | 1 | The counter-move lands this many drawings after the previous key departs. Skipped if the main move is shorter than 2 drawings. |
| `anticipation.magnitude` | 0.15 | Counter-move size as a fraction of the main move, opposite direction. Legs excluded. |
| `anticipation.ease` | heavy | Ease into the counter-move. |
| `followThrough.enabled` | true | Global default; a clip may set `followThrough: false`. |
| `followThrough.drawings` | 2 | Overshoot on arrival, settle back over this many drawings. Skipped if the next key comes sooner. |
| `followThrough.settleEase` | heavy | Ease of the settle. |
| `followThrough.overshoot.*` | torso .04 · head .10 · upperArm .08 · lowerArm .15 · legs 0 · default .08 | Overshoot per joint group as a fraction of the main move. Loose ends overshoot most. |

### `poseBlend`
| Key | Default | Effect |
|---|---|---|
| `seconds` | 0.2 | Blend into a new mode (walk, idle, clip, slot change). |
| `ease` | heavy | Blend ease. |

### `footLock`
| Key | Default | Effect |
|---|---|---|
| `enabled` | true | Planted feet stay put. Off = the BEFORE behaviour. |
| `contactEps` | 4 | Rig px: a foot this close to the floor counts as touching (outside a walk; in a walk the gait says which foot is the stance foot). |
| `ik` | true | Pin every planted foot with 2-bone leg IK. A turn keeps both feet planted (legs re-pose). |

### `smear` — fast limbs
| Key | Default | Effect |
|---|---|---|
| `enabled` | true | Global switch; a clip may set `smear: false`. |
| `threshold` | 28 | Screen px per frame (wrist/ankle) before a smear starts. |
| `mode` | stretch | `stretch` (forearm/shin stretch along the bone), `ghosts` (fading copies of previous drawings), or `both`. |
| `stretch` | 0.35 | Stretch gained per threshold-multiple of excess speed. |
| `maxStretch` | 1.6 | Cap on the stretch factor. Planted feet never stretch. |
| `ghosts` | 2 | Ghost count (ghost mode). |
| `ghostOpacity` | [.35, .15] | Opacity per ghost, newest first. |

### `secondary` — loose parts (parts with a `hang` point: YOU's lanyard card, HOWLER's sleeve strips)
Each loose part is a damped pendulum hanging from its hang point, driven by that point's acceleration.
| Key | Default | Effect |
|---|---|---|
| `enabled` | true | Off = parts hang rigidly straight down (BEFORE). |
| `spring.stiffness` | 60 | Pull back to hanging straight (1/s²). Higher = stiffer, faster. |
| `spring.damping` | 7 | Energy loss (1/s). Lower = swings longer. |
| `spring.gravity` | 900 | Screen px/s². Higher = heavier-feeling. |
| `spring.maxAngle` | 55 | Degrees from vertical, hard stop. |
| `wind.amp` / `wind.hz` | 2.5° / 0.7 Hz | Idle sway, seeded phase per part. |

### `weight`
| Key | Default | Effect |
|---|---|---|
| `enabled` | true | |
| `dip.walk` / `dip.shamble` / `dip.sprint` | 5 / 10 / 8 | Screen px the hip drops on each footfall. Planted feet stay; knees absorb it. |
| `dipDrawings` | 2 | Down over this many drawings, back up over the same. |
| `dipEase` | heavy | |

### `camera` (authored separately from characters)
| Key | Default | Effect |
|---|---|---|
| `defaultMove.type` | pushIn | Every shot gets this unless the event says otherwise. |
| `defaultMove.zoomPerSecond` | 0.004 | Push-in rate (0.4 % zoom per second). |
| `drift.pxPerSecond` | 6 | Drift speed; direction seeded. |
| `easing.default` | camSoft | Ease for camera moves. `camSoft` bezier .45,0,.2,1 · `camSnap` bezier .1,.9,.2,1. Any motion preset also works. |
| `snapZoom.seconds` / `.ease` | 0.25 / camSnap | `move: "snapZoom"` defaults. |
| `handheld.amp` / `.rotDeg` / `.hz` | 3 px / 0.15° / 0.9 | Micro-shake at multiplier 1 (seeded smooth noise). |

### `debug`
| Key | Default | Effect |
|---|---|---|
| `arcFrames` | 24 | Length of the motion-path trails. |
| `showContacts` / `showOffsets` | true | Planted-foot rings + anchor ticks; per-joint delay labels. |

### `profiles`
Named overrides merged over everything above. `before` reproduces the original system for the
comparison render (linear keys, on 1s, no overlap / foot-lock / anticipation / smear / secondary / dip).
`after` is the default. `World(scene, rigs, timeline, { motion: "before" })` selects one.

### `rigs.<id>`
Per-rig overrides merged last (e.g. `rigs.howler.overlap.local.head = 1`).

## `config/characters.json`

| Key | Effect |
|---|---|
| `screenHeight` | Character height on screen at lane scale 1. |
| `gaits.<g>.speed` | Screen px/s. Sets step cadence (`speed / stride`). |
| `gaits.<g>.amp, armSwing, torso, head, armsFromPose, drag` | Upper-body shape of the gait (arm swing amplitude, lean, head angle, arms held from a slot pose, dragged leg). |
| `stepModel.<g>.stride` | Nominal step length × leg length (walk .75, shamble .45, sprint 1.1). The planner adjusts it so the walk lands exactly on its mark. |
| `stepModel.<g>.lift` | Rig px the swing foot rises at mid-swing. |
| `stepModel.<g>.bob` | 0–1: how much of the natural pendulum hip rise is kept. |
| `stepModel.<g>.reach` | Fraction of leg length the stance leg may straighten to. |
| `stepModel.<g>.swingEase` | Timing of the swing foot in cruise steps (start/stop steps always use easeInOut so the foot lifts before travelling). |
| `stepModel.<g>.armArc` | Extra elbow flex (°) at the front of the arm swing (35 % at the back): hands travel in arcs. |
| `standTolerance` | Px: an action whose stand mark is closer than this plays in place. |
| `laneSwitchTime`, `bodyHalfWidth`, `bodyHeight` | Lane switching and collision box. |

A walk is planned: **start step** (hip eases off the planted foot), **cruise steps**, **stop step**
(trailing foot closes beside the lead, hip eases to rest). Hip speed is continuous across them.

## Clip format (v2)

```json
"pickUp": { "version": 2, "duration": 1.1,
  "keys": [
    { "t": 0.4, "pose": { "torso": 30, "upperArmL": -38 }, "ease": "heavy", "hold": 2, "main": true },
    { "t": 1.1, "pose": "idle", "ease": "easeInOut" } ],
  "events": [[0.5, "attach"]],
  "anticipation": true, "followThrough": true, "overlap": true, "smear": true }
```
- A clip starts from whatever pose the character is in (implicit key at t=0).
- `pose`: a rig pose name, or only the joints that change (keys accumulate).
- `ease`: shapes the motion **arriving** at this key.
- `hold`: drawings to hold the pose before the next move.
- `main`: the clip's main action — anticipation before it, overshoot + settle after it.
- `allowLinear`: the only way to get a linear segment.
- Clip flags override the global `enabled` switches for that clip.

## Camera events (timeline)

```json
{ "t": 2.4, "do": "camera", "focus": "you", "zoom": 1.7, "move": "snapZoom" }
{ "t": 5.6, "do": "cut", "x": 540, "y": 1010, "zoom": 1.15, "handheld": 1 }
{ "t": 7.3, "do": "camera", "focus": "howler", "zoom": 1.4, "over": 1.4, "ease": "camSoft", "move": "drift" }
{ "t": 7.2, "do": "shake", "amp": 10, "over": 0.5 }
```
- `camera`: ease to a new framing over `over` s with `ease`; when it lands, the shot's `move` starts.
- `cut`: new framing this frame; the default move restarts.
- `move`: `pushIn` | `drift` | `hold` | `snapZoom`. `handheld`: multiplier (0 = locked off). Scene-level `camera` sets the opening shot.

## Debug overlay (`--debug`)
- Coloured trails: motion paths of wrists (yellow/orange), ankles (teal/blue), head (pink), last `arcFrames` frames, one dot per frame — on 2s, dots pair up.
- Teal ring + ground tick: a planted foot and its anchor. Faint dot: foot in the air.
- `bone +Nd` labels: each joint's overlap delay in drawings.
- Green line: floor lane. Red/orange: statics (character/prop blockers). Pink: props and body boxes.

## Tests (`npx vitest run`)
1. No linear interpolation unless flagged (every clip, every rig; sampled).
2. No planted-foot slide > 1px (walk + pickUp; showcase sprint, throw, turn). Also proves the check catches BEFORE.
3. Joint offsets give different start frames (torso → upper arm → forearm; head trails; all on drawings).
4. Endpoint paths are curved in the walk (wrist, ankle, head).
5. Same seed → identical output, including smears, camera handheld/shake and secondary motion.

## Renders
```
npx tsx scripts/export.ts --scene scenes/compare --compare        # BEFORE / AFTER
npx tsx scripts/export.ts --scene scenes/motion-showcase [--debug]
```
