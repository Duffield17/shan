// Matter.js world: static shapes, dynamic props, character/trigger test bodies.
// Units: px and seconds at the API; Matter internally steps in ms with velocities per 1/60 s.
import Matter from "matter-js";
import type { Scene } from "../scene/schema";
import type { Vec } from "../core/math";
import physicsCfg from "../../config/physics.json";

export const CAT = { character: 0x1, prop: 0x2, static: 0x4, trigger: 0x8 } as const;
const PER_STEP = 60; // Matter velocity unit is px per (1/60 s)

export type PropBody = {
  id: string; def: Scene["props"][number]; body: Matter.Body; held: string | null;
  prevPos: Vec; prevVel: Vec; impactCooldown: number;
};
export type StaticBody = { id: string; def: Scene["statics"][number]; body: Matter.Body; blocksChar: boolean; blocksProp: boolean };

function shapeBody(shape: Scene["statics"][number]["shape"], opts: Matter.IChamferableBodyDefinition) {
  if ("rect" in shape) {
    const [x, y, w, h] = shape.rect;
    return Matter.Bodies.rectangle(x + w / 2, y + h / 2, w, h, opts);
  }
  const c = Matter.Vertices.centre(shape.poly.map(([x, y]) => ({ x, y })));
  return Matter.Bodies.fromVertices(c.x, c.y, [shape.poly.map(([x, y]) => ({ x, y }))], opts);
}

export class Physics {
  engine: Matter.Engine;
  statics: StaticBody[] = [];
  props = new Map<string, PropBody>();
  triggers = new Map<string, Matter.Body>();
  cfg = physicsCfg;
  onImpact: (prop: PropBody, speed: number) => void = () => {};

  constructor(scene: Scene) {
    this.engine = Matter.Engine.create({ enableSleeping: false, positionIterations: 10, velocityIterations: 8 });
    this.engine.gravity.y = 1;
    this.engine.gravity.scale = this.cfg.gravity / 1e6;   // px/ms^2
    for (const s of scene.statics) {
      const blocksProp = s.blocks.includes("prop");
      const body = shapeBody(s.shape, {
        isStatic: true, label: s.id, friction: s.friction ?? this.cfg.defaultFriction,
        collisionFilter: { category: CAT.static, mask: blocksProp ? CAT.prop : 0 },
      });
      this.statics.push({ id: s.id, def: s, body, blocksChar: s.blocks.includes("character"), blocksProp });
      Matter.Composite.add(this.engine.world, body);
    }
    for (const p of scene.props) {
      const body = Matter.Bodies.rectangle(p.pos[0], p.pos[1], p.size[0], p.size[1], {
        label: p.id, isStatic: !p.dynamic, angle: (p.angle * Math.PI) / 180,
        restitution: p.restitution ?? this.cfg.defaultRestitution, friction: p.friction ?? this.cfg.defaultFriction,
        frictionAir: 0.002, slop: 0.02,
        collisionFilter: { category: CAT.prop, mask: CAT.static | CAT.prop },
      });
      Matter.Body.setMass(body, p.mass);
      this.props.set(p.id, { id: p.id, def: p, body, held: null, prevPos: [p.pos[0], p.pos[1]], prevVel: [0, 0], impactCooldown: 0 });
      Matter.Composite.add(this.engine.world, body);
    }
    for (const t of scene.triggers) {
      const [x, y, w, h] = t.rect;
      this.triggers.set(t.id, Matter.Bodies.rectangle(x + w / 2, y + h / 2, w, h, {
        isStatic: true, isSensor: true, label: t.id, collisionFilter: { category: CAT.trigger, mask: CAT.character } }));
    }
    Matter.Events.on(this.engine, "collisionStart", (ev) => {
      for (const pair of ev.pairs) {
        for (const b of [pair.bodyA, pair.bodyB]) {
          const p = this.props.get(b.label);
          if (!p || p.held || p.impactCooldown > 0) continue;
          const speed = Math.hypot(p.prevVel[0], p.prevVel[1]);
          p.impactCooldown = 6;
          this.onImpact(p, speed);
        }
      }
    });
  }

  velocity(p: PropBody): Vec { const v = Matter.Body.getVelocity(p.body); return [v.x * PER_STEP, v.y * PER_STEP]; }
  setVelocity(p: PropBody, v: Vec) { Matter.Body.setVelocity(p.body, { x: v[0] / PER_STEP, y: v[1] / PER_STEP }); }
  pos(p: PropBody): Vec { return [p.body.position.x, p.body.position.y]; }

  hold(p: PropBody, who: string) {
    p.held = who;
    Matter.Body.setStatic(p.body, true);
    p.body.collisionFilter.mask = 0;
  }
  release(p: PropBody, vel: Vec) {
    p.held = null;
    Matter.Body.setStatic(p.body, false);
    Matter.Body.setMass(p.body, p.def.mass);
    p.body.collisionFilter.mask = CAT.static | CAT.prop;
    this.setVelocity(p, vel);
    p.prevPos = this.pos(p);
  }
  placeHeld(p: PropBody, pos: Vec, angleDeg: number) {
    Matter.Body.setPosition(p.body, { x: pos[0], y: pos[1] });
    Matter.Body.setAngle(p.body, (angleDeg * Math.PI) / 180);
  }
  /** Give a resting prop a velocity (knocked by a character). */
  kick(p: PropBody, v: Vec) { if (!p.held && p.def.dynamic) this.setVelocity(p, v); }

  step(dt: number) {
    const n = this.cfg.substeps, h = (dt * 1000) / n;
    for (let i = 0; i < n; i++) {
      for (const p of this.props.values()) {
        p.prevPos = this.pos(p);
        p.prevVel = this.velocity(p);
        if (p.impactCooldown > 0) p.impactCooldown--;
      }
      Matter.Engine.update(this.engine, h);
      for (const p of this.props.values()) if (!p.held && p.def.dynamic) { this.clampSpeed(p); this.sweep(p); }
    }
  }

  private clampSpeed(p: PropBody) {
    const v = this.velocity(p), s = Math.hypot(v[0], v[1]), m = this.cfg.maxPropSpeed;
    if (s > m) this.setVelocity(p, [(v[0] * m) / s, (v[1] * m) / s]);
  }

  /** Continuous collision: if the centre's path this substep entered a prop-blocking static
   *  (expanded by the prop's half extents), move it back to the entry point and bounce. */
  private sweep(p: PropBody) {
    const p0 = p.prevPos, p1 = this.pos(p);
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    if (Math.abs(dx) + Math.abs(dy) < 1e-6) return;
    const b = p.body.bounds, hw = (b.max.x - b.min.x) / 2, hh = (b.max.y - b.min.y) / 2;
    let best: { t: number; n: Vec } | null = null;
    for (const s of this.statics) {
      if (!s.blocksProp) continue;
      const sb = s.body.bounds;
      const x0 = sb.min.x - hw, x1 = sb.max.x + hw, y0 = sb.min.y - hh, y1 = sb.max.y + hh;
      if (p0[0] > x0 && p0[0] < x1 && p0[1] > y0 && p0[1] < y1) continue; // already touching: Matter handles it
      let tEnter = 0, tExit = 1, n: Vec = [0, 0];
      for (const [o, d, lo, hi, axis] of [[p0[0], dx, x0, x1, 0], [p0[1], dy, y0, y1, 1]] as const) {
        if (Math.abs(d) < 1e-9) { if (o <= lo || o >= hi) { tEnter = 2; break; } continue; }
        let ta = (lo - o) / d, tb = (hi - o) / d, nn: Vec = axis === 0 ? [-1, 0] : [0, -1];
        if (ta > tb) { [ta, tb] = [tb, ta]; nn = axis === 0 ? [1, 0] : [0, 1]; }
        if (ta > tEnter) { tEnter = ta; n = nn; }
        tExit = Math.min(tExit, tb);
      }
      if (tEnter <= tExit && tEnter >= 0 && tEnter <= 1 && (!best || tEnter < best.t)) best = { t: tEnter, n };
    }
    if (!best) return;
    const pad = this.cfg.sweptPadding;
    Matter.Body.setPosition(p.body, { x: p0[0] + dx * best.t + best.n[0] * pad, y: p0[1] + dy * best.t + best.n[1] * pad });
    const v = this.velocity(p), vn = v[0] * best.n[0] + v[1] * best.n[1];
    if (vn < 0) {
      const e = p.body.restitution;
      this.setVelocity(p, [v[0] - (1 + e) * vn * best.n[0], v[1] - (1 + e) * vn * best.n[1]]);
      if (p.impactCooldown <= 0) { p.impactCooldown = 6; this.onImpact(p, Math.hypot(v[0], v[1])); }
    }
  }

  /** Does an axis-aligned box overlap any static that blocks characters on this lane? Returns its id. */
  charBlockedBy(box: { x: number; y: number; w: number; h: number }, lane: string): string | null {
    const probe = Matter.Bodies.rectangle(box.x + box.w / 2, box.y + box.h / 2, box.w, box.h, { isStatic: true, isSensor: true });
    for (const s of this.statics) {
      if (!s.blocksChar || (s.def.lanes && !s.def.lanes.includes(lane))) continue;
      if (!Matter.Bounds.overlaps(probe.bounds, s.body.bounds)) continue;
      if (Matter.Collision.collides(probe, s.body)) return s.id;
    }
    return null;
  }
  inTrigger(box: { x: number; y: number; w: number; h: number }, id: string): boolean {
    const t = this.triggers.get(id)!;
    const probe = Matter.Bodies.rectangle(box.x + box.w / 2, box.y + box.h / 2, box.w, box.h, { isStatic: true, isSensor: true });
    return Matter.Bounds.overlaps(probe.bounds, t.bounds) && !!Matter.Collision.collides(probe, t);
  }
}
