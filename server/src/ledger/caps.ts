/** Payout ceilings (PLAN.md §6): a backstop under the rules' own caps, applied by the ledger. */
import type { GameKind } from '../db.ts'
import { CRAZY_MAX_MULTIPLIER, type CrazySpot } from '../shared.ts'

/** Most a bet may win, as a multiple of its stake. */
export const DEFAULT_CEILING = 2_000

const CRAZY_BONUSES: readonly string[] = ['COIN_FLIP', 'CASH_HUNT', 'PACHINKO', 'CRAZY_TIME'] satisfies CrazySpot[]

export const ceilingFor = (game: GameKind, betKey: string) =>
  game === 'CRAZY_TIME' && CRAZY_BONUSES.includes(betKey) ? CRAZY_MAX_MULTIPLIER : DEFAULT_CEILING
