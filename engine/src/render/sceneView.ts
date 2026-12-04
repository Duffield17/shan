// Everything one World looks like: background layers by z, characters, props, debug overlay.
import { Assets, Container, Sprite, Texture } from "pixi.js";
import type { World } from "../sim/world";
import { CharacterView } from "./characterView";
import { DebugView } from "./debug";
import { PropView } from "./propView";

export async function loadTextures(world: World, base: string) {
  const urls = new Set<string>();
  for (const l of world.scene.layers) urls.add(base + l.src);
  for (const ch of world.characters) for (const p of ch.rig.parts) urls.add(`${base}assets/rigs/${p.src}`);
  const list = [...urls];
  const loaded = await Assets.load(list);
  return (u: string) => loaded[u] as Texture;
}

export class SceneView {
  readonly root = new Container();
  private chars: CharacterView[] = [];
  private props: PropView[] = [];
  private debug: DebugView | null = null;

  constructor(readonly world: World, tex: (url: string) => Texture, base: string, opts: { debug?: boolean } = {}) {
    this.root.sortableChildren = true;
    for (const l of world.scene.layers) {
      const s = new Sprite(tex(base + l.src)); s.zIndex = l.z; s.label = l.id; this.root.addChild(s);
    }
    world.characters.forEach((ch, i) => {
      const v = new CharacterView(ch, (src) => tex(`${base}assets/rigs/${src}`));
      v.root.zIndex = world.scene.characterZ + i * 0.01; this.chars.push(v); this.root.addChild(v.root);
    });
    for (const p of world.physics.props.values()) {
      const v = new PropView(p); v.root.zIndex = world.scene.characterZ + 0.5; this.props.push(v); this.root.addChild(v.root);
    }
    if (opts.debug) { this.debug = new DebugView(world); this.root.addChild(this.debug.root); }
  }

  update() {
    for (const c of this.chars) c.update();
    for (const p of this.props) p.update();
    this.debug?.update();
  }
}
