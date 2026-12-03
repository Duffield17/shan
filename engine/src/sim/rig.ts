// Rig data exported by stickman-kit (public/assets/rigs/<id>.rig.json) and forward kinematics.
// Rest-pose coordinates are kit canvas pixels (1080x1920, y down). Angles: degrees, clockwise.
import type { Vec } from "../core/math";
import { rad, smooth } from "../core/math";

export type Angles = Record<string, number>;
export type Part = { id: string; bone: string; kind: "base" | "accessory"; src: string; x: number; y: number; w: number; h: number;
  hang?: Vec; showInSlots?: string[] };
export type Clip = { duration: number; keys: [number, Angles][]; events?: [number, string][] };
export type Rig = {
  id: string; displayName: string; groundY: number; centerX: number; height: number; footCap: number; torsoWidth: number;
  colors: { body: string; far: string };
  joints: Record<string, Vec>;
  bones: { name: string; parent: string; pivot: string; end: string }[];
  order: { root: string[]; torso: string[] };
  parts: Part[];
  poses: Record<string, { slot: string; angles: Angles }>;
  clips: Record<string, Clip>;
};

export const BONE_NAMES = ["torso", "head", "upperArmL", "lowerArmL", "upperArmR", "lowerArmR",
  "upperLegL", "lowerLegL", "upperLegR", "lowerLegR"] as const;

type M = [number, number, number, number, number, number];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const rotAbout = (d: number, px: number, py: number): M => {
  const c = Math.cos(rad(d)), s = Math.sin(rad(d));
  return [c, s, -s, c, px - c * px + s * py, py - s * px - c * py];
};
const apply = (m: M, p: Vec): Vec => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

/** World positions (rig space, no root offset) of every joint for the given angles. */
export function fk(rig: Rig, a: Angles): Record<string, Vec> {
  const mats: Record<string, M> = { root: [1, 0, 0, 1, 0, 0] };
  const out: Record<string, Vec> = { hip: rig.joints.hip };
  for (const b of rig.bones) {
    const [px, py] = rig.joints[b.pivot];
    mats[b.name] = mul(mats[b.parent], rotAbout(a[b.name] ?? 0, px, py));
    out[b.end] = apply(mats[b.name], rig.joints[b.end]);
    if (!(b.pivot in out)) out[b.pivot] = apply(mats[b.name], rig.joints[b.pivot]);
  }
  return out;
}

/** Absolute (accumulated) angle of a bone, e.g. forearm direction for holding props. */
export function absAngle(rig: Rig, a: Angles, bone: string): number {
  let sum = 0, b: string | undefined = bone;
  while (b && b !== "root") { sum += a[b] ?? 0; b = rig.bones.find((x) => x.name === b)!.parent; }
  return sum;
}

/** Vertical rig-space offset that puts the lowest foot (incl. its round cap) on groundY. */
export function groundOffset(rig: Rig, a: Angles): number {
  const j = fk(rig, a);
  return rig.groundY - (Math.max(j.ankleL[1], j.ankleR[1]) + rig.footCap);
}

export function slotPose(rig: Rig, slot: string): Angles {
  const p = Object.values(rig.poses).find((p) => p.slot === slot);
  if (!p) throw new Error(`rig '${rig.id}' has no pose for slot '${slot}'`);
  return p.angles;
}

/** Clip keys accumulate: each key only lists the joints it changes. */
export function clipFrames(rig: Rig, clip: Clip, start: Angles): [number, Angles][] {
  let cur = { ...start };
  return clip.keys.map(([t, a]) => { cur = { ...cur, ...a }; return [t, { ...cur }] as [number, Angles]; });
}
export function evalClip(keys: [number, Angles][], t: number): Angles {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t0, a0] = keys[i - 1], [t1, a1] = keys[i];
    if (t <= t1) { const u = smooth((t - t0) / (t1 - t0 || 1)); return mixAngles(a0, a1, u); }
  }
  return keys[keys.length - 1][1];
}
export function mixAngles(a: Angles, b: Angles, t: number): Angles {
  const out: Angles = {};
  for (const k of BONE_NAMES) out[k] = (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * t;
  return out;
}

export type Gait = { speed: number; amp: number; knee: number; kneeBase: number; armSwing: number; torso: number; head: number;
  armsFromPose?: string; drag?: "L" | "R" };

export function gaitAngles(rig: Rig, g: Gait, phase: number): Angles {
  const s = Math.sin(phase), c = Math.cos(phase);
  const base = g.armsFromPose ? slotPose(rig, g.armsFromPose) : slotPose(rig, "idle");
  const a: Angles = { ...base, torso: g.torso, head: g.head };
  a.upperLegL = -g.amp * s; a.lowerLegL = g.kneeBase + g.knee * Math.max(0, c);
  a.upperLegR = g.amp * s;  a.lowerLegR = g.kneeBase + g.knee * Math.max(0, -c);
  if (g.drag === "R") { a.upperLegR = 14 + 0.35 * g.amp * s; a.lowerLegR = 26; }
  if (g.drag === "L") { a.upperLegL = 14 - 0.35 * g.amp * s; a.lowerLegL = 26; }
  if (g.armsFromPose) {
    a.upperArmL = base.upperArmL + g.armSwing * g.amp * s; a.upperArmR = base.upperArmR - g.armSwing * g.amp * s;
  } else {
    a.upperArmL = g.armSwing * g.amp * s; a.lowerArmL = -24 - 0.6 * g.amp * Math.max(0, -s);
    a.upperArmR = -g.armSwing * g.amp * s; a.lowerArmR = -26 - 0.6 * g.amp * Math.max(0, s);
  }
  return a;
}

/** Horizontal foot spread at full stride, in rig px: drives walk phase from distance (no foot sliding). */
export function strideLength(rig: Rig, g: Gait): number {
  const j = fk(rig, gaitAngles(rig, g, Math.PI / 2));
  return Math.max(40, Math.abs(j.ankleL[0] - j.ankleR[0]));
}
