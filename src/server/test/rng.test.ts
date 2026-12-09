import { createHash, createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRateLimiter } from '../src/rateLimit.ts'
import { commitment, newSeed, roundRng } from '../src/rng.ts'

const draws = (seed: string, id: string, n: number) => {
  const rng = roundRng(seed, id)
  return Array.from({ length: n }, () => rng.next() * 2 ** 32)
}

describe('commit–reveal stream', () => {
  const seed = 'ab'.repeat(32)

  it('commits to SHA-256 of seed and round id', () => {
    expect(commitment(seed, 'r1')).toBe(createHash('sha256').update(`${seed}r1`).digest('hex'))
    expect(commitment(seed, 'r2')).not.toBe(commitment(seed, 'r1'))
  })

  it('is the documented HMAC blocks, in order', () => {
    const block = (n: number) => createHmac('sha256', seed).update(`r1:${n}`).digest()
    const expected = [block(0), block(1)].flatMap((b) => Array.from({ length: 8 }, (_, i) => b.readUInt32BE(i * 4)))
    expect(draws(seed, 'r1', 16)).toEqual(expected)
  })

  it('replays from the seed, and differs by seed and by round', () => {
    expect(draws(seed, 'r1', 20)).toEqual(draws(seed, 'r1', 20))
    expect(draws(seed, 'r2', 20)).not.toEqual(draws(seed, 'r1', 20))
    expect(draws(newSeed(), 'r1', 20)).not.toEqual(draws(newSeed(), 'r1', 20))
    expect(newSeed()).toMatch(/^[0-9a-f]{64}$/)
  })

  it('is even over a small range', () => {
    const rng = roundRng(seed, 'spread')
    const counts = [0, 0, 0, 0, 0, 0]
    for (let i = 0; i < 60_000; i++) counts[rng.int(6)]!++
    // A fixed seed, so this cannot flake; five standard deviations either side.
    for (const count of counts) expect(Math.abs(count - 10_000)).toBeLessThan(460)
  })
})

describe('rate limit', () => {
  it('allows a burst, then refills', () => {
    let now = 0
    const limit = createRateLimiter({ burst: 3, perSecond: 2 }, () => now)
    expect([1, 2, 3, 4].map(() => limit.take('a'))).toEqual([true, true, true, false])
    expect(limit.take('b')).toBe(true)
    now = 499
    expect(limit.take('a')).toBe(false)
    now = 500
    expect([limit.take('a'), limit.take('a')]).toEqual([true, false])
    now = 60_000
    expect([1, 2, 3, 4].map(() => limit.take('a'))).toEqual([true, true, true, false])
  })
})
