/** Esqueleto Explosivo — public surface of the pure rules (PLAN.md §7.3). */
export * from './types'
export * from './events'
export {
  EXPLOSIVO_CONFIG,
  PAY_SYMBOLS,
  PAY_UNITS_PER_STAKE,
  SYMBOLS,
  bonusCost,
  configFingerprint,
  ladderFor,
  meterLevel,
  spinCost,
  triggerAward,
  type ExplosivoConfig,
  type SymbolInfo,
} from './config'
export { CALIBRATION } from './calibration'
export { spin, buyBonus, winTier, simulateRound, simulateFeature, engineFor } from './spin'
export { createEngine, type Engine } from './evaluate'
export { createCryptoRng, createSeededRng, type Rng } from './rng'
