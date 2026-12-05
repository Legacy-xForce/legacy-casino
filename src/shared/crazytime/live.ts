/**
 * Crazy Time as the casino server runs it (`../wheel.ts`). Cash Hunt and Crazy
 * Time rounds wait for their backers' picks: they spin with the bonus withheld.
 */
import type { WheelBetResult, WheelOpenMessage, WheelOutcome, WheelSpinMessage, WheelStateMessage } from '../wheel'
import type { BonusOutcome, BonusPick } from './bonus'
import type { CrazyBet, CrazySpot } from './config'
import type { CrazyRoundPayload, Settlement } from './resolve'

/** `CRAZY_BET`, inside a round: more chips on a spot. */
export interface CrazyBetData {
  spot: CrazySpot
  amount: number
}

export type CrazyBetResult = WheelBetResult

/** `CRAZY_PICK`, inside a round, until `pickDeadline`; the last one counts. */
export interface CrazyPickData {
  pick: BonusPick
}

export type CrazyOpenMessage = WheelOpenMessage<CrazyBet>

export interface CrazyOutcomeMessage extends WheelOutcome<Settlement> {
  bonus: BonusOutcome | null
}

/** `payload.bonus` is null while picks are open. */
export type CrazySpinMessage = WheelSpinMessage<CrazyBet, CrazyRoundPayload, CrazyOutcomeMessage>

/** `GET /api/v1/games/crazy-time`. */
export interface CrazyStateMessage extends WheelStateMessage<CrazyBet, CrazySpinMessage, CrazySpot> {
  /** The member's own pick in a window still open. */
  pick: BonusPick | null
}
