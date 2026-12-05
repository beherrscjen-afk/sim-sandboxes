/**
 * Deterministic 32-bit Mulberry32 PRNG.
 * Produces pure reproducible pseudo-random numbers in [0, 1).
 */
export function createRng(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic integer in [minInclusive, maxExclusive).
 */
export function randInt(
  rng: () => number,
  minInclusive: number,
  maxExclusive: number,
): number {
  if (maxExclusive <= minInclusive) {
    return minInclusive;
  }
  const span = (maxExclusive - minInclusive) | 0;
  return minInclusive + Math.floor(rng() * span);
}

/**
 * Deterministic Fisher-Yates shuffle in place.
 */
export function shuffleInPlace<T>(rng: () => number, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randInt(rng, 0, i + 1);
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}
