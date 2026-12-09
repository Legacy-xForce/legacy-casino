/**
 * Esqueleto Explosivo — presenter contract: what `useExplosivoStore().channel` plays
 * and what `useExplosivoStore().snapshot` holds. Pure: no Vue, no three.
 *
 * One round is queued as one run of events (so a single `channel.skip()` drops the
 * rest of it), always in this order, optional ones only when they apply:
 *
 *   for every spin (the paid spin, then each free spin):
 *     SPIN_START             a fresh grid drops in
 *     for every avalanche
 *       CASCADE              clusters light up and burst; the step's win is added
 *       BLAST                every wild showing explodes, clearing the cells around it
 *       WILD                 a new Explosivo Wild appears where a calavera cluster was
 *       DROP                 survivors slide down, new tiles enter from above; multiplier advances
 *     UPGRADE                free spins: the wild meter filled, multipliers double
 *     FREE_SPINS             3+ scatters (trigger) or 2+ during the feature (retrigger)
 *     RESULT                 the spin's win; `roundComplete` on the last spin of the round
 *
 * The snapshot already holds the final state while these play (outcome first); the
 * store only reveals the balance and the result text after the last event resolved.
 * Every event carries `roundId` and `startedAt` (ms epoch of the decision), so a late
 * joiner can seek with `startOffsetMs = now - startedAt`.
 * Grids are `grid[col][row]`, row 0 at the top. Amounts are chips.
 */
import { EXPLOSIVO_CONFIG, ladderFor, PAY_UNITS_PER_STAKE, type ExplosivoConfig } from './config'
import { winTier } from './spin'
import type { CascadeStep, Cluster, Grid, HoleGrid, Position, RoundOutcome, TileEntry, TileFall, WinTier } from './types'

interface EventBase {
  roundId: string
  startedAt: number
  /** 0 = paid spin, then 1, 2, ... */
  spinIndex: number
  free: boolean
}

export interface SpinStartEvent extends EventBase {
  type: 'SPIN_START'
  bet: number
  ante: boolean
  /** Chips charged for this spin (0 for a free spin). */
  cost: number
  grid: Grid
  /** Ladder in use and the position this spin starts on. */
  ladder: readonly number[]
  ladderIndex: number
  multiplier: number
  /** Meter level and wilds collected going into this spin. */
  level: number
  meterWilds: number
  /** Free spins left once this one has started (excludes anything it will award). */
  freeSpinsLeft: number
  /** Round win before this spin. */
  roundWin: number
}

export interface CascadeEvent extends EventBase {
  type: 'CASCADE'
  stepIndex: number
  /** The whole step, for presenters that animate it in one go. */
  step: CascadeStep
  grid: Grid
  clusters: Cluster[]
  /** The skulls that burst. Wilds in the clusters stay lit until their BLAST. */
  removed: Position[]
  multiplier: number
  /** Step win (cluster pays × multiplier) and round win after it. */
  win: number
  roundWin: number
  capped: boolean
}

export interface WildEvent extends EventBase {
  type: 'WILD'
  stepIndex: number
  positions: Position[]
  /** Grid after the bursts with the new wilds in place (holes are null). */
  holes: HoleGrid
}

export interface BlastEvent extends EventBase {
  type: 'BLAST'
  stepIndex: number
  /** Grid before the explosions (holes where this avalanche's clusters already burst). */
  grid: HoleGrid
  /** The wilds that explode. */
  positions: Position[]
  /** Every cell the explosions clear, the wilds included. */
  removed: Position[]
  /** Free spins: wilds collected including these ones (0 in the base game). */
  meterWilds: number
}

export interface DropEvent extends EventBase {
  type: 'DROP'
  stepIndex: number
  holes: HoleGrid
  falls: TileFall[]
  entries: TileEntry[]
  /** Grid at rest after the drop. */
  grid: Grid
  /** Meter after advancing. */
  ladderIndex: number
  multiplier: number
}

export interface UpgradeEvent extends EventBase {
  type: 'UPGRADE'
  /** The meter level reached; `ladder` applies from the next spin. */
  level: number
  ladder: readonly number[]
  meterWilds: number
  /** Free spins the upgrade added, and what is left with them. */
  awarded: number
  freeSpinsLeft: number
}

export interface FreeSpinsEvent extends EventBase {
  type: 'FREE_SPINS'
  retrigger: boolean
  awarded: number
  /** Free spins left after the award. */
  freeSpinsLeft: number
  /** Free spins awarded in the round so far. */
  totalAwarded: number
  scatters: Position[]
}

export interface ResultEvent extends EventBase {
  type: 'RESULT'
  /** This spin's win and the round's win so far, in chips. */
  win: number
  roundWin: number
  /** roundWin / bet. */
  roundMultiplier: number
  /** Tier of the round win so far (the round's tier on the last RESULT). */
  tier: WinTier
  capped: boolean
  freeSpinsLeft: number
  /** The last event of the round: the store reveals the balance after it. */
  roundComplete: boolean
  final: Grid
}

export type SpinEvent = SpinStartEvent | CascadeEvent | WildEvent | BlastEvent | DropEvent | UpgradeEvent | FreeSpinsEvent | ResultEvent
export type SpinEventType = SpinEvent['type']

/** Resting state a presenter can `sync` to. During a round it is already the final state. */
export interface ExplosivoSnapshot {
  roundId: string | null
  bet: number
  ante: boolean
  /** Grid at rest (the last spin's final grid). */
  grid: Grid
  /** Ladder at rest: the base ladder's start, since a round always ends back in the base game. */
  ladder: readonly number[]
  ladderIndex: number
  multiplier: number
  freeSpinsLeft: number
  /** Last round's total win in chips (0 before the first round). */
  lastWin: number
  lastTier: WinTier
  /** True while the store is waiting for the presentation of a round to finish. */
  presenting: boolean
}

export function chips(units: number, bet: number): number {
  return (bet * units) / PAY_UNITS_PER_STAKE
}

export function roundEvents(round: RoundOutcome, startedAt: number, config: ExplosivoConfig = EXPLOSIVO_CONFIG): SpinEvent[] {
  const events: SpinEvent[] = []
  const { roundId, bet } = round
  let totalAwarded = 0
  let collected = 0
  round.spins.forEach((result, position) => {
    const base: EventBase = { roundId, startedAt, spinIndex: result.index, free: result.free }
    const ladder = ladderFor(result.level, config)
    const before = result.roundWin - result.win
    // Spins left before this one awards anything.
    const left = result.freeSpinsLeft - result.freeSpinsAwarded - (result.upgrade?.freeSpins ?? 0)
    events.push({
      ...base,
      type: 'SPIN_START',
      bet,
      ante: round.ante,
      cost: result.free ? 0 : round.cost,
      grid: result.grid,
      ladder,
      ladderIndex: 0,
      multiplier: ladder[0]!,
      level: result.level,
      meterWilds: collected,
      freeSpinsLeft: left,
      roundWin: chips(before, bet),
    })
    for (const step of result.steps) {
      const blasted = new Set(step.blasted.map(({ col, row }) => `${col}:${row}`))
      const burst = step.removed.filter(({ col, row }) => !blasted.has(`${col}:${row}`))
      if (step.clusters.length) {
        events.push({
          ...base,
          type: 'CASCADE',
          stepIndex: step.index,
          step,
          grid: step.grid,
          clusters: step.clusters,
          removed: burst,
          multiplier: step.multiplier,
          win: chips(step.win, bet),
          roundWin: chips(step.roundWin, bet),
          capped: step.capped,
        })
      }
      if (step.detonated.length) {
        if (result.free) collected += step.detonated.length
        const gone = new Set(burst.map(({ col, row }) => `${col}:${row}`))
        events.push({
          ...base,
          type: 'BLAST',
          stepIndex: step.index,
          grid: step.grid.map((column, col) => column.map((symbol, row) => (gone.has(`${col}:${row}`) ? null : symbol))),
          positions: step.detonated,
          removed: step.blasted,
          meterWilds: collected,
        })
      }
      if (step.wilds.length) {
        events.push({ ...base, type: 'WILD', stepIndex: step.index, positions: step.wilds, holes: step.holes })
      }
      events.push({
        ...base,
        type: 'DROP',
        stepIndex: step.index,
        holes: step.holes,
        falls: step.falls,
        entries: step.entries,
        grid: step.after,
        ladderIndex: step.nextLadderIndex,
        multiplier: ladder[step.nextLadderIndex]!,
      })
    }
    if (result.upgrade) {
      totalAwarded += result.upgrade.freeSpins
      events.push({
        ...base,
        type: 'UPGRADE',
        level: result.upgrade.level,
        ladder: ladderFor(result.upgrade.level, config),
        meterWilds: Math.min(result.meterWilds, config.meter.levels * config.meter.wildsPerLevel),
        awarded: result.upgrade.freeSpins,
        freeSpinsLeft: left + result.upgrade.freeSpins,
      })
    }
    if (result.freeSpinsAwarded > 0) {
      totalAwarded += result.freeSpinsAwarded
      events.push({
        ...base,
        type: 'FREE_SPINS',
        retrigger: result.free,
        awarded: result.freeSpinsAwarded,
        freeSpinsLeft: result.freeSpinsLeft,
        totalAwarded,
        scatters: result.scatters,
      })
    }
    const roundMultiplier = result.roundWin / PAY_UNITS_PER_STAKE
    events.push({
      ...base,
      type: 'RESULT',
      win: chips(result.win, bet),
      roundWin: chips(result.roundWin, bet),
      roundMultiplier,
      tier: winTier(roundMultiplier, config),
      capped: result.capped,
      freeSpinsLeft: result.freeSpinsLeft,
      roundComplete: position === round.spins.length - 1,
      final: result.final,
    })
  })
  return events
}
