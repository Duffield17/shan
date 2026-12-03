// One bus for everything: object states, noise, light changes, cues.
// Events are queued and drained in a fixed order each frame, so handling is deterministic.

export type Vec = [number, number];
export type BusEvent =
  | { type: "noise"; pos: Vec; radius: number; loudness?: number; source?: string }
  | { type: "light"; id: string; intensity?: number; on?: boolean; color?: string; over?: number;
      flicker?: { duration: number; rate: number; depth: number }; pulse?: { hz: number; depth: number; duration?: number } }
  | { type: "interact"; target: string; event: string }
  | { type: "state"; id: string; from: string; to: string }
  | { type: "action"; who: string; action: string; target: string }
  | { type: "heard"; who: string; source?: string; pos: Vec }
  | { type: "attach"; prop: string; who: string } | { type: "detach"; prop: string; who: string }
  | { type: "impact"; prop: string; speed: number }
  | { type: "trigger"; id: string; who: string; phase: "enter" | "exit" }
  | { type: "blocked"; who: string; by: string }
  | { type: "rejected"; reason: string }
  | { type: "cue"; sound: string }
  | { type: "custom"; name: string };

export type Logged = BusEvent & { frame: number };
type Handler = (e: BusEvent) => void;

export class EventBus {
  private queue: BusEvent[] = [];
  private handlers = new Map<string, Handler[]>();
  readonly log: Logged[] = [];
  frame = 0;

  on(type: BusEvent["type"] | "*", fn: Handler) {
    const list = this.handlers.get(type) ?? [];
    list.push(fn);
    this.handlers.set(type, list);
  }
  emit(e: BusEvent) { this.queue.push(e); }

  /** Drain the queue; handlers may emit more events, which are handled in the same frame. */
  drain(limit = 1000) {
    let n = 0;
    while (this.queue.length) {
      if (++n > limit) throw new Error(`event bus: more than ${limit} events in frame ${this.frame} (loop?)`);
      const e = this.queue.shift()!;
      this.log.push({ ...e, frame: this.frame } as Logged);
      for (const fn of this.handlers.get(e.type) ?? []) fn(e);
      for (const fn of this.handlers.get("*") ?? []) fn(e);
    }
  }
}
