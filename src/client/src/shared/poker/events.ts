/**
 * Poker presenter contract: events played through the store's StageChannel and
 * the snapshot a scene can `sync` to.
 *
 * Secrecy: presenters only ever receive the viewer's projection. Another
 * player's hole card is `{ id, hidden: true }` until that player shows it at
 * showdown; burn cards are always hidden; folded hands are mucked and never
 * shown; undealt cards never appear. Card ids are draw counters for this hand.
 *
 * Order of one hand:
 *   hand-start                  button, blinds, who is in
 *   blind-posted × 2            chips pushed forward (small, big)
 *   hole-dealt × 2 per player   one at a time, clockwise from the small blind
 *   turn / action ...           betting; `action.amount` is chips pushed this action
 *   uncalled-returned?          excess of an uncalled bet goes back to its owner
 *   bets-collected              street bets swept into main + side pots
 *   burn, street                flop (3), turn, river; repeated per street
 *   ... when all but one player are all-in, the remaining streets run out
 *       (burn/street with no turns between)
 *   showdown?                   remaining players show; best five ids per player
 *   pot-awarded × pots          side pots last-to-first, then main; winners and amounts
 *   hand-end                    final stacks
 */
import type { CardData, HiddenCard, SeenCard } from '../cards'
import type { HandCategory } from './evaluator'

export type PokerActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'all-in'

export type Street = 'preflop' | 'flop' | 'turn' | 'river'

export interface PotView {
  amount: number
  eligible: number[]
}

export interface ShownHand {
  seat: number
  cards: CardData[]
  category: HandCategory
  name: string
  /** Ids of the five cards that make the hand (from hole + board). */
  bestIds: string[]
}

export type PokerEvent =
  | {
      type: 'hand-start'
      handId: string
      handNo: number
      button: number
      smallBlindSeat: number
      bigBlindSeat: number
      smallBlind: number
      bigBlind: number
      seats: { seat: number; stack: number }[]
    }
  | { type: 'blind-posted'; seat: number; blind: 'small' | 'big'; amount: number; stack: number; committed: number }
  /** `index` 0 or 1. Hidden unless the card belongs to the viewer. */
  | { type: 'hole-dealt'; seat: number; index: number; card: SeenCard }
  /** Action moves to `seat`. `toCall` is what that seat must add to call. */
  | { type: 'turn'; seat: number; timeoutMs: number; toCall: number; minRaiseTo: number; pot: number }
  /**
   * A player acted. `amount` = chips pushed forward by this action,
   * `committed` = that player's total bet on this street, `stack` = behind.
   */
  | { type: 'action'; seat: number; action: PokerActionType; amount: number; committed: number; stack: number; auto: boolean }
  | { type: 'uncalled-returned'; seat: number; amount: number; stack: number }
  /** Street bets swept into the pots. `pots[0]` is the main pot, the rest side pots. */
  | { type: 'bets-collected'; street: Street; collected: { seat: number; amount: number }[]; pots: PotView[] }
  | { type: 'burn'; card: HiddenCard }
  | { type: 'street'; street: Exclude<Street, 'preflop'>; cards: CardData[]; board: CardData[] }
  | { type: 'showdown'; hands: ShownHand[] }
  /**
   * One pot paid. `bestIds` are the winning five cards of the (first) winner,
   * absent when everyone else folded.
   */
  | {
      type: 'pot-awarded'
      potIndex: number
      amount: number
      eligible: number[]
      winners: { seat: number; amount: number }[]
      handName?: string
      bestIds?: string[]
      uncontested: boolean
    }
  | { type: 'hand-end'; handId: string; stacks: { seat: number; stack: number }[]; winners: number[] }

export type PokerPhase = 'WAITING' | 'PREFLOP' | 'FLOP' | 'TURN' | 'RIVER' | 'SHOWDOWN'

export interface PokerLegal {
  seat: number
  fold: boolean
  check: boolean
  /** 0 when there is nothing to call. Capped at the stack (an all-in call). */
  call: number
  /** 'bet' when nobody has bet this street, otherwise 'raise'. */
  raiseKind: 'bet' | 'raise'
  canRaise: boolean
  /** Raise sizes are "raise to" totals for this street. */
  minRaiseTo: number
  maxRaiseTo: number
  allIn: boolean
  /** Seat's chips behind and street commitment, for the UI. */
  stack: number
  committed: number
}

export interface PokerSeatView {
  seat: number
  playerId?: string
  name: string
  isYou: boolean
  stack: number
  /** Chips in front of the player on this street. */
  committed: number
  inHand: boolean
  folded: boolean
  allIn: boolean
  /** Two cards while in the hand (hidden for others), empty otherwise. */
  cards: SeenCard[]
  lastAction?: PokerActionType
  isButton: boolean
  isWinner: boolean
  won: number
  /** Set after showdown for players who showed. */
  shown?: ShownHand
}

export interface PokerSnapshot {
  tableId: string
  tableName: string
  handId: string
  handNo: number
  phase: PokerPhase
  smallBlind: number
  bigBlind: number
  button: number
  board: CardData[]
  seats: PokerSeatView[]
  /** Collected pots; `pots[0]` is the main pot. */
  pots: PotView[]
  /** Pots plus bets in front of players. */
  potTotal: number
  toAct?: { seat: number; deadline: number; timeoutMs: number }
  /** Your options, only while it is your turn and nothing is animating. */
  legal?: PokerLegal
  yourSeat?: number
  /** Winning five card ids of the last award, for highlighting. */
  winningIds: string[]
  result: string
}
