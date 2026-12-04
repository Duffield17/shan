// Motion acceptance tests (stage B subset: 1, 2, 3, 5).
import { describe, expect, it } from "vitest";
import { compileClip, evalChannel } from "../src/motion/curve";
import { LinearEaseError, resolveEase } from "../src/motion/easing";
import { resolveProfile } from "../src/motion/profile";
import { Character } from "../src/sim/character";
import { slotPose } from "../src/sim/rig";
import { allRigs, footSlides, rig, world } from "./helpers";

describe("1. no linear interpolation unless flagged", () => {
  it("every compiled clip segment on every rig is eased", () => {
    const prof = (id: string) => resolveProfile("after", id);
    let segments = 0;
    for (const r of Object.values(allRigs()))
      for (const [name, clip] of Object.entries(r.clips)) {
        const c = compileClip(r, name, clip, slotPose(r, "idle"), prof(r.id));
        for (const k of c.keys.slice(1)) { expect(k.ease.linear, `${r.id}.${name}`).toBe(false); segments++; }
        // sampled check: a quarter of the way through a moving segment is not a quarter of the change
        for (const ch of Object.values(c.channels)) for (let i = 0; i + 1 < ch.t.length; i++) {
          if (Math.abs(ch.v[i + 1] - ch.v[i]) < 5 || ch.ease[i + 1].name === "snap") continue;
          const t = ch.depart[i] + 0.25 * (ch.t[i + 1] - ch.depart[i]);
          const linear = ch.v[i] + 0.25 * (ch.v[i + 1] - ch.v[i]);
          expect(Math.abs(evalChannel(ch, t) - linear)).toBeGreaterThan(0.01);
        }
      }
    expect(segments).toBeGreaterThan(10);
  });
  it("a linear key without allowLinear is rejected; with the flag it is allowed", () => {
    const r = rig("you"), p = resolveProfile("after", "you");
    const bad = { version: 2 as const, duration: 0.5, keys: [{ t: 0.5, pose: { torso: 20 }, ease: "linear" }] };
    expect(() => compileClip(r, "bad", bad, slotPose(r, "idle"), p)).toThrow(LinearEaseError);
    const ok = { ...bad, keys: [{ ...bad.keys[0], allowLinear: true }] };
    expect(compileClip(r, "ok", ok, slotPose(r, "idle"), p).keys[1].ease.linear).toBe(true);
    expect(() => resolveEase({ bezier: [0.3, 0.3, 0.7, 0.7] })).toThrow(LinearEaseError);
    expect(resolveEase(undefined).name).toBe("easeInOut");
  });
});

describe("2. no planted-foot slide", () => {
  it("AFTER: walk + pickUp never slides a floor-contact foot more than 1px", () => {
    const s = footSlides(world("scenes/compare", "after"), "you");
    const worst = Math.max(0, ...s.map((x) => x.dx));
    expect(worst).toBeLessThanOrEqual(1);
  });
  it("the check catches the old system (BEFORE slides)", () => {
    const s = footSlides(world("scenes/compare", "before"), "you");
    expect(Math.max(...s.map((x) => x.dx))).toBeGreaterThan(1);
  });
});

describe("3. joint offsets give different start frames", () => {
  it("in a reach, torso leads, then upper arm, forearm, head trails", () => {
    const r = rig("you"), ch = new Character("you", r, "back", 500, "right");
    const start = { ...ch.angles };
    ch.animate(0); const base = { ...ch.angles };
    ch.playClip("pickUp", 2);
    const first: Record<string, number> = {};
    for (let f = 2; f < 40; f++) {
      ch.animate(f);
      for (const b of ["torso", "upperArmL", "lowerArmL", "head"])
        if (first[b] === undefined && Math.abs(ch.angles[b] - base[b]) > 0.5) first[b] = f;
    }
    void start;
    expect(first.torso).toBeLessThan(first.upperArmL);
    expect(first.upperArmL).toBeLessThan(first.lowerArmL);
    expect(first.head).toBeGreaterThan(first.torso);
    // delays are whole drawings: on 2s every start frame is even
    for (const f of Object.values(first)) expect(f % 2).toBe(0);
  });
});

describe("5. same seed, same output", () => {
  it("two runs of the comparison scene match frame for frame", () => {
    const trace = () => {
      const w = world("scenes/compare", "after"), out: string[] = [];
      for (let f = 0; f < w.totalFrames; f++) {
        w.step(); const c = w.char("you");
        out.push(JSON.stringify([c.x, c.y, c.rootDy, c.angles, w.physics.pos(w.prop("phone"))]));
      }
      return out;
    };
    expect(trace()).toEqual(trace());
  });
});
