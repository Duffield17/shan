import { z } from "zod";

const vec = z.tuple([z.number(), z.number()]);
const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "colour must be #RRGGBB");
const rect = z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]); // x, y, w, h
const shape = z.union([
  z.object({ rect }).strict(),
  z.object({ poly: z.array(vec).min(3) }).strict(),
]);
const layerName = z.enum(["character", "prop"]);

const lightEvent = z.object({
  type: z.literal("light"), id: z.string(),
  intensity: z.number().min(0).optional(), on: z.boolean().optional(), color: color.optional(),
  over: z.number().min(0).optional(),
  flicker: z.object({ duration: z.number().positive(), rate: z.number().positive(), depth: z.number().min(0).max(1) }).optional(),
  pulse: z.object({ hz: z.number().positive(), depth: z.number().min(0).max(1), duration: z.number().positive().optional() }).optional(),
}).strict();
export const busEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("noise"), pos: vec.optional(), radius: z.number().positive(), loudness: z.number().optional(), source: z.string().optional() }).strict(),
  lightEvent,
  z.object({ type: z.literal("interact"), target: z.string(), event: z.string() }).strict(),
  z.object({ type: z.literal("cue"), sound: z.string() }).strict(),
  z.object({ type: z.literal("custom"), name: z.string() }).strict(),
]);

const action = z.object({
  clip: z.string(),
  from: z.array(z.string()).min(1),
  to: z.string(),
  attach: z.string().optional(),          // hand joint name, e.g. "wristL"
  detach: z.boolean().optional(),
  throw: vec.optional(),                  // px/s, x is along the character's facing
  emit: z.array(busEventSchema).optional(),
}).strict();

export const sceneSchema = z.object({
  id: z.string(),
  size: vec,
  seed: z.number().int(),
  layers: z.array(z.object({ id: z.string(), src: z.string(), z: z.number() }).strict()).min(1),
  characterZ: z.number().default(20),
  floor: z.object({
    lanes: z.array(z.object({
      id: z.string(),
      line: z.array(vec).min(2),          // walkable polyline, x ascending
      scale: z.number().positive(),       // character scale on this lane (depth)
    }).strict()).min(1),
  }).strict(),
  statics: z.array(z.object({
    id: z.string(), shape,
    blocks: z.array(layerName).min(1),
    lanes: z.array(z.string()).optional(), // character blocking applies only on these lanes (default: all)
    friction: z.number().optional(),
  }).strict()).default([]),
  props: z.array(z.object({
    id: z.string(),
    pos: vec, size: vec, angle: z.number().default(0),
    dynamic: z.boolean().default(true),
    mass: z.number().positive().default(0.2),
    restitution: z.number().min(0).max(1).optional(), friction: z.number().optional(),
    art: z.object({ type: z.enum(["phone", "can", "cup", "box"]), color: color.optional(), screen: color.optional() }).strict(),
    hold: z.object({ offset: vec, angle: z.number() }).default({ offset: [0, 0], angle: 0 }),
    impactNoise: z.object({ minSpeed: z.number(), radiusPerSpeed: z.number(), maxRadius: z.number() }).optional(),
    shadows: z.boolean().default(true),
  }).strict()).default([]),
  lights: z.object({
    ambient: z.object({ color, intensity: z.number().min(0).max(1) }).strict(),
    points: z.array(z.object({
      id: z.string(), pos: vec.optional(), attachTo: z.string().optional(), offset: vec.default([0, 0]),
      radius: z.number().positive(), color, intensity: z.number().min(0), shadows: z.boolean().default(true),
    }).strict()).default([]),
    windows: z.array(z.object({
      id: z.string(), beams: z.array(z.array(vec).min(3)).min(1), source: vec,
      color, intensity: z.number().min(0), shadows: z.boolean().default(true),
    }).strict()).default([]),
  }).strict(),
  interactables: z.array(z.object({
    id: z.string(), prop: z.string().optional(), pos: vec,
    trigger: z.object({ rect }).strict(),
    stand: z.object({ x: z.number(), lane: z.string(), facing: z.enum(["left", "right"]) }).strict().optional(),
    states: z.array(z.string()).min(1), initial: z.string(),
    actions: z.record(z.string(), action).default({}),
    on: z.record(z.string(), z.object({
      from: z.array(z.string()).optional(), to: z.string().optional(), emit: z.array(busEventSchema).default([]),
    }).strict()).default({}),
  }).strict()).default([]),
  triggers: z.array(z.object({
    id: z.string(), rect, who: z.array(z.string()).optional(),
    onEnter: z.array(busEventSchema).default([]), onExit: z.array(busEventSchema).default([]),
  }).strict()).default([]),
  characters: z.array(z.object({
    id: z.string(), rig: z.string(), lane: z.string(), x: z.number(),
    facing: z.enum(["left", "right"]).default("right"),
    brain: z.enum(["shambler", "howler"]).optional(),
    pose: z.string().optional(),
  }).strict()).min(1),
  camera: z.object({ x: z.number(), y: z.number(), zoom: z.number().positive(), handheld: z.number().min(0).optional(),
    move: z.enum(["pushIn", "drift", "hold"]).optional() }).strict().optional(),
}).strict();

export type Scene = z.infer<typeof sceneSchema>;

const at = { t: z.number().min(0).optional(), f: z.number().int().min(0).optional() };
const camMove = {
  move: z.enum(["pushIn", "drift", "hold", "snapZoom"]).optional(),   // continuous move for the shot (default: config)
  ease: z.string().optional(),                                       // camera ease preset (camSoft, camSnap, or any motion preset)
  handheld: z.number().min(0).optional(),                            // handheld micro-shake multiplier (0 = locked off)
};
export const timelineEventSchema = z.discriminatedUnion("do", [
  z.object({ ...at, do: z.literal("moveTo"), who: z.string(), x: z.number(), lane: z.string().optional(), gait: z.string().optional() }).strict(),
  z.object({ ...at, do: z.literal("action"), who: z.string(), action: z.string(), target: z.string() }).strict(),
  z.object({ ...at, do: z.literal("clip"), who: z.string(), clip: z.string() }).strict(),
  z.object({ ...at, do: z.literal("pose"), who: z.string(), slot: z.enum(["idle", "move", "react"]) }).strict(),
  z.object({ ...at, do: z.literal("face"), who: z.string(), facing: z.enum(["left", "right"]) }).strict(),
  z.object({ ...at, do: z.literal("trigger"), target: z.string(), event: z.string() }).strict(),
  z.object({ ...at, do: z.literal("emit"), event: busEventSchema }).strict(),
  z.object({ ...at, do: z.literal("light"), id: z.string(), intensity: z.number().min(0).optional(), on: z.boolean().optional(),
    over: z.number().min(0).optional(), color: color.optional(),
    flicker: z.object({ duration: z.number().positive(), rate: z.number().positive(), depth: z.number().min(0).max(1) }).optional(),
    pulse: z.object({ hz: z.number().positive(), depth: z.number().min(0).max(1), duration: z.number().positive().optional() }).optional() }).strict(),
  z.object({ ...at, do: z.literal("noise"), pos: vec, radius: z.number().positive(), source: z.string().optional() }).strict(),
  z.object({ ...at, do: z.literal("cue"), sound: z.string() }).strict(),
  z.object({ ...at, do: z.literal("camera"), x: z.number().optional(), y: z.number().optional(), focus: z.string().optional(),
    zoom: z.number().positive().optional(), over: z.number().min(0).default(0), ...camMove }).strict(),
  z.object({ ...at, do: z.literal("cut"), x: z.number().optional(), y: z.number().optional(), focus: z.string().optional(),
    zoom: z.number().positive().optional(), ...camMove }).strict(),
  z.object({ ...at, do: z.literal("shake"), amp: z.number().min(0), over: z.number().positive() }).strict(),
  z.object({ ...at, do: z.literal("caption"), text: z.string(), until: z.number() }).strict(),
  z.object({ ...at, do: z.literal("choice"), a: z.string(), b: z.string(), until: z.number().optional() }).strict(),
]);
export const timelineSchema = z.object({
  duration: z.number().positive(),
  events: z.array(timelineEventSchema),
}).strict();
export type Timeline = z.infer<typeof timelineSchema>;
export type TimelineEvent = z.infer<typeof timelineEventSchema>;
