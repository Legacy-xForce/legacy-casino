/**
 * The four bonus rounds. Each outcome is decided in full from the rng before any of
 * it is shown; a player's pick only selects from it.
 */
import { pickWeighted, shuffle, type Rng } from '../rng'
import {
  CASH_HUNT_TILES,
  COIN_SIDE_TABLE,
  CRAZY_MAX_RESPINS,
  CRAZY_WHEEL_ORDER,
  FLAPPER_COLORS,
  FLAPPER_OFFSETS,
  MAX_MULTIPLIER,
  PACHINKO_BOARD,
  PACHINKO_MAX_REDROPS,
  SEGMENT_COUNT,
  TIMING,
  type BonusKind,
  type CrazySegment,
  type FlapperColor,
  type PachinkoPocket,
} from './config'
import { mod, planSpin, type WheelSpin } from './wheel'

export type CoinColor = 'red' | 'blue'

export interface CoinFlipOutcome {
  kind: 'COIN_FLIP'
  /** Multiplier on each face. */
  red: number
  blue: number
  /** The face that lands up. */
  winner: CoinColor
}

export interface CashHuntOutcome {
  kind: 'CASH_HUNT'
  /** 108 multipliers, row by row (12 columns × 9 rows). */
  tiles: number[]
}

export interface PachinkoDrop {
  /** 0 for the first drop, then one per re-drop. */
  index: number
  /** Column (0..buckets-1) the ball is released above. Cosmetic. */
  startColumn: number
  /** Bucket it lands in. */
  pocket: number
  /** What that bucket shows when the ball arrives. */
  hit: PachinkoPocket
  /** Bucket values during this drop. */
  board: PachinkoPocket[]
  /** Bucket values afterwards (doubled after DOUBLE, else unchanged). */
  nextBoard: PachinkoPocket[]
}

export interface PachinkoOutcome {
  kind: 'PACHINKO'
  /** At most 11. Only the last one lands on a number. */
  drops: PachinkoDrop[]
  /** The number landed on, before the top slot. Never above 20,000. */
  multiplier: number
}

export interface FlapperRead {
  /** Segment of CRAZY_WHEEL_ORDER under this flapper after the spin. */
  segment: number
  value: CrazySegment
  /** Product of DOUBLE/TRIPLE collected before this spin. */
  factorBefore: number
  /** Product after this spin. */
  factorAfter: number
  /**
   * settled: this flapper got its final multiplier on this spin.
   * respin: it hit DOUBLE or TRIPLE and needs another spin.
   * done: it was settled earlier; the read no longer matters.
   */
  status: 'settled' | 'respin' | 'done'
  /** Final multiplier once known (before the top slot), else null. */
  multiplier: number | null
}

export interface CrazyWheelSpin {
  index: number
  /** Segment under the blue (top) flapper. */
  position: number
  /** Time-based angle data for `wheelAngle`. */
  spin: WheelSpin
  reads: Record<FlapperColor, FlapperRead>
}

export interface CrazyWheelOutcome {
  kind: 'CRAZY_TIME'
  spins: CrazyWheelSpin[]
  /** Final multiplier per flapper, before the top slot. */
  multipliers: Record<FlapperColor, number>
}

export type BonusOutcome = CoinFlipOutcome | CashHuntOutcome | PachinkoOutcome | CrazyWheelOutcome

/** A tile index (Cash Hunt) or a flapper colour (Crazy Time). */
export type BonusPick = number | FlapperColor

export function resolveCoinFlip(rng: Rng): CoinFlipOutcome {
  return {
    kind: 'COIN_FLIP',
    red: pickWeighted(rng, COIN_SIDE_TABLE),
    blue: pickWeighted(rng, COIN_SIDE_TABLE),
    winner: rng.int(2) === 0 ? 'red' : 'blue',
  }
}

export function resolveCashHunt(rng: Rng): CashHuntOutcome {
  const tiles = CASH_HUNT_TILES.flatMap(([multiplier, count]) => Array<number>(count).fill(multiplier))
  return { kind: 'CASH_HUNT', tiles: shuffle(rng, tiles) }
}

export function resolvePachinko(rng: Rng): PachinkoOutcome {
  const drops: PachinkoDrop[] = []
  let board = PACHINKO_BOARD.slice()
  for (let index = 0; ; index += 1) {
    // After the last permitted re-drop the ball can only land on a number.
    const open = board.map((_, pocket) => pocket).filter((pocket) => index < PACHINKO_MAX_REDROPS || typeof board[pocket] === 'number')
    const pocket = open[rng.int(open.length)]!
    const hit = board[pocket]!
    const nextBoard =
      hit === 'DOUBLE' ? board.map((value) => (typeof value === 'number' ? Math.min(MAX_MULTIPLIER, value * 2) : value)) : board
    drops.push({ index, startColumn: rng.int(board.length), pocket, hit, board, nextBoard })
    if (typeof hit === 'number') return { kind: 'PACHINKO', drops, multiplier: hit }
    board = nextBoard
  }
}

export function resolveCrazyWheel(rng: Rng, roundId: string): CrazyWheelOutcome {
  const factor: Record<FlapperColor, number> = { green: 1, blue: 1, yellow: 1 }
  const final: Record<FlapperColor, number | null> = { green: null, blue: null, yellow: null }
  const spins: CrazyWheelSpin[] = []
  let angle = 0
  for (let index = 0; FLAPPER_COLORS.some((color) => final[color] === null); index += 1) {
    const open = Array.from({ length: SEGMENT_COUNT }, (_, position) => position).filter(
      (position) =>
        index < CRAZY_MAX_RESPINS ||
        FLAPPER_COLORS.every(
          (color) => final[color] !== null || typeof CRAZY_WHEEL_ORDER[mod(position + FLAPPER_OFFSETS[color], SEGMENT_COUNT)] === 'number',
        ),
    )
    const position = open[rng.int(open.length)]!
    const spin = planSpin(angle, position, `${roundId}:crazy:${index}`, TIMING.bonusSpinMs)
    angle = spin.toAngle % 360
    const reads = {} as Record<FlapperColor, FlapperRead>
    for (const color of FLAPPER_COLORS) {
      const segment = mod(position + FLAPPER_OFFSETS[color], SEGMENT_COUNT)
      const value = CRAZY_WHEEL_ORDER[segment]!
      const factorBefore = factor[color]
      let status: FlapperRead['status'] = 'done'
      if (final[color] === null) {
        if (typeof value === 'number') {
          final[color] = Math.min(MAX_MULTIPLIER, value * factorBefore)
          status = 'settled'
        } else {
          factor[color] *= value === 'DOUBLE' ? 2 : 3
          status = 'respin'
          // Even the smallest number would now reach the cap: settle there.
          if (factor[color] >= MAX_MULTIPLIER) {
            final[color] = MAX_MULTIPLIER
            status = 'settled'
          }
        }
      }
      reads[color] = { segment, value, factorBefore, factorAfter: factor[color], status, multiplier: final[color] }
    }
    spins.push({ index, position, spin, reads })
  }
  return { kind: 'CRAZY_TIME', spins, multipliers: final as Record<FlapperColor, number> }
}

export function resolveBonus(kind: BonusKind, rng: Rng, roundId: string): BonusOutcome {
  switch (kind) {
    case 'COIN_FLIP':
      return resolveCoinFlip(rng)
    case 'CASH_HUNT':
      return resolveCashHunt(rng)
    case 'PACHINKO':
      return resolvePachinko(rng)
    case 'CRAZY_TIME':
      return resolveCrazyWheel(rng, roundId)
  }
}

export function isValidPick(kind: BonusKind, pick: unknown): pick is BonusPick {
  if (kind === 'CASH_HUNT') {
    const count = CASH_HUNT_TILES.reduce((sum, [, tiles]) => sum + tiles, 0)
    return typeof pick === 'number' && Number.isInteger(pick) && pick >= 0 && pick < count
  }
  if (kind === 'CRAZY_TIME') return FLAPPER_COLORS.includes(pick as FlapperColor)
  return false
}

/** Multiplier before the top slot. Cash Hunt and Crazy Time need a pick. */
export function bonusMultiplier(outcome: BonusOutcome, pick: BonusPick | null): number {
  switch (outcome.kind) {
    case 'COIN_FLIP':
      return outcome[outcome.winner]
    case 'PACHINKO':
      return outcome.multiplier
    case 'CASH_HUNT':
      if (!isValidPick(outcome.kind, pick)) throw new RangeError('Cash Hunt needs a tile')
      return outcome.tiles[pick as number]!
    case 'CRAZY_TIME':
      if (!isValidPick(outcome.kind, pick)) throw new RangeError('Crazy Time needs a flapper')
      return outcome.multipliers[pick as FlapperColor]
  }
}
