// DEBUG overlay: collision shapes, floor lanes, triggers, body boxes, plus the motion layer:
// endpoint motion paths (arcs) over the last N frames, planted-foot contacts, and per-joint overlap offsets.
import { Container, Graphics, Text } from "pixi.js";
import type { Vec } from "../core/math";
import type { Character } from "../sim/character";
import type { World } from "../sim/world";
import motionCfg from "../../config/motion.json";
import renderCfg from "../../config/render.json";

const hex = (c: string) => parseInt(c.slice(1), 16);
const C = renderCfg.debug;
const ENDS: [string, number][] = [["wristL", 0xffd166], ["wristR", 0xef8a5a], ["ankleL", 0x00ffd0], ["ankleR", 0x3fa7ff], ["head_center", 0xff7eb6]];
const OFFSET_AT: [string, string][] = [["torso", "hip"], ["head", "head_center"], ["upperArmL", "shoulder"], ["lowerArmL", "elbowL"], ["upperLegL", "hip"]];

export class DebugView {
  readonly root = new Container();
  private g = new Graphics();
  private trails = new Map<string, Vec[][]>();
  private labels = new Map<string, Text[]>();
  constructor(readonly world: World) {
    this.root.addChild(this.g); this.root.zIndex = 1000;
    for (const ch of world.characters) {
      const ts = OFFSET_AT.map(([b]) => {
        const t = new Text({ text: `${b} +${ch.prof.delayDrawings[b] ?? 0}d`, style: { fontFamily: renderCfg.font, fontSize: 18, fill: 0xffffff, stroke: { color: 0x000000, width: 4 } } });
        this.root.addChild(t); return t;
      });
      this.labels.set(ch.id, ts);
    }
  }
  private trail(ch: Character) {
    const N = motionCfg.debug.arcFrames, j = ch.joints();
    const t = this.trails.get(ch.id) ?? ENDS.map(() => [] as Vec[]);
    ENDS.forEach(([name], i) => { t[i].push(j[name]); if (t[i].length > N) t[i].shift(); });
    this.trails.set(ch.id, t);
    return t;
  }
  update() {
    const g = this.g, w = this.world;
    g.clear();
    for (const l of w.scene.floor.lanes) {
      g.moveTo(l.line[0][0], l.line[0][1]);
      for (const p of l.line.slice(1)) g.lineTo(p[0], p[1]);
      g.stroke({ width: 3, color: hex(C.floor), alpha: 0.9 });
    }
    for (const s of w.physics.statics) g.poly(s.body.vertices.flatMap((p) => [p.x, p.y])).stroke({ width: 3, color: hex(s.blocksChar ? C.staticCharacter : C.staticProp) });
    for (const t of w.scene.triggers) g.rect(...t.rect).stroke({ width: 2, color: hex(C.trigger), alpha: 0.8 });
    for (const p of w.physics.props.values()) g.poly(p.body.vertices.flatMap((q) => [q.x, q.y])).stroke({ width: 2, color: hex(C.body) });
    for (const ch of w.characters) {
      // arcs: motion path of each endpoint, newest brightest, a dot per frame
      const trails = this.trail(ch);
      trails.forEach((pts, i) => {
        const col = ENDS[i][1];
        for (let k = 1; k < pts.length; k++) {
          g.moveTo(pts[k - 1][0], pts[k - 1][1]).lineTo(pts[k][0], pts[k][1]).stroke({ width: 3, color: col, alpha: 0.25 + 0.75 * (k / pts.length) });
        }
        for (const p of pts) g.circle(p[0], p[1], 3).fill({ color: col, alpha: 0.8 });
      });
      // contacts: planted feet get a ring and a ground tick at their anchor
      const feet = ch.footPoints();
      (["L", "R"] as const).forEach((s, i) => {
        const a = ch.lock.anchors[s];
        if (a !== undefined) {
          g.circle(feet[i][0], feet[i][1], 11).stroke({ width: 3, color: hex(C.foot) });
          g.moveTo(a - 18, ch.y + 6).lineTo(a + 18, ch.y + 6).stroke({ width: 5, color: hex(C.foot) });
        } else g.circle(feet[i][0], feet[i][1], 5).fill({ color: hex(C.foot), alpha: 0.35 });
      });
      // offsets: delay label at each joint
      const j = ch.joints();
      this.labels.get(ch.id)!.forEach((t, k) => { const p = j[OFFSET_AT[k][1]]; t.position.set(p[0] + 14, p[1] - 10 - (k === 4 ? 24 : 0)); });
    }
  }
}
