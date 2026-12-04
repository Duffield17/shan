// Props are drawn procedurally from their art spec (no textures needed).
import { Container, Graphics } from "pixi.js";
import type { PropBody } from "../sim/physics";

const hex = (c: string) => parseInt(c.slice(1), 16);

export class PropView {
  readonly root = new Container();
  constructor(readonly p: PropBody) {
    const d = p.def, [w, h] = d.size, g = new Graphics();
    const col = hex(d.art.color ?? "#20242A");
    switch (d.art.type) {
      case "phone": {
        g.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.22).fill(col);
        const ins = Math.min(w, h) * 0.18;
        g.roundRect(-w / 2 + ins, -h / 2 + ins, w - 2 * ins, h - 2 * ins, 2).fill(hex(d.art.screen ?? "#3A4652"));
        break;
      }
      case "can": g.roundRect(-w / 2, -h / 2, w, h, w * 0.2).fill(col); g.rect(-w / 2, -h * 0.15, w, h * 0.3).fill(0xdddddd); break;
      case "cup": g.poly([-w / 2, -h / 2, w / 2, -h / 2, w * 0.38, h / 2, -w * 0.38, h / 2]).fill(col); break;
      case "box": g.rect(-w / 2, -h / 2, w, h).fill(col).stroke({ width: 2, color: 0x000000, alpha: 0.35 }); break;
    }
    this.root.addChild(g);
    this.root.label = d.id;
  }
  update() {
    this.root.position.set(this.p.body.position.x, this.p.body.position.y);
    this.root.rotation = this.p.body.angle;
  }
}
