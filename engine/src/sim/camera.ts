// The camera: authored separately from character animation, with its own easing.
// A shot = where the camera is framed (x, y, zoom) + a continuous move (push-in / drift / hold)
// + optional handheld micro-shake. 'camera' events ease between framings; 'cut' changes framing instantly.
import { clamp, lerp } from "../core/math";
import { hashString, rand } from "../core/rng";
import { resolveEase, type Ease, type EaseSpec } from "../motion/easing";
import motionCfg from "../../config/motion.json";

type Frame = { x: number; y: number; zoom: number };
export type CamState = Frame & { rot: number; shakeX: number; shakeY: number };
type Move = "pushIn" | "drift" | "hold" | "snapZoom";

export class CameraRig {
  readonly cfg = motionCfg.camera;
  state: CamState = { x: 540, y: 960, zoom: 1, rot: 0, shakeX: 0, shakeY: 0 };
  private base: Frame;                     // framing the current shot settled on (before its continuous move)
  private shotF0 = 0;                      // frame the shot (its continuous move) started
  private move: Move;
  private handheld: number;
  private tween: { from: Frame; to: Partial<Frame>; focus?: string; f0: number; f1: number; ease: Ease } | null = null;
  private shake: { amp: number; f0: number; f1: number } | null = null;
  private driftDir: number;

  constructor(readonly seed: number, readonly fps: number, init?: { x: number; y: number; zoom: number; handheld?: number; move?: Move },
              readonly focusOf: (id: string) => [number, number] = () => [540, 960]) {
    this.base = { x: init?.x ?? 540, y: init?.y ?? 960, zoom: init?.zoom ?? 1 };
    this.move = init?.move ?? (this.cfg.defaultMove.type as Move);
    this.handheld = init?.handheld ?? 0;
    this.driftDir = rand(seed, "drift", 0) < 0.5 ? -1 : 1;
    Object.assign(this.state, this.base);
  }

  private ease(name: EaseSpec | undefined): Ease {
    const n = name ?? this.cfg.easing.default;
    const presets = this.cfg.easing as unknown as Record<string, EaseSpec>;
    return resolveEase(typeof n === "string" && presets[n] && n !== "default" ? presets[n] : n);
  }

  /** Ease to a new framing over `over` s. snapZoom: a fast camSnap zoom. The shot's move restarts when it lands. */
  to(f: number, e: { x?: number; y?: number; zoom?: number; focus?: string; over: number; move?: Move; ease?: string; handheld?: number }) {
    const snap = e.move === "snapZoom";
    const over = snap && !e.over ? this.cfg.snapZoom.seconds : e.over;
    this.tween = { from: this.current(f), to: { x: e.x, y: e.y, zoom: e.zoom }, focus: e.focus, f0: f,
      f1: f + Math.max(1, Math.round(over * this.fps)), ease: this.ease(e.ease ?? (snap ? this.cfg.snapZoom.ease : undefined)) };
    this.nextMove = snap ? undefined : e.move;
    if (e.handheld !== undefined) this.handheld = e.handheld;
  }
  private nextMove: Move | undefined;
  /** Hard cut: new framing this frame, new shot, default move unless told otherwise. */
  cut(f: number, e: { x?: number; y?: number; zoom?: number; focus?: string; move?: Move; handheld?: number }) {
    const fp = e.focus ? this.focusOf(e.focus) : null;
    this.base = { x: fp?.[0] ?? e.x ?? this.base.x, y: fp?.[1] ?? e.y ?? this.base.y, zoom: e.zoom ?? this.base.zoom };
    this.tween = null; this.shotF0 = f;
    this.move = e.move && e.move !== "snapZoom" ? e.move : (this.cfg.defaultMove.type as Move);
    if (e.handheld !== undefined) this.handheld = e.handheld;
  }
  shakeFor(f: number, amp: number, over: number) { this.shake = { amp, f0: f, f1: f + Math.round(over * this.fps) }; }

  /** The framing at frame f including the shot's continuous move (before shake). */
  private current(f: number): Frame {
    const t = (f - this.shotF0) / this.fps, b = this.base;
    if (this.move === "pushIn") return { ...b, zoom: b.zoom * (1 + this.cfg.defaultMove.zoomPerSecond * t) };
    if (this.move === "drift") return { ...b, x: b.x + this.driftDir * this.cfg.drift.pxPerSecond * t };
    return { ...b };
  }

  update(fIn: number) {
    const st = Math.max(1, motionCfg.stepping.camera), f = Math.floor(fIn / st) * st;   // camera stepping (1 = every frame)
    const tw = this.tween;
    let fr: Frame;
    if (tw) {
      const u = tw.ease.fn(clamp((f - tw.f0) / (tw.f1 - tw.f0), 0, 1));
      const fp = tw.focus ? this.focusOf(tw.focus) : null;
      const to = { x: fp?.[0] ?? tw.to.x ?? tw.from.x, y: fp?.[1] ?? tw.to.y ?? tw.from.y, zoom: tw.to.zoom ?? tw.from.zoom };
      fr = { x: lerp(tw.from.x, to.x, u), y: lerp(tw.from.y, to.y, u), zoom: lerp(tw.from.zoom, to.zoom, u) };
      if (f >= tw.f1) { this.base = to; this.tween = null; this.shotF0 = f; if (this.nextMove) this.move = this.nextMove; }
    } else fr = this.current(f);
    const s = this.state;
    s.zoom = Math.max(1, fr.zoom);
    const hw = 540 / s.zoom, hh = 960 / s.zoom;
    s.x = clamp(fr.x, hw, 1080 - hw); s.y = clamp(fr.y, hh, 1920 - hh);
    // handheld: smooth deterministic noise (sum of seeded sines), never the wall clock
    const hh2 = this.cfg.handheld, k = this.handheld, t = f / this.fps;
    const n = (key: string) => {
      let v = 0;
      for (let i = 0; i < 3; i++) {
        const ph = rand(this.seed, key + i, 1) * Math.PI * 2, fq = hh2.hz * (0.6 + 0.55 * i + 0.3 * rand(this.seed, key + i, 2));
        v += Math.sin(2 * Math.PI * fq * t + ph) / (i + 1);
      }
      return v / 1.83;
    };
    s.shakeX = k * hh2.amp * n("hx"); s.shakeY = k * hh2.amp * n("hy"); s.rot = k * hh2.rotDeg * n("hr");
    const sh = this.shake;
    if (sh && f < sh.f1) {
      const a = sh.amp * (1 - (f - sh.f0) / (sh.f1 - sh.f0));
      s.shakeX += (rand(this.seed, "shakeX", f) * 2 - 1) * a; s.shakeY += (rand(this.seed, "shakeY", f) * 2 - 1) * a;
    }
  }
}
void hashString;
