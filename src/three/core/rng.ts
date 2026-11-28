/**
 * Seeded cosmetic randomness. Never use it to decide an outcome: seed it from
 * the round id so every client draws the same jitter.
 *
 *   const rng = createRng(round.id)
 *   const wobble = rng.range(-0.35, 0.35)
 */
export interface Rng {
  /** Uniform in [0, 1). */
  next(): number
  /** Uniform in [min, max). */
  range(min: number, max: number): number
  /** Integer in [min, max] (both inclusive). */
  int(min: number, max: number): number
  pick<T>(items: readonly T[]): T
  /** -1 or 1. */
  sign(): number
  /** Approximately normal, mean 0, standard deviation 1. */
  gaussian(): number
  /** An independent stream derived from this one and a label. */
  fork(label: string | number): Rng
}

/** 32-bit FNV-1a hash of any string or number, used as a seed. */
export function hashSeed(seed: string | number): number {
  const text = String(seed)
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** mulberry32: small, fast and good enough for cosmetic use. */
export function createRng(seed: string | number): Rng {
  let state = hashSeed(seed) || 0x9e3779b9
  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const rng: Rng = {
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    pick: (items) => items[Math.floor(next() * items.length)] as (typeof items)[number],
    sign: () => (next() < 0.5 ? -1 : 1),
    gaussian: () => {
      const u = Math.max(next(), 1e-9)
      const v = next()
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
    },
    fork: (label) => createRng(`${state}:${label}`),
  }
  return rng
}
