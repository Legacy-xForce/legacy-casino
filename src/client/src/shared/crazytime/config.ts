/**
 * Crazy Time rules (PLAN.md §7.2): wheel order, bonus tables, caps and timings.
 * Multipliers are the win paid on the stake, as at the real table: a 5× win on a
 * 10-chip stake pays 50 chips AND returns the 10 (`payoutFor` in resolve.ts).
 * `rtp.test.ts` pins the return these tables produce.
 */
export type CrazySpot = 'ONE' | 'TWO' | 'FIVE' | 'TEN' | 'COIN_FLIP' | 'CASH_HUNT' | 'PACHINKO' | 'CRAZY_TIME'
export type BonusKind = 'COIN_FLIP' | 'CASH_HUNT' | 'PACHINKO' | 'CRAZY_TIME'

export interface CrazyBet {
  spot: CrazySpot
  userId: string
  amount: number
}

export interface CrazySpotConfig {
  spot: CrazySpot
  label: string
  short: string
  /** Fixed win multiplier of a number spot (pays n:1); 0 for bonus spots. */
  multiplier: number
  /** Segments on the 54-segment wheel. */
  segments: number
  color: string
}

export const CRAZY_SPOTS: CrazySpotConfig[] = [
  { spot: 'ONE', label: 'Number 1', short: '1', multiplier: 1, segments: 21, color: '#94a3b8' },
  { spot: 'TWO', label: 'Number 2', short: '2', multiplier: 2, segments: 13, color: '#60a5fa' },
  { spot: 'FIVE', label: 'Number 5', short: '5', multiplier: 5, segments: 7, color: '#a78bfa' },
  { spot: 'TEN', label: 'Number 10', short: '10', multiplier: 10, segments: 4, color: '#f472b6' },
  { spot: 'COIN_FLIP', label: 'Coin Flip', short: 'CF', multiplier: 0, segments: 4, color: '#f59e0b' },
  { spot: 'CASH_HUNT', label: 'Cash Hunt', short: 'CH', multiplier: 0, segments: 2, color: '#22d3ee' },
  { spot: 'PACHINKO', label: 'Pachinko', short: 'PA', multiplier: 0, segments: 2, color: '#4ade80' },
  { spot: 'CRAZY_TIME', label: 'Crazy Time', short: 'CT', multiplier: 0, segments: 1, color: '#ef4444' },
]

export function spotConfig(spot: CrazySpot): CrazySpotConfig {
  return CRAZY_SPOTS.find((item) => item.spot === spot)!
}

export function isBonusSpot(spot: CrazySpot): spot is BonusKind {
  return spot === 'COIN_FLIP' || spot === 'CASH_HUNT' || spot === 'PACHINKO' || spot === 'CRAZY_TIME'
}

export const SEGMENT_COUNT = 54

const N1 = 'ONE'
const N2 = 'TWO'
const N5 = 'FIVE'
const NX = 'TEN'
const CF = 'COIN_FLIP'
const CH = 'CASH_HUNT'
const PA = 'PACHINKO'
const CT = 'CRAZY_TIME'

/**
 * The wheel, clockwise from the pointer at rest angle 0. Index = segment number.
 * Interleaved: no two neighbours are alike and bonuses never touch.
 */
export const WHEEL_ORDER: readonly CrazySpot[] = [
  N1,
  CT,
  N2,
  N1,
  N5,
  CF,
  N2,
  N1,
  PA,
  N1,
  N5,
  N1,
  NX,
  N2,
  N1,
  N2,
  N1,
  CH,
  N2,
  N1,
  N5,
  CF,
  N1,
  N2,
  N1,
  NX,
  N1,
  N5,
  N2,
  N1,
  CF,
  N2,
  N1,
  PA,
  N1,
  N5,
  N2,
  N1,
  NX,
  N1,
  N2,
  N1,
  N5,
  CH,
  N1,
  N2,
  CF,
  N1,
  N2,
  N1,
  N5,
  NX,
  N1,
  N2,
]

export type Weighted = readonly (readonly [number, number])[]

/**
 * Top slot spot reel: [spot, weight out of 1000]. It is NOT weighted like the
 * wheel: each weight is solved so that spot returns about 96.5% with these tables.
 */
export const TOP_SLOT_SPOTS: readonly (readonly [CrazySpot, number])[] = [
  ['ONE', 122],
  ['TWO', 128],
  ['FIVE', 73],
  ['TEN', 52],
  ['COIN_FLIP', 179],
  ['CASH_HUNT', 143],
  ['PACHINKO', 117],
  ['CRAZY_TIME', 186],
]

/** Top slot multiplier reel: [multiplier, weight]. */
export const TOP_SLOT_MULTIPLIERS: Weighted = [
  [2, 32],
  [3, 23],
  [4, 15],
  [5, 11],
  [7, 8],
  [10, 5],
  [15, 3],
  [20, 1],
  [25, 1],
  [50, 1],
]

/** Each coin side is drawn from this table: [multiplier, weight]. */
export const COIN_SIDE_TABLE: Weighted = [
  [2, 10],
  [3, 8],
  [4, 6],
  [5, 5],
  [7, 4],
  [10, 3],
  [15, 2],
  [20, 2],
  [25, 1],
  [50, 1],
]

/** Cash Hunt board: [multiplier, number of tiles]. Shuffled every round. */
export const CASH_HUNT_TILES: Weighted = [
  [1, 20],
  [2, 30],
  [5, 20],
  [10, 15],
  [25, 10],
  [50, 7],
  [100, 4],
  [200, 2],
]
export const CASH_HUNT_COLUMNS = 12
export const CASH_HUNT_ROWS = 9

export type PachinkoPocket = number | 'DOUBLE' | 'BONUS'

/** Pachinko buckets, left to right. A ball lands in each with equal chance. */
export const PACHINKO_BOARD: readonly PachinkoPocket[] = [7, 2, 20, 'DOUBLE', 7, 35, 1, 10, 'BONUS', 5, 60, 2, 10, 'DOUBLE', 25, 5]
export const PACHINKO_MAX_REDROPS = 10

export type CrazySegment = number | 'DOUBLE' | 'TRIPLE'

const D = 'DOUBLE'
const T = 'TRIPLE'

/** The bonus wheel behind the door, same landing geometry as the main wheel. */
export const CRAZY_WHEEL_ORDER: readonly CrazySegment[] = [
  10,
  15,
  20,
  10,
  200,
  50,
  10,
  15,
  10,
  20,
  25,
  D,
  15,
  10,
  15,
  10,
  100,
  10,
  20,
  15,
  10,
  50,
  10,
  15,
  25,
  10,
  20,
  10,
  15,
  10,
  200,
  15,
  10,
  20,
  10,
  15,
  25,
  D,
  10,
  15,
  10,
  50,
  20,
  100,
  10,
  15,
  T,
  10,
  15,
  10,
  20,
  25,
  10,
  15,
]
export const CRAZY_MAX_RESPINS = 10

export type FlapperColor = 'green' | 'blue' | 'yellow'
export const FLAPPER_COLORS: readonly FlapperColor[] = ['green', 'blue', 'yellow']
/** Where each flapper sits, in segments clockwise from the top (18 segments = 120 degrees). */
export const FLAPPER_OFFSETS: Record<FlapperColor, number> = { green: -18, blue: 0, yellow: 18 }

/** No win pays more than this multiple of the stake, top slot included (the stake comes back on top). */
export const MAX_MULTIPLIER = 20_000

export const TIMING = {
  bettingSeconds: 15,
  spinMs: 8000,
  /** The top slot reels come to rest this long after the spin starts. */
  topSlotStopMs: 3200,
  pickWindowMs: 10_000,
  bonusSpinMs: 6000,
} as const

export const WIN_TIERS = { big: 10, huge: 50 } as const
