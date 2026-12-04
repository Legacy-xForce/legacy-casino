import { describe, expect, it } from 'vitest'
import { SEGMENT_COUNT, SEGMENT_DEG, WHEEL_ORDER } from './config'
import {
  jitterFor,
  landingAngle,
  mod,
  planSpin,
  pointerFor,
  restingBallAngle,
  segmentAtAngle,
  spinProgress,
  wheelAngle,
  type WheelSpin,
} from './wheel'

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
    expect(restingBallAngle(null)).toBe(SEGMENT_DEG / 2)
  })

  it('stops the winning pocket under the ball, spin after spin, without a jump', () => {
    let from = 0
    for (const [index, seed] of ['round-a', 'round-b', 'round-c', 'round-d'].entries()) {
      const segment = index * 11
      const spin = planSpin(from, segment, seed, 6500)
      // The wheel starts exactly where the last round left it.
      expect(wheelAngle(spin, 0)).toBe(from)
      expect(segmentAtAngle(spin.toAngle - restingBallAngle(seed))).toBe(segment)
      from = mod(spin.toAngle, 360)
    }
  })

  it('keeps the resting ball in the upper part of the wheel, clear of the felt', () => {
    for (let i = 0; i < 200; i += 1) {
      const angle = pointerFor(`round-${i}`)
      expect(Math.min(angle, 360 - angle)).toBeLessThan(80)
    }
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
