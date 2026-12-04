/**
 * Where the 108 Cash Hunt tiles are and how they turn. Pure, so tests can prove
 * the wall ends in order with every tile face up on its own value.
 */
import { CASH_HUNT_COLUMNS, CASH_HUNT_ROWS } from '@/shared/crazytime/config'
import { createRng } from '@/three/core/rng'

export const TILE_COUNT = CASH_HUNT_COLUMNS * CASH_HUNT_ROWS
export const TILE = 0.27
export const GAP = 0.025
export const PITCH = TILE + GAP

/** Home of tile i, relative to the centre of the wall. Row 0 is on top. */
export function tileHome(i: number): [number, number] {
  const column = i % CASH_HUNT_COLUMNS
  const row = Math.floor(i / CASH_HUNT_COLUMNS)
  return [(column - (CASH_HUNT_COLUMNS - 1) / 2) * PITCH, ((CASH_HUNT_ROWS - 1) / 2 - row) * PITCH]
}

/** Cosmetic partner of every tile during the shuffle: a seeded permutation. */
export function shuffleOrder(seed: string): number[] {
  const rng = createRng(seed)
  const order = Array.from({ length: TILE_COUNT }, (_, i) => i)
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = rng.int(0, i)
    ;[order[i], order[j]] = [order[j]!, order[i]!]
  }
  return order
}

/** Tile i during the shuffle (`s` 0→1): out toward its partner's place, lifted, and home again. */
export function shufflePosition(i: number, partner: number, s: number): [number, number, number] {
  const [x, y] = tileHome(i)
  const [px, py] = tileHome(partner)
  const away = s <= 0 || s >= 1 ? 0 : Math.sin(Math.PI * s)
  return [x + (px - x) * away, y + (py - y) * away, away * (0.15 + (i % 7) * 0.06)]
}

/** The flip runs column by column. Radians about Y: 0 shows the back, π the value. */
export function tileTurn(i: number, flip: number): number {
  const delay = ((i % CASH_HUNT_COLUMNS) / (CASH_HUNT_COLUMNS - 1)) * 0.6
  const local = Math.min(1, Math.max(0, (flip - delay) / 0.4))
  return Math.PI * local * local * (3 - 2 * local)
}

/** The distinct values on a wall, and which of them each tile shows. */
export function atlasCells(tiles: readonly number[]): { values: number[]; cells: number[] } {
  const values = [...new Set(tiles)].sort((a, b) => a - b)
  return { values, cells: tiles.map((value) => values.indexOf(value)) }
}
