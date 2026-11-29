/**
 * Where things sit on the ten-seat poker table. Pure maths, table centre at the
 * origin, +Z toward the viewer.
 *
 * The felt is a stadium: two straight sides of `2 * HALF` and two half circles of
 * radius `R`. On a landscape screen it lies along X ('wide'); on a phone it stands
 * along Z ('tall'). Display slot 0 is always bottom centre (your seat) and slots
 * run clockwise, so seats are rotated, never the cards.
 */

export type Orientation = 'wide' | 'tall'

export const FELT_Y = 0.78
export const HALF = 0.6
export const R = 0.64
/** Wooden racetrack outside the felt, and the padded rail outside that. */
export const TRACK = 0.09
export const RAIL_AT = R + TRACK + 0.045
export const RAIL_R = 0.068
export const SLOTS = 10
export const PERIMETER = 4 * HALF + 2 * Math.PI * R
/** Chips are drawn larger than life so stacks read from across the table. */
export const CHIP_SCALE = 1.4
export const CARD_W = 0.063
export const CARD_H = 0.088

export interface Point {
  x: number
  z: number
}

export interface EdgePoint extends Point {
  /** Outward normal. */
  nx: number
  nz: number
}

/** The felt edge `s` metres clockwise from bottom centre. */
export function perimeter(s: number, orientation: Orientation): EdgePoint {
  let u = ((s % PERIMETER) + PERIMETER) % PERIMETER
  const at = (x: number, z: number, nx: number, nz: number): EdgePoint => ({ x, z, nx, nz })
  const arc = Math.PI * R
  if (orientation === 'wide') {
    if (u <= HALF) return at(-u, R, 0, 1)
    u -= HALF
    if (u <= arc) {
      const a = u / R
      return at(-HALF - Math.sin(a) * R, Math.cos(a) * R, -Math.sin(a), Math.cos(a))
    }
    u -= arc
    if (u <= 2 * HALF) return at(-HALF + u, -R, 0, -1)
    u -= 2 * HALF
    if (u <= arc) {
      const a = u / R
      return at(HALF + Math.sin(a) * R, -Math.cos(a) * R, Math.sin(a), -Math.cos(a))
    }
    u -= arc
    return at(HALF - u, R, 0, 1)
  }
  if (u <= arc / 2) {
    const a = u / R
    return at(-Math.sin(a) * R, HALF + Math.cos(a) * R, -Math.sin(a), Math.cos(a))
  }
  u -= arc / 2
  if (u <= 2 * HALF) return at(-R, HALF - u, -1, 0)
  u -= 2 * HALF
  if (u <= arc) {
    const a = u / R
    return at(-Math.cos(a) * R, -HALF - Math.sin(a) * R, -Math.cos(a), -Math.sin(a))
  }
  u -= arc
  if (u <= 2 * HALF) return at(R, -HALF + u, 1, 0)
  u -= 2 * HALF
  const a = u / R
  return at(Math.cos(a) * R, HALF + Math.sin(a) * R, Math.cos(a), Math.sin(a))
}

export interface Sizes {
  board: number
  /** Your hole cards. */
  own: number
  /** Another player's face-down cards. */
  other: number
  /** Another player's cards once shown. */
  shown: number
  deck: number
}

export const SIZES: Record<Orientation, Sizes> = {
  wide: { board: 1.75, own: 1.9, other: 1.3, shown: 1.45, deck: 1.4 },
  tall: { board: 2, own: 2.4, other: 1.5, shown: 1.7, deck: 1.5 },
}

/** A tall table has felt to spare below the board: it leaves room above for a two-line pot. */
export const BOARD_Z: Record<Orientation, number> = { wide: 0.045, tall: 0.12 }
const POT_Z: Record<Orientation, number> = { wide: -0.12, tall: -0.3 }
const DECK: Record<Orientation, Point> = { wide: { x: -0.46, z: 0.045 }, tall: { x: -0.2, z: -0.53 } }
const MUCK: Record<Orientation, Point> = { wide: { x: 0.46, z: 0.045 }, tall: { x: 0.2, z: -0.53 } }

export const deckSpot = (o: Orientation): Point => DECK[o]
export const muckSpot = (o: Orientation): Point => MUCK[o]

/** Which display slot a table seat sits in, so the viewer's seat is slot 0. */
export function slotOf(seat: number, viewer: number | undefined): number {
  return (((seat - (viewer ?? 0)) % SLOTS) + SLOTS) % SLOTS
}

export interface SeatFrame {
  /** The felt edge in front of the seat. */
  edge: EdgePoint
  /** The player's right along the rail. */
  right: Point
  /** Centre of the two hole cards. */
  cards: Point
  /** The chips the player has behind. */
  stack: Point
  /** Chips bet on this street. */
  bet: Point
  /** Dealer button. */
  button: Point
  /** Where the DOM nameplate hangs, out on the rail. */
  plate: Point
}

export function seatFrame(slot: number, orientation: Orientation): SeatFrame {
  const edge = perimeter((slot * PERIMETER) / SLOTS, orientation)
  const right = { x: edge.nz, z: -edge.nx }
  const own = slot === 0
  const tall = orientation === 'tall'
  const inward = (d: number): Point => ({ x: edge.x - edge.nx * d, z: edge.z - edge.nz * d })
  const along = (p: Point, d: number): Point => ({ x: p.x + right.x * d, z: p.z + right.z * d })
  const cards = inward(own && tall ? 0.19 : own ? 0.18 : 0.19)
  // Your bet stays close to your cards, clear of the lettering under the board.
  const bet = inward(own ? (tall ? 0.45 : 0.345) : tall ? 0.37 : 0.38)
  return {
    edge,
    right,
    cards,
    stack: along(cards, own ? (tall ? 0.235 : 0.205) : tall ? 0.15 : 0.145),
    bet,
    button: along(bet, -0.13),
    plate: { x: edge.x + edge.nx * (own ? 0.2 : 0.16), z: edge.z + edge.nz * (own ? 0.2 : 0.16) },
  }
}

export interface CardSpot {
  x: number
  y: number
  z: number
  yaw: number
  scale: number
}

/** Hole card `index` (0 or 1) of a seat. Yours lie side by side; others overlap. */
export function holeCard(slot: number, index: number, orientation: Orientation, face: 'own' | 'other' | 'shown'): CardSpot {
  const f = seatFrame(slot, orientation)
  const scale = SIZES[orientation][face]
  const side = index === 0 ? -1 : 1
  const spread = CARD_W * scale * (face === 'own' ? 0.52 : face === 'shown' ? 0.4 : 0.34)
  return {
    x: f.cards.x + side * spread,
    y: FELT_Y + index * 0.0011,
    z: f.cards.z,
    yaw: -side * (face === 'own' ? 0.025 : 0.08),
    scale,
  }
}

export function boardCard(index: number, orientation: Orientation): CardSpot {
  const scale = SIZES[orientation].board
  const step = CARD_W * scale + (orientation === 'wide' ? 0.012 : 0.01)
  return { x: (index - 2) * step, y: FELT_Y, z: BOARD_Z[orientation], yaw: 0, scale }
}

/** Pot `index` of `count`: the main pot first, side pots spread to either side. */
export function potSpot(index: number, count: number, orientation: Orientation): Point {
  const step = orientation === 'wide' ? 0.17 : 0.15
  return { x: (index - (Math.max(1, count) - 1) / 2) * step, z: POT_Z[orientation] }
}
