/** The rules both sides run, from the web app's `src/client/src/shared/` (no Vue, no three). */
export { canBailout, currentStreak, dailyClaim, FAUCETS, romeDay } from '../../client/src/shared/economy.ts'
export { LIQUIDITY, only, prices, saleProceeds, sharesForChips } from '../../client/src/shared/markets/lmsr.ts'
export {
  MARKET_RULES,
  bettors,
  buyBlocker,
  canDispute,
  cancellationDeltas,
  juryFor,
  resolverAt,
  tallyVotes,
  tradingBlocker,
  type MarketTrade,
  type TradingMarket,
} from '../../client/src/shared/markets/rules.ts'
export type {
  ApiMarket,
  MarketBuyData,
  MarketCommentData,
  MarketCreateData,
  MarketDeclareData,
  MarketRefData,
  MarketSellData,
  MarketTradeResult,
  MarketVoteData,
  MarketsMessage,
} from '../../client/src/shared/markets/live.ts'
export type {
  ApiClaim,
  ApiLeaderboard,
  ApiLedgerPage,
  ApiMe,
  ApiMember,
  ApiRoundRecord,
  ApiSnapshot,
  ApiStreamTicket,
} from '../../client/src/shared/api.ts'
export type { LiveAck, LiveBye, LiveHello, LiveIntent, SpinIntentData, SpinIntentResult } from '../../client/src/shared/live.ts'
export { createRngFromUint32, type Rng } from '../../client/src/shared/rng.ts'
export { MAX_MULTIPLIER as CRAZY_MAX_MULTIPLIER, type CrazySpot } from '../../client/src/shared/crazytime/config.ts'
export { buyBonus, spin } from '../../client/src/shared/explosivo/spin.ts'
export { configFingerprint, EXPLOSIVO_CONFIG } from '../../client/src/shared/explosivo/config.ts'
export type { RoundOutcome } from '../../client/src/shared/explosivo/types.ts'
export {
  createRoundPayload,
  needsPick,
  resolveRound,
  settleRound as settleCrazy,
  type CrazyRound,
  type CrazyRoundPayload,
  type Settlement as CrazySettlement,
} from '../../client/src/shared/crazytime/resolve.ts'
export { isValidPick, type BonusPick } from '../../client/src/shared/crazytime/bonus.ts'
export { CRAZY_SPOTS, TIMING as CRAZY_TIMING, type CrazyBet } from '../../client/src/shared/crazytime/config.ts'
export type { CrazyBetData, CrazyOutcomeMessage, CrazyPickData, CrazyStateMessage } from '../../client/src/shared/crazytime/live.ts'
export {
  createRoundPayload as createRoulettePayload,
  resolveRound as resolveRoulette,
  settleRound as settleRoulette,
  type RouletteRound,
  type RouletteRoundPayload,
  type RouletteSettlement,
} from '../../client/src/shared/roulette/resolve.ts'
export {
  betExists,
  MAX_BET as ROULETTE_MAX_BET,
  MIN_BET as ROULETTE_MIN_BET,
  TIMING as ROULETTE_TIMING,
  type Pocket,
  type RouletteBet,
} from '../../client/src/shared/roulette/config.ts'
export type { RouletteBetData, RouletteStateMessage } from '../../client/src/shared/roulette/live.ts'
export type { WheelBetResult, WheelOpenMessage, WheelSpinMessage, WheelStateMessage } from '../../client/src/shared/wheel.ts'
export { BlackjackRound } from '../../client/src/shared/blackjack/engine.ts'
export { BLACKJACK_RULES, visibleValue } from '../../client/src/shared/blackjack/rules.ts'
export type { BlackjackEvent, BlackjackMove } from '../../client/src/shared/blackjack/events.ts'
export type {
  BlackjackActData,
  BlackjackBetData,
  BlackjackBoard,
  BlackjackInsureData,
  BlackjackResult,
  BlackjackSitData,
  BlackjackTurn,
  BlackjackUpdate,
} from '../../client/src/shared/blackjack/live.ts'
export { Shoe } from '../../client/src/shared/cards.ts'
export { POKER_RULES } from '../../client/src/shared/poker/rules.ts'
export { PokerHand, redactEvent, visibleHole } from '../../client/src/shared/poker/engine.ts'
export { show, type CardData } from '../../client/src/shared/cards.ts'
export type { PokerActionType, PokerEvent, Street } from '../../client/src/shared/poker/events.ts'
export type {
  PokerActData,
  PokerBoard,
  PokerChipsMessage,
  PokerHandRecord,
  PokerHistoryMessage,
  PokerJoinData,
  PokerJoinResult,
  PokerStateMessage,
  PokerTableData,
  PokerTurn,
  PokerUpdate,
} from '../../client/src/shared/poker/live.ts'
export {
  CHAT_BODY_MAX,
  CHAT_ROOM,
  type ApiActivityEvent,
  type ApiActivityList,
  type ApiChatMessage,
  type ApiChatPage,
  type ApiPresence,
  type ChatSendData,
  type PresenceSetData,
} from '../../client/src/shared/social.ts'
