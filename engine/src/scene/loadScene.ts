import { z } from "zod";
import { sceneSchema, timelineSchema, type Scene, type Timeline } from "./schema";
import type { Rig } from "../sim/rig";

export class SceneError extends Error {}

function format(where: string, err: z.ZodError) {
  const lines = err.issues.map((i) => `  - ${where}.${i.path.join(".") || "(root)"}: ${i.message}`);
  return `${where} is invalid:\n${lines.join("\n")}`;
}

/** Validate structure (zod) and every cross-reference. Throws SceneError with all problems listed. */
export function loadScene(json: unknown, rigs: Record<string, Rig>): Scene {
  const r = sceneSchema.safeParse(json);
  if (!r.success) throw new SceneError(format("scene", r.error));
  const s = r.data;
  const errs: string[] = [];
  const ids = new Set<string>();
  const dup = (kind: string, id: string) => { if (ids.has(id) && kind !== "interactable") errs.push(`duplicate id '${id}' (${kind})`); ids.add(id); };
  s.statics.forEach((x) => dup("static", x.id));
  s.props.forEach((x) => dup("prop", x.id));
  s.characters.forEach((x) => dup("character", x.id));
  const lanes = new Set(s.floor.lanes.map((l) => l.id));
  const props = new Set(s.props.map((p) => p.id));
  const chars = new Set(s.characters.map((c) => c.id));
  const lightIds = new Set([...s.lights.points.map((p) => p.id), ...s.lights.windows.map((w) => w.id)]);
  for (const l of s.floor.lanes)
    for (let i = 1; i < l.line.length; i++) if (l.line[i][0] <= l.line[i - 1][0]) errs.push(`floor lane '${l.id}': x must increase along the line`);
  for (const st of s.statics) for (const ln of st.lanes ?? []) if (!lanes.has(ln)) errs.push(`static '${st.id}': unknown lane '${ln}'`);
  for (const p of s.lights.points) {
    if (!p.pos && !p.attachTo) errs.push(`light '${p.id}': needs pos or attachTo`);
    if (p.attachTo && !props.has(p.attachTo) && !chars.has(p.attachTo)) errs.push(`light '${p.id}': attachTo '${p.attachTo}' is not a prop or character`);
  }
  const checkEvents = (where: string, evs: { type: string; id?: string; target?: string }[]) => {
    for (const e of evs) {
      if (e.type === "light" && !lightIds.has(e.id!)) errs.push(`${where}: unknown light '${e.id}'`);
      if (e.type === "interact" && !s.interactables.some((i) => i.id === e.target)) errs.push(`${where}: unknown interactable '${e.target}'`);
    }
  };
  for (const it of s.interactables) {
    if (it.prop && !props.has(it.prop)) errs.push(`interactable '${it.id}': unknown prop '${it.prop}'`);
    if (!it.states.includes(it.initial)) errs.push(`interactable '${it.id}': initial state '${it.initial}' not in states`);
    if (it.stand && !lanes.has(it.stand.lane)) errs.push(`interactable '${it.id}': stand lane '${it.stand.lane}' unknown`);
    for (const [name, a] of Object.entries(it.actions)) {
      for (const st of [...a.from, a.to]) if (!it.states.includes(st)) errs.push(`interactable '${it.id}' action '${name}': unknown state '${st}'`);
      if ((a.attach || a.detach || a.throw) && !it.prop) errs.push(`interactable '${it.id}' action '${name}': attach/detach needs a prop`);
      checkEvents(`interactable '${it.id}' action '${name}'`, a.emit ?? []);
    }
    for (const [name, h] of Object.entries(it.on)) {
      for (const st of [...(h.from ?? []), ...(h.to ? [h.to] : [])]) if (!it.states.includes(st)) errs.push(`interactable '${it.id}' on '${name}': unknown state '${st}'`);
      checkEvents(`interactable '${it.id}' on '${name}'`, h.emit);
    }
  }
  for (const t of s.triggers) checkEvents(`trigger '${t.id}'`, [...t.onEnter, ...t.onExit]);
  for (const c of s.characters) {
    if (!lanes.has(c.lane)) errs.push(`character '${c.id}': unknown lane '${c.lane}'`);
    if (!rigs[c.rig]) errs.push(`character '${c.id}': rig '${c.rig}' not loaded`);
  }
  for (const it of s.interactables) for (const a of Object.values(it.actions))
    for (const c of s.characters) if (rigs[c.rig] && !rigs[c.rig].clips[a.clip] && c.rig === "you")
      errs.push(`interactable '${it.id}': clip '${a.clip}' missing from rig 'you'`);
  if (errs.length) throw new SceneError(`scene '${s.id}' has ${errs.length} problem(s):\n${errs.map((e) => "  - " + e).join("\n")}`);
  return s;
}

export function loadTimeline(json: unknown, scene: Scene, fps: number): Timeline {
  const r = timelineSchema.safeParse(json);
  if (!r.success) throw new SceneError(format("timeline", r.error));
  const tl = r.data;
  const errs: string[] = [];
  const chars = new Set(scene.characters.map((c) => c.id));
  const its = new Set(scene.interactables.map((i) => i.id));
  const lights = new Set([...scene.lights.points.map((p) => p.id), ...scene.lights.windows.map((w) => w.id)]);
  tl.events.forEach((e, i) => {
    const where = `timeline event ${i + 1} (${e.do})`;
    if (e.t === undefined && e.f === undefined) errs.push(`${where}: needs t (seconds) or f (frame)`);
    const t = e.t ?? (e.f! / fps);
    if (t > tl.duration) errs.push(`${where}: at ${t}s is after the end (${tl.duration}s)`);
    if ("who" in e && !chars.has(e.who)) errs.push(`${where}: unknown character '${e.who}'`);
    if ((e.do === "action" || e.do === "trigger") && !its.has(e.target)) errs.push(`${where}: unknown interactable '${e.target}'`);
    if (e.do === "light" && !lights.has(e.id)) errs.push(`${where}: unknown light '${e.id}'`);
    if (e.do === "moveTo" && e.lane && !scene.floor.lanes.some((l) => l.id === e.lane)) errs.push(`${where}: unknown lane '${e.lane}'`);
    if ((e.do === "camera" || e.do === "cut") && e.focus && !chars.has(e.focus)) errs.push(`${where}: unknown focus '${e.focus}'`);
  });
  if (errs.length) throw new SceneError(`timeline has ${errs.length} problem(s):\n${errs.map((e) => "  - " + e).join("\n")}`);
  return tl;
}
