/**
 * Esqueleto Explosivo — the only public entry for a round.
 *
 * `spin(rng, params)` decides the paid spin and every free spin it leads to, so the
 * 2,000× cap can apply to the whole round and the store can settle the ledger once,
 * before anything is drawn (outcome first).
 */
import type { Rng } from '../rng'
import { bonusCost, EXPLOSIVO_CONFIG, PAY_UNITS_PER_STAKE, spinCost, type ExplosivoConfig } from './config'
import { createEngine, type Engine } from './evaluate'
import type { RoundOutcome, SpinOutcome, SpinParams, WinTier } from './types'

const engines = new WeakMap<ExplosivoConfig, Engine>()
export function engineFor(config: ExplosivoConfig = EXPLOSIVO_CONFIG): Engine {
  let engine = engines.get(config)
  if (!engine) {
    engine = createEngine(config)
    engines.set(config, engine)
  }
  return engine
}

export function winTier(multiplier: number, config: ExplosivoConfig = EXPLOSIVO_CONFIG): WinTier {
  if (multiplier <= 0) return 'none'
  if (multiplier >= config.tiers.huge) return 'huge'
  if (multiplier >= config.tiers.big) return 'big'
  return 'small'
}

let roundCounter = 0
function nextRoundId(): string {
  roundCounter += 1
  return `ex-${Date.now().toString(36)}-${roundCounter.toString(36)}`
}

/** Records the opening spin, plays every free spin it leads to and totals the round. */
function playRound(
  rng: Rng,
  opening: ReturnType<Engine['spin']>,
  openingAward: number,
  entry: { bet: number; ante: boolean; cost: number; bonusBuy: boolean; roundId?: string; seed?: string | null },
  config: ExplosivoConfig,
): RoundOutcome {
  const engine = engineFor(config)
  const rules = config.freeSpins
  const spins: SpinOutcome[] = []

  let units = 0
  let awarded = openingAward
  let left = openingAward
  let capped = opening.capped
  let ladder = 0

  const record = (free: boolean, flat: ReturnType<Engine['spin']>, award: number) => {
    units += flat.units
    spins.push({
      ...flat.detail!,
      index: spins.length,
      free,
      freeSpinsAwarded: award,
      freeSpinsLeft: left,
      roundWin: units,
    })
  }

  record(false, opening, openingAward)

  while (left > 0 && !capped) {
    left -= 1
    const flat = engine.spin(rng, 'free', 'free', ladder, units, true)
    ladder = flat.ladderEnd
    capped = flat.capped
    const award = !capped && flat.scatters >= rules.retrigger ? Math.min(rules.retriggerAward, rules.maxTotal - awarded) : 0
    awarded += award
    left += award
    if (capped) left = 0
    record(true, flat, award)
  }

  const { bet } = entry
  const multiplier = units / PAY_UNITS_PER_STAKE
  return {
    roundId: entry.roundId ?? nextRoundId(),
    seed: entry.seed ?? null,
    bet,
    ante: entry.ante,
    cost: entry.cost,
    bonusBuy: entry.bonusBuy,
    spins,
    units,
    win: (bet * units) / PAY_UNITS_PER_STAKE,
    multiplier,
    tier: winTier(multiplier, config),
    capped,
    freeSpins: awarded,
  }
}

function checkBet(bet: number, config: ExplosivoConfig) {
  if (!config.betLevels.includes(bet)) throw new RangeError(`Bet ${bet} is not one of ${config.betLevels.join(', ')}`)
}

export function spin(rng: Rng, params: SpinParams, config: ExplosivoConfig = EXPLOSIVO_CONFIG): RoundOutcome {
  const { bet, roundId, seed } = params
  const ante = params.ante ?? false
  checkBet(bet, config)
  const rules = config.freeSpins
  const paid = engineFor(config).spin(rng, ante ? 'ante' : 'base', 'base', 0, 0, true)
  const award = !paid.capped && paid.scatters >= rules.trigger ? Math.min(rules.award, rules.maxTotal) : 0
  return playRound(rng, paid, award, { bet, ante, cost: spinCost(bet, ante, config), bonusBuy: false, roundId, seed }, config)
}

/**
 * Buy the free-spin feature. Like the source game's Feature Buy, the purchase
 * plays one spin that lands the scatters and hands over the bonus; the free-spin
 * round then runs with the same ladder, retriggers and cap as a natural trigger.
 * The scatters are part of the first drop, so the trigger is what the player sees.
 */
export function buyBonus(
  rng: Rng,
  params: { bet: number; roundId?: string; seed?: string | null },
  config: ExplosivoConfig = EXPLOSIVO_CONFIG,
): RoundOutcome {
  const { bet, roundId, seed } = params
  checkBet(bet, config)
  const rules = config.freeSpins
  const trigger = engineFor(config).spin(rng, 'base', 'base', 0, 0, true, rules.trigger)
  const award = trigger.capped ? 0 : Math.min(config.bonusBuy.award, rules.maxTotal)
  return playRound(rng, trigger, award, { bet, ante: false, cost: bonusCost(bet, config), bonusBuy: true, roundId, seed }, config)
}

/**
 * The same round without building any objects: total win in units and whether the
 * feature ran. Used by the calibration and the RTP test; must match `spin()` draw for draw.
 */
export function simulateRound(rng: Rng, ante: boolean, engine: Engine = engineFor()): { units: number; triggered: boolean; capped: boolean; freeSpins: number } {
  const rules = engine.config.freeSpins
  const paid = engine.spin(rng, ante ? 'ante' : 'base', 'base', 0, 0, false)
  let units = paid.units
  let capped = paid.capped
  let left = !capped && paid.scatters >= rules.trigger ? Math.min(rules.award, rules.maxTotal) : 0
  const triggered = left > 0
  let awarded = left
  let ladder = 0
  while (left > 0 && !capped) {
    left -= 1
    const flat = engine.spin(rng, 'free', 'free', ladder, units, false)
    ladder = flat.ladderEnd
    units += flat.units
    capped = flat.capped
    if (!capped && flat.scatters >= rules.retrigger) {
      const award = Math.min(rules.retriggerAward, rules.maxTotal - awarded)
      awarded += award
      left += award
    }
  }
  return { units, triggered, capped, freeSpins: awarded }
}

/** Only the free-spin feature, starting with `startUnits` already won (for the cap). */
export function simulateFeature(rng: Rng, startUnits: number, engine: Engine = engineFor()): { units: number; capped: boolean; freeSpins: number } {
  const rules = engine.config.freeSpins
  let left = Math.min(rules.award, rules.maxTotal)
  let awarded = left
  let units = 0
  let capped = false
  let ladder = 0
  while (left > 0 && !capped) {
    left -= 1
    const flat = engine.spin(rng, 'free', 'free', ladder, startUnits + units, false)
    ladder = flat.ladderEnd
    units += flat.units
    capped = flat.capped
    if (!capped && flat.scatters >= rules.retrigger) {
      const award = Math.min(rules.retriggerAward, rules.maxTotal - awarded)
      awarded += award
      left += award
    }
  }
  return { units, capped, freeSpins: awarded }
}
