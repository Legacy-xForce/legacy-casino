import { describe, expect, it } from 'vitest'
import { createRng, hashSeed } from './rng'

describe('createRng', () => {
  it('is deterministic per seed', () => {
    const a = createRng('round-42')
    const b = createRng('round-42')
    const seqA = Array.from({ length: 8 }, () => a.next())
    const seqB = Array.from({ length: 8 }, () => b.next())
    expect(seqA).toEqual(seqB)
    expect(createRng('round-43').next()).not.toEqual(seqA[0])
  })

  it('stays in range', () => {
    const rng = createRng(7)
    for (let i = 0; i < 2000; i += 1) {
      const x = rng.next()
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(1)
      const n = rng.int(-3, 3)
      expect(n).toBeGreaterThanOrEqual(-3)
      expect(n).toBeLessThanOrEqual(3)
      expect(Number.isInteger(n)).toBe(true)
    }
  })

  it('forks independent but reproducible streams', () => {
    const a = createRng('x').fork('coins')
    const b = createRng('x').fork('coins')
    expect(a.next()).toEqual(b.next())
    expect(createRng('x').fork('confetti').next()).not.toEqual(createRng('x').fork('coins').next())
  })

  it('hashes strings stably', () => {
    expect(hashSeed('abc')).toBe(hashSeed('abc'))
    expect(hashSeed('abc')).not.toBe(hashSeed('abd'))
  })
})
