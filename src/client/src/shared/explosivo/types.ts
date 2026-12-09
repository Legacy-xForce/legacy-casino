/**
 * Esqueleto Explosivo — shared types. Pure: no Vue, no three.
 *
 * Grids are column-major: `grid[col][row]`, col 0 on the left, row 0 at the TOP.
 * Tiles fall towards higher row numbers. A grid at rest is always full.
 */

export const SYMBOL_IDS = ['candle', 'marigold', 'tequila', 'trumpet', 'guitar', 'calavera', 'wild', 'scatter'] as const
export type SymbolId = (typeof SYMBOL_IDS)[number]
/** Symbols that pay as a cluster. Wild substitutes for them; scatter never clusters. */
export type PaySymbol = Exclude<SymbolId, 'wild' | 'scatter'>

export type Grid = SymbolId[][]
/** A grid in the middle of an avalanche: `null` is an empty cell. */
export type HoleGrid = (SymbolId | null)[][]

export interface Position {
  col: number
  row: number
}

export interface Cluster {
  /** The paying symbol; wilds inside the cluster count towards its size. */
  symbol: PaySymbol
  cells: Position[]
  size: number
  /** How many of `cells` are wilds. */
  wilds: number
  /** Pay before the cascade multiplier, in pay units (see `PAY_UNITS_PER_STAKE`). */
  pay: number
}

/** One surviving tile sliding down its column during an avalanche. */
export interface TileFall {
  col: number
  fromRow: number
  toRow: number
  symbol: SymbolId
}

/** One new tile entering from above. `fromRow` is negative (stacked above the grid). */
export interface TileEntry {
  col: number
  fromRow: number
  toRow: number
  symbol: SymbolId
}

/** One avalanche inside a spin, in the order it is presented. */
export interface CascadeStep {
  /** 0-based within the spin. */
  index: number
  /** Grid when the step began. */
  grid: Grid
  /** What pays. Empty when only wilds explode. */
  clusters: Cluster[]
  /** The wilds showing, which all explode in this step. */
  detonated: Position[]
  /** Cells only the explosions clear (the wilds included); the rest of `removed` are cluster skulls. */
  blasted: Position[]
  /** Ladder position used for this step's pay (index into the spin's ladder). */
  ladderIndex: number
  /** Multiplier applied to this step: `ladder[ladderIndex]`. */
  multiplier: number
  /** Sum of the cluster pays, before the multiplier, in pay units. */
  pay: number
  /** `pay × multiplier`, after the round cap, in pay units. */
  win: number
  /** Every cell cleared: the clusters and the explosions together. */
  removed: Position[]
  /** Explosivo Wilds created, in place of a skull of a calavera cluster. */
  wilds: Position[]
  /** After the explosion, before anything falls: holes are `null`, new wilds are in place. */
  holes: HoleGrid
  /** Surviving tiles that slide down (only those that move). */
  falls: TileFall[]
  /** New tiles drawn from the strips. */
  entries: TileEntry[]
  /** Grid at rest after the refill. */
  after: Grid
  /** Ladder position the next step starts from. */
  nextLadderIndex: number
  /** Running win of the round after this step, in pay units. */
  roundWin: number
  /** This step reached the maximum win; the round ends here. */
  capped: boolean
}

export type WinTier = 'none' | 'small' | 'big' | 'huge'

export interface SpinOutcome {
  /** 0 = the paid spin, then 1, 2, ... for free spins. */
  index: number
  free: boolean
  /** Grid as it lands at the start of the spin. */
  grid: Grid
  steps: CascadeStep[]
  /** Grid at rest when the spin ends (equals `grid` when nothing won). */
  final: Grid
  /** Scatters showing on `final`. */
  scatters: Position[]
  /** Free spins the scatters awarded (initial trigger or retrigger), after the 50-spin cap. */
  freeSpinsAwarded: number
  /** Free spins still to play after this spin, both awards included. */
  freeSpinsLeft: number
  /** Meter level this spin was played at: its ladder is `ladderFor(level)`. */
  level: number
  /** Wilds exploded in the feature up to and including this spin (0 on the paid spin). */
  meterWilds: number
  /** Set when this spin filled the meter: the new level and the spins it added. */
  upgrade: { level: number; freeSpins: number } | null
  /** Win of this spin in pay units. */
  win: number
  /** Running round win after this spin, in pay units. */
  roundWin: number
  capped: boolean
}

export interface RoundOutcome {
  /** Unique per round. Seed cosmetic randomness from it. */
  roundId: string
  /** Seed of the stream that decided it, when it was seeded (tests, lab). Null for crypto. */
  seed: string | null
  /** Base stake. Pays are multiples of this. */
  bet: number
  ante: boolean
  /** Chips charged: bet, bet + 25% with the ante, or the feature-buy price. */
  cost: number
  /** True when the round was entered through the feature buy (no paid spin). */
  bonusBuy: boolean
  /** The paid spin first, then every free spin it led to. */
  spins: SpinOutcome[]
  /** Total win in pay units (after the cap). */
  units: number
  /** Total win in chips: `bet × units / PAY_UNITS_PER_STAKE`, always an integer. */
  win: number
  /** win / bet. */
  multiplier: number
  tier: WinTier
  /** The round stopped at the maximum win (remaining cascades and free spins dropped). */
  capped: boolean
  /** Free spins awarded over the round, retriggers and meter spins included. */
  freeSpins: number
}

export interface SpinParams {
  bet: number
  ante?: boolean
  roundId?: string
  /** Only recorded; pass the seed of a seeded Rng so the outcome says how to replay it. */
  seed?: string | null
}
