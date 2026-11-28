/**
 * Esqueleto Explosivo — presenter contract: what `useExplosivoStore().channel` plays
 * and what `useExplosivoStore().snapshot` holds. Pure: no Vue, no three.
 *
 * One round is queued as one run of events (so a single `channel.skip()` drops the
 * rest of it), always in this order, optional ones only when they apply:
 *
 *   for every spin (the paid spin, then each free spin):
 *     SPIN_START             a fresh grid drops in
 *     for every winning resolution:
 *       CASCADE              clusters light up and explode; the step's win is added
 *       WILD                 Explosivo Wilds appear where calavera clusters were
 *       DROP                 survivors slide down, new tiles enter from above; meter advances
 *     FREE_SPINS             3+ scatters (trigger) or 2+ during the feature (retrigger)
 *     RESULT                 the spin's win; `roundComplete` on the last spin of the round
 *
 * The snapshot already holds the final state while these play (outcome first); the
 * store only reveals the balance and the result text after the last event resolved.
 * Every event carries `roundId` and `startedAt` (ms epoch of the decision), so a late
 * joiner can seek with `startOffsetMs = now - startedAt`.
 * Grids are `grid[col][row]`, row 0 at the top. Amounts are chips.
 */
import { EXPLOSIVO_CONFIG, PAY_UNITS_PER_STAKE, type ExplosivoConfig } from './config'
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
  /** Grid after the explosion with the new wilds in place (holes are null). */
  holes: HoleGrid
  /** Extra ladder steps this adds to the next resolution. */
  bonusSteps: number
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

export type SpinEvent = SpinStartEvent | CascadeEvent | WildEvent | DropEvent | FreeSpinsEvent | ResultEvent
export type SpinEventType = SpinEvent['type']

/** Resting state a presenter can `sync` to. During a round it is already the final state. */
export interface ExplosivoSnapshot {
  roundId: string | null
  bet: number
  ante: boolean
  /** Grid at rest (the last spin's final grid). */
  grid: Grid
  /** Meter at rest: the base ladder start, since a round always ends back in the base game. */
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
  round.spins.forEach((result, position) => {
    const base: EventBase = { roundId, startedAt, spinIndex: result.index, free: result.free }
    const ladder = result.free ? config.ladder.free : config.ladder.base
    const before = result.roundWin - result.win
    events.push({
      ...base,
      type: 'SPIN_START',
      bet,
      ante: round.ante,
      cost: result.free ? 0 : round.cost,
      grid: result.grid,
      ladder,
      ladderIndex: result.ladderStart,
      multiplier: ladder[result.ladderStart]!,
      freeSpinsLeft: result.freeSpinsLeft - result.freeSpinsAwarded,
      roundWin: chips(before, bet),
    })
    for (const step of result.steps) {
      events.push({
        ...base,
        type: 'CASCADE',
        stepIndex: step.index,
        step,
        grid: step.grid,
        clusters: step.clusters,
        removed: step.removed,
        multiplier: step.multiplier,
        win: chips(step.win, bet),
        roundWin: chips(step.roundWin, bet),
        capped: step.capped,
      })
      if (step.wilds.length) {
        events.push({
          ...base,
          type: 'WILD',
          stepIndex: step.index,
          positions: step.wilds,
          holes: step.holes,
          bonusSteps: step.wilds.length * config.wilds.ladderBonus,
        })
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
    if (result.freeSpinsAwarded > 0) {
      totalAwarded += result.freeSpinsAwarded
      events.push({
        ...base,
        type: 'FREE_SPINS',
        // A bought feature's opening award is not a retrigger.
        retrigger: result.free && result.index > 0,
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
