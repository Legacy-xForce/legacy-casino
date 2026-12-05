/** The rules both sides run, from the web app's `src/shared/` (no Vue, no three). */
export { canBailout, currentStreak, dailyClaim, FAUCETS, romeDay } from '../../src/shared/economy.ts'
export { saleProceeds } from '../../src/shared/markets/lmsr.ts'
export type {
  ApiClaim,
  ApiLeaderboard,
  ApiLedgerPage,
  ApiMe,
  ApiMember,
  ApiRoundRecord,
  ApiSnapshot,
  ApiStreamTicket,
} from '../../src/shared/api.ts'
export type { LiveAck, LiveBye, LiveHello, LiveIntent, SpinIntentData, SpinIntentResult } from '../../src/shared/live.ts'
export { createRngFromUint32, type Rng } from '../../src/shared/rng.ts'
export { MAX_MULTIPLIER as CRAZY_MAX_MULTIPLIER, type CrazySpot } from '../../src/shared/crazytime/config.ts'
export { buyBonus, spin } from '../../src/shared/explosivo/spin.ts'
export { configFingerprint, EXPLOSIVO_CONFIG } from '../../src/shared/explosivo/config.ts'
export type { RoundOutcome } from '../../src/shared/explosivo/types.ts'
export {
  createRoundPayload,
  needsPick,
  resolveRound,
  settleRound as settleCrazy,
  type CrazyRound,
  type CrazyRoundPayload,
} from '../../src/shared/crazytime/resolve.ts'
export { isValidPick, type BonusPick } from '../../src/shared/crazytime/bonus.ts'
export { CRAZY_SPOTS, TIMING, type CrazyBet } from '../../src/shared/crazytime/config.ts'
export type {
  CrazyBetData,
  CrazyBetResult,
  CrazyOpenMessage,
  CrazyOutcomeMessage,
  CrazyPickData,
  CrazySpinMessage,
  CrazyStateMessage,
} from '../../src/shared/crazytime/live.ts'
