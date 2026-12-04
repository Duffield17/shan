// Motion config (config/motion.json) resolved per profile and per rig.
import raw from "../../config/motion.json";

export type MotionConfig = typeof raw;
export const motion = (): MotionConfig => raw;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function merge<T>(base: T, over: unknown): T {
  if (!isObj(over)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : v;
  return out as T;
}

/** Bone -> which overlap "link" it adds, and its parent in the delay chain. */
const CHAIN: Record<string, [string, string | null]> = {
  torso: ["torso", null], head: ["head", "torso"],
  upperArmL: ["upperArm", "torso"], upperArmR: ["upperArm", "torso"],
  lowerArmL: ["lowerArm", "upperArmL"], lowerArmR: ["lowerArm", "upperArmR"],
  upperLegL: ["legs", null], upperLegR: ["legs", null], lowerLegL: ["legs", null], lowerLegR: ["legs", null],
};

export type Profile = ReturnType<typeof resolveProfile>;

export function resolveProfile(name: string, rigId: string) {
  const profiles = raw.profiles as Record<string, unknown>;
  if (!(name in profiles) || name.startsWith("_")) throw new Error(`unknown motion profile '${name}'`);
  let cfg: MotionConfig & { legacy?: boolean } = merge(raw, profiles[name]);
  cfg = merge(cfg, (raw.rigs as Record<string, unknown>)[rigId]);
  const fps = 30;
  const drawing = cfg.stepping.characters / fps;            // seconds per drawing
  const local = cfg.overlap.local as Record<string, number>;
  const delays: Record<string, number> = {};                // effective delay per bone, in drawings
  const eff = (b: string): number => {
    if (b in delays) return delays[b];
    const [link, parent] = CHAIN[b];
    return (delays[b] = (local[link] ?? 0) + (parent ? eff(parent) : 0));
  };
  for (const b of Object.keys(CHAIN)) eff(b);
  const on = cfg.overlap.enabled;
  const delaySec: Record<string, number> = {};
  for (const b in delays) delaySec[b] = on ? delays[b] * drawing : 0;
  return {
    name, cfg, legacy: !!cfg.legacy, fps, step: cfg.stepping.characters, drawing,
    delayDrawings: on ? delays : Object.fromEntries(Object.keys(delays).map((b) => [b, 0])),
    delaySec,
    /** The hand's delay: clip events (attach, throw...) fire when the hand gets there. */
    handDelaySec: on ? (delays.lowerArmL + (local.hand ?? 0)) * drawing : 0,
    maxDelaySec: Math.max(...Object.values(delaySec)) + (on ? (local.hand ?? 0) * drawing : 0),
  };
}
