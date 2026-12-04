// DEBUG overlay: collision shapes, floor lanes, triggers, body boxes and planted-foot contacts.
import { Container, Graphics } from "pixi.js";
import type { World } from "../sim/world";
import renderCfg from "../../config/render.json";

const hex = (c: string) => parseInt(c.slice(1), 16);
const C = renderCfg.debug;

export class DebugView {
  readonly root = new Container();
  private g = new Graphics();
  constructor(readonly world: World) { this.root.addChild(this.g); this.root.zIndex = 1000; }
  update() {
    const g = this.g, w = this.world;
    g.clear();
    for (const l of w.scene.floor.lanes) {
      g.moveTo(l.line[0][0], l.line[0][1]);
      for (const p of l.line.slice(1)) g.lineTo(p[0], p[1]);
      g.stroke({ width: 3, color: hex(C.floor), alpha: 0.9 });
    }
    for (const s of w.physics.statics.values()) {
      const v = s.body.vertices;
      g.poly(v.flatMap((p) => [p.x, p.y])).stroke({ width: 3, color: hex(s.blocksChar ? C.staticCharacter : C.staticProp) });
    }
    for (const t of w.scene.triggers) g.rect(...t.rect).stroke({ width: 2, color: hex(C.trigger), alpha: 0.8 });
    for (const p of w.physics.props.values()) {
      const v = p.body.vertices; g.poly(v.flatMap((q) => [q.x, q.y])).stroke({ width: 2, color: hex(C.body) });
    }
    for (const ch of w.characters) {
      const b = ch.bodyBox(); g.rect(b.x, b.y, b.w, b.h).stroke({ width: 2, color: hex(C.body), alpha: 0.6 });
      const feet = ch.footPoints();
      (["L", "R"] as const).forEach((s, i) => {
        const planted = ch.lock.anchors[s] !== undefined;
        g.circle(feet[i][0], feet[i][1], planted ? 9 : 5).fill({ color: hex(C.foot), alpha: planted ? 1 : 0.35 });
      });
    }
  }
}
