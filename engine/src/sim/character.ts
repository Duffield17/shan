// A kinematic character: animation and pathing drive it; physics never pushes it.
// Motion runs through the motion layer (src/motion): eased spline clips, per-joint overlap delays,
// stepping on 2s, and planted-foot locking. The "before" profile reproduces the old linear system.
import type { Vec } from "../core/math";
import { hashString } from "../core/rng";
import { lerp } from "../core/math";
import { compileClip, evalClipAt, type CompiledClip } from "../motion/curve";
import { LEGACY_LINEAR, resolveEase, type Ease } from "../motion/easing";
import { applyFootLock, legLength, newLock } from "../motion/footlock";
import { resolveProfile, type Profile } from "../motion/profile";
import { planWalk, stepPose, swingSide, type StepCfg, type WalkPlan } from "../motion/stepper";
import { absAngle, BONE_NAMES, bonePoint, fk, fkMats, gaitAngles, groundOffset, mixAngles, slotPose, strideLength,
  type Angles, type Gait, type Part, type Rig } from "./rig";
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
  /** Secondary motion: per hanging part, world angle (deg, facing-local) and spring state. */
  private springs = new Map<string, { th: number; w: number; p: Vec | null; v: Vec }>();
  /** Smear stretch per lower limb (1 = none) and recent drawings for ghost smears. */
  smear: Record<string, number> = {};
  ghosts: { x: number; y: number; rootDy: number; facing: 1 | -1; scale: number; angles: Angles; alpha: number }[] = [];
  private prevEnds: Record<string, Vec> | null = null;
  private history: { x: number; y: number; rootDy: number; facing: 1 | -1; scale: number; angles: Angles }[] = [];
  private lastLand = -1e9; private lastLandGait = "walk";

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

  get facing() { return this.pendingFacing ?? this._facing; }
  /** A turn lands on the next drawing (never between drawings, where the legs could not follow). */
  set facing(v: 1 | -1) { if (v === this._facing) this.pendingFacing = null; else if (this.drawingFrame < 0) this._facing = v; else this.pendingFacing = v; }
  private pendingFacing: 1 | -1 | null = null;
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
      const from = this.poseAt(t0), dur = this.prof.cfg.poseBlend.seconds, e = this.blendEase;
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
    const plan = planWalk(cfg.stride * legLength(this.rig), Math.abs(m.targetX - this.x) / this.scale, g.speed / this.scale,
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
    if (this.pendingFacing !== null) { this._facing = this.pendingFacing; this.pendingFacing = null; }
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
        eps: fl.contactEps, ik: fl.ik, key: `${this.lane}|${this.laneSwitch ? f : ""}`  /* a turn keeps the feet planted: IK re-poses the legs */, dip: this.dip(t) / this.scale,
        swing: m.kind === "walk" && m.plan ? swingSide(m.plan, t - m.t0!) : null });
      this.rootDy = r.rootDy; this.proposedX = r.x;
      if (r.landed.length && this.mode.kind === "walk" && this.drawingFrame > 0) { this.lastLand = t; this.lastLandGait = this.mode.gait; }
    } else {
      this.rootDy = groundOffset(this.rig, this.angles);
      if (this.mode.kind === "walk") {
        const g = this.gait(this.mode.gait);
        this.proposedX = this.x + Math.sign(this.mode.targetX - this.x || 1) * g.speed * this.prof.step / this.fps;
      }
    }
  }

  /** After movement is committed (World calls this once x is final for the frame). */
  settle(f: number) {
    const sec = this.prof.cfg.stepping.secondary;
    if (f % sec === 0) this.updateSecondary(f / this.fps, sec / this.fps);   // loose parts: own stepping
    if (f === this.drawingFrame) this.updateSmear();
  }

  // ---------- weight ----------
  /** Hip dip in screen px after a footfall: down over dipDrawings (heavy ease), back up over the same. */
  private dip(t: number) {
    const w = this.prof.cfg.weight;
    if (!w.enabled) return 0;
    const amt = (w.dip as Record<string, number>)[this.lastLandGait] ?? 0, span = w.dipDrawings * this.prof.drawing;
    const u = (t - this.lastLand) / span;
    if (u < 0 || u >= 2) return 0;
    const e = resolveEase(w.dipEase).fn;
    return amt * (u < 1 ? e(u) : 1 - e(u - 1));
  }

  // ---------- secondary motion ----------
  /** Local angle for a hanging part's container: its spring's world angle minus the bone's. */
  hangAngle(part: Part) {
    const th = this.springs.get(part.id)?.th ?? 0;
    return th - absAngle(this.rig, this.angles, part.bone);
  }
  private updateSecondary(t: number, dt: number) {
    const sc = this.prof.cfg.secondary;
    if (!sc.enabled) return;
    const n = 4, h = dt / n;
    const mats = fkMats(this.rig, this.angles);
    for (const part of this.rig.parts) {
      if (!part.hang) continue;
      const hp = this.toScreen(bonePoint(this.rig, this.angles, part.bone, part.hang, mats));
      const p: Vec = [(hp[0] - this.x) * this._facing + this.x, hp[1]];      // facing-local screen space
      let st = this.springs.get(part.id);
      if (!st) { st = { th: 0, w: 0, p: null, v: [0, 0] }; this.springs.set(part.id, st); }
      let a: Vec = [0, 0];
      if (st.p) {
        const v: Vec = [(p[0] - st.p[0]) / dt, (p[1] - st.p[1]) / dt];
        a = [(v[0] - st.v[0]) / dt, (v[1] - st.v[1]) / dt]; st.v = v;
      }
      st.p = p;
      // pendulum length: hang point to the part's centre, in screen px
      const L = Math.max(10, Math.hypot(part.x + part.w / 2 - part.hang[0], part.y + part.h / 2 - part.hang[1]) * this.scale);
      const k = sc.spring.stiffness, c = sc.spring.damping, g = sc.spring.gravity, max = sc.spring.maxAngle * Math.PI / 180;
      const wind = (sc.wind.amp * Math.PI / 180) * Math.sin(2 * Math.PI * sc.wind.hz * t + this.phaseSeed + part.hang[1] * 0.05);
      let th = st.th * Math.PI / 180, w = st.w;
      for (let i = 0; i < n; i++) {
        const acc = (a[0] * Math.cos(th) - (g - a[1]) * Math.sin(th)) / L - k * (th - wind) - c * w;
        w += acc * h; th += w * h;
        if (Math.abs(th) > max) { th = Math.sign(th) * max; w = 0; }
      }
      st.th = th * 180 / Math.PI; st.w = w;
    }
  }

  // ---------- smears ----------
  private updateSmear() {
    const sm = this.prof.cfg.smear, m = this.mode;
    const ends: Record<string, Vec> = {};
    const j = fk(this.rig, this.angles);
    const map: Record<string, string> = { lowerArmL: "wristL", lowerArmR: "wristR", lowerLegL: "ankleL", lowerLegR: "ankleR" };
    for (const b in map) ends[b] = this.toScreen(j[map[b]]);
    const on = sm.enabled && !(m.kind === "clip" && !m.clip.flags.smear);
    const frames = this.prof.step, prev = this.prevEnds;
    this.smear = {}; let fastest = 0;
    for (const b in map) {
      if (!on || !prev) continue;
      const v = Math.hypot(ends[b][0] - prev[b][0], ends[b][1] - prev[b][1]) / frames;   // px per frame
      fastest = Math.max(fastest, v);
      if (b.startsWith("lowerLeg") && this.lock.anchors[b.slice(-1) as "L" | "R"] !== undefined) continue;  // planted: never stretch
      if ((sm.mode === "stretch" || sm.mode === "both") && v > sm.threshold)
        this.smear[b] = Math.min(sm.maxStretch, 1 + sm.stretch * (v - sm.threshold) / sm.threshold);
    }
    this.prevEnds = ends;
    const snap = { x: this.x, y: this.y, rootDy: this.rootDy, facing: this._facing, scale: this.scale, angles: { ...this.angles } };
    this.ghosts = on && (sm.mode === "ghosts" || sm.mode === "both") && fastest > sm.threshold
      ? this.history.slice(-sm.ghosts).reverse().map((h, i) => ({ ...h, alpha: sm.ghostOpacity[i] ?? 0 })) : [];
    this.history = [...this.history.slice(-(sm.ghosts - 1)), snap];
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
