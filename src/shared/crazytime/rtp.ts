/**
 * Exact return per bet spot: every wheel result x top slot x bonus outcome, with
 * exact weights. Not imported by the app.
 */
import {
  CASH_HUNT_TILES,
  COIN_SIDE_TABLE,
  CRAZY_MAX_RESPINS,
  CRAZY_SPOTS,
  CRAZY_WHEEL_ORDER,
  MAX_MULTIPLIER,
  PACHINKO_BOARD,
  PACHINKO_MAX_REDROPS,
  SEGMENT_COUNT,
  spotConfig,
  TOP_SLOT_MULTIPLIERS,
  TOP_SLOT_SPOTS,
  WHEEL_ORDER,
  type CrazySpot,
  type PachinkoPocket,
  type Weighted,
} from './config'

/** multiplier -> probability */
export type Distribution = Map<number, number>

function add(target: Distribution, value: number, probability: number) {
  target.set(value, (target.get(value) ?? 0) + probability)
}

function fromWeights(table: Weighted): Distribution {
  const total = table.reduce((sum, [, weight]) => sum + weight, 0)
  const result: Distribution = new Map()
  for (const [value, weight] of table) add(result, value, weight / total)
  return result
}

export function pachinkoDistribution(): Distribution {
  const result: Distribution = new Map()
  const walk = (drop: number, board: readonly PachinkoPocket[], probability: number) => {
    const open = board.filter((value) => drop < PACHINKO_MAX_REDROPS || typeof value === 'number')
    const each = probability / open.length
    // Identical re-drop buckets lead to the same state: walk each kind once.
    let doubles = 0
    let again = 0
    for (const value of open) {
      if (value === 'DOUBLE') doubles += 1
      else if (value === 'BONUS') again += 1
      else add(result, value, each)
    }
    if (again) walk(drop + 1, board, each * again)
    if (doubles) {
      const doubled = board.map((value) => (typeof value === 'number' ? Math.min(MAX_MULTIPLIER, value * 2) : value))
      walk(drop + 1, doubled, each * doubles)
    }
  }
  walk(0, PACHINKO_BOARD, 1)
  return result
}

/**
 * One flapper's distribution; all three are alike because every wheel position is
 * equally likely. (The forced numeric last spin is treated per flapper; it happens
 * with probability below 1e-11.)
 */
export function crazyWheelDistribution(): Distribution {
  const result: Distribution = new Map()
  const numbers = CRAZY_WHEEL_ORDER.filter((value): value is number => typeof value === 'number')
  const doubles = CRAZY_WHEEL_ORDER.filter((value) => value === 'DOUBLE').length
  const triples = CRAZY_WHEEL_ORDER.filter((value) => value === 'TRIPLE').length
  const walk = (spin: number, factor: number, probability: number) => {
    if (factor >= MAX_MULTIPLIER) return add(result, MAX_MULTIPLIER, probability)
    const last = spin === CRAZY_MAX_RESPINS
    const size = last ? numbers.length : SEGMENT_COUNT
    for (const value of numbers) add(result, Math.min(MAX_MULTIPLIER, value * factor), probability / size)
    if (last) return
    if (doubles) walk(spin + 1, factor * 2, (probability * doubles) / SEGMENT_COUNT)
    if (triples) walk(spin + 1, factor * 3, (probability * triples) / SEGMENT_COUNT)
  }
  walk(0, 1, 1)
  return result
}

/** Multiplier of a winning spot before the top slot. */
export function baseDistribution(spot: CrazySpot): Distribution {
  switch (spot) {
    case 'COIN_FLIP':
      // The winning face is one of two independent draws from the same table.
      return fromWeights(COIN_SIDE_TABLE)
    case 'CASH_HUNT':
      // The board is shuffled, so any pick is a uniformly random tile.
      return fromWeights(CASH_HUNT_TILES)
    case 'PACHINKO':
      return pachinkoDistribution()
    case 'CRAZY_TIME':
      return crazyWheelDistribution()
    default:
      return new Map([[spotConfig(spot).multiplier, 1]])
  }
}

export interface SpotReturn {
  spot: CrazySpot
  /** Probability the wheel stops on the spot. */
  hit: number
  /** Return to player, top slot and cap included. */
  rtp: number
}

export function spotReturns(): SpotReturn[] {
  const boost = fromWeights(TOP_SLOT_MULTIPLIERS)
  return CRAZY_SPOTS.map(({ spot }) => {
    const hit = WHEEL_ORDER.filter((segment) => segment === spot).length / SEGMENT_COUNT
    const reel = TOP_SLOT_SPOTS.reduce((sum, [, weight]) => sum + weight, 0)
    const match = TOP_SLOT_SPOTS.find(([item]) => item === spot)![1] / reel
    let expected = 0
    for (const [base, p] of baseDistribution(spot)) {
      let boosted = 0
      for (const [multiplier, q] of boost) boosted += q * Math.min(MAX_MULTIPLIER, base * multiplier)
      expected += p * (match * boosted + (1 - match) * Math.min(MAX_MULTIPLIER, base))
    }
    // A winning stake also comes back.
    return { spot, hit, rtp: hit * (expected + 1) }
  })
}
