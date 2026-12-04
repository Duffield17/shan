// Easing library. Every curve maps u in [0,1] -> [0,1] (overshoot allowed for "panic").
// Linear only exists behind an explicit allowLinear flag; see resolveEase.
import { motion } from "./profile";

export type EaseSpec =
  | string
  | { type: "easeIn" | "easeOut" | "easeInOut" | "linear"; strength?: number }
  | { bezier: [number, number, number, number] }
  | { step: true };
export type Ease = { fn: (u: number) => number; linear: boolean; name: string };

/** CSS-style cubic-bezier(x1,y1,x2,y2): solve x(s)=u with Newton, fall back to bisection. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (u: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (s: number) => ((ax * s + bx) * s + cx) * s, Y = (s: number) => ((ay * s + by) * s + cy) * s;
  const dX = (s: number) => (3 * ax * s + 2 * bx) * s + cx;
  return (u: number) => {
    if (u <= 0) return 0; if (u >= 1) return 1;
    let s = u;
    for (let i = 0; i < 8; i++) { const e = X(s) - u, d = dX(s); if (Math.abs(e) < 1e-7) return Y(s); if (Math.abs(d) < 1e-6) break; s -= e / d; }
    let lo = 0, hi = 1; s = u;
    for (let i = 0; i < 40; i++) { const x = X(s); if (Math.abs(x - u) < 1e-7) break; if (x < u) lo = s; else hi = s; s = (lo + hi) / 2; }
    return Y(s);
  };
}

/** Power eases. strength 0..1 maps to exponent 1.5..4.5, so even strength 0 is not linear. */
const power = (strength: number) => 1.5 + 3 * Math.max(0, Math.min(1, strength));
export const easeIn = (s: number) => { const p = power(s); return (u: number) => Math.pow(clamp01(u), p); };
export const easeOut = (s: number) => { const p = power(s); return (u: number) => 1 - Math.pow(1 - clamp01(u), p); };
export const easeInOut = (s: number) => {
  const p = power(s);
  return (u: number) => { u = clamp01(u); return u < 0.5 ? 0.5 * Math.pow(2 * u, p) : 1 - 0.5 * Math.pow(2 - 2 * u, p); };
};
const clamp01 = (u: number) => (u < 0 ? 0 : u > 1 ? 1 : u);

export class LinearEaseError extends Error {}

/** Turn an ease spec (preset name, typed ease, bezier or step) into a function.
 *  Linear is refused unless allowLinear is set: the "never robotic" rule. */
export function resolveEase(spec: EaseSpec | undefined, allowLinear = false, where = ""): Ease {
  const cfg = motion().easing;
  if (spec === undefined) spec = cfg.default;
  if (typeof spec === "string") {
    if (spec === "linear") return linear(allowLinear, where);
    if (spec === "easeIn") return { fn: easeIn(cfg.defaultStrength), linear: false, name: spec };
    if (spec === "easeOut") return { fn: easeOut(cfg.defaultStrength), linear: false, name: spec };
    if (spec === "easeInOut") return { fn: easeInOut(cfg.defaultStrength), linear: false, name: spec };
    const p = (cfg.presets as Record<string, { bezier?: number[]; step?: boolean }>)[spec];
    if (!p) throw new Error(`unknown ease '${spec}'${where ? ` (${where})` : ""}`);
    if (p.step) return { fn: (u) => (u >= 1 ? 1 : 0), linear: false, name: spec };
    const [a, b, c, d] = p.bezier!;
    return { fn: cubicBezier(a, b, c, d), linear: false, name: spec };
  }
  if ("step" in spec) return { fn: (u) => (u >= 1 ? 1 : 0), linear: false, name: "step" };
  if ("bezier" in spec) {
    const [a, b, c, d] = spec.bezier;
    if (a === b && c === d) return linear(allowLinear, where);   // a straight-line bezier is linear in disguise
    return { fn: cubicBezier(a, b, c, d), linear: false, name: `bezier(${spec.bezier.join(",")})` };
  }
  const s = spec.strength ?? cfg.defaultStrength;
  switch (spec.type) {
    case "linear": return linear(allowLinear, where);
    case "easeIn": return { fn: easeIn(s), linear: false, name: `easeIn(${s})` };
    case "easeOut": return { fn: easeOut(s), linear: false, name: `easeOut(${s})` };
    case "easeInOut": return { fn: easeInOut(s), linear: false, name: `easeInOut(${s})` };
  }
}
function linear(allow: boolean, where: string): Ease {
  if (!allow) throw new LinearEaseError(`linear ease needs allowLinear: true${where ? ` (${where})` : ""}`);
  return { fn: clamp01, linear: true, name: "linear" };
}
/** The BEFORE profile's ease: plain linear, no questions asked. */
export const LEGACY_LINEAR: Ease = { fn: clamp01, linear: true, name: "linear(legacy)" };
