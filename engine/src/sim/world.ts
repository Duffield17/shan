// The deterministic simulation. One call to step() advances exactly one 1/30 s frame,
// in a fixed order. Nothing here reads the wall clock or Math.random.
import { EventBus, type BusEvent } from "../core/eventBus";
import { clamp, dist, lerp, rectsOverlap, smooth, type Vec } from "../core/math";
import { rand } from "../core/rng";
import type { Scene, Timeline, TimelineEvent } from "../scene/schema";
import { Character } from "./character";
import { Lighting } from "./lighting";
import { Physics, type PropBody } from "./physics";
import type { Rig } from "./rig";
import aiCfg from "../../config/ai.json";
import physicsCfg from "../../config/physics.json";
import renderCfg from "../../config/render.json";

type Brain = { kind: "shambler" | "howler"; state: "dormant" | "alert" | "pursue" | "arrived"; f0: number; target: Vec };
type Interactable = Scene["interactables"][number] & { state: string };
export type Caption = { text: string; f0: number; f1: number };

export class World {
  readonly fps = renderCfg.fps;
  readonly dt = 1 / this.fps;
  frame = -1;
  bus = new EventBus();
  physics: Physics;
  lighting: Lighting;
  characters: Character[] = [];
  brains = new Map<string, Brain>();
  interactables = new Map<string, Interactable>();
  noises: { pos: Vec; radius: number; f: number }[] = [];
  captions: Caption[] = [];
  choice: { a: string; b: string; f0: number; f1: number } | null = null;
  camera = { x: 540, y: 960, zoom: 1, shakeX: 0, shakeY: 0 };
  private camTween: { from: { x: number; y: number; zoom: number }; to: { x?: number; y?: number; zoom?: number }; focus?: string; f0: number; f1: number } | null = null;
  private shake: { amp: number; f0: number; f1: number } | null = null;
  private timeline: Map<number, TimelineEvent[]> = new Map();
  private inTrigger = new Map<string, Set<string>>();
  readonly duration: number;

  constructor(readonly scene: Scene, readonly rigs: Record<string, Rig>, timeline?: Timeline, readonly opts: { motion?: string } = {}) {
    this.physics = new Physics(scene);
    this.lighting = new Lighting(scene, scene.seed, this.fps);
    for (const c of scene.characters) {
      const ch = new Character(c.id, rigs[c.rig], c.lane, c.x, c.facing, c.brain, opts.motion ?? "after");
      if (c.pose) ch.slot = c.pose as Character["slot"];
      this.characters.push(ch);
      if (c.brain) this.brains.set(c.id, { kind: c.brain, state: "dormant", f0: 0, target: [0, 0] });
    }
    for (const it of scene.interactables) this.interactables.set(it.id, { ...it, state: it.initial });
    for (const t of scene.triggers) this.inTrigger.set(t.id, new Set());
    if (scene.camera) Object.assign(this.camera, scene.camera);
    this.duration = timeline?.duration ?? 10;
    for (const e of timeline?.events ?? []) {
      const f = e.f ?? Math.round((e.t ?? 0) * this.fps);
      if (!this.timeline.has(f)) this.timeline.set(f, []);
      this.timeline.get(f)!.push(e);
    }
    this.wireBus();
    this.physics.onImpact = (p, speed) => this.onImpact(p, speed);
    for (const ch of this.characters) ch.placeOnLane(0, this.fps, (l, x) => this.laneY(l, x), (l) => this.laneScale(l));
  }

  get totalFrames() { return Math.round(this.duration * this.fps); }
  char(id: string) { const c = this.characters.find((c) => c.id === id); if (!c) throw new Error(`no character '${id}'`); return c; }
  prop(id: string) { const p = this.physics.props.get(id); if (!p) throw new Error(`no prop '${id}'`); return p; }

  // ---------- floor ----------
  laneY(lane: string, x: number): number {
    const l = this.scene.floor.lanes.find((l) => l.id === lane)!.line;
    if (x <= l[0][0]) return l[0][1];
    for (let i = 1; i < l.length; i++) if (x <= l[i][0]) return lerp(l[i - 1][1], l[i][1], (x - l[i - 1][0]) / (l[i][0] - l[i - 1][0]));
    return l[l.length - 1][1];
  }
  laneScale(lane: string) { return this.scene.floor.lanes.find((l) => l.id === lane)!.scale; }

  // ---------- bus ----------
  private wireBus() {
    this.bus.on("light", (e) => { if (e.type === "light") this.lighting.apply(e, this.frame); });
    this.bus.on("interact", (e) => { if (e.type === "interact") this.onInteract(e.target, e.event); });
    this.bus.on("noise", (e) => { if (e.type === "noise") this.onNoise(e.pos, e.radius, e.source); });
  }
  /** Fill in a missing noise position from the emitting object. */
  private resolve(e: BusEvent & { pos?: Vec }, origin: Vec): BusEvent {
    if (e.type === "noise" && !e.pos) return { ...e, pos: origin } as BusEvent;
    return e;
  }

  // ---------- noise + AI ----------
  private onNoise(pos: Vec, radius: number, source?: string) {
    this.noises.push({ pos, radius, f: this.frame });
    for (const ch of this.characters) {
      const b = this.brains.get(ch.id);
      if (!b) continue;
      const cfg = aiCfg[b.kind];
      if (dist(pos, ch.headPoint()) > radius * cfg.hearing) continue;
      this.bus.emit({ type: "heard", who: ch.id, source, pos });
      b.state = "alert"; b.f0 = this.frame; b.target = pos;
      ch.setSlot("react", this.frame);
      if (ch.mode.kind === "walk") ch.stop(this.frame);
    }
  }
  private updateBrain(ch: Character) {
    const b = this.brains.get(ch.id);
    if (!b || b.state !== "alert") return;
    const cfg = aiCfg[b.kind], el = (this.frame - b.f0) / this.fps;
    const dir = Math.sign(b.target[0] - ch.x) || ch.facing;
    if (el >= cfg.turnDelay) ch.facing = dir as 1 | -1;
    if (el >= cfg.alertTime) {
      b.state = "pursue";
      const goal = b.target[0] - dir * cfg.stopDistance;
      if (Math.abs(goal - ch.x) < 2 || Math.sign(goal - ch.x) !== dir) { b.state = "arrived"; return; }
      ch.setSlot("move", this.frame);
      ch.setMode({ kind: "walk", targetX: goal, gait: cfg.gait, onDone: () => { b.state = "arrived"; ch.setSlot("react", this.frame); } }, this.frame);
    }
  }

  // ---------- interactables ----------
  private setState(it: Interactable, to: string) {
    if (it.state === to) return;
    const from = it.state; it.state = to;
    this.bus.emit({ type: "state", id: it.id, from, to });
  }
  private origin(it: Interactable): Vec { return it.prop ? this.physics.pos(this.prop(it.prop)) : it.pos; }
  private onInteract(target: string, event: string) {
    const it = this.interactables.get(target)!;
    const h = it.on[event];
    if (!h) { this.bus.emit({ type: "rejected", reason: `${target} has no event '${event}'` }); return; }
    if (h.from && !h.from.includes(it.state)) { this.bus.emit({ type: "rejected", reason: `${target}.${event} not allowed in state '${it.state}'` }); return; }
    if (h.to) this.setState(it, h.to);
    for (const e of h.emit) this.bus.emit(this.resolve(e as BusEvent, this.origin(it)));
  }

  performAction(who: string, actionName: string, target: string, arrived = false) {
    const ch = this.char(who), it = this.interactables.get(target)!;
    const a = it.actions[actionName];
    if (!a) return this.bus.emit({ type: "rejected", reason: `${target} has no action '${actionName}'` });
    if (!a.from.includes(it.state)) return this.bus.emit({ type: "rejected", reason: `${actionName} ${target}: state is '${it.state}'` });
    const st = it.stand;
    if (st && !arrived && (ch.lane !== st.lane || Math.abs(ch.x - st.x) > 3)) {
      this.walkTo(ch, st.x, st.lane, "walk", (ok) => {
        if (!ok) return this.bus.emit({ type: "rejected", reason: `${who} could not reach ${target}` });
        ch.facing = st.facing === "left" ? -1 : 1;
        this.performAction(who, actionName, target, true);
      });
      return;
    }
    const [x, y, w, h] = it.trigger.rect;
    if (!rectsOverlap(ch.bodyBox(), { x, y, w, h })) return this.bus.emit({ type: "rejected", reason: `${who} is not in ${target}'s trigger zone` });
    this.bus.emit({ type: "action", who, action: actionName, target });
    let changed = false;
    const fireEmit = () => { for (const e of a.emit ?? []) this.bus.emit(this.resolve(e as BusEvent, this.origin(it))); };
    ch.playClip(a.clip, this.frame, (ev) => {
      const prop = it.prop ? this.prop(it.prop) : null;
      if (ev === "attach" && a.attach && prop) {
        this.physics.hold(prop, ch.id); ch.held = prop.id;
        (prop as PropBody & { joint?: string }).joint = a.attach;
        this.bus.emit({ type: "attach", prop: prop.id, who });
        this.setState(it, a.to); changed = true; fireEmit();
      }
      if ((ev === "detach" || ev === "throw") && prop && prop.held === ch.id) {
        const v: Vec = a.throw ? [a.throw[0] * ch.facing, a.throw[1]] : [0, 0];
        this.physics.release(prop, v); ch.held = null;
        this.bus.emit({ type: "detach", prop: prop.id, who });
        this.setState(it, a.to); changed = true; fireEmit();
      }
    }, () => { if (!changed) { this.setState(it, a.to); fireEmit(); } });
  }

  private onImpact(p: PropBody, speed: number) {
    this.bus.emit({ type: "impact", prop: p.id, speed: Math.round(speed) });
    const n = p.def.impactNoise;
    if (n && speed >= n.minSpeed) this.bus.emit({ type: "noise", pos: this.physics.pos(p), radius: Math.min(n.maxRadius, speed * n.radiusPerSpeed), source: p.id });
  }

  // ---------- movement ----------
  walkTo(ch: Character, x: number, lane: string | undefined, gait: string, onDone?: (ok: boolean) => void) {
    if (lane && lane !== ch.lane) this.switchLane(ch, lane);
    ch.setSlot(ch.brain ? ch.slot : "idle", this.frame);
    ch.facing = (Math.sign(x - ch.x) || ch.facing) as 1 | -1;
    ch.setMode({ kind: "walk", targetX: x, gait, onDone }, this.frame);
  }
  private switchLane(ch: Character, lane: string) {
    ch.laneSwitch = { fromY: ch.y, fromScale: ch.laneScale, f0: this.frame, dur: ch.cfg.laneSwitchTime };
    ch.lane = lane;
  }
  private blocked(ch: Character, x: number, lane = ch.lane) {
    const box = ch.bodyBox(x, this.laneScale(lane));
    box.y = this.laneY(lane, x) - box.h;
    return this.physics.charBlockedBy(box, lane);
  }
  /** Commit the root movement animation proposed this frame (walk travel or foot-lock settle). */
  private move(ch: Character) {
    const m = ch.mode;
    if (m.kind !== "walk") {
      if (ch.proposedX === ch.x) return;
      if (this.blocked(ch, ch.proposedX)) ch.lock.key = ""; else ch.x = ch.proposedX;
      return;
    }
    const rem = m.targetX - ch.x, dir = (Math.sign(rem) || ch.facing) as 1 | -1;
    const legacy = ch.prof.legacy;
    if (legacy && dir !== ch.facing) ch.facing = dir;
    let nx = ch.proposedX;
    const done = !legacy && ch.walkFinished(this.frame);
    if (nx === ch.x && !done) return;                         // between drawings: hold
    let arrive = done;
    if (legacy && Math.abs(rem) <= Math.abs(nx - ch.x)) { nx = m.targetX; arrive = true; }
    const by = this.blocked(ch, nx);
    if (!by) {
      ch.walked += Math.abs(nx - ch.x); ch.x = nx;
      if (arrive) { ch.stop(this.frame); m.onDone?.(true); }
      return;
    }
    // step around: another lane that is clear from here to the target
    for (const l of this.scene.floor.lanes) {
      if (l.id === ch.lane) continue;
      let clear = !this.blocked(ch, ch.x, l.id);
      for (let s = ch.x; clear && Math.abs(s - m.targetX) > 1; s += dir * Math.min(10, Math.abs(m.targetX - s))) clear = !this.blocked(ch, s, l.id);
      if (clear && !this.blocked(ch, m.targetX, l.id)) { this.switchLane(ch, l.id); return; }
    }
    // stop at the shape's edge
    let lo = 0, hi = 1;
    for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (this.blocked(ch, ch.x + (nx - ch.x) * mid)) hi = mid; else lo = mid; }
    const sx = ch.x + (nx - ch.x) * lo;
    ch.walked += Math.abs(sx - ch.x); ch.x = sx;
    this.bus.emit({ type: "blocked", who: ch.id, by });
    ch.lock.key = "";
    ch.stop(this.frame);
    m.onDone?.(false);
  }

  private placeHeld(ch: Character) {
    if (!ch.held) return;
    const p = this.prop(ch.held) as PropBody & { joint?: string };
    const hand = ch.handPoint(p.joint ?? "wristL");
    const ang = ch.forearmAngle("L") + p.def.hold.angle * ch.facing;
    const r = (ang * Math.PI) / 180, [ox, oy] = p.def.hold.offset;
    const off: Vec = [ox * ch.facing, oy];
    this.physics.placeHeld(p, [hand[0] + off[0] * Math.cos(r) - off[1] * Math.sin(r), hand[1] + off[0] * Math.sin(r) + off[1] * Math.cos(r)], ang);
  }
  private kickProps(ch: Character) {
    if (ch.mode.kind !== "walk") return;
    const b = ch.bodyBox(), feet = { x: b.x, y: b.y + b.h * 0.8, w: b.w, h: b.h * 0.2 };
    for (const p of this.physics.props.values()) {
      if (p.held || !p.def.dynamic || p.impactCooldown > 0) continue;
      const pb = p.body.bounds;
      if (rectsOverlap(feet, { x: pb.min.x, y: pb.min.y, w: pb.max.x - pb.min.x, h: pb.max.y - pb.min.y })) {
        this.physics.kick(p, [ch.facing * physicsCfg.kickSpeed, -physicsCfg.kickSpeed * 0.5]); p.impactCooldown = 10;
      }
    }
  }

  // ---------- timeline ----------
  private runTimeline(e: TimelineEvent) {
    const f = this.frame;
    switch (e.do) {
      case "moveTo": { const ch = this.char(e.who); this.walkTo(ch, e.x, e.lane, e.gait ?? "walk"); break; }
      case "action": this.performAction(e.who, e.action, e.target); break;
      case "clip": this.char(e.who).playClip(e.clip, f); break;
      case "pose": this.char(e.who).setSlot(e.slot, f); break;
      case "face": this.char(e.who).facing = e.facing === "left" ? -1 : 1; break;
      case "trigger": this.bus.emit({ type: "interact", target: e.target, event: e.event }); break;
      case "emit": this.bus.emit(e.event as BusEvent); break;
      case "light": { const { t, f: _f, do: _d, ...rest } = e; this.bus.emit({ type: "light", ...rest }); break; }
      case "noise": this.bus.emit({ type: "noise", pos: e.pos, radius: e.radius, source: e.source }); break;
      case "cue": this.bus.emit({ type: "cue", sound: e.sound }); break;
      case "camera": this.camTween = { from: { x: this.camera.x, y: this.camera.y, zoom: this.camera.zoom },
        to: { x: e.x, y: e.y, zoom: e.zoom }, focus: e.focus, f0: f, f1: f + Math.max(1, Math.round(e.over * this.fps)) }; break;
      case "shake": this.shake = { amp: e.amp, f0: f, f1: f + Math.round(e.over * this.fps) }; break;
      case "caption": this.captions.push({ text: e.text, f0: f, f1: Math.round(e.until * this.fps) }); break;
      case "choice": this.choice = { a: e.a, b: e.b, f0: f, f1: e.until ? Math.round(e.until * this.fps) : Infinity }; break;
    }
  }

  private updateCamera() {
    const f = this.frame, c = this.camera, tw = this.camTween;
    if (tw) {
      const u = smooth((f - tw.f0) / (tw.f1 - tw.f0));
      const fp = tw.focus ? this.char(tw.focus).centerPoint() : null;
      const tx = fp ? fp[0] : tw.to.x ?? tw.from.x, ty = fp ? fp[1] : tw.to.y ?? tw.from.y;
      c.x = lerp(tw.from.x, tx, u); c.y = lerp(tw.from.y, ty, u); c.zoom = lerp(tw.from.zoom, tw.to.zoom ?? tw.from.zoom, u);
    }
    const hw = 540 / c.zoom, hh = 960 / c.zoom;
    c.x = clamp(c.x, hw, 1080 - hw); c.y = clamp(c.y, hh, 1920 - hh);
    c.shakeX = c.shakeY = 0;
    const s = this.shake;
    if (s && f < s.f1) {
      const k = s.amp * (1 - (f - s.f0) / (s.f1 - s.f0));
      c.shakeX = (rand(this.scene.seed, "shakeX", f) * 2 - 1) * k; c.shakeY = (rand(this.scene.seed, "shakeY", f) * 2 - 1) * k;
    }
  }

  private checkTriggers() {
    for (const t of this.scene.triggers) {
      const inside = this.inTrigger.get(t.id)!;
      for (const ch of this.characters) {
        if (t.who && !t.who.includes(ch.id)) continue;
        const now = this.physics.inTrigger(ch.bodyBox(), t.id);
        if (now && !inside.has(ch.id)) { inside.add(ch.id); this.bus.emit({ type: "trigger", id: t.id, who: ch.id, phase: "enter" });
          for (const e of t.onEnter) this.bus.emit(this.resolve(e as BusEvent, [ch.x, ch.y])); }
        if (!now && inside.has(ch.id)) { inside.delete(ch.id); this.bus.emit({ type: "trigger", id: t.id, who: ch.id, phase: "exit" });
          for (const e of t.onExit) this.bus.emit(this.resolve(e as BusEvent, [ch.x, ch.y])); }
      }
    }
  }

  /** Advance exactly one frame. */
  step() {
    const f = ++this.frame;
    this.bus.frame = f;
    for (const e of this.timeline.get(f) ?? []) this.runTimeline(e);
    this.bus.drain();
    for (const ch of this.characters) {
      this.updateBrain(ch);
      ch.animate(f, this.fps);
      this.move(ch);
      ch.placeOnLane(f, this.fps, (l, x) => this.laneY(l, x), (l) => this.laneScale(l));
      this.placeHeld(ch);
      this.kickProps(ch);
    }
    this.bus.drain();
    this.physics.step(this.dt);
    this.bus.drain();
    this.checkTriggers();
    this.bus.drain();
    this.lighting.update(f, (id) => {
      const p = this.physics.props.get(id); if (p) return this.physics.pos(p);
      const c = this.characters.find((c) => c.id === id); return c ? c.headPoint() : null;
    });
    this.updateCamera();
  }

  stepTo(f: number) { while (this.frame < f) this.step(); }
}
