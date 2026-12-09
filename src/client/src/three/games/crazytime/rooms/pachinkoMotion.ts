/**
 * The Pachinko ball's way down. The bucket is already decided: the path is
 * worked out to end there, with seeded jitter that dies out toward the bottom.
 * Positions are in bucket columns (0 is the leftmost bucket). Pure.
 */
import { PACHINKO_BOARD } from '@/shared/crazytime/config'
import { createRng } from '@/three/core/rng'

export const BUCKETS = PACHINKO_BOARD.length
export const PEG_ROWS = 12

/** The nearest gap between pegs on row `r`: on whole columns on even rows, between them on odd ones. */
function gap(x: number, row: number): number {
  if (row % 2 === 0) return Math.min(BUCKETS - 1, Math.max(0, Math.round(x)))
  return Math.min(BUCKETS - 1.5, Math.max(0.5, Math.floor(x) + 0.5))
}

/** The release point, one gap per peg row, then the bucket: PEG_ROWS + 2 columns. */
export function dropPath(startColumn: number, pocket: number, seed: string): number[] {
  const rng = createRng(seed)
  const path = [startColumn]
  for (let row = 0; row < PEG_ROWS; row += 1) {
    const along = (row + 1) / (PEG_ROWS + 1)
    const jitter = rng.range(-0.9, 0.9) * (1 - along) ** 0.6
    const wanted = startColumn + (pocket - startColumn) * along + jitter
    // One bounce carries the ball at most two columns before it finds a gap.
    path.push(gap(Math.min(path[row]! + 2, Math.max(path[row]! - 2, wanted)), row))
  }
  path.push(pocket)
  return path
}

export interface BallPosition {
  column: number
  /** 0 at the release, 1 + PEG_ROWS in the bucket; whole numbers are bounces. */
  depth: number
  /** How high the ball is above the straight line between two bounces, 0..1. */
  hop: number
}

/** `fall` 0→1; the ball gathers speed on the way down. */
export function ballAt(path: readonly number[], fall: number): BallPosition {
  const f = Math.min(1, Math.max(0, fall))
  const depth = (path.length - 1) * (0.45 * f + 0.55 * f * f)
  const i = Math.min(path.length - 2, Math.floor(depth))
  const u = Math.min(1, depth - i)
  return { column: path[i]! + (path[i + 1]! - path[i]!) * u, depth, hop: f >= 1 ? 0 : Math.sin(Math.PI * u) }
}
