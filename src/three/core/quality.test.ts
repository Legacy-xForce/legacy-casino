import { describe, expect, it } from 'vitest'
import { heuristicTier, QUALITY, ResolutionScaler } from './quality'

describe('heuristicTier', () => {
  it('ranks common GPUs', () => {
    const desktop = { mobile: false, cores: 8 }
    expect(heuristicTier('ANGLE (NVIDIA, NVIDIA GeForce RTX 2060)', desktop)).toBe('high')
    expect(heuristicTier('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)', desktop)).toBe('medium')
    expect(heuristicTier('Google SwiftShader', desktop)).toBe('low')
    expect(heuristicTier('Apple GPU', { mobile: true, cores: 6 })).toBe('medium')
    expect(heuristicTier('Mali-G52', { mobile: true, cores: 8 })).toBe('low')
  })

  it('keeps budgets ordered', () => {
    expect(QUALITY.high.maxPixelRatio).toBeGreaterThan(QUALITY.medium.maxPixelRatio)
    expect(QUALITY.medium.maxPixelRatio).toBeGreaterThan(QUALITY.low.maxPixelRatio)
    expect(QUALITY.low.reflectionSize).toBe(0)
  })
})

describe('ResolutionScaler', () => {
  it('drops the scale when frames run long and does not bounce straight back', () => {
    const scaler = new ResolutionScaler(16.7)
    let changed = false
    for (let i = 0; i < 120; i += 1) changed = scaler.sample(30) || changed
    expect(changed).toBe(true)
    expect(scaler.scale).toBeLessThan(1)
    const lowered = scaler.scale
    for (let i = 0; i < 300; i += 1) scaler.sample(16.7)
    expect(scaler.scale).toBeLessThanOrEqual(lowered + 0.05)
    expect(scaler.scale).toBeGreaterThanOrEqual(scaler.min)
  })

  it('never goes below the minimum', () => {
    const scaler = new ResolutionScaler(16.7, { min: 0.7 })
    for (let i = 0; i < 5000; i += 1) scaler.sample(80)
    expect(scaler.scale).toBe(0.7)
  })
})
