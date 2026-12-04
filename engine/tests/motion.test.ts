// Motion acceptance tests 1-5.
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

describe("4. endpoint paths are curved in the walk", () => {
  it("wrist, ankle and head trace arcs, not straight lines", () => {
    const w = world("scenes/compare", "after"), ch = w.char("you");
    const paths: Record<string, [number, number][]> = { wristL: [], ankleL: [], head_center: [] };
    for (let f = 0; f < w.totalFrames; f++) {
      w.step();
      if (ch.mode.kind === "walk" && f === ch.drawingFrame) { const j = ch.joints(); for (const k in paths) paths[k].push(j[k]); }
    }
    // window (drawings): hands and feet swing within a few drawings; the head's bob spans half a stride
    const win: Record<string, number> = { wristL: 6, ankleL: 6, head_center: 12 };
    for (const [k, pts] of Object.entries(paths)) {
      let curved = 0, windows = 0; const W = win[k];
      for (let i = 0; i + W <= pts.length; i += 3) {
        const travel = pts.slice(i + 1, i + W).reduce((acc, p, q) => acc + Math.hypot(p[0] - pts[i + q][0], p[1] - pts[i + q][1]), 0);
        if (travel < 8) continue;                       // a joint that is barely moving has no path to curve
        // curvature = total change of travel direction across the window (an S-bend counts too)
        let turn = 0;
        for (let q = i + 1; q < i + W - 1; q++) {
          const h0 = Math.atan2(pts[q][1] - pts[q - 1][1], pts[q][0] - pts[q - 1][0]), h1 = Math.atan2(pts[q + 1][1] - pts[q][1], pts[q + 1][0] - pts[q][0]);
          turn += Math.abs(Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)));
        }
        const dev = (turn * 180) / Math.PI;         // degrees
        windows++; if (dev > 6) curved++;
      }
      expect(windows, k).toBeGreaterThan(5);
      expect(curved / windows, `${k}: ${curved}/${windows} windows curved`).toBeGreaterThanOrEqual(0.9);
    }
  });
});

describe("2b. no planted-foot slide in the showcase (sprint, throw, turn)", () => {
  it("YOU and HOWLER", () => {
    for (const id of ["you", "howler"]) {
      const s = footSlides(world("scenes/motion-showcase", "after"), id);
      expect(Math.max(0, ...s.map((x) => x.dx)), id).toBeLessThanOrEqual(1);
    }
  });
});

describe("5. same seed, same output", () => {
  const trace = () => {
    const w = world("scenes/motion-showcase", "after"), out: string[] = [];
    let smears = 0, shake = 0, swing = 0;
    for (let f = 0; f < w.totalFrames; f++) {
      w.step();
      const row = w.characters.map((c) => [c.x, c.y, c.rootDy, c.angles, c.smear, c.ghosts.length,
        c.rig.parts.filter((p) => p.hang).map((p) => c.hangAngle(p))]);
      out.push(JSON.stringify([row, w.camera, w.physics.pos(w.prop("phone"))]));
      for (const c of w.characters) {
        if (Object.values(c.smear).some((v) => v > 1.05)) smears++;
        for (const p of c.rig.parts) if (p.hang && Math.abs(c.hangAngle(p) + 0) > 0 && Math.abs((c as unknown as { springs: Map<string, { th: number }> }).springs.get(p.id)?.th ?? 0) > 3) swing++;
      }
      if (Math.abs(w.camera.shakeX) > 0.5) shake++;
    }
    return { out, smears, shake, swing };
  };
  it("two runs match frame for frame, including smears, camera shake and secondary motion", () => {
    const a = trace(), b = trace();
    expect(a.smears, "smears happened").toBeGreaterThan(5);
    expect(a.shake, "camera shook").toBeGreaterThan(5);
    expect(a.swing, "loose parts swung").toBeGreaterThan(5);
    expect(a.out).toEqual(b.out);
  });
});
