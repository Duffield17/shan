// Clip v2: keyed poses -> per-joint Catmull-Rom splines, timed by a per-key ease, with holds.
import type { Angles, Rig } from "../sim/rig";
import { BONE_NAMES } from "../sim/rig";
import { LEGACY_LINEAR, resolveEase, type Ease, type EaseSpec } from "./easing";
import type { Profile } from "./profile";

export type ClipKey = {
  t: number;                    // seconds from clip start
  pose?: string | Angles;       // named rig pose, or the joints that change (keys accumulate)
  ease?: EaseSpec;              // shapes the motion ARRIVING at this key; default config easing.default
  hold?: number;                // drawings to hold this pose before moving on
  main?: boolean;               // the clip's main action key (anticipation/follow-through anchor)
  allowLinear?: boolean;        // the only way to get a linear segment
};
export type ClipV2 = {
  version: 2; duration: number; keys: ClipKey[]; events?: [number, string][];
  anticipation?: boolean; followThrough?: boolean; overlap?: boolean; smear?: boolean;
};
export type ClipV1 = { duration: number; keys: [number, Angles][]; events?: [number, string][] };
export type AnyClip = ClipV1 | ClipV2;

export const isV2 = (c: AnyClip): c is ClipV2 => (c as ClipV2).version === 2;
export function toV2(c: AnyClip): ClipV2 {
  if (isV2(c)) return c;
  return { version: 2, duration: c.duration, events: c.events, keys: c.keys.map(([t, pose]) => ({ t, pose })) };
}

/** One joint's curve. depart[i] = when the segment leaving key i starts (t[i] + hold). */
export type Channel = { t: number[]; v: number[]; m: number[]; depart: number[]; ease: Ease[] };
export type CompiledClip = {
  name: string; duration: number; channels: Record<string, Channel>; events: [number, string][];
  flags: { anticipation: boolean; followThrough: boolean; overlap: boolean; smear: boolean };
  keys: { t: number; depart: number; angles: Angles; main: boolean; ease: Ease }[];
};

export function compileClip(rig: Rig, name: string, clip: AnyClip, start: Angles, prof: Profile): CompiledClip {
  const c = toV2(clip);
  const keys = [...c.keys].sort((a, b) => a.t - b.t);
  if (!keys.length) throw new Error(`clip '${name}' has no keys`);
  if (keys[0].t > 0) keys.unshift({ t: 0, pose: {} });          // implicit start key: the pose we are in
  const drawing = prof.drawing;
  let cur: Angles = { ...start };
  const out: CompiledClip["keys"] = [];
  keys.forEach((k, i) => {
    const p = typeof k.pose === "string" ? rig.poses[k.pose]?.angles : k.pose;
    if (typeof k.pose === "string" && !p) throw new Error(`clip '${name}' key ${i}: rig '${rig.id}' has no pose '${k.pose}'`);
    cur = { ...cur, ...(p ?? {}) };
    const where = `${rig.id}.${name} key ${i}`;
    const ease = prof.legacy ? LEGACY_LINEAR : resolveEase(k.ease, !!k.allowLinear, where);
    const depart = k.t + (k.hold ?? 0) * drawing;
    if (i + 1 < keys.length && depart > keys[i + 1].t + 1e-9) throw new Error(`${where}: hold runs past the next key`);
    out.push({ t: k.t, depart, angles: { ...cur }, main: !!k.main, ease });
  });
  const flags = {
    anticipation: c.anticipation ?? prof.cfg.anticipation.enabled, followThrough: c.followThrough ?? prof.cfg.followThrough.enabled,
    overlap: c.overlap ?? prof.cfg.overlap.enabled, smear: c.smear ?? prof.cfg.smear.enabled,
  };
  if (!prof.legacy) addAnticipation(out, flags, prof, `${rig.id}.${name}`);
  const flatten = prof.cfg.spline.flattenExtremes, tension = prof.cfg.spline.tension;
  const channels: Record<string, Channel> = {};
  for (const b of BONE_NAMES) {
    const t = out.map((k) => k.t), v = out.map((k) => k.angles[b] ?? 0), n = t.length;
    const m = v.map((_, i) => {
      if (prof.legacy || i === 0 || i === n - 1) return 0;
      if (out[i].depart > out[i].t) return 0;                                  // held key: arrive at rest
      const d0 = v[i] - v[i - 1], d1 = v[i + 1] - v[i];
      if (flatten && d0 * d1 <= 0) return 0;                                   // extreme: no overshoot from the spline
      return (2 * tension) * (v[i + 1] - v[i - 1]) / (t[i + 1] - t[i - 1]);   // Catmull-Rom tangent, value/second
    });
    channels[b] = { t, v, m, depart: out.map((k) => k.depart), ease: out.map((k) => k.ease) };
  }
  return {
    name, duration: Math.max(c.duration, out[out.length - 1].t), channels, keys: out, events: c.events ?? [],
    flags,
  };
}

/** Which overshoot/anticipation group a bone belongs to. Legs never get either (they carry weight). */
const GROUP: Record<string, string> = {
  torso: "torso", head: "head", upperArmL: "upperArm", upperArmR: "upperArm", lowerArmL: "lowerArm", lowerArmR: "lowerArm",
  upperLegL: "legs", upperLegR: "legs", lowerLegL: "legs", lowerLegR: "legs",
};

/** Around every main key: an anticipation key (a small move the opposite way, `drawings` after the
 *  previous key departs) and a follow-through key (overshoot on arrival, then settle over `drawings`).
 *  Inserted keys are eased (anticipation.ease / followThrough.settleEase), never linear. */
function addAnticipation(keys: CompiledClip["keys"], flags: { anticipation: boolean; followThrough: boolean }, prof: Profile, where: string) {
  const an = prof.cfg.anticipation, ft = prof.cfg.followThrough, d = prof.drawing;
  const os = ft.overshoot as Record<string, number>;
  for (let i = keys.length - 1; i >= 1; i--) {
    const k = keys[i], prev = keys[i - 1];
    if (!k.main) continue;
    const delta = (b: string) => (k.angles[b] ?? 0) - (prev.angles[b] ?? 0);
    if (flags.followThrough) {
      const settleT = k.t + ft.drawings * d, next = keys[i + 1];
      if (!next || settleT < next.t - d / 2) {
        const over: Angles = { ...k.angles };
        for (const b of BONE_NAMES) over[b] = (k.angles[b] ?? 0) + delta(b) * (os[GROUP[b]] ?? os.default);
        const settle = { t: settleT, depart: Math.max(settleT, k.depart), angles: { ...k.angles }, main: false,
          ease: resolveEase(ft.settleEase, false, `${where} settle`) };
        keys.splice(i, 1, { ...k, angles: over, depart: k.t }, settle);
      }
    }
    if (flags.anticipation) {
      const ta = prev.depart + an.drawings * d;
      if (ta < k.t - 2 * d) {
        const ant: Angles = { ...prev.angles };
        for (const b of BONE_NAMES) if (GROUP[b] !== "legs") ant[b] = (prev.angles[b] ?? 0) - delta(b) * an.magnitude;
        keys.splice(i, 0, { t: ta, depart: ta, angles: ant, main: false, ease: resolveEase(an.ease, false, `${where} anticipation`) });
      }
    }
  }
}

/** Value of one channel at clip time t. Legacy profile: straight lerp. */
export function evalChannel(ch: Channel, t: number, legacy = false): number {
  const n = ch.t.length;
  if (t <= ch.t[0]) return ch.v[0];
  for (let i = 0; i < n - 1; i++) {
    if (t >= ch.t[i + 1]) continue;
    if (t <= ch.depart[i]) return ch.v[i];                       // holding key i
    const span = ch.t[i + 1] - ch.depart[i];
    const u = (t - ch.depart[i]) / span;
    const s = ch.ease[i + 1].fn(u);                              // the ease of the key we are heading to
    if (legacy) return ch.v[i] + (ch.v[i + 1] - ch.v[i]) * s;
    const s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * ch.v[i] + (s3 - 2 * s2 + s) * ch.m[i] * span
         + (-2 * s3 + 3 * s2) * ch.v[i + 1] + (s3 - s2) * ch.m[i + 1] * span;
  }
  return ch.v[n - 1];
}
export function evalClipAt(c: CompiledClip, t: number, legacy = false): Angles {
  const a: Angles = {};
  for (const b of BONE_NAMES) a[b] = evalChannel(c.channels[b], t, legacy);
  return a;
}
