import { describe, expect, it } from 'vitest'
import { GRITO_RATE, GRITOS, gritoSamples } from './gritos'

describe('skeleton voices', () => {
  it.each(GRITOS)('%s is a short, audible clip that starts and ends in silence', (name) => {
    const audio = gritoSamples(name)
    expect(audio.length / GRITO_RATE).toBeGreaterThan(0.2)
    expect(audio.length / GRITO_RATE).toBeLessThan(2.5)
    let peak = 0
    let energy = 0
    for (const value of audio) {
      expect(Number.isFinite(value)).toBe(true)
      peak = Math.max(peak, Math.abs(value))
      energy += value * value
    }
    expect(peak).toBeCloseTo(0.8, 5)
    expect(Math.sqrt(energy / audio.length)).toBeGreaterThan(0.05)
    expect(audio[0]).toBeCloseTo(0, 5)
    expect(audio[audio.length - 1]).toBeCloseTo(0, 5)
  })

  it('renders each shout once', () => {
    expect(gritoSamples('ole')).toBe(gritoSamples('ole'))
  })
})
