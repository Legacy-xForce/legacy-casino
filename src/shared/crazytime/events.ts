/**
 * What `useCrazyTimeStore().channel` plays and what its `snapshot` holds.
 *
 * Events of one round, played one after another (the next is only sent when the
 * previous one resolved or was skipped):
 *
 *   spin            wheel and top slot start together. Angle = wheelAngle(event.spin,
 *                   t), t = options.startOffsetMs + time since the presenter began.
 *                   The top slot reels stop at `topSlotStopMs`.
 *   top-slot        the wheel has landed: show whether the top slot applies.
 *   -- bonus segments only --
 *   bonus-intro     transition into the bonus room.
 *   bonus-pick      Cash Hunt / Crazy Time. Show the choice and resolve when the
 *                   intro is done; do not wait for the pick. The store keeps the
 *                   window open until `deadline` (only if `canPick`) and the choice
 *                   is made through `choosePick()` in DOM controls.
 *   one of:
 *     coin-flip           once
 *     cash-hunt-reveal    once
 *     pachinko-drop       once per drop (re-drops after DOUBLE / BONUS)
 *     crazy-spin          once per spin of the flapper wheel
 *   -- every round --
 *   payout          settle up. Chips reach the visible balance after it resolves.
 *
 * Multipliers are the win on the stake (5× pays 5:1; the stake also comes back).
 * `topMultiplier` is 1 when the top slot does not apply; `multiplier` fields
 * already include it and the 20,000× cap.
 * The bonus outcome appears in the snapshot only once picks are closed.
 */
import type { BonusOutcome, BonusPick, CoinColor, CrazyWheelSpin, PachinkoDrop } from './bonus'
import type { BonusKind, CrazyBet, CrazySpot, FlapperColor, PachinkoPocket } from './config'
import type { Settlement, TopSlot } from './resolve'
import type { WheelSpin } from './wheel'

export type * from './bonus'
export type { BonusKind, CrazyBet, CrazySegment, CrazySpot, FlapperColor, PachinkoPocket } from './config'
export type { CrazyRound, CrazyRoundPayload, Settlement, TopSlot } from './resolve'
export type { WheelSpin } from './wheel'

export type CrazyPhase =
  | 'betting'
  | 'spinning'
  | 'top-slot'
  | 'bonus-intro'
  | 'bonus-pick'
  | 'bonus-reveal'
  | 'payout'

export type WinTier = 'none' | 'small' | 'big' | 'huge'

/** Public facts of the current (or last) round; never includes unrevealed results. */
export interface CrazyRoundView {
  roundId: string
  startedAt: number
  durationMs: number
  winningSegment: number
  winningSpot: CrazySpot
  topSlot: TopSlot
  topSlotApplies: boolean
  topMultiplier: number
  /** Wheel angle data for `wheelAngle`. */
  spin: WheelSpin
}

export interface CrazyPickState {
  kind: 'CASH_HUNT' | 'CRAZY_TIME'
  /** Local clock, ms since epoch. */
  deadline: number
  windowMs: number
  /** You have a stake on this bonus. */
  canPick: boolean
  /** Your choice so far; null means one will be drawn for you. */
  selection: BonusPick | null
  open: boolean
}

export interface CrazyResult {
  roundId: string
  winningSegment: number
  winningSpot: CrazySpot
  topSlot: TopSlot
  topSlotApplies: boolean
  /**
   * The multiplier of this round: yours if you backed the spot. Null for a pick
   * bonus you had no stake in.
   */
  multiplier: number | null
  /** Your stake on the winning spot. */
  stake: number
  /** Chips returned to you. */
  won: number
  capped: boolean
  /** Your tile or flapper in a pick bonus. */
  pick: BonusPick | null
  pickedByDefault: boolean
  winners: Settlement[]
}

export interface CrazySnapshot {
  phase: CrazyPhase
  roundId: string
  countdown: number
  /** Resting angle of the main wheel (target angle once a spin is decided). */
  angle: number
  /** Null before the first round. Stays set during the following betting phase. */
  round: CrazyRoundView | null
  /** Revealed bonus outcome, else null. */
  bonus: BonusOutcome | null
  /** Pachinko drops / flapper spins decided so far (1 for coin flip and cash hunt). */
  bonusStep: number
  pick: CrazyPickState | null
  /** Every player's stake per spot, one entry per (user, spot). */
  bets: CrazyBet[]
  /** Newest first. */
  history: CrazySpot[]
  lastResult: CrazyResult | null
}

export type CrazyEvent =
  | {
      type: 'spin'
      roundId: string
      startedAt: number
      spin: WheelSpin
      winningSegment: number
      winningSpot: CrazySpot
      topSlot: TopSlot
      topSlotStopMs: number
      bets: CrazyBet[]
    }
  | {
      type: 'top-slot'
      roundId: string
      topSlot: TopSlot
      winningSpot: CrazySpot
      applies: boolean
      topMultiplier: number
    }
  | { type: 'bonus-intro'; roundId: string; bonus: BonusKind; topMultiplier: number; yourStake: number; bets: CrazyBet[] }
  | {
      type: 'bonus-pick'
      roundId: string
      bonus: 'CASH_HUNT' | 'CRAZY_TIME'
      windowMs: number
      deadline: number
      canPick: boolean
    }
  | {
      type: 'coin-flip'
      roundId: string
      red: number
      blue: number
      winner: CoinColor
      topMultiplier: number
      multiplier: number
      capped: boolean
    }
  | {
      type: 'cash-hunt-reveal'
      roundId: string
      /** Base values of all 108 tiles. */
      tiles: number[]
      topMultiplier: number
      /** One per backer, picks revealed together with the board. */
      picks: Settlement[]
      yourTile: number | null
    }
  | {
      type: 'pachinko-drop'
      roundId: string
      drop: PachinkoDrop
      topMultiplier: number
      final: boolean
      /** Set on the final drop. */
      multiplier: number | null
      capped: boolean
      /** Bucket values to show after this drop (top slot not applied). */
      nextBoard: PachinkoPocket[]
    }
  | {
      type: 'crazy-spin'
      roundId: string
      spin: CrazyWheelSpin
      final: boolean
      topMultiplier: number
      picks: Settlement[]
      yourFlapper: FlapperColor | null
    }
  | {
      type: 'payout'
      roundId: string
      winningSpot: CrazySpot
      winningSegment: number
      multiplier: number | null
      /** Yours. */
      stake: number
      amount: number
      tier: WinTier
      capped: boolean
      /** Backers of the winning spot. */
      winners: Settlement[]
      /** All stakes of the round, so losing chips can be collected. */
      bets: CrazyBet[]
    }
