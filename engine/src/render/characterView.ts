// A character drawn from its rig: nested bone containers whose pivot and position are the rest-pose
// joint, so every container's local space is the kit's rest canvas. Rotation = the joint angle.
import { Container, Sprite, Texture } from "pixi.js";
import type { Character } from "../sim/character";
import type { Part } from "../sim/rig";

export class CharacterView {
  readonly root = new Container();
  private body = new Container();
  private bones = new Map<string, Container>();
  private hangs: { c: Container; part: Part }[] = [];
  private slotted: { s: Sprite | Container; part: Part }[] = [];

  constructor(readonly ch: Character, tex: (src: string) => Texture) {
    const rig = ch.rig;
    this.root.label = ch.id;
    this.root.addChild(this.body);
    const partsOn = (bone: string, kind: Part["kind"]) => rig.parts.filter((p) => p.bone === bone && p.kind === kind);
    const sprite = (p: Part) => {
      const s = new Sprite(tex(p.src)); s.position.set(p.x, p.y); s.label = p.id;
      if (!p.hang) { if (p.showInSlots) this.slotted.push({ s, part: p }); return s; }
      const c = new Container(); c.pivot.set(p.hang[0], p.hang[1]); c.position.set(p.hang[0], p.hang[1]); c.addChild(s);
      this.hangs.push({ c, part: p }); if (p.showInSlots) this.slotted.push({ s: c, part: p });
      return c;
    };
    const build = (name: string): Container => {
      const b = rig.bones.find((x) => x.name === name)!;
      const c = new Container(); c.label = name;
      const [px, py] = rig.joints[b.pivot]; c.pivot.set(px, py); c.position.set(px, py);
      this.bones.set(name, c);
      const kids = rig.bones.filter((x) => x.parent === name).map((x) => x.name);
      if (name === "torso") {
        for (const item of rig.order.torso) {
          if (item === "#self") partsOn("torso", "base").forEach((p) => c.addChild(sprite(p)));
          else if (item === "accessories") partsOn("torso", "accessory").forEach((p) => c.addChild(sprite(p)));
          else c.addChild(build(item));
        }
      } else {
        partsOn(name, "accessory").filter((p) => p.behind).forEach((p) => c.addChild(sprite(p)));
        partsOn(name, "base").forEach((p) => c.addChild(sprite(p)));
        partsOn(name, "accessory").filter((p) => !p.behind).forEach((p) => c.addChild(sprite(p)));
        kids.forEach((k) => c.addChild(build(k)));
      }
      return c;
    };
    for (const item of rig.order.root) this.body.addChild(build(item));
  }

  /** Draw the character's current state, or a snapshot of an earlier drawing (ghost smears). */
  update(pose?: { x: number; y: number; rootDy: number; facing: 1 | -1; scale: number; angles: Record<string, number> }) {
    const ch = this.ch, r = ch.rig, st = pose ?? ch;
    this.root.position.set(st.x, st.y);
    this.body.pivot.set(r.centerX, r.groundY - st.rootDy);
    this.body.scale.set(st.scale * st.facing, st.scale);
    for (const [name, c] of this.bones) c.angle = st.angles[name] ?? 0;
    for (const { c, part } of this.hangs) c.angle = ch.hangAngle(part);
    for (const b of ["lowerArmL", "lowerArmR", "lowerLegL", "lowerLegR"]) this.bones.get(b)!.scale.y = pose ? 1 : ch.smear[b] ?? 1;
    for (const { s: sp, part } of this.slotted) sp.visible = !part.showInSlots || part.showInSlots.includes(ch.slot);
  }
}
