# Capsule Cast: character pack

Six flat 2D "fleshed stick figure" characters for a short vertical horror animation (1080×1920). They are drawn in off-white so they stand out on dark blue-grey rooms. Every character is an original design.

| id | Name | Signature | Personality |
|---|---|---|---|
| `night-shift` | Night-shift | hoodie `#A8B8C6`, phone `#E0A458` | Slouched, sleepy eyes, always on the phone. Drops it when startled. |
| `neat-one` | The Neat One | tie `#D98E73`, hair `#C9B79C` | Upright, glasses, side-parted hair. Pinprick eyes when scared. |
| `little-one` | Little One | sneakers `#E6C36A`, backpack `#8FB5A0` | A smaller body with a bigger head, a hair bun, waving. Drawn at 0.8 scale. |
| `jittery` | Jittery | hair `#D7DCB5` | Spiky hair, raised brows, hugging themself, shaking. |
| `elder` | The Elder | cardigan `#B7A8C9`, cane `#C9B79C` | Hunched, with a bun and a cane. The cane falls when startled. |
| `neighbour` | The Neighbour | coat `#A7AFB5`, hat `#8E9A86` | Long coat, hands in pockets, eyes hidden under the hat brim. |

## What's in the folder

```
capsule-cast/
  contact-sheet.png       all 18 poses at a glance
  palette.json            shared colours + each character's signature colours
  svg/<id>/<pose>.svg     clean standalone SVG, poses: idle | walking | startled
  png/<id>-<pose>@2x.png  transparent PNGs (680×1240)
  rig/<id>.json           joint positions per pose, bone list, style values
  src/render_reference.py the Python renderer that drew everything (reference only)
```

## Shared construction ("Capsule" style)
- Coordinate box: 300×600, ground at y = 560, figure centred on x = 150.
- Torso: a round-capped line from `neck` to `hip`, width 46 (52–56 when wearing clothes).
- Limbs: round-capped lines. The upper segment is 24 wide and the lower is 22. Bones are shoulder→elbow→hand and hip→knee→foot.
- Head: a circle of radius 40 centred on `head`. Eyes are ink `#1A2026`.
- Eye styles: `dot`, `big`, `sleepy` (a flat bar), `wide` (ink ring with a light pupil), `pin` (outlined ring with a tiny pupil), `none`.
- `walking` faces right and shows one eye. `idle` and `startled` face the front.
- Draw order: back props (hood, bun, backpack) → legs → torso / coat → arms → head → eyes → front props (hair, glasses, tie, hat, phone, cane).
- Rule: no gradients, blur or glow. Flat fills only.
