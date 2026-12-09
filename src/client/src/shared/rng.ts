/**
 * Randomness behind one injectable interface (PLAN.md §6). Pure: no Vue, no three.
 *
 * - `createCryptoRng()` for outcomes in the mockup (the server will use node:crypto).
 * - `createSeededRng(seed)` for tests and for cosmetic jitter that every client must
 *   reproduce from a round id. Never use a seeded stream to decide a real outcome.
 */
export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number
  /** Uniform integer in [0, maxExclusive), without modulo bias. */
  int(maxExclusive: number): number
}

const TWO_32 = 0x1_0000_0000

/** An Rng over any stream of uniform 32-bit integers. */
export function createRngFromUint32(source: () => number): Rng {
  function int(maxExclusive: number): number {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > TWO_32) {
      throw new RangeError(`int() needs an integer in [1, 2^32], got ${maxExclusive}`)
    }
    // Rejection sampling: drop the incomplete block at the top of the 32-bit range.
    const limit = TWO_32 - (TWO_32 % maxExclusive)
    let value = source()
    while (value >= limit) value = source()
    return value % maxExclusive
  }
  return { next: () => source() / TWO_32, int }
}

/** FNV-1a followed by a final avalanche: a stable 32-bit hash of a string. */
export function hashSeed(seed: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b)
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35)
  return (hash ^ (hash >>> 16)) >>> 0
}

/** Deterministic mulberry32 stream. Same seed, same sequence, on every machine. */
export function createSeededRng(seed: number | string): Rng {
  let state = typeof seed === 'string' ? hashSeed(seed) : seed >>> 0
  return createRngFromUint32(() => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (t ^ (t >>> 14)) >>> 0
  })
}

/** Backed by Web Crypto (browsers and Node). */
export function createCryptoRng(): Rng {
  const buffer = new Uint32Array(1)
  return createRngFromUint32(() => {
    globalThis.crypto.getRandomValues(buffer)
    return buffer[0]!
  })
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[rng.int(items.length)]!
}

/** Entries carry non-negative integer weights. */
export function pickWeighted<T>(rng: Rng, entries: readonly (readonly [T, number])[]): T {
  let roll = rng.int(entries.reduce((sum, [, weight]) => sum + weight, 0))
  for (const [value, weight] of entries) {
    if (roll < weight) return value
    roll -= weight
  }
  throw new Error('pickWeighted: unreachable')
}

/** Fisher-Yates, returning a new array. */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const result = items.slice()
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = rng.int(i + 1)
    ;[result[i], result[j]] = [result[j]!, result[i]!]
  }
  return result
}
