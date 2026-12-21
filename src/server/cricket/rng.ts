/**
 * Deterministic seeded PRNG (Mulberry32).
 *
 * The simulator hashes `(cycleSeed, seq)` into a 32-bit seed so every single
 * delivery is a pure function of its cycle and sequence number — replayable,
 * testable, and immune to process restarts.
 */
export function hashSeed(a: number, b: number): number {
  let h = (a | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h ^= (b | 0) + 0x7f4a7c15 + (h << 6) + (h >>> 2);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
