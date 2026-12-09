/** Roulette as the casino server runs it (`../wheel.ts`). */
import type { WheelBetResult, WheelOpenMessage, WheelOutcome, WheelSpinMessage, WheelStateMessage } from '../wheel'
import type { Pocket, RouletteBet } from './config'
import type { RouletteRoundPayload, RouletteSettlement } from './resolve'

/** `ROULETTE_BET`, inside a round: more chips on a bet of the felt. */
export interface RouletteBetData {
  key: string
  amount: number
}

export type RouletteBetResult = WheelBetResult

export type RouletteOpenMessage = WheelOpenMessage<RouletteBet>
export type RouletteOutcomeMessage = WheelOutcome<RouletteSettlement>
/** The wheel is settled as it starts to turn: the outcome is always there. */
export type RouletteSpinMessage = WheelSpinMessage<RouletteBet, RouletteRoundPayload, RouletteOutcomeMessage>
/** `GET /api/v1/games/roulette`. */
export type RouletteStateMessage = WheelStateMessage<RouletteBet, RouletteSpinMessage, Pocket>
