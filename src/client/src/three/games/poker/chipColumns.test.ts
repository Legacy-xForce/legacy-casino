import { describe, expect, it } from 'vitest'
import { bettingColumns, stackColumns } from './chipColumns'

const worth = (columns: { value: number; count: number }[]) => columns.reduce((sum, c) => sum + c.value * c.count, 0)

describe('chip columns', () => {
  it('shows small bets exactly', () => {
    for (const amount of [5, 10, 40, 135, 260]) expect(worth(bettingColumns(amount))).toBe(amount)
    expect(bettingColumns(0)).toEqual([])
  })

  it('never shows more chips than a player has, in at most three columns', () => {
    for (const amount of [0, 3, 5, 95, 400, 1000, 2000, 25_000]) {
      const columns = stackColumns(amount)
      expect(columns.length).toBeLessThanOrEqual(3)
      expect(worth(columns)).toBeLessThanOrEqual(amount)
      expect(columns.length > 0).toBe(amount > 0)
    }
  })
})
