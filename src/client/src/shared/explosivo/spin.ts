/**
 * Esqueleto Explosivo — the only public entry for a round.
 *
 * `spin(rng, params)` decides the paid spin and every free spin it leads to, so the
 * 2,000× cap can apply to the whole round and the store can settle the ledger once,
 * before anything is drawn (outcome first).
 */
import type { Rng } from '../rng'
import { bonusCost, EXPLOSIVO_CONFIG, meterLevel, PAY_UNITS_PER_STAKE, spinCost, triggerAward, type ExplosivoConfig } from './config'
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

/**
 * Bookkeeping after one free spin: the meter first (its spins and its next level),
 * then the retrigger, both under the round's free-spin cap.
 */
function afterFreeSpin(
  flat: { scatters: number; exploded: number; capped: boolean },
  state: { awarded: number; left: number; wilds: number; level: number },
  config: ExplosivoConfig,
) {
  const rules = config.freeSpins
  state.wilds += flat.exploded
  let upgrade: { level: number; freeSpins: number } | null = null
  let retrigger = 0
  if (!flat.capped) {
    const level = meterLevel(state.wilds, config)
    if (level > state.level) {
      const freeSpins = Math.min((level - state.level) * config.meter.spinsPerLevel, rules.maxTotal - state.awarded)
      upgrade = { level, freeSpins }
      state.level = level
      state.awarded += freeSpins
      state.left += freeSpins
    }
    if (flat.scatters >= rules.retrigger) {
      retrigger = Math.min(rules.retriggerAward, rules.maxTotal - state.awarded)
      state.awarded += retrigger
      state.left += retrigger
    }
  } else {
    state.left = 0
  }
  return { upgrade, retrigger }
}

/** Records the opening spin, plays every free spin it leads to and totals the round. */
function playRound(
  rng: Rng,
  opening: ReturnType<Engine['spin']>,
  entry: { bet: number; ante: boolean; cost: number; bonusBuy: boolean; roundId?: string; seed?: string | null },
  config: ExplosivoConfig,
): RoundOutcome {
  const engine = engineFor(config)
  const spins: SpinOutcome[] = []
  const openingAward = opening.capped ? 0 : triggerAward(opening.scatters, config)
  const state = { awarded: openingAward, left: openingAward, wilds: 0, level: 0 }

  let units = 0
  let capped = opening.capped

  const record = (free: boolean, flat: ReturnType<Engine['spin']>, award: number, upgrade: SpinOutcome['upgrade']) => {
    units += flat.units
    spins.push({
      ...flat.detail!,
      index: spins.length,
      free,
      freeSpinsAwarded: award,
      freeSpinsLeft: state.left,
      meterWilds: state.wilds,
      upgrade,
      roundWin: units,
    })
  }

  record(false, opening, openingAward, null)

  while (state.left > 0 && !capped) {
    state.left -= 1
    const flat = engine.spin(rng, 'free', state.level, units, true)
    capped = flat.capped
    const { upgrade, retrigger } = afterFreeSpin(flat, state, config)
    record(true, flat, retrigger, upgrade)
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
    freeSpins: state.awarded,
  }
}

function checkBet(bet: number, config: ExplosivoConfig) {
  if (!config.betLevels.includes(bet)) throw new RangeError(`Bet ${bet} is not one of ${config.betLevels.join(', ')}`)
}

export function spin(rng: Rng, params: SpinParams, config: ExplosivoConfig = EXPLOSIVO_CONFIG): RoundOutcome {
  const { bet, roundId, seed } = params
  const ante = params.ante ?? false
  checkBet(bet, config)
  const paid = engineFor(config).spin(rng, ante ? 'ante' : 'base', 0, 0, true)
  return playRound(rng, paid, { bet, ante, cost: spinCost(bet, ante, config), bonusBuy: false, roundId, seed }, config)
}

/**
 * Buy the free-spin feature. Like the source game's Feature Buy, the purchase
 * plays one spin that lands the scatters and hands over the bonus; the free-spin
 * round then runs with the same awards, meter, retriggers and cap as a natural
 * trigger. The scatters are part of the first drop, so the trigger is what the
 * player sees.
 */
export function buyBonus(
  rng: Rng,
  params: { bet: number; roundId?: string; seed?: string | null },
  config: ExplosivoConfig = EXPLOSIVO_CONFIG,
): RoundOutcome {
  const { bet, roundId, seed } = params
  checkBet(bet, config)
  const trigger = engineFor(config).spin(rng, 'base', 0, 0, true, config.freeSpins.trigger)
  return playRound(rng, trigger, { bet, ante: false, cost: bonusCost(bet, config), bonusBuy: true, roundId, seed }, config)
}

/**
 * A free-spin round without building any objects, from `roundUnits` already won and
 * `award` spins. Used by the calibration and the RTP test.
 */
export function simulateFeature(
  rng: Rng,
  roundUnits: number,
  award: number,
  engine: Engine = engineFor(),
): { units: number; capped: boolean; freeSpins: number; level: number } {
  const { config } = engine
  const state = { awarded: award, left: award, wilds: 0, level: 0 }
  let units = 0
  let capped = false
  while (state.left > 0 && !capped) {
    state.left -= 1
    const flat = engine.spin(rng, 'free', state.level, roundUnits + units, false)
    units += flat.units
    capped = flat.capped
    afterFreeSpin(flat, state, config)
  }
  return { units, capped, freeSpins: state.awarded, level: state.level }
}

/**
 * The same round without building any objects: total win in units and whether the
 * feature ran. Must match `spin()` draw for draw.
 */
export function simulateRound(
  rng: Rng,
  ante: boolean,
  engine: Engine = engineFor(),
): { units: number; triggered: boolean; capped: boolean; freeSpins: number } {
  const paid = engine.spin(rng, ante ? 'ante' : 'base', 0, 0, false)
  const award = paid.capped ? 0 : triggerAward(paid.scatters, engine.config)
  if (!award) return { units: paid.units, triggered: false, capped: paid.capped, freeSpins: 0 }
  const feature = simulateFeature(rng, paid.units, award, engine)
  return { units: paid.units + feature.units, triggered: true, capped: feature.capped, freeSpins: feature.freeSpins }
}
