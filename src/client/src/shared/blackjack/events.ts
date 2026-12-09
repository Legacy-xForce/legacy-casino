/**
 * Blackjack presenter contract: the events a store plays through its
 * StageChannel and the snapshot a scene can `sync` to.
 *
 * Secrecy: the dealer hole card is `{ id, hidden: true }` in every event and
 * snapshot until `hole-revealed`. Card ids are draw counters and carry no rank
 * or suit. The shoe itself never appears.
 *
 * Order of one round (seats in index order, 0 = dealer's left / first base):
 *
 *   shuffle?            new shoe, only between rounds
 *   round-start
 *   bet-placed × seats  chips go into each betting circle
 *   card-dealt × 2 per seat + dealer up + dealer hole (hidden), dealing order
 *   insurance-offered / insurance   only when the up-card is an ace, per seat
 *   hand-settled (even-money)       a natural that accepted even money
 *   peek                up-card ace or ten-value
 *     -> dealer natural: hole-revealed, dealer-done, insurance-settled, hand-settled, round-end
 *   insurance-settled   lost insurance is collected after a clean peek
 *   turn                whose decision it is (seat + hand), with timeout
 *     hit:    card-dealt [hand-done when bust or 21]
 *     stand:  hand-done
 *     double: double, card-dealt, hand-done
 *     split:  split, card-dealt (to the first hand), ... each split hand gets
 *             its second card (card-dealt) when its turn starts
 *   hole-revealed, card-dealt (dealer) × n, dealer-done
 *   hand-settled × hands   chips collected (lose/bust) or paid (win/blackjack/push)
 *   round-end           totals; the store applies the visible balance after this
 *   table-cleared       cards and chips leave the felt
 */
import type { CardData, SeenCard } from '../cards'
import type { BlackjackMove } from './strategy'

export type { BlackjackMove }

export type HandEndReason =
  'stand' | 'bust' | 'twenty-one' | 'blackjack' | 'doubled' | 'split-aces' | 'timeout' | 'even-money' | 'dealer-blackjack'

export type HandOutcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust' | 'even-money'

export type BlackjackEvent =
  /** The shoe was reshuffled before this round. */
  | { type: 'shuffle'; cards: number }
  | { type: 'round-start'; roundId: string; handNo: number; seats: number[] }
  /** Chips placed in a betting circle. `total` is the stake now on that hand. */
  | { type: 'bet-placed'; seat: number; handId: string; amount: number; total: number }
  /** A card from the shoe to a player hand (always face up). `total`/`soft` after the card. */
  | { type: 'card-dealt'; to: 'seat'; seat: number; handId: string; handIndex: number; card: CardData; total: number; soft: boolean }
  /** A card to the dealer. The hole card is `{ id, hidden: true }`. `visibleTotal` counts face-up cards only. */
  | { type: 'card-dealt'; to: 'dealer'; card: SeenCard; hole: boolean; visibleTotal: number }
  /** Dealer shows an ace: this seat may insure for `amount` (or take even money with a natural). */
  | { type: 'insurance-offered'; seat: number; amount: number; evenMoney: boolean; timeoutMs: number }
  | { type: 'insurance'; seat: number; taken: boolean; amount: number; evenMoney: boolean; auto: boolean }
  /** Dealer checked the hole card. Nothing about it is revealed unless `blackjack`. */
  | { type: 'peek'; blackjack: boolean }
  /** Decision moves to this seat/hand. `legal` lists what the player may do. */
  | { type: 'turn'; seat: number; handId: string; handIndex: number; timeoutMs: number; legal: BlackjackMove[] }
  /** Extra stake equal to the original bet; one card follows. */
  | { type: 'double'; seat: number; handId: string; amount: number; bet: number }
  /**
   * The second card of `handId` slides into a new hand with its own equal bet.
   * Hands after `handIndex` shift right by one.
   */
  | {
      type: 'split'
      seat: number
      handId: string
      handIndex: number
      newHandId: string
      newHandIndex: number
      movedCardId: string
      bet: number
    }
  | { type: 'hand-done'; seat: number; handId: string; reason: HandEndReason; total: number; auto: boolean }
  | { type: 'hole-revealed'; card: CardData; total: number; soft: boolean }
  | { type: 'dealer-done'; total: number; bust: boolean; blackjack: boolean }
  /** `paid` is the total returned (stake + 2:1), 0 when the insurance is collected. */
  | { type: 'insurance-settled'; seat: number; amount: number; paid: number }
  /**
   * Settlement of one hand. `paid` is the total returned to the player including
   * the stake (0 = chips collected). `net = paid - bet`.
   */
  | { type: 'hand-settled'; seat: number; handId: string; outcome: HandOutcome; bet: number; paid: number; net: number }
  /** Per-seat totals for the round. The visible balance is applied after this plays. */
  | { type: 'round-end'; roundId: string; results: { seat: number; staked: number; paid: number; net: number }[] }
  | { type: 'table-cleared' }

export type BlackjackPhase = 'WAITING_FOR_BETS' | 'DEALING' | 'INSURANCE' | 'PLAYER_TURNS' | 'DEALER_TURN' | 'PAYOUT'

export interface BlackjackHandView {
  id: string
  cards: CardData[]
  bet: number
  doubled: boolean
  fromSplit: boolean
  splitAces: boolean
  total: number
  soft: boolean
  /** playing = may still act; done = finished acting, awaiting settlement. */
  status: 'waiting' | 'playing' | 'done' | 'settled'
  endReason?: HandEndReason
  outcome?: HandOutcome
  paid?: number
}

export interface BlackjackSeatView {
  seat: number
  playerId?: string
  name: string
  isYou: boolean
  connected: boolean
  /** In this round. */
  playing: boolean
  /** Chips the viewer sees (your stack waits for the settlement animation). */
  stack: number
  hands: BlackjackHandView[]
  insurance: number
  insuranceDecided: boolean
  /** Bet that will be placed next round. Doubles and splits never change it. */
  baseBet: number
}

export interface BlackjackSnapshot {
  roundId: string
  handNo: number
  phase: BlackjackPhase
  seats: BlackjackSeatView[]
  dealer: {
    /** The hole card is `{ id, hidden: true }` until revealed. */
    cards: SeenCard[]
    holeRevealed: boolean
    /** Total of the face-up cards. */
    visibleTotal: number
    soft: boolean
    bust: boolean
  }
  /** Whose decision it is, if anyone's. */
  turn?: { seat: number; handId?: string; handIndex?: number; kind: 'play' | 'insurance'; deadline: number }
  /** Your legal moves right now (empty unless it is your turn and nothing is animating). */
  legal: BlackjackMove[]
  shoe: { remaining: number; size: number; cutCard: number }
  /** Short result line for you after settlement. */
  result: string
}
