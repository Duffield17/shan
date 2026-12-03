// Seeded, stateless randomness. Every value is a pure function of (seed, key, n),
// so any frame can be recomputed in isolation and two runs always agree.

function hash32(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Uniform [0, 1) for (seed, key, n). */
export function rand(seed: number, key: string, n: number): number {
  return hash32(hash32(seed ^ hashString(key)) ^ Math.imul(n | 0, 0x9e3779b1)) / 4294967296;
}

/** Sequential generator (mulberry32) for code that wants a stream. */
export function makeRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
