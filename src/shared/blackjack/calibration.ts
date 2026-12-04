/**
 * House edge of the rules in rules.ts, measured offline with `simulateBasicStrategy`
 * (basic strategy, insurance declined, edge as a share of initial bets):
 * 16 seeds (900001 + i·7919, i = 0..15) of 20,000,000 rounds each; the standard
 * error comes from the spread between seeds. A rules change means a new run:
 * see the `calibrate` test in blackjack.test.ts.
 */
export const CALIBRATION = {
  date: '2026-12-04',
  rounds: 320_000_000,
  edge: 0.003627,
  standardError: 0.000049,
  /** Fingerprint of BLACKJACK_RULES at the time of the run. */
  rules:
    '{"decks":6,"penetration":0.75,"blackjackPays":1.5,"dealerHitsSoft17":false,"maxHands":4,"maxAceSplits":2,"doubleAfterSplit":true,"turnMs":15000,"minBet":10,"maxBet":5000,"seats":5}',
}

/** The contract (PLAN.md §7.1). */
export const EDGE_BAND = { min: 0.0035, max: 0.0038 }
