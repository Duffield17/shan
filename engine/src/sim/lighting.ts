// Light state over time. Intensities are a pure function of (frame, applied events, seed),
// so keyframes, event-driven changes, flicker and pulse are all deterministic.
import type { Scene } from "../scene/schema";
import { hexToRgb, pointInPoly, smooth, type Vec } from "../core/math";
import { rand } from "../core/rng";
import lightCfg from "../../config/lighting.json";

type Tween = { from: number; to: number; f0: number; f1: number };
export type Light = {
  id: string; kind: "point" | "window"; color: string; on: boolean; shadows: boolean;
  radius: number; pos: Vec; attachTo?: string; offset: Vec; beams: Vec[][]; source: Vec;
  base: number; tween?: Tween;
  flicker?: { f0: number; f1: number; rate: number; depth: number };
  pulse?: { f0: number; f1: number; hz: number; depth: number };
};
export type LightEvent = { id: string; intensity?: number; on?: boolean; color?: string; over?: number;
  flicker?: { duration: number; rate: number; depth: number }; pulse?: { hz: number; depth: number; duration?: number } };

export class Lighting {
  lights = new Map<string, Light>();
  ambient: { color: string; intensity: number };
  current = new Map<string, number>();   // intensity this frame
  cfg = lightCfg;

  constructor(scene: Scene, private seed: number, private fps: number) {
    this.ambient = scene.lights.ambient;
    for (const p of scene.lights.points)
      this.lights.set(p.id, { id: p.id, kind: "point", color: p.color, on: true, shadows: p.shadows, radius: p.radius,
        pos: p.pos ?? [0, 0], attachTo: p.attachTo, offset: p.offset, beams: [], source: p.pos ?? [0, 0], base: p.intensity });
    for (const w of scene.lights.windows)
      this.lights.set(w.id, { id: w.id, kind: "window", color: w.color, on: true, shadows: w.shadows, radius: 0,
        pos: w.source, offset: [0, 0], beams: w.beams, source: w.source, base: w.intensity });
  }

  private baseAt(l: Light, f: number) {
    const t = l.tween;
    if (!t || f >= t.f1) return t ? t.to : l.base;
    if (f <= t.f0) return t.from;
    return t.from + (t.to - t.from) * smooth((f - t.f0) / (t.f1 - t.f0));
  }

  intensityAt(l: Light, f: number) {
    if (!l.on) return 0;
    let v = this.baseAt(l, f);
    const fl = l.flicker;
    if (fl && f >= fl.f0 && f < fl.f1) {
      const step = Math.floor(((f - fl.f0) * fl.rate) / this.fps);
      v *= rand(this.seed, l.id, step) < fl.depth * 0.45 ? this.cfg.flickerOffLevel
        : 1 - fl.depth * 0.3 * rand(this.seed, l.id + ":dim", step);
    }
    const pu = l.pulse;
    if (pu && f >= pu.f0 && f < pu.f1) v *= 1 - pu.depth * 0.5 * (1 - Math.cos((2 * Math.PI * pu.hz * (f - pu.f0)) / this.fps));
    return v;
  }

  apply(e: LightEvent, f: number) {
    const l = this.lights.get(e.id);
    if (!l) throw new Error(`unknown light '${e.id}'`);
    if (e.on !== undefined) l.on = e.on;
    if (e.color) l.color = e.color;
    if (e.intensity !== undefined) {
      const from = this.baseAt(l, f);
      const f1 = f + Math.round((e.over ?? 0) * this.fps);
      l.tween = { from, to: e.intensity, f0: f, f1: Math.max(f, f1) };
      if (f1 === f) { l.base = e.intensity; l.tween = undefined; }
    }
    if (e.flicker) l.flicker = { f0: f, f1: f + Math.round(e.flicker.duration * this.fps), rate: e.flicker.rate, depth: e.flicker.depth };
    if (e.pulse) l.pulse = { f0: f, f1: e.pulse.duration ? f + Math.round(e.pulse.duration * this.fps) : Infinity,
      hz: e.pulse.hz, depth: e.pulse.depth };
  }

  update(f: number, resolve: (id: string) => Vec | null) {
    for (const l of this.lights.values()) {
      if (l.attachTo) { const p = resolve(l.attachTo); if (p) l.pos = [p[0] + l.offset[0], p[1] + l.offset[1]]; }
      this.current.set(l.id, this.intensityAt(l, f));
    }
  }

  /** Light contribution of one light at a point (0..). */
  contribution(l: Light, p: Vec): number {
    const I = this.current.get(l.id) ?? 0;
    if (I <= 0) return 0;
    if (l.kind === "point") {
      const d = Math.hypot(p[0] - l.pos[0], p[1] - l.pos[1]) / l.radius;
      return d >= 1 ? 0 : I * Math.pow(1 - d * d, this.cfg.pointFalloff);
    }
    return l.beams.some((b) => pointInPoly(p, b)) ? I : 0;
  }

  /** RGB (0..1) of the light reaching a point: used to tint characters and props. */
  lightAt(p: Vec): [number, number, number] {
    const a = hexToRgb(this.ambient.color).map((c) => (c / 255) * this.ambient.intensity);
    for (const l of this.lights.values()) {
      const c = this.contribution(l, p);
      if (c > 0) { const rgb = hexToRgb(l.color); for (let i = 0; i < 3; i++) a[i] += (rgb[i] / 255) * c; }
    }
    const m = this.cfg.tintMin;
    return a.map((v) => Math.min(1, Math.max(m, v))) as [number, number, number];
  }
}
