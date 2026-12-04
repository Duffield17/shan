import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadScene, loadTimeline } from "../src/scene/loadScene";
import type { Rig } from "../src/sim/rig";
import { World } from "../src/sim/world";

export const ROOT = resolve(import.meta.dirname, "..");
export const readJson = (p: string) => JSON.parse(readFileSync(resolve(ROOT, p), "utf8"));
export const rig = (id: string): Rig => readJson(`public/assets/rigs/${id}.rig.json`);
export const allRigs = () => ({ you: rig("you"), shambler: rig("shambler"), howler: rig("howler") });

export function world(sceneDir: string, motion = "after") {
  const rigs = allRigs();
  const scene = loadScene(readJson(`public/${sceneDir}/scene.json`), rigs);
  const tl = loadTimeline(readJson(`public/${sceneDir}/timeline.json`), scene, 30);
  return new World(scene, rigs, tl, { motion });
}

/** Foot slide: a foot touching the floor (within 1px) on two consecutive frames that moved horizontally. */
export function footSlides(w: World, id: string) {
  const ch = w.char(id), out: { f: number; foot: number; dx: number }[] = [];
  let prev: [number, number][] | null = null;
  for (let f = 0; f < w.totalFrames; f++) {
    w.step();
    const feet = ch.footPoints(), floor = ch.y;
    if (prev) feet.forEach((p, i) => {
      const onNow = Math.abs(p[1] - floor) <= 1, onPrev = Math.abs(prev![i][1] - floor) <= 1;
      const dx = Math.abs(p[0] - prev![i][0]);
      if (onNow && onPrev && dx > 0) out.push({ f, foot: i, dx });
    });
    prev = feet;
  }
  return out;
}
