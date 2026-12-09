/** Table rules (PLAN.md §7.4). */
export const POKER_RULES = {
  smallBlind: 5,
  bigBlind: 10,
  buyIn: 1000,
  minBuyIn: 400,
  maxBuyIn: 2000,
  seats: 10,
  /** Hands in a row let run out of time before the seat sits out. */
  missedHands: 3,
  /** Per action at 3+ players; heads-up gets longer. */
  actionMs: 10_000,
  headsUpActionMs: 15_000,
} as const
