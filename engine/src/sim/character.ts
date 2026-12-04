// A kinematic character: animation and pathing drive it; physics never pushes it.
// Motion runs through the motion layer (src/motion): eased spline clips, per-joint overlap delays,
// stepping on 2s, and planted-foot locking. The "before" profile reproduces the old linear system.
import type { Vec } from "../core/math";
import { hashString } from "../core/rng";
import { lerp } from "../core/math";
import { compileClip, evalClipAt, type CompiledClip } from "../motion/curve";
import { LEGACY_LINEAR, resolveEase, type Ease } from "../motion/easing";
import { applyFootLock, newLock } from "../motion/footlock";
import { resolveProfile, type Profile } from "../motion/profile";
import { planWalk, stepPose, type StepCfg, type WalkPlan } from "../motion/stepper";
import { absAngle, BONE_NAMES, fk, gaitAngles, groundOffset, mixAngles, slotPose, strideLength,
  type Angles, type Gait, type Rig } from "./rig";
import charCfg from "../../config/characters.json";

export type Mode =
  | { kind: "idle" }
  | { kind: "walk"; targetX: number; gait: string; onDone?: (ok: boolean) => void; plan?: WalkPlan; t0?: number }
  | { kind: "clip"; name: string; clip: CompiledClip; t0: number; fired: number;
      onEvent?: (name: string) => void; onDone?: () => void };

/** A stretch of animation that starts at t0. Joints sample it at (t - their delay). */
type Segment = { t0: number; eval: (t: number) => Angles };

export class Character {
  readonly cfg = charCfg;
  readonly prof: Profile;
  x: number; y = 0; lane: string;
  private _facing: 1 | -1;
  laneScale = 1;
  slot: "idle" | "move" | "react" = "idle";
  angles: Angles; hold: Angles | null = null;
  mode: Mode = { kind: "idle" };
  laneSwitch: { fromY: number; fromScale: number; f0: number; dur: number } | null = null;
  walked = 0;
  held: string | null = null;
  rootDy = 0;
  /** Where animation wants the root this frame; World.move validates and commits it. */
  proposedX: number;
  /** Frame index of the last drawing (pose change). */
  drawingFrame = -1;
  readonly lock = newLock();
  readonly baseScale: number;
  private segs: Segment[] = [];
  private strides = new Map<string, number>();
  private blendEase: Ease;
  private phaseSeed: number;

  constructor(readonly id: string, readonly rig: Rig, lane: string, x: number, facing: "left" | "right",
              readonly brain?: "shambler" | "howler", profile = "after") {
    this.lane = lane; this.x = x; this.proposedX = x; this._facing = facing === "left" ? -1 : 1;
    this.prof = resolveProfile(profile, rig.id);
    this.baseScale = this.cfg.screenHeight / rig.height;
    this.angles = { ...slotPose(rig, "idle") };
    this.blendEase = this.prof.legacy ? LEGACY_LINEAR : resolveEase(this.prof.cfg.poseBlend.ease);
    this.phaseSeed = (hashString(id) % 1000) / 1000 * Math.PI * 2;
    this.segs.push({ t0: -1e9, eval: this.idleEval(null, -1e9) });
  }

  get facing() { return this._facing; }
  set facing(v: 1 | -1) { this._facing = v; }
  get scale() { return this.baseScale * this.laneScale; }
  get fps() { return this.prof.fps; }
  gait(name: string): Gait {
    const g = (this.cfg.gaits as Record<string, Gait>)[name];
    if (!g) throw new Error(`unknown gait '${name}'`);
    return g;
  }
  stride(name: string) {
    if (!this.strides.has(name)) this.strides.set(name, strideLength(this.rig, this.gait(name)));
    return this.strides.get(name)!;
  }

  // ---------- geometry ----------
  toScreen(p: Vec): Vec {
    const s = this.scale, r = this.rig;
    return [this.x + (p[0] - r.centerX) * s * this._facing, this.y + (p[1] + this.rootDy - r.groundY) * s];
  }
  joints() { const j = fk(this.rig, this.angles); const o: Record<string, Vec> = {}; for (const k in j) o[k] = this.toScreen(j[k]); return o; }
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
  forearmAngle(side: "L" | "R") { const a = absAngle(this.rig, this.angles, "lowerArm" + side); return this._facing === 1 ? a : -a; }

  // ---------- time ----------
  /** The animation time a frame shows: on 2s, odd frames repeat the previous drawing. */
  drawTime(f: number) { return (Math.floor(f / this.prof.step) * this.prof.step) / this.fps; }

  private poseAt(t: number): Angles {
    for (let i = this.segs.length - 1; i >= 0; i--) if (this.segs[i].t0 <= t) return this.segs[i].eval(t);
    return this.segs[0].eval(t);
  }
  /** Overlap: each joint reads the animation `delay` seconds in the past, so children trail parents. */
  private sample(t: number): Angles {
    const cache = new Map<number, Angles>(), out: Angles = {};
    for (const b of BONE_NAMES) {
      const d = this.prof.delaySec[b] ?? 0;
      if (!cache.has(d)) cache.set(d, this.poseAt(t - d));
      out[b] = cache.get(d)![b];
    }
    return out;
  }
  private push(f: number, target: (t: number) => Angles, blend: boolean) {
    const t0 = this.drawTime(f);
    let ev = target;
    if (blend) {
      const from = this.poseAt(t0), dur = this.cfg.poseBlend, e = this.blendEase;
      ev = (t) => { const u = (t - t0) / dur; return u >= 1 ? target(t) : mixAngles(from, target(t), e.fn(Math.max(0, u))); };
    }
    this.segs = this.segs.filter((s) => s.t0 < t0).slice(-3);
    this.segs.push({ t0, eval: ev });
  }

  private idleEval(hold: Angles | null, t0: number) {
    const id = this.prof.cfg.idle, base = { ...(hold ?? slotPose(this.rig, this.slot)) };
    const amp = this.slot === "react" && this.brain ? id.breatheAlert : id.breathe, w = 2 * Math.PI * id.hz;
    return (t: number): Angles => {
      const ramp = this.prof.legacy ? 1 : Math.min(1, Math.max(0, (t - t0) / id.rampIn));
      const a = { ...base };
      a.torso += ramp * amp * Math.sin(t * w + this.phaseSeed);
      a.head += ramp * amp * 0.8 * Math.sin(t * w - 0.7 + this.phaseSeed);
      return a;
    };
  }
  private walkEval(m: Extract<Mode, { kind: "walk" }>, t0: number) {
    const g = this.gait(m.gait);
    if (this.prof.legacy) return () => gaitAngles(this.rig, g, Math.PI / 2 + (this.walked / (this.stride(m.gait) * this.scale)) * Math.PI);
    const cfg = (this.cfg.stepModel as unknown as Record<string, StepCfg>)[m.gait];
    if (!cfg) throw new Error(`characters.json stepModel has no '${m.gait}'`);
    const j = fk(this.rig, this.angles), c = this.rig.centerX;
    const plan = planWalk(this.stride(m.gait), Math.abs(m.targetX - this.x) / this.scale, g.speed / this.scale,
      { L: j.ankleL[0] - c, R: j.ankleR[0] - c });
    m.plan = plan; m.t0 = t0;
    return (t: number) => stepPose(this.rig, g, cfg, plan, t - t0);
  }
  /** True once a planned walk has put its last foot down. */
  walkFinished(f: number) {
    const m = this.mode;
    return m.kind === "walk" && !!m.plan && this.drawTime(f) - m.t0! >= m.plan.endTau;
  }

  // ---------- modes ----------
  setMode(m: Mode, f: number) {
    this.mode = m;
    if (m.kind === "walk") this.push(f, this.walkEval(m, this.drawTime(f)), true);
    else if (m.kind === "idle") this.push(f, this.idleEval(this.hold, this.drawTime(f)), true);
  }
  /** End whatever is running and settle into the slot pose. */
  stop(f: number) { this.hold = null; this.setMode({ kind: "idle" }, f); }
  setSlot(slot: Character["slot"], f: number) {
    if (slot === this.slot) return;
    this.slot = slot; this.hold = null;
    if (this.mode.kind === "idle") this.push(f, this.idleEval(null, this.drawTime(f)), true);
  }
  playClip(name: string, f: number, onEvent?: (n: string) => void, onDone?: () => void) {
    const src = this.rig.clips[name];
    if (!src) throw new Error(`rig '${this.rig.id}' has no clip '${name}'`);
    const t0 = this.drawTime(f);
    const clip = compileClip(this.rig, name, src, this.poseAt(t0), this.prof);
    this.mode = { kind: "clip", name, clip, t0, fired: 0, onEvent, onDone };
    this.push(f, (t) => evalClipAt(clip, t - t0, this.prof.legacy), !this.prof.legacy);
  }

  /** Animation for this frame (before movement). Only drawing frames change the pose. */
  animate(f: number, _fps?: number) {
    this.proposedX = this.x;
    if (f % this.prof.step !== 0 && this.drawingFrame >= 0) return;
    this.drawingFrame = f;
    const t = this.drawTime(f), m = this.mode;
    if (m.kind === "clip") {
      const ct = t - m.t0, ev = m.clip.events;
      while (m.fired < ev.length && ev[m.fired][0] <= ct - this.prof.handDelaySec) { const e = ev[m.fired++][1]; m.onEvent?.(e); }
      if (ct >= m.clip.duration + this.prof.maxDelaySec) {
        while (m.fired < ev.length) { const e = ev[m.fired++][1]; m.onEvent?.(e); }
        this.hold = m.clip.keys[m.clip.keys.length - 1].angles;
        this.mode = { kind: "idle" };
        this.push(f, this.idleEval(this.hold, t), false);
        m.onDone?.();
      }
    }
    this.angles = this.sample(t);
    const fl = this.prof.cfg.footLock;
    if (fl.enabled) {
      const r = applyFootLock(this.lock, { rig: this.rig, angles: this.angles, x: this.x, scale: this.scale, facing: this._facing,
        eps: fl.contactEps, ik: fl.ik, key: `${this._facing}|${this.lane}|${this.laneSwitch ? f : ""}` });
      this.rootDy = r.rootDy; this.proposedX = r.x;
    } else {
      this.rootDy = groundOffset(this.rig, this.angles);
      if (this.mode.kind === "walk") {
        const g = this.gait(this.mode.gait);
        this.proposedX = this.x + Math.sign(this.mode.targetX - this.x || 1) * g.speed * this.prof.step / this.fps;
      }
    }
  }

  placeOnLane(f: number, fps: number, laneY: (lane: string, x: number) => number, laneScaleOf: (lane: string) => number) {
    const y = laneY(this.lane, this.x), s = laneScaleOf(this.lane);
    if (this.laneSwitch) {
      const u = this.blendEase.fn(Math.min(1, (this.drawTime(f) - this.laneSwitch.f0 / fps) / this.laneSwitch.dur));
      this.y = lerp(this.laneSwitch.fromY, y, u); this.laneScale = lerp(this.laneSwitch.fromScale, s, u);
      if (u >= 1) this.laneSwitch = null;
    } else { this.y = y; this.laneScale = s; }
  }
}
