import { describe, expect, it } from 'vitest'
import { createSeededRng } from '../rng'
import { CRAZY_SPOTS, CRAZY_WHEEL_ORDER, isBonusSpot, SEGMENT_COUNT, WHEEL_ORDER } from './config'
import {
  jitterFor,
  landingAngle,
  MAX_JITTER,
  mod,
  planSpin,
  SEGMENT_DEG,
  segmentAtAngle,
  segmentAtFlapper,
  spinProgress,
  wheelAngle,
} from './wheel'

const segments = Array.from({ length: SEGMENT_COUNT }, (_, k) => k)

describe('wheel order', () => {
  it('holds the PLAN.md counts in 54 segments', () => {
    expect(WHEEL_ORDER).toHaveLength(54)
    const counts = Object.fromEntries(CRAZY_SPOTS.map(({ spot }) => [spot, WHEEL_ORDER.filter((s) => s === spot).length]))
    expect(counts).toEqual({ ONE: 21, TWO: 13, FIVE: 7, TEN: 4, COIN_FLIP: 4, CASH_HUNT: 2, PACHINKO: 2, CRAZY_TIME: 1 })
    expect(counts).toEqual(Object.fromEntries(CRAZY_SPOTS.map((item) => [item.spot, item.segments])))
  })

  it('is interleaved: no equal neighbours, no touching bonuses', () => {
    WHEEL_ORDER.forEach((spot, k) => {
      const next = WHEEL_ORDER[(k + 1) % 54]!
      expect(next).not.toBe(spot)
      expect(isBonusSpot(spot) && isBonusSpot(next)).toBe(false)
    })
  })

  it('holds the PLAN.md counts on the bonus wheel', () => {
    expect(CRAZY_WHEEL_ORDER).toHaveLength(54)
    const counts: Record<string, number> = {}
    for (const value of CRAZY_WHEEL_ORDER) counts[value] = (counts[value] ?? 0) + 1
    expect(counts).toEqual({ 10: 20, 15: 13, 20: 7, 25: 4, 50: 3, 100: 2, 200: 2, DOUBLE: 2, TRIPLE: 1 })
  })
})

describe('landing', () => {
  it('rests every segment under the pointer for any jitter in range', () => {
    for (const k of segments) {
      for (const j of [-MAX_JITTER, -0.2, 0, 0.2, MAX_JITTER]) {
        const angle = landingAngle(k, j)
        expect(segmentAtAngle(angle)).toBe(k)
        expect(mod(angle + (k + 0.5 + j) * SEGMENT_DEG + 180, 360) - 180).toBeCloseTo(0, 8)
      }
    }
  })

  it('satisfies θ ≡ -(k + 0.5 + j)·s after whole extra turns, from any start angle', () => {
    const rng = createSeededRng('landing')
    for (const k of segments) {
      for (let i = 0; i < 20; i += 1) {
        const seed = `round-${k}-${i}`
        const from = rng.next() * 360
        const spin = planSpin(from, k, seed, 8000)
        const j = jitterFor(seed)
        expect(Math.abs(j)).toBeLessThanOrEqual(MAX_JITTER)
        const off = mod(spin.toAngle + (k + 0.5 + j) * SEGMENT_DEG + 180, 360) - 180
        expect(off).toBeCloseTo(0, 8)
        expect(segmentAtAngle(wheelAngle(spin, 8000))).toBe(k)
        expect(spin.toAngle - from).toBeGreaterThanOrEqual(5 * 360)
        expect(spin.toAngle - from).toBeLessThan(8 * 360)
        expect(planSpin(from, k, seed, 8000)).toEqual(spin)
      }
    }
  })

  it('reads three flappers 18 segments apart', () => {
    const angle = landingAngle(5, 0.1)
    expect([-18, 0, 18].map((offset) => segmentAtFlapper(angle, offset))).toEqual([41, 5, 23])
  })
})

describe('angle over time', () => {
  const spin = planSpin(123, 7, 'time', 8000)

  it('starts at rest angle, ends on target and never runs backwards', () => {
    expect(wheelAngle(spin, 0)).toBe(123)
    expect(wheelAngle(spin, -50)).toBe(123)
    expect(wheelAngle(spin, 8000)).toBe(spin.toAngle)
    expect(wheelAngle(spin, 60_000)).toBe(spin.toAngle)
    let previous = 123
    for (let t = 0; t <= 8000; t += 16) {
      const angle = wheelAngle(spin, t)
      expect(angle).toBeGreaterThanOrEqual(previous)
      previous = angle
    }
  })

  it('is continuous in position and speed, and slows to a stop', () => {
    const speed = (u: number) => (spinProgress(u + 1e-5) - spinProgress(u - 1e-5)) / 2e-5
    expect(speed(0.08 - 2e-5)).toBeCloseTo(speed(0.08 + 2e-5), 1)
    expect(speed(0.999)).toBeLessThan(0.001)
    expect(spinProgress(0.999999)).toBeCloseTo(1, 9)
  })

  it('is a pure function, so a late joiner sees the same angle', () => {
    expect(wheelAngle({ ...spin }, 3210)).toBe(wheelAngle(spin, 3210))
  })
})
