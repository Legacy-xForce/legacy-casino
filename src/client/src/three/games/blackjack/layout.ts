/**
 * Where things sit on the hero blackjack table (local = world; the table stands at
 * the origin, players on +Z, the dealer on -Z, first base at +X). Pure maths.
 */
import { Vector3 } from 'three'

export const FELT_Y = 0.78
export const TABLE_R = 1.08
export const TABLE_BACK = 0.24
export const SEATS = 5

/** Betting circle radius on the felt, and where a hand's cards start. */
const CIRCLE_R = 0.79
const CARDS_R = 0.6
const INSURANCE_R = 0.47
const HAND_GAP = 0.1

export const SHOE = { x: 0.53, z: -0.07, yaw: 0.5 }
export const DISCARD = { x: -0.53, z: -0.09, yaw: -0.35 }
export const RACK = { x: 0, z: -0.145 }
export const DEALER_Z = 0.07
const CARD_STEP = 0.071

export interface SeatFrame {
  angle: number
  /** Unit vector from the table centre out to the seat. */
  out: Vector3
  /** The player's right, seen from the seat. */
  right: Vector3
  circle: Vector3
  cards: Vector3
  insurance: Vector3
  /** On the rail, where the player's chips come from. */
  edge: Vector3
  /** Card yaw so faces read from the seat. */
  yaw: number
}

export function seatFrame(seat: number): SeatFrame {
  const angle = Math.PI * (0.16 + (0.68 * seat) / (SEATS - 1))
  const out = new Vector3(Math.cos(angle), 0, Math.sin(angle))
  const right = new Vector3(Math.sin(angle), 0, -Math.cos(angle))
  const at = (r: number, y = FELT_Y) => new Vector3(out.x * r, y, out.z * r)
  return {
    angle,
    out,
    right,
    circle: at(CIRCLE_R),
    cards: at(CARDS_R),
    insurance: at(INSURANCE_R),
    edge: at(TABLE_R + 0.02, FELT_Y + 0.05),
    yaw: Math.PI / 2 - angle,
  }
}

export const SEAT_FRAMES = Array.from({ length: SEATS }, (_, i) => seatFrame(i))

/** Offset of hand `index` of `count` along the seat's right. */
export function handOffset(index: number, count: number): number {
  return (index - (count - 1) / 2) * HAND_GAP
}

export interface CardSpot {
  x: number
  y: number
  z: number
  yaw: number
}

/** Card `k` of a player's hand: a staggered column climbing toward the dealer. */
export function handCard(seat: number, hand: number, hands: number, k: number, sideways: boolean): CardSpot {
  const f = SEAT_FRAMES[seat]!
  const shift = handOffset(hand, hands)
  const base = f.cards.clone().addScaledVector(f.right, shift)
  if (sideways) {
    // A doubled card lies across the hand, a little further in.
    base.addScaledVector(f.right, 0.006).addScaledVector(f.out, -(0.03 + k * 0.016))
    return { x: base.x, y: FELT_Y + k * 0.0006, z: base.z, yaw: f.yaw + Math.PI / 2 }
  }
  base.addScaledVector(f.right, k * 0.016).addScaledVector(f.out, -k * 0.021)
  return { x: base.x, y: FELT_Y + k * 0.0006, z: base.z, yaw: f.yaw }
}

/** Where a hand's total badge hangs: on the player's side of the cards. */
export function handBadge(seat: number, hand: number, hands: number): Vector3 {
  const f = SEAT_FRAMES[seat]!
  return f.cards
    .clone()
    .addScaledVector(f.right, handOffset(hand, hands))
    .addScaledVector(f.out, 0.075)
    .setY(FELT_Y + 0.004)
}

/** The bet circle spot for a hand (split hands share the circle, side by side). */
export function handBet(seat: number, hand: number, hands: number): Vector3 {
  const f = SEAT_FRAMES[seat]!
  return f.circle.clone().addScaledVector(f.right, handOffset(hand, hands) * 0.9)
}

/** Dealer card `k`: up card, hole card, then hits laid out to the dealer's right (−X). */
export function dealerCard(k: number): CardSpot {
  return { x: (0.5 - k) * CARD_STEP, y: FELT_Y, z: DEALER_Z, yaw: 0 }
}

export const DEALER_BADGE = new Vector3(0, FELT_Y + 0.004, DEALER_Z + 0.105)

/** The shoe's mouth, where dealt cards appear. */
export const SHOE_MOUTH = new Vector3(SHOE.x - 0.1, FELT_Y + 0.035, SHOE.z + 0.05)
export const DISCARD_TOP = new Vector3(DISCARD.x, FELT_Y + 0.02, DISCARD.z)
export const RACK_TOP = new Vector3(RACK.x, FELT_Y + 0.035, RACK.z)
