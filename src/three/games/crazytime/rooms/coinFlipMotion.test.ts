import { describe, expect, it } from 'vitest'
import { coinPose, faceToCamera, TOSS_HEIGHT } from './coinFlipMotion'

describe('coin flip motion', () => {
  for (const winner of ['red', 'blue'] as const) {
    it(`lands ${winner} side to the camera and stays there through the wobble`, () => {
      expect(coinPose(winner, 1, 1).lift).toBeCloseTo(0)
      for (let s = 0; s <= 1.0001; s += 0.01) expect(faceToCamera(coinPose(winner, 1, s).turn)).toBe(winner)
    })
  }

  it('starts at rest on the red face, rises to the toss height and never sinks into the cradle', () => {
    expect(coinPose('blue', 0, 0)).toEqual({ lift: 0, turn: 0 })
    expect(coinPose('blue', 0.5, 0).lift).toBeCloseTo(TOSS_HEIGHT)
    for (let i = 0; i <= 100; i += 1) expect(coinPose('red', i / 100, i / 100).lift).toBeGreaterThanOrEqual(0)
  })

  it('has no jump at touchdown', () => {
    for (const winner of ['red', 'blue'] as const) {
      expect(coinPose(winner, 0.9999, 0).turn).toBeCloseTo(coinPose(winner, 1, 0).turn, 1)
    }
  })
})
