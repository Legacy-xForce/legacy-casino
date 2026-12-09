import { describe, expect, it } from 'vitest'
import {
  boardCard,
  CARD_H,
  CARD_W,
  CHIP_SCALE,
  deckSpot,
  holeCard,
  muckSpot,
  perimeter,
  PERIMETER,
  potSpot,
  R,
  seatFrame,
  SIZES,
  slotOf,
  SLOTS,
  type CardSpot,
  type Orientation,
  type Point,
} from './layout'

interface Box {
  id: string
  group: string
  x0: number
  x1: number
  z0: number
  z1: number
}
const box = (id: string, group: string, at: Point, w: number, h: number): Box => ({
  id,
  group,
  x0: at.x - w / 2,
  x1: at.x + w / 2,
  z0: at.z - h / 2,
  z1: at.z + h / 2,
})
const card = (id: string, group: string, spot: CardSpot) => box(id, group, spot, CARD_W * spot.scale, CARD_H * spot.scale)
const CHIP = 0.039 * CHIP_SCALE

/** Footprints of everything that can be on the felt at once. */
function furniture(o: Orientation): Box[] {
  const out: Box[] = []
  for (let slot = 0; slot < SLOTS; slot += 1) {
    const f = seatFrame(slot, o)
    for (const i of [0, 1]) out.push(card(`hole ${slot}.${i}`, `seat ${slot}`, holeCard(slot, i, o, slot === 0 ? 'own' : 'other')))
    out.push(box(`bet ${slot}`, `bet ${slot}`, f.bet, CHIP, CHIP))
    out.push(box(`stack ${slot}`, `stack ${slot}`, f.stack, CHIP, CHIP))
  }
  for (let i = 0; i < 5; i += 1) out.push(card(`board ${i}`, 'board', boardCard(i, o)))
  const w = CARD_W * SIZES[o].deck
  const h = CARD_H * SIZES[o].deck
  out.push(box('deck', 'deck', deckSpot(o), w, h), box('muck', 'muck', muckSpot(o), w, h))
  for (let i = 0; i < 3; i += 1) out.push(box(`pot ${i}`, 'pots', potSpot(i, 3, o), CHIP, CHIP))
  return out
}

describe('poker table layout', () => {
  it('puts the viewer bottom centre and runs clockwise', () => {
    expect(slotOf(7, 7)).toBe(0)
    expect(slotOf(8, 7)).toBe(1)
    expect(slotOf(6, 7)).toBe(9)
    expect(slotOf(3, undefined)).toBe(3)
    for (const o of ['wide', 'tall'] as const) {
      const you = seatFrame(0, o)
      expect(you.edge.x).toBeCloseTo(0)
      expect(you.edge.z).toBeGreaterThan(0)
      expect(you.right.x).toBeCloseTo(1)
      expect(seatFrame(1, o).edge.x).toBeLessThan(0)
      expect(seatFrame(5, o).edge.z).toBeLessThan(0)
    }
  })

  it('keeps the felt edge continuous with unit normals', () => {
    for (const o of ['wide', 'tall'] as const) {
      let last = perimeter(0, o)
      for (let s = 0.01; s <= PERIMETER + 0.005; s += 0.01) {
        const p = perimeter(s, o)
        expect(Math.hypot(p.x - last.x, p.z - last.z)).toBeLessThan(0.0105)
        expect(Math.hypot(p.nx, p.nz)).toBeCloseTo(1)
        last = p
      }
      expect(Math.abs(perimeter(0, o).z)).toBeGreaterThanOrEqual(R)
    }
  })

  it.each(['wide', 'tall'] as const)('overlaps no cards or chips on the %s table', (o) => {
    const all = furniture(o)
    const clashes: string[] = []
    for (let i = 0; i < all.length; i += 1)
      for (let j = i + 1; j < all.length; j += 1) {
        const a = all[i]!
        const b = all[j]!
        if (a.group === b.group) continue
        if (a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1) clashes.push(`${a.id} / ${b.id}`)
      }
    expect(clashes).toEqual([])
  })
})
