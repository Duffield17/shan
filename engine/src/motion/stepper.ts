// The AFTER-profile walk: a planned sequence of steps. The stance foot is fixed on the floor,
// the swing foot travels an eased, lifted arc, and the hip is carried forward one stride per step.
// Both legs come from 2-bone IK, so a planted foot cannot slide by construction.
//   step 0      start: hip eases out from over the planted L foot, R swings ahead
//   steps 1..N-2  cruise: full strides
//   step N-1    stop: trailing foot closes beside the lead foot, hip eases to rest over it
import { gaitAngles, mixAngles, slotPose, type Angles, type Gait, type Rig } from "../sim/rig";
import { resolveEase } from "./easing";
import { legIK, legLength } from "./footlock";

export type StepCfg = { lift: number; bob: number; reach: number; swingEase: string; stride: number; armArc?: number };
/** rel0: where each foot starts, rig px ahead of the hip; step 0 begins from there. */
export type WalkPlan = { S: number; steps: number; sps: number; endTau: number; rel0: { L: number; R: number } };

/** Plan steps so the hip travels exactly `dist` rig px and stops over its feet:
 *  step 0 carries the hip from rel0.L to S/2 past the L foot, cruise steps add S, the stop step S/2. */
export function planWalk(nominalStride: number, dist: number, speedRigPerSec: number, rel0 = { L: 0, R: 0 }): WalkPlan {
  const travel = Math.max(1, dist - rel0.L);
  const N = Math.max(2, Math.round(travel / nominalStride) + 1);
  const S = travel / (N - 1);
  const sps = speedRigPerSec / nominalStride;            // cadence is the gait's, not the distance's
  return { S, steps: N, sps, endTau: N / sps, rel0 };
}

/** Which foot is in the air at walk time tau (null at the instants both are down). */
export function swingSide(plan: WalkPlan, tau: number): "L" | "R" | null {
  const s = Math.min(plan.steps - 1e-9, Math.max(0, tau) * plan.sps), n = Math.floor(s), u = s - n;
  if (u < 0.02 || u > 0.98) return null;
  return n % 2 === 0 ? "R" : "L";
}

export function stepPose(rig: Rig, g: Gait, cfg: StepCfg, plan: WalkPlan, tau: number): Angles {
  const N = plan.steps, S = plan.S;
  const s = Math.min(N - 1e-9, Math.max(0, tau) * plan.sps);
  const n = Math.floor(s), u = s - n;
  const stance = n % 2 === 0 ? "L" : "R", swing = stance === "L" ? "R" : "L";
  // start/stop steps always lift before they travel (easeInOut); cruise uses the gait's own swing ease
  const sw = resolveEase(n === 0 || n === N - 1 ? "easeInOut" : cfg.swingEase).fn(u);
  // Start/stop: cubic from rest whose far-end slope matches cruise speed, so there is no speed pop.
  const fromRest = (v: number, k: number) => (k - 2) * v * v * v + (3 - k) * v * v;
  let stRel: number, swRel: number, env = 1;
  if (n === 0) {                       // start: hip from over the stance foot to S/2 past it
    const r0 = plan.rel0, tr = S / 2 + r0.L;
    stRel = r0.L - tr * fromRest(u, Math.min(3, S / Math.max(tr, 1e-6)));
    swRel = (r0.R - r0.L) + (S - (r0.R - r0.L)) * sw + stRel; env = sw;
  } else if (n === N - 1) {            // stop: hip from S/2 behind to over the stance foot; swing closes up
    stRel = (S / 2) * fromRest(1 - u, Math.min(3, 2)); swRel = -S + S * sw + stRel; env = 1 - sw;
  } else {                             // cruise
    stRel = S / 2 - S * u; swRel = -S / 2 + 2 * S * sw - S * u;
  }
  const ph = Math.PI / 2 + Math.PI * s, sn = Math.sin(ph), gait = gaitAngles(rig, g, ph);
  if (cfg.armArc && !g.armsFromPose) {                 // elbows flex through the swing: hands travel in arcs
    gait.lowerArmL -= cfg.armArc * (Math.max(0, -sn) + 0.35 * Math.max(0, sn));
    gait.lowerArmR -= cfg.armArc * (Math.max(0, sn) + 0.35 * Math.max(0, -sn));
  }
  const upper = mixAngles(slotPose(rig, "idle"), gait, env);
  const a: Angles = { ...upper };
  const [hx, hy] = rig.joints.hip;
  const L = Math.hypot(rig.joints.kneeL[0] - hx, rig.joints.kneeL[1] - hy)
          + Math.hypot(rig.joints.ankleL[0] - rig.joints.kneeL[0], rig.joints.ankleL[1] - rig.joints.kneeL[1]);
  const Lm = L * cfg.reach;
  const nat = (r: number) => Math.sqrt(Math.max(0, Lm * Lm - r * r));
  const lift = g.drag === swing ? 0 : cfg.lift * Math.sin(Math.PI * u);
  const hc = nat(S / 2);
  // The hip rides the stance leg's pendulum (softened by bob) but never so high the swing foot can't reach.
  // The swing-reach limit only matters as the foot comes down (weight u^2); early in a long swing the
  // leg simply reaches as far as it can. The hip never drops below 60% of the leg.
  const stanceH = hc + cfg.bob * (nat(stRel) - hc);
  const swingH = lift + nat(Math.min(Math.abs(swRel), 0.92 * Lm));
  const hipH = Math.max(0.6 * Lm, stanceH - u * u * Math.max(0, stanceH - swingH));
  for (const [side, rel, up] of [[stance, stRel, 0], [swing, swRel, lift]] as [string, number, number][]) {
    const sol = legIK(rig, side as "L" | "R", [hx + rel, hy + hipH - up], true);
    if (sol) { a["upperLeg" + side] = sol.upper; a["lowerLeg" + side] = sol.lower; }
  }
  return a;
}
