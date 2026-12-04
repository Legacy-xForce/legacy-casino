import { describe, expect, it } from 'vitest'
import { ballAt, BUCKETS, dropPath, PEG_ROWS } from './pachinkoMotion'

describe('pachinko ball', () => {
  it('lands in every bucket from every release column, without leaving the wall or leaping', () => {
    for (let start = 0; start < BUCKETS; start += 1) {
      for (let pocket = 0; pocket < BUCKETS; pocket += 1) {
        for (const seed of ['a', 'b', 'c']) {
          const path = dropPath(start, pocket, `${seed}:${start}:${pocket}`)
          expect(path).toHaveLength(PEG_ROWS + 2)
          expect(path[0]).toBe(start)
          expect(ballAt(path, 1)).toEqual({ column: pocket, depth: PEG_ROWS + 1, hop: 0 })
          for (let i = 1; i < path.length; i += 1) {
            expect(path[i]).toBeGreaterThanOrEqual(0)
            expect(path[i]).toBeLessThanOrEqual(BUCKETS - 1)
            expect(Math.abs(path[i]! - path[i - 1]!)).toBeLessThanOrEqual(3)
          }
        }
      }
    }
  })

  it('draws the same path for the same drop and only ever moves down', () => {
    expect(dropPath(3, 11, 'x')).toEqual(dropPath(3, 11, 'x'))
    const path = dropPath(3, 11, 'x')
    let depth = -1
    for (let i = 0; i <= 200; i += 1) {
      const now = ballAt(path, i / 200).depth
      expect(now).toBeGreaterThanOrEqual(depth)
      depth = now
    }
  })
})
