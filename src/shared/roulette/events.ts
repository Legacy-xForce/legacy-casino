/**
 * What `useRouletteStore().channel` plays and what its `snapshot` holds.
 *
 *   spin     wheel and ball turn together. Angle = wheelAngle(event.spin, t).
 *   payout   the pocket and every winning bet are revealed; chips land in the
 *            wallet only after this event resolves.
 *
 * The winning pocket lives in the payload from the start (the server knows it),
 * but the DOM never names it before the payout event. Presenters may seek by
 * `startOffsetMs`.
 */
import type { Pocket, RouletteBet } from './config'
import type { RouletteSettlement } from './resolve'
import type { WheelSpin } from './wheel'

export type * from './config'
export type { RouletteRound, RouletteSettlement } from './resolve'
export type { WheelSpin } from './wheel'

export type RoulettePhase = 'betting' | 'spinning' | 'payout'

export type WinTier = 'none' | 'small' | 'big' | 'huge'

export interface RouletteRoundView {
  roundId: string
  startedAt: number
  durationMs: number
  winningSegment: number
  winningPocket: Pocket
  spin: WheelSpin
}

export interface RouletteResult {
  roundId: string
  winningSegment: number
  winningPocket: Pocket
  /** Your total returned chips across your winning bets. */
  won: number
  /** Your stake on the winning bets. */
  stake: number
  /** Highest total-return multiplier you hit; 0 when you won nothing. */
  multiplier: number
  winners: RouletteSettlement[]
}

export interface RouletteSnapshot {
  phase: RoulettePhase
  roundId: string
  countdown: number
  /** Resting wheel angle (target angle while a spin is decided). */
  angle: number
  /** Null before the first round; stays set through the next betting phase. */
  round: RouletteRoundView | null
  bets: RouletteBet[]
  /** Winning pockets, newest first. */
  history: Pocket[]
  lastResult: RouletteResult | null
}

export type RouletteEvent =
  | {
      type: 'spin'
      roundId: string
      startedAt: number
      spin: WheelSpin
      winningSegment: number
      winningPocket: Pocket
      bets: RouletteBet[]
    }
  | {
      type: 'payout'
      roundId: string
      winningSegment: number
      winningPocket: Pocket
      /** One entry per winning bet, from all players. */
      winners: RouletteSettlement[]
      /** All stakes of the round, so losing chips can be swept away. */
      bets: RouletteBet[]
      /** Yours. */
      won: number
      stake: number
      tier: WinTier
    }
