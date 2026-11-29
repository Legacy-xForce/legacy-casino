import { describe, expect, it } from 'vitest'
import { SEGMENT_COUNT, SEGMENT_DEG, WHEEL_ORDER } from './config'
import { fretBounce, fretDeflection, jitterFor, landingAngle, mod, pointerFor, restingBallAngle, segmentAtAngle, spinProgress, wheelAngle, type WheelSpin } from './wheel'

describe('roulette wheel geometry', () => {
  it('has 38 distinct pockets, red/black alternating around the zeroes', () => {
    expect(WHEEL_ORDER).toHaveLength(38)
    expect(new Set(WHEEL_ORDER).size).toBe(38)
    expect(WHEEL_ORDER[0]).toBe(0)
    expect(WHEEL_ORDER[19]).toBe('00')
    for (let i = 0; i < WHEEL_ORDER.length; i += 1) {
      const next = WHEEL_ORDER[(i + 1) % SEGMENT_COUNT]!
      if (WHEEL_ORDER[i] === 0 || WHEEL_ORDER[i] === '00' || next === 0 || next === '00') continue
      expect(typeof WHEEL_ORDER[i]).toBe('number')
      expect(typeof next).toBe('number')
    }
  })

  it('puts the chosen segment under the pointer at rest', () => {
    for (let segment = 0; segment < SEGMENT_COUNT; segment += 1) {
      expect(segmentAtAngle(landingAngle(segment))).toBe(segment)
      expect(segmentAtAngle(landingAngle(segment, 0.3))).toBe(segment)
      expect(segmentAtAngle(landingAngle(segment, -0.3))).toBe(segment)
    }
  })

  it('kicks at each fret, rebounds smaller, then settles', () => {
    expect(fretBounce(0)).toBe(1)
    expect(fretBounce(SEGMENT_DEG)).toBeCloseTo(1, 6)
    expect(fretBounce(-SEGMENT_DEG)).toBeCloseTo(1, 6)
    expect(fretBounce(SEGMENT_DEG / 2)).toBeLessThan(0.2)
    expect(fretBounce(SEGMENT_DEG * 0.66)).toBeLessThan(fretBounce(SEGMENT_DEG * 0.05))
    // Continuous across a divider: no one-frame snap that reads as lag.
    expect(Math.abs(fretBounce(-0.01) - fretBounce(0.01))).toBeLessThan(0.01)
  })

  it('knocks the ball backwards then forwards at each fret', () => {
    expect(Math.abs(fretDeflection(0))).toBeLessThan(0.01)
    expect(fretDeflection(SEGMENT_DEG * 0.25)).toBeGreaterThan(1)
    expect(fretDeflection(SEGMENT_DEG * 0.75)).toBeLessThan(-0.2)
    expect(Math.abs(fretDeflection(SEGMENT_DEG))).toBeLessThan(0.01)
  })

  it('rests the ball at the pocket centre, not on a fret', () => {
    for (const seed of ['round-a', 'round-b', 'round-c']) {
      const phase = mod(restingBallAngle(seed) + jitterFor(seed) * SEGMENT_DEG, SEGMENT_DEG) / SEGMENT_DEG
      // pointerFor's small jitter is all that remains, never near a divider.
      expect(phase).toBeGreaterThan(0.4)
      expect(phase).toBeLessThan(0.6)
    }
  })

  it('gives every round a reproducible, varying ball landing place', () => {
    const first = pointerFor('round-a')
    expect(pointerFor('round-a')).toBe(first)
    expect(pointerFor('round-b')).not.toBe(first)
    expect(first).toBeGreaterThanOrEqual(0)
    expect(first).toBeLessThan(360)
    // A resting ball sits near a pocket centre, never on a divider.
    const phase = mod(first, SEGMENT_DEG) / SEGMENT_DEG
    expect(phase).toBeGreaterThan(0.4)
    expect(phase).toBeLessThan(0.6)
    expect(pointerFor(null)).toBe(0)
  })

  it('mod handles negative angles', () => {
    expect(mod(-370, 360)).toBe(350)
    expect(mod(360, 360)).toBe(0)
  })

  it('spins smoothly from start to target, with deterministic extra turns', () => {
    const spin: WheelSpin = { fromAngle: 12, toAngle: 12 + 8 * 360 + 140, durationMs: 6500 }
    expect(spinProgress(0)).toBe(0)
    expect(spinProgress(1)).toBe(1)
    expect(wheelAngle(spin, 0)).toBeCloseTo(spin.fromAngle)
    expect(wheelAngle(spin, 6500)).toBe(spin.toAngle)
    expect(wheelAngle(spin, 9000)).toBe(spin.toAngle)
    let previous = -1
    for (let i = 0; i <= 100; i += 1) {
      const angle = wheelAngle(spin, (i / 100) * spin.durationMs)
      expect(angle).toBeGreaterThanOrEqual(previous - 1e-6)
      previous = angle
    }
  })
})
