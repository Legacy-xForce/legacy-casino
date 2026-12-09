import { describe, expect, it } from 'vitest'
import { resolveBonus } from '@/shared/crazytime/bonus'
import { createSeededRng } from '@/shared/rng'
import { atlasCells, PITCH, shuffleOrder, shufflePosition, TILE_COUNT, tileHome, tileTurn } from './cashHuntMotion'

describe('cash hunt wall', () => {
  it('lays 108 tiles out as 12 columns by 9 rows, first tile top left', () => {
    expect(TILE_COUNT).toBe(108)
    const homes = Array.from({ length: TILE_COUNT }, (_, i) => tileHome(i))
    expect(new Set(homes.map(String)).size).toBe(108)
    expect(homes[0]![0]).toBeCloseTo(-5.5 * PITCH)
    expect(homes[0]![1]).toBeCloseTo(4 * PITCH)
    expect(homes[107]![0]).toBeCloseTo(5.5 * PITCH)
    expect(homes[107]![1]).toBeCloseTo(-4 * PITCH)
  })

  it('shuffles by a seeded permutation and brings every tile home', () => {
    const order = shuffleOrder('round')
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: TILE_COUNT }, (_, i) => i))
    expect(shuffleOrder('round')).toEqual(order)
    order.forEach((partner, i) => {
      for (const s of [0, 1]) expect(shufflePosition(i, partner, s)).toEqual([...tileHome(i), 0])
    })
  })

  it('starts every tile on its back and ends every tile face up', () => {
    for (let i = 0; i < TILE_COUNT; i += 1) {
      expect(tileTurn(i, 0)).toBe(0)
      expect(tileTurn(i, 1)).toBeCloseTo(Math.PI)
    }
  })

  it('shows each tile its own value, for any wall the rules can deal', () => {
    for (let n = 0; n < 200; n += 1) {
      const outcome = resolveBonus('CASH_HUNT', createSeededRng(`wall-${n}`), `r${n}`)
      if (outcome.kind !== 'CASH_HUNT') throw new Error('not a wall')
      const { values, cells } = atlasCells(outcome.tiles)
      expect(values.length).toBeLessThanOrEqual(64)
      expect(cells.map((cell) => values[cell])).toEqual(outcome.tiles)
    }
  })
})
