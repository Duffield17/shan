// Planted feet do not slide. The primary planted foot drives the root (x and height);
// a second planted foot is held on its anchor with 2-bone leg IK.
import type { Vec } from "../core/math";
import { deg } from "../core/math";
import { fk, type Angles, type Rig } from "../sim/rig";

export type Side = "L" | "R";
/** anchors: screen x of each planted foot. prevRel: last drawing's raw ankle x relative to the hip (rig px). */
export type LockState = { primary: Side | null; anchors: Partial<Record<Side, number>>; prevRel: Partial<Record<Side, number>>; key: string };
export const newLock = (): LockState => ({ primary: null, anchors: {}, prevRel: {}, key: "" });

export function legLength(rig: Rig) {
  const h = rig.joints.hip, k = rig.joints.kneeL, a = rig.joints.ankleL;
  return Math.hypot(k[0] - h[0], k[1] - h[1]) + Math.hypot(a[0] - k[0], a[1] - k[1]);
}

/** Analytic 2-bone IK for a leg (knee bends forward). Returns null when the target is out of reach. */
export function legIK(rig: Rig, side: Side, target: Vec, clampAny = false): { upper: number; lower: number } | null {
  const hip = rig.joints.hip, knee = rig.joints["knee" + side], ankle = rig.joints["ankle" + side];
  const L1 = Math.hypot(knee[0] - hip[0], knee[1] - hip[1]), L2 = Math.hypot(ankle[0] - knee[0], ankle[1] - knee[1]);
  let dx = target[0] - hip[0], dy = target[1] - hip[1], d = Math.hypot(dx, dy);
  if (d < Math.abs(L1 - L2) + 1e-6) return null;
  if (d > L1 + L2 - 1e-3) {                                          // out of reach: straighten toward it
    if (d > (L1 + L2) * 1.02 && !clampAny) return null;
    const k = (L1 + L2 - 1e-3) / d; dx *= k; dy *= k; d = L1 + L2 - 1e-3; target = [hip[0] + dx, hip[1] + dy];
  }
  const thD = Math.atan2(-dx, dy);                                   // bone angle that points at the target
  const alpha = Math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d));
  const th1 = thD - alpha;                                           // upper leg swings forward of the line
  const kx = hip[0] - L1 * Math.sin(th1), ky = hip[1] + L1 * Math.cos(th1);
  const th2abs = Math.atan2(-(target[0] - kx), target[1] - ky);
  return { upper: deg(th1), lower: deg(th2abs - th1) };
}

export type LockInput = {
  rig: Rig; angles: Angles; x: number; scale: number; facing: 1 | -1; eps: number; ik: boolean; key: string;
  /** Weight dip: lower the hip this many rig px (planted feet stay put; knees take it). */
  dip?: number;
  /** A foot the gait knows is swinging: never counted as planted, however low it is. */
  swing?: Side | null;
};
/** Apply the lock to this drawing. Mutates angles (IK); returns the new root x and rootDy.
 *  The root moves by however much the planted feet moved (raw, relative to the hip) since the last
 *  drawing; then every planted foot is pinned back onto its anchor with leg IK. */
export function applyFootLock(lock: LockState, inp: LockInput): { x: number; rootDy: number; landed: Side[] } {
  const { rig, angles, scale, facing, eps } = inp;
  if (lock.key !== inp.key) { lock.primary = null; lock.anchors = {}; lock.prevRel = {}; lock.key = inp.key; }
  const j = fk(rig, angles);
  const ank: Record<Side, Vec> = { L: j.ankleL, R: j.ankleR };
  const lowest = Math.max(ank.L[1], ank.R[1]);
  const sides: Side[] = ["L", "R"];
  // while a gait is swinging one foot, the other is the stance foot by definition
  const contact = (s: Side) => s !== inp.swing && (!!inp.swing || lowest - ank[s][1] <= eps);
  const rel = (s: Side) => ank[s][0] - rig.centerX;
  // feet that stay planted from the last drawing carry the root
  let carried = sides.filter((s) => contact(s) && lock.anchors[s] !== undefined && lock.prevRel[s] !== undefined);
  // hand-over drawing (on 2s the old stance foot is already swinging): the foot that just landed carries
  if (!carried.length) carried = sides.filter((s) => contact(s) && lock.prevRel[s] !== undefined);
  let x = inp.x;
  if (carried.length) x -= (carried.reduce((acc, s) => acc + rel(s) - lock.prevRel[s]!, 0) / carried.length) * scale * facing;
  // Hip height: the raw pose's, lowered if needed so every anchored foot stays within reach.
  const hip = rig.joints.hip;
  const reach = legLength(rig) * 0.999;
  let H = lowest - hip[1];
  const landed: Side[] = [];
  for (const s of sides) if (contact(s) && lock.anchors[s] === undefined) { lock.anchors[s] = x + rel(s) * scale * facing; landed.push(s); } // lands where it is
  for (const s of sides) {
    if (!contact(s) || lock.anchors[s] === undefined) continue;
    const dx = (lock.anchors[s]! - x) / (scale * facing) + rig.centerX - hip[0];
    H = Math.min(H, Math.sqrt(Math.max(0, reach * reach - dx * dx)));
  }
  H -= inp.dip ?? 0;
  const floorY = hip[1] + H;                                   // ankle height of a planted foot, rig space
  const rootDy = rig.groundY - rig.footCap - floorY;
  for (const s of sides) {
    lock.prevRel[s] = rel(s);
    if (!contact(s)) { delete lock.anchors[s]; continue; }
    if (!inp.ik) continue;
    const rx = (lock.anchors[s]! - x) / (scale * facing) + rig.centerX;
    const sol = legIK(rig, s, [rx, floorY]);
    if (sol) { angles["upperLeg" + s] = sol.upper; angles["lowerLeg" + s] = sol.lower; }
    else delete lock.anchors[s];
  }
  lock.primary = ank.L[1] >= ank.R[1] ? "L" : "R";
  return { x, rootDy, landed };
}
