// Browser entry used by the preview page and by headless export.
// window.__engine.init(opts) builds the world(s); frame(f) steps to frame f and renders it.
// Nothing here reads the clock: frames only advance when frame() is called.
import { Application, Container, Graphics, Text } from "pixi.js";
import { loadScene, loadTimeline } from "./scene/loadScene";
import type { Rig } from "./sim/rig";
import { World } from "./sim/world";
import { loadTextures, SceneView } from "./render/sceneView";
import renderCfg from "../config/render.json";

export type Panel = { motion: string; label: string; sub?: string };
export type InitOpts = {
  scene: string;                 // folder under public/, e.g. "scenes/compare"
  motion?: string;               // single-view motion profile (default "after")
  debug?: boolean;
  compare?: { panels: Panel[]; cropX: number; cropY: number; zoom: number };   // stacked half-height panels
};

const BASE = "./";
async function json(url: string) { const r = await fetch(BASE + url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); }

class Engine {
  app = new Application();
  worlds: World[] = [];
  views: SceneView[] = [];
  frames = 0;

  async init(o: InitOpts | (Omit<InitOpts, "compare"> & { compare?: "__COMPARE__" })) {
    if (o.compare === "__COMPARE__") o = { ...o, compare: COMPARE };
    const opts = o as InitOpts;
    await this.app.init({ width: renderCfg.width, height: renderCfg.height, antialias: true, autoStart: false,
      preserveDrawingBuffer: true, background: 0x000000, preference: "webgl", resolution: 1 });
    document.body.appendChild(this.app.canvas);
    const sceneJson = await json(`${opts.scene}/scene.json`);
    const rigIds = [...new Set<string>(sceneJson.characters.map((c: { rig: string }) => c.rig))];
    const rigs: Record<string, Rig> = {};
    for (const id of rigIds) rigs[id] = await json(`assets/rigs/${id}.rig.json`);
    const scene = loadScene(sceneJson, rigs);
    const tl = loadTimeline(await json(`${opts.scene}/timeline.json`), scene, renderCfg.fps);
    const panels: Panel[] = opts.compare?.panels ?? [{ motion: o.motion ?? "after", label: "" }];
    for (const p of panels) this.worlds.push(new World(scene, rigs, tl, { motion: p.motion }));
    const tex = await loadTextures(this.worlds[0], BASE);
    const W = renderCfg.width, H = renderCfg.height;
    this.worlds.forEach((w, i) => {
      const v = new SceneView(w, tex, BASE, { debug: opts.debug, camera: !opts.compare });
      this.views.push(v);
      if (!opts.compare) { this.app.stage.addChild(v.root); return; }
      const ph = H / panels.length, panel = new Container();
      panel.position.set(0, i * ph);
      const mask = new Graphics().rect(0, 0, W, ph).fill(0xffffff);
      panel.addChild(mask); panel.mask = mask;
      v.root.scale.set(opts.compare.zoom); v.root.position.set(-opts.compare.cropX * opts.compare.zoom, -opts.compare.cropY * opts.compare.zoom);
      panel.addChild(v.root);
      const band = new Graphics().rect(0, 0, W, 96).fill({ color: 0x000000, alpha: 0.55 });
      const title = new Text({ text: panels[i].label, style: { fontFamily: renderCfg.font, fontSize: 44, fontWeight: "bold", fill: 0xffffff } });
      title.position.set(32, 12);
      const sub = new Text({ text: panels[i].sub ?? "", style: { fontFamily: renderCfg.font, fontSize: 24, fill: 0xc8d0d8 } });
      sub.position.set(32, 62);
      panel.addChild(band, title, sub);
      if (i > 0) panel.addChild(new Graphics().rect(0, 0, W, 4).fill(0xffffff));
      this.app.stage.addChild(panel);
    });
    this.frames = this.worlds[0].totalFrames;
    return { frames: this.frames, fps: renderCfg.fps };
  }

  frame(f: number) {
    for (const w of this.worlds) { if (w.frame > f) throw new Error("frames only go forward"); w.stepTo(f); }
    for (const v of this.views) v.update();
    this.app.render();
  }
  capture(): string { return this.app.canvas.toDataURL("image/png"); }
  /** Bus log of each world, for tests and cue sheets. */
  logs() { return this.worlds.map((w) => w.bus.log); }
}

export const COMPARE: InitOpts["compare"] = {
  cropX: 110, cropY: 640, zoom: 1.2,
  panels: [
    { motion: "before", label: "BEFORE", sub: "linear keys · no joint offsets · on 1s · feet slide" },
    { motion: "after", label: "AFTER", sub: "eased splines · overlap delays · on 2s · planted feet" },
  ],
};

const engine = new Engine();
(window as unknown as { __engine: Engine }).__engine = engine;

// Preview page: ?scene=scenes/compare&compare=1&debug=1 plays in real time (wall clock only drives
// WHICH frame to show; the simulation itself is still frame-stepped).
const q = new URLSearchParams(location.search);
if (q.get("preview") !== "0" && !(window as unknown as { __headless?: boolean }).__headless) {
  const scene = q.get("scene") ?? "scenes/compare";
  const compare = q.get("compare") === "1" ? COMPARE : undefined;
  engine.init({ scene, debug: q.get("debug") === "1", motion: q.get("motion") ?? "after", compare }).then(({ frames, fps }) => {
    let f = 0;
    const tick = () => { engine.frame(f); f++; if (f < frames) setTimeout(tick, 1000 / fps); };
    tick();
  });
}
