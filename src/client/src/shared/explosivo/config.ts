/**
 * Esqueleto Explosivo — the locked config contract (PLAN.md §7.3).
 *
 * Everything that changes the maths lives here as data. Changing any value changes
 * the RTP: re-run the calibration (PLAN.md §7.3 item 6), paste the new record
 * into `calibration.ts`, and `spin.test.ts` passes again. The test fails on any
 * config change that was not recalibrated (fingerprint check).
 */
import type { PaySymbol, SymbolId } from './types'

export interface SymbolInfo {
  id: SymbolId
  name: string
  kind: 'low' | 'high' | 'wild' | 'scatter'
}

/**
 * Display order: highest pay first. Art is original (see ASSETS.md and
 * skullArt.ts). The ids key the paytable and weights, so they stay as they were
 * calibrated; each pay id is now one sugar-skull character.
 */
export const SYMBOLS: readonly SymbolInfo[] = [
  { id: 'calavera', name: 'El Bigotes', kind: 'high' },
  { id: 'guitar', name: 'La Rosa', kind: 'high' },
  { id: 'trumpet', name: 'El Chimuelo', kind: 'high' },
  { id: 'tequila', name: 'El Rayo', kind: 'low' },
  { id: 'marigold', name: 'La Flor', kind: 'low' },
  { id: 'candle', name: 'La Araña', kind: 'low' },
  { id: 'wild', name: 'Explosivo Wild', kind: 'wild' },
  { id: 'scatter', name: 'Piñata', kind: 'scatter' },
]

export const PAY_SYMBOLS: readonly PaySymbol[] = ['calavera', 'guitar', 'trumpet', 'tequila', 'marigold', 'candle']

export type ColumnWeights = Readonly<Record<SymbolId, number>>

export interface ExplosivoConfig {
  columns: number
  rows: number
  /** Smallest paying group of orthogonally connected identical symbols (wilds substitute). */
  minCluster: number
  /**
   * Cluster sizes the paytable is keyed by. A size pays the entry of the largest
   * band that is <= the size, so 11 pays as 10, 13–14 as 12, 21–24 as 20.
   */
  sizeBands: readonly number[]
  /** Pays per size band as a multiple of the stake. Every value is a multiple of 0.1. */
  paytable: Readonly<Record<PaySymbol, readonly number[]>>
  /** Per-column integer symbol weights. Every tile is drawn independently from its column. */
  strips: {
    base: readonly ColumnWeights[]
    free: readonly ColumnWeights[]
  }
  ante: {
    /** Extra cost as a percentage of the stake (pays stay on the stake). */
    costPercent: number
    /** Scatter weight used in every base column while the ante is on. */
    scatterWeight: number
  }
  /**
   * Feature buy: play one spin that lands the scatters, then the free-spin round.
   * Price in stakes = mean value of a bought round / target RTP (measured in
   * calibration.ts), so it cannot be farmed for positive EV. The commercial game's
   * price belongs to its own calibration, not ours.
   */
  bonusBuy: {
    costMultiplier: number
  }
  /**
   * Avalanche multipliers: one step per avalanche, and every spin starts at the
   * first. The last entry repeats once reached. Free spins use the same ladder,
   * doubled once per meter level (see `ladderFor`).
   */
  ladder: readonly number[]
  wilds: {
    enabled: boolean
    /** A winning cluster of this symbol leaves one Explosivo Wild behind. */
    fromSymbol: PaySymbol
    /**
     * Every wild on the grid substitutes in that avalanche's wins and then
     * explodes with it, clearing the square of this reach around it (1 = 3×3).
     */
    blastRadius: number
    /** Symbols an explosion leaves standing. Must include the scatter. */
    spares: readonly SymbolId[]
  }
  freeSpins: {
    /** Scatters on a resting base grid that trigger the feature. */
    trigger: number
    /** Free spins for exactly `trigger` scatters... */
    award: number
    /** ...plus this many for each scatter beyond it. */
    awardPerExtra: number
    /** Scatters on a resting free-spin grid that retrigger. */
    retrigger: number
    retriggerAward: number
    /** Most free spins one round can award in total. */
    maxTotal: number
  }
  /**
   * The free-spin wild meter: every `wildsPerLevel` wilds exploded during the
   * feature doubles the multiplier ladder from the next spin and adds spins.
   */
  meter: {
    wildsPerLevel: number
    levels: number
    spinsPerLevel: number
  }
  /** Round cap as a multiple of the stake: the paid spin plus all its free spins. */
  maxWin: number
  /** Allowed stakes. Multiples of 20, so pays (0.1×) and the ante (+25%) stay whole chips. */
  betLevels: readonly number[]
  /** Win tiers as multiples of the stake (`>=`). Presentation only. */
  tiers: { big: number; huge: number }
}

const BASE_COLUMN: ColumnWeights = {
  candle: 30000,
  marigold: 27000,
  tequila: 24000,
  trumpet: 18000,
  guitar: 14000,
  calavera: 12000,
  wild: 1000,
  scatter: 1600,
}
const FREE_COLUMN: ColumnWeights = {
  candle: 30000,
  marigold: 27000,
  tequila: 24000,
  trumpet: 18000,
  guitar: 14000,
  calavera: 12000,
  wild: 3250,
  scatter: 600,
}

export const EXPLOSIVO_CONFIG: ExplosivoConfig = {
  columns: 5,
  rows: 5,
  minCluster: 5,
  sizeBands: [5, 6, 7, 8, 9, 10, 12, 15, 18, 20, 25],
  paytable: {
    calavera: [2.3, 3.6, 4.5, 5.4, 7.2, 10.8, 18, 36, 67.5, 135, 270],
    guitar: [1.8, 2.3, 3.6, 4.5, 5.4, 9, 13.5, 22.5, 45, 90, 180],
    trumpet: [1.4, 1.8, 2.3, 3.6, 4.5, 7.2, 10.8, 18, 36, 67.5, 135],
    tequila: [0.9, 1.1, 1.4, 1.8, 2.3, 4.5, 7.2, 10.8, 22.5, 45, 90],
    marigold: [0.8, 0.9, 1.1, 1.4, 1.8, 3.6, 5.4, 9, 18, 36, 72],
    candle: [0.5, 0.8, 0.9, 1.1, 1.4, 2.3, 4.5, 7.2, 13.5, 22.5, 45],
  },
  strips: {
    base: [BASE_COLUMN, BASE_COLUMN, BASE_COLUMN, BASE_COLUMN, BASE_COLUMN],
    free: [FREE_COLUMN, FREE_COLUMN, FREE_COLUMN, FREE_COLUMN, FREE_COLUMN],
  },
  ante: { costPercent: 25, scatterWeight: 1914 },
  bonusBuy: { costMultiplier: 79.1 },
  ladder: [1, 2, 4, 8, 16, 32],
  wilds: { enabled: true, fromSymbol: 'calavera', blastRadius: 1, spares: ['calavera', 'guitar', 'trumpet', 'wild', 'scatter'] },
  freeSpins: { trigger: 3, award: 10, awardPerExtra: 2, retrigger: 2, retriggerAward: 5, maxTotal: 50 },
  meter: { wildsPerLevel: 3, levels: 5, spinsPerLevel: 1 },
  maxWin: 2000,
  betLevels: [20, 40, 100, 200, 400, 1000, 2000, 4000],
  tiers: { big: 20, huge: 100 },
}

/** The multipliers in play at a meter level: level 0 is the base game's ladder. */
export function ladderFor(level: number, config: ExplosivoConfig = EXPLOSIVO_CONFIG): number[] {
  return config.ladder.map((step) => step * 2 ** level)
}

/** The meter level reached after `wilds` explosions in the feature. */
export function meterLevel(wilds: number, config: ExplosivoConfig = EXPLOSIVO_CONFIG): number {
  return Math.min(config.meter.levels, Math.floor(wilds / config.meter.wildsPerLevel))
}

/** Free spins awarded to a paid (or bought) spin resting on `scatters` scatters. */
export function triggerAward(scatters: number, config: ExplosivoConfig = EXPLOSIVO_CONFIG): number {
  const { trigger, award, awardPerExtra, maxTotal } = config.freeSpins
  return scatters < trigger ? 0 : Math.min(maxTotal, award + (scatters - trigger) * awardPerExtra)
}

/** Pays are integers in units of 1/10 of the stake. */
export const PAY_UNITS_PER_STAKE = 10

/** Chips charged for one paid spin. */
export function spinCost(bet: number, ante: boolean, config: ExplosivoConfig = EXPLOSIVO_CONFIG): number {
  return ante ? bet + (bet * config.ante.costPercent) / 100 : bet
}

/** Chips charged to jump straight into the free-spin feature. */
export function bonusCost(bet: number, config: ExplosivoConfig = EXPLOSIVO_CONFIG): number {
  return Math.round(bet * config.bonusBuy.costMultiplier)
}

/**
 * Stable fingerprint of everything that affects the maths (not tiers or bet levels).
 * The calibration record stores it; the RTP test fails when the config moved on.
 */
export function configFingerprint(config: ExplosivoConfig = EXPLOSIVO_CONFIG): string {
  // Bonus buy is priced from the recorded feature value and checked separately
  // (spin.test.ts); it does not change the base/ante calibration.
  const { tiers: _tiers, betLevels: _levels, bonusBuy: _buy, ...maths } = config
  const text = JSON.stringify(maths, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, (value as Record<string, unknown>)[key]]),
        )
      : value,
  )
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}
