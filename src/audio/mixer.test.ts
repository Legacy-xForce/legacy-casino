import { describe, expect, it } from 'vitest'
import { RATCHET_HZ, ratchetLoop, roomImpulse, rustleNoise, seededRandom, softClipCurve } from './mixer'

const SR = 8000
const peak = (data: Float32Array) => data.reduce((max, x) => Math.max(max, Math.abs(x)), 0)
const energy = (data: Float32Array) => data.reduce((sum, x) => sum + x * x, 0)

describe('generated material', () => {
  it('is deterministic for a seed', () => {
    expect(rustleNoise(500, SR, seededRandom(7))).toEqual(rustleNoise(500, SR, seededRandom(7)))
  })

  it('makes a decaying stereo room with unit energy per channel', () => {
    const [left, right] = roomImpulse(SR, 1, seededRandom(1))
    expect(left).toHaveLength(SR)
    expect(left).not.toEqual(right)
    for (const channel of [left, right]) {
      expect(energy(channel)).toBeCloseTo(1, 3)
      expect(energy(channel.subarray(0, SR / 4))).toBeGreaterThan(energy(channel.subarray((SR * 3) / 4)) * 100)
      expect(Math.abs(channel[0]!)).toBe(0)
      expect(Math.abs(channel[SR - 1]!)).toBe(0)
    }
  })

  it('makes a one second click loop that is quiet at the seam', () => {
    const loop = ratchetLoop(SR, seededRandom(2))
    expect(loop).toHaveLength(SR)
    expect(peak(loop)).toBeGreaterThan(0.2)
    expect(peak(loop.subarray(SR - SR / RATCHET_HZ / 4))).toBeLessThan(0.01)
    expect(Math.abs(loop[0]!)).toBeLessThan(0.01)
  })

  it('soft clips: linear when quiet, bounded when loud, odd symmetric', () => {
    const curve = softClipCurve(0.7, 0.95, 1001)
    expect(curve[500]).toBe(0)
    expect(curve[750]).toBeCloseTo(0.5, 5)
    expect(peak(curve)).toBeLessThanOrEqual(0.95)
    for (let i = 1; i < curve.length; i++) expect(curve[i]!).toBeGreaterThanOrEqual(curve[i - 1]!)
    expect(curve[0]).toBeCloseTo(-curve[1000]!, 6)
  })
})
