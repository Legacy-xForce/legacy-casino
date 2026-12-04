/**
 * American (double-zero) roulette rules — the one place where the wheel, the felt
 * and the payout table are defined. Pure: no Vue, no three.
 *
 * Sources (see PLAN.md §7 for the repo's "config is truth" rule):
 *  - 38 pockets: 1–36 plus green 0 and 00. House edge 1/19 = 5.26% on every bet
 *    except the first five (0, 00, 1, 2, 3), which is 3/38 = 7.89%.
 *  - Clockwise pocket order from 0: the standard American sequence. Red/black
 *    alternate; 0 and 00 sit opposite each other.
 *  - Colours: 1–10 and 19–28 odd = red, even = black; reversed for 11–18 and
 *    29–36. Both zeros are green and lose every outside bet.
 *
 * Payouts use the same convention as Crazy Time: `totalReturn` is TOTAL chips
 * returned per chip staked (36 for a straight-up = "35 to 1"), never net odds.
 * `rtp.test.ts` pins the resulting return for every bet in this file.
 */
export type Pocket = number | '00'

export type PocketColor = 'red' | 'black' | 'green'

export type BetGroup = 'inside' | 'outside'

export type BetKind = 'STRAIGHT' | 'SPLIT' | 'STREET' | 'CORNER' | 'FIVE' | 'LINE' | 'DOZEN' | 'COLUMN' | 'EVEN_MONEY'

export interface BetDefinition {
  /** Stable key: `KIND:payload`, e.g. `STRAIGHT:17`, `SPLIT:1·4`. */
  key: string
  kind: BetKind
  group: BetGroup
  /** Short label for the felt ("17", "1·4", "Red"). */
  label: string
  /** Human-readable description for aria-labels and the rules drawer. */
  description: string
  /** Pockets that win this bet. */
  covers: readonly Pocket[]
  /** Total chips returned per 1 chip staked (stake included). */
  totalReturn: number
}

export interface RouletteBet {
  key: string
  userId: string
  amount: number
}

/** Clockwise from 0, the standard American wheel (Wikipedia "Roulette wheel number sequence"). */
export const WHEEL_ORDER: readonly Pocket[] = [
  0,
  28,
  9,
  26,
  30,
  11,
  7,
  20,
  32,
  17,
  5,
  22,
  34,
  15,
  3,
  24,
  36,
  13,
  1,
  '00',
  27,
  10,
  25,
  29,
  12,
  8,
  19,
  31,
  18,
  6,
  21,
  33,
  16,
  4,
  23,
  35,
  14,
  2,
]
export const SEGMENT_COUNT = WHEEL_ORDER.length
export const SEGMENT_DEG = 360 / SEGMENT_COUNT

export const ZERO: Pocket = 0
export const DOUBLE_ZERO: Pocket = '00'

export function pocketKey(pocket: Pocket): string {
  return String(pocket)
}

export function pocketColor(pocket: Pocket): PocketColor {
  if (pocket === 0 || pocket === '00') return 'green'
  if (pocket >= 1 && pocket <= 10) return pocket % 2 === 1 ? 'red' : 'black'
  if (pocket >= 11 && pocket <= 18) return pocket % 2 === 0 ? 'red' : 'black'
  if (pocket >= 19 && pocket <= 28) return pocket % 2 === 1 ? 'red' : 'black'
  return pocket % 2 === 0 ? 'red' : 'black'
}

/** The three-number row a pocket occupies on the felt (1..12), zeros excluded. */
export function feltRow(pocket: number): number {
  return Math.ceil(pocket / 3)
}

/** Felt column (1..3) of a numbered pocket. */
export function feltColumn(pocket: number): number {
  return ((pocket - 1) % 3) + 1
}

const numbered = Array.from({ length: 36 }, (_, index) => index + 1)
const pockets: readonly Pocket[] = [ZERO, DOUBLE_ZERO, ...numbered]

function coversLabel(covers: readonly Pocket[]): string {
  return covers.map(pocketKey).join('·')
}

function make(
  kind: BetKind,
  group: BetGroup,
  covers: readonly Pocket[],
  totalReturn: number,
  description: string,
  label = coversLabel(covers),
): BetDefinition {
  return { key: `${kind}:${coversLabel(covers)}`, kind, group, label, description, covers, totalReturn }
}

/** Every legal wager, generated from the felt geometry so no bet can be forgotten. */
function buildBets(): BetDefinition[] {
  const bets: BetDefinition[] = []

  // Straight up: any single pocket, including both zeroes.
  for (const pocket of pockets) {
    bets.push(make('STRAIGHT', 'inside', [pocket], 36, `Straight up on ${pocketKey(pocket)}`, pocketKey(pocket)))
  }

  // Splits: every pair of neighbouring spots on the felt. 0 sits over 1 and 2,
  // 00 over 2 and 3; then every orthogonal neighbour in the 12 x 3 number grid.
  const splits: Pocket[][] = [
    [0, '00'],
    [0, 1],
    [0, 2],
    ['00', 2],
    ['00', 3],
  ]
  for (let row = 1; row <= 12; row += 1) {
    for (let col = 1; col <= 2; col += 1) splits.push([col + 3 * (row - 1), col + 1 + 3 * (row - 1)])
    if (row < 12) for (let col = 1; col <= 3; col += 1) splits.push([col + 3 * (row - 1), col + 3 + 3 * (row - 1)])
  }
  for (const pair of splits) bets.push(make('SPLIT', 'inside', pair, 18, `Split on ${coversLabel(pair)}`))

  // Streets (rows), corners (2x2 blocks), the first five and six-line bets.
  for (let row = 1; row <= 12; row += 1) {
    const triple = [1, 2, 3].map((col) => col + 3 * (row - 1))
    bets.push(make('STREET', 'inside', triple, 12, `Street ${coversLabel(triple)}`))
  }
  for (let row = 1; row < 12; row += 1) {
    for (let col = 1; col <= 2; col += 1) {
      const block = [col + 3 * (row - 1), col + 1 + 3 * (row - 1), col + 3 + 3 * (row - 1), col + 4 + 3 * (row - 1)]
      bets.push(make('CORNER', 'inside', block, 9, `Corner ${coversLabel(block)}`))
    }
  }
  bets.push(make('FIVE', 'inside', [0, '00', 1, 2, 3], 7, 'First five (0, 00, 1, 2, 3) — the only bet with a 7.89% edge', '0·00·1·2·3'))
  for (let row = 1; row <= 11; row += 1) {
    const six = [0, 1, 2, 3, 4, 5].map((offset) => 3 * (row - 1) + offset + 1)
    bets.push(make('LINE', 'inside', six, 6, `Six line ${coversLabel(six)}`))
  }

  // Dozens and columns pay 2 to 1 (total return 3).
  for (let dozen = 1; dozen <= 3; dozen += 1) {
    const covers = Array.from({ length: 12 }, (_, index) => (dozen - 1) * 12 + index + 1)
    bets.push(make('DOZEN', 'outside', covers, 3, `Dozen ${dozen} (${coversLabel(covers)})`, String(dozen)))
    const column = Array.from({ length: 12 }, (_, index) => dozen + 3 * index)
    bets.push(make('COLUMN', 'outside', column, 3, `Column ${dozen}`, `Col ${dozen}`))
  }

  // Even-money outside bets lose to either zero.
  const evenMoney: readonly (readonly [Pocket[], string])[] = [
    [numbered.filter((n) => n <= 18), '1–18'],
    [numbered.filter((n) => n % 2 === 0), 'Even'],
    [numbered.filter((n) => pocketColor(n) === 'red'), 'Red'],
    [numbered.filter((n) => pocketColor(n) === 'black'), 'Black'],
    [numbered.filter((n) => n % 2 === 1), 'Odd'],
    [numbered.filter((n) => n >= 19), '19–36'],
  ]
  for (const [covers, label] of evenMoney) {
    bets.push(make('EVEN_MONEY', 'outside', covers, 2, `${label} (both zeroes lose)`, label))
  }

  return bets
}

export const ROULETTE_BETS: readonly BetDefinition[] = buildBets()

const BETS_BY_KEY = new Map(ROULETTE_BETS.map((bet) => [bet.key, bet]))

export function betByKey(key: string): BetDefinition | undefined {
  return BETS_BY_KEY.get(key)
}

export function betFor(pocket: Pocket): BetDefinition {
  return BETS_BY_KEY.get(`STRAIGHT:${pocketKey(pocket)}`)!
}

export function betExists(key: string): boolean {
  return BETS_BY_KEY.has(key)
}

/** Key of an even-money bet by its felt label ("Red", "Odd", "1–18", ...). */
export function evenMoneyKey(label: string): string {
  return ROULETTE_BETS.find((bet) => bet.kind === 'EVEN_MONEY' && bet.label === label)!.key
}

export function straightKey(pocket: Pocket): string {
  return `STRAIGHT:${pocketKey(pocket)}`
}

export function dozenKey(dozen: number): string {
  return ROULETTE_BETS.find((bet) => bet.kind === 'DOZEN' && bet.label === String(dozen))!.key
}

export function columnKey(column: number): string {
  return ROULETTE_BETS.find((bet) => bet.kind === 'COLUMN' && bet.label === `Col ${column}`)!.key
}

/** Bet keys grouped by kind, for the "combination bets" strip. */
export function betsOfKind(kind: BetKind): BetDefinition[] {
  return ROULETTE_BETS.filter((bet) => bet.kind === kind)
}

export const COMBINATION_KINDS: readonly BetKind[] = ['SPLIT', 'STREET', 'CORNER', 'LINE', 'FIVE']

export const CHIPS = [10, 50, 100, 500, 1000] as const
export const MIN_BET = 10
export const MAX_BET = 5000

export const TIMING = {
  bettingSeconds: 20,
  spinMs: 6500,
  payoutMs: 1400,
} as const

export const WIN_TIERS = { big: 3, huge: 18 } as const

/** No single settlement may return more than this multiple of the stake. */
export const MAX_PAYOUT_MULTIPLIER = 36
