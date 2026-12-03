# Story World: scenes pack

Three connected 1080×1920 locations for the horror short. They use the same flat style and palette as the Capsule Cast.

| scene id | What it is | Accent |
|---|---|---|
| `apartment` (+ `apartment-dark`, `apartment-green`) | The room. Its window looks onto the street, where the figure stands | amber phone glow |
| `street` | A side-view street with shuttered shophouses, a lamp, and the 24h store front on the right | one amber window high on a far tower |
| `store` | Inside the 24h store: a counter on the left, the window onto the street, fridges on the right, one dead light tube | amber register screen |

`map.png` is a top-down plan that shows how the three places connect. `scenes-preview.png` shows all three side by side.

## Files
```
world.json                    every scene's layers, stage lines, marks, exits and links (the source of truth)
scenes/<id>/layer-1-far.png   transparent PNG layers, back to front (also .svg)
scenes/<id>/layer-2-mid.png
scenes/<id>/layer-3-near.png
scenes/<id>/layer-4-lighting.png
scenes/<id>/composite.png     all four layers flattened
story.example.json            an example shot/beat script using the Capsule Cast
map.png, scenes-preview.png
```

## Staging rules
- Compose each frame back to front: layer 1 → layer 2 → **characters** → layer 3 → layer 4. Characters walk in front of the walls and behind the foreground furniture. The lighting goes over everything.
- `stage_y` is the y position of the characters' feet. The street has two: `sidewalk` (1330) and `road` (1700). Place characters on the road a little bigger, since it reads as closer to the camera.
- `marks` are named x/y spots, for example `window`, `counter`, `store_door`, `mid_road`.
- `exits` are x positions with a target scene. Walking past one should cut to that scene and enter from its matching edge.
- The `apartment` and `store` window views include a tiny distant figure that can be shown or hidden.
- Flat only: no gradients, blur or glow. Keep the cold blue-grey palette with a single warm accent.

Note: character feet sit at y = 560 in the 300×600 rig box. At scale 1, place a character so that rig y 560 lands on `stage_y`. A good on-screen height for the main character is about 520 px (scale ≈ 0.95).
