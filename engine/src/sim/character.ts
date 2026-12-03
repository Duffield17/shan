// A kinematic character: animation and pathing drive it; physics never pushes it.
import type { Vec } from "../core/math";
import { lerp, smooth } from "../core/math";
import { absAngle, clipFrames, evalClip, fk, gaitAngles, groundOffset, mixAngles, slotPose, strideLength,
  type Angles, type Gait, type Rig } from "./rig";
import charCfg from "../../config/characters.json";

export type Mode =
  | { kind: "idle" }
  | { kind: "walk"; targetX: number; gait: string; onDone?: (ok: boolean) => void }
  | { kind: "clip"; name: string; keys: [number, Angles][]; f0: number; dur: number; events: [number, string][];
      fired: number; onEvent?: (name: string) => void; onDone?: () => void };

export class Character {
  readonly cfg = charCfg;
  x: number; y = 0; lane: string; facing: 1 | -1;
  laneScale = 1;
  slot: "idle" | "move" | "react" = "idle";
  angles: Angles; hold: Angles | null = null;
  mode: Mode = { kind: "idle" };
  blend: { from: Angles; f0: number; dur: number } | null = null;
  laneSwitch: { fromY: number; fromScale: number; f0: number; dur: number } | null = null;
  walked = 0;
  held: string | null = null;
  rootDy = 0;
  readonly baseScale: number;
  private strides = new Map<string, number>();

  constructor(readonly id: string, readonly rig: Rig, lane: string, x: number, facing: "left" | "right",
              readonly brain?: "shambler" | "howler") {
    this.lane = lane; this.x = x; this.facing = facing === "left" ? -1 : 1;
    this.baseScale = this.cfg.screenHeight / rig.height;
    this.angles = { ...slotPose(rig, "idle") };
  }

  get scale() { return this.baseScale * this.laneScale; }
  gait(name: string): Gait {
    const g = (this.cfg.gaits as Record<string, Gait>)[name];
    if (!g) throw new Error(`unknown gait '${name}'`);
    return g;
  }
  stride(name: string) {
    if (!this.strides.has(name)) this.strides.set(name, strideLength(this.rig, this.gait(name)));
    return this.strides.get(name)!;
  }

  /** Rig-space point -> screen. */
  toScreen(p: Vec): Vec {
    const s = this.scale, r = this.rig;
    return [this.x + (p[0] - r.centerX) * s * this.facing, this.y + (p[1] + this.rootDy - r.groundY) * s];
  }
  joints() { const j = fk(this.rig, this.angles); const o: Record<string, Vec> = {}; for (const k in j) o[k] = this.toScreen(j[k]); return o; }
  /** Lowest screen point of each foot (ankle + round cap). */
  footPoints(): Vec[] {
    const j = fk(this.rig, this.angles);
    return [j.ankleL, j.ankleR].map((a) => { const p = this.toScreen(a); return [p[0], p[1] + this.rig.footCap * this.scale] as Vec; });
  }
  bodyBox(x = this.x, laneScale = this.laneScale) {
    const hw = this.cfg.bodyHalfWidth * this.cfg.screenHeight * laneScale;
    const h = this.rig.height * this.baseScale * laneScale * this.cfg.bodyHeight;
    return { x: x - hw, y: this.y - h, w: 2 * hw, h };
  }
  headPoint(): Vec { return this.toScreen(fk(this.rig, this.angles).head_center); }
  centerPoint(): Vec { const b = this.bodyBox(); return [this.x, b.y + b.h / 2]; }
  handPoint(joint: string): Vec { return this.toScreen(fk(this.rig, this.angles)[joint]); }
  forearmAngle(side: "L" | "R") { const a = absAngle(this.rig, this.angles, "lowerArm" + side); return this.facing === 1 ? a : -a; }

  setMode(m: Mode, f: number) { this.blend = { from: { ...this.angles }, f0: f, dur: this.cfg.poseBlend }; this.mode = m; }
  setSlot(slot: Character["slot"], f: number) { if (slot !== this.slot) { this.slot = slot; this.hold = null; this.blend = { from: { ...this.angles }, f0: f, dur: this.cfg.poseBlend }; } }

  playClip(name: string, f: number, onEvent?: (n: string) => void, onDone?: () => void) {
    const clip = this.rig.clips[name];
    if (!clip) throw new Error(`rig '${this.rig.id}' has no clip '${name}'`);
    const keys = clipFrames(this.rig, clip, this.angles);
    this.mode = { kind: "clip", name, keys, f0: f, dur: clip.duration, events: clip.events ?? [], fired: 0, onEvent, onDone };
    this.blend = null;
  }

  /** Animation for this frame (before movement). */
  animate(f: number, fps: number) {
    let target: Angles;
    const t = f / fps;
    const m = this.mode;
    if (m.kind === "walk") {
      const g = this.gait(m.gait);
      target = gaitAngles(this.rig, g, Math.PI / 2 + (this.walked / (this.stride(m.gait) * this.scale)) * Math.PI);
    } else if (m.kind === "clip") {
      const ct = (f - m.f0) / fps;
      target = evalClip(m.keys, ct);
      while (m.fired < m.events.length && m.events[m.fired][0] <= ct) m.onEvent?.(m.events[m.fired++][1]);
      if (ct >= m.dur) { this.hold = m.keys[m.keys.length - 1][1]; this.mode = { kind: "idle" }; m.onDone?.(); }
    } else {
      target = { ...(this.hold ?? slotPose(this.rig, this.slot)) };
      const breathe = this.slot === "react" && this.brain ? 2.2 : 0.8;
      target.torso += breathe * Math.sin(t * 2.3 + this.x * 0.01);
      target.head += breathe * 0.8 * Math.sin(t * 2.3 - 0.7 + this.x * 0.01);
    }
    if (this.blend) {
      const u = (f - this.blend.f0) / fps / this.blend.dur;
      if (u >= 1) this.blend = null; else target = mixAngles(this.blend.from, target, smooth(u));
    }
    this.angles = target;
    this.rootDy = groundOffset(this.rig, this.angles);
  }

  /** Apply lane position for this frame. */
  placeOnLane(f: number, fps: number, laneY: (lane: string, x: number) => number, laneScaleOf: (lane: string) => number) {
    const y = laneY(this.lane, this.x), s = laneScaleOf(this.lane);
    if (this.laneSwitch) {
      const u = smooth((f - this.laneSwitch.f0) / fps / this.laneSwitch.dur);
      this.y = lerp(this.laneSwitch.fromY, y, u); this.laneScale = lerp(this.laneSwitch.fromScale, s, u);
      if (u >= 1) this.laneSwitch = null;
    } else { this.y = y; this.laneScale = s; }
  }
}
