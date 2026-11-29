import { describe, expect, it } from 'vitest'
import { createSeededRng, type Rng } from '../rng'
import { CALIBRATION } from './calibration'
import { bonusCost, configFingerprint, EXPLOSIVO_CONFIG, PAY_UNITS_PER_STAKE, type ExplosivoConfig } from './config'
import { createEngine } from './evaluate'
import { buyBonus, engineFor, simulateFeature, simulateRound, spin } from './spin'
import type { Grid, HoleGrid, RoundOutcome, SymbolId } from './types'

const engine = engineFor()

/** Rows as strings, top row first: one letter per column. */
const LETTERS: Record<string, SymbolId> = { C: 'candle', M: 'marigold', T: 'tequila', R: 'trumpet', G: 'guitar', K: 'calavera', W: 'wild', S: 'scatter' }
function grid(...rows: string[]): Grid {
  return Array.from({ length: 5 }, (_, col) => rows.map((line) => LETTERS[line[col]!]!))
}

function rounds(count: number, label: string, options: { ante?: boolean; config?: ExplosivoConfig } = {}): RoundOutcome[] {
  return Array.from({ length: count }, (_, i) => spin(createSeededRng(`${label}-${i}`), { bet: 100, ante: options.ante, seed: `${label}-${i}` }, options.config))
}

/** Seeded rounds until one satisfies `test` (searching is deterministic). */
function findRound(label: string, test: (round: RoundOutcome) => boolean, config?: ExplosivoConfig, limit = 20_000): RoundOutcome {
  for (let i = 0; i < limit; i += 1) {
    const round = spin(createSeededRng(`${label}-${i}`), { bet: 100 }, config)
    if (test(round)) return round
  }
  throw new Error(`no round for ${label} in ${limit} seeds`)
}

describe('clusters', () => {
  it('needs five orthogonally connected tiles', () => {
    const four = grid('CCMTR', 'CCTMR', 'MTRGT', 'TRGMK', 'RGMKT')
    expect(engine.findClusters(four)).toEqual([])
    const five = grid('CCMTR', 'CCTMR', 'CTRGT', 'TRGMK', 'RGMKT')
    const found = engine.findClusters(five)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ symbol: 'candle', size: 5, wilds: 0, pay: engine.pay('candle', 5) })
    const six = grid('CCMTR', 'CCTMR', 'CCRGT', 'TRGMK', 'RGMKT')
    expect(engine.findClusters(six)[0]!.size).toBe(6)
  })

  it('ignores diagonal-only contact', () => {
    const diagonal = grid('CMCMC', 'MCMCM', 'CMCMC', 'TRGKT', 'RGKTR')
    expect(engine.findClusters(diagonal)).toEqual([])
  })

  it('lets wilds substitute, and a wild may serve two clusters at once', () => {
    // Candles left of the wild, marigolds right of it: both groups reach five through it.
    const shared = grid('CCWMM', 'CCRMM', 'TKGKT', 'RGTGR', 'KTRTK')
    const found = engine.findClusters(shared)
    expect(found.map((cluster) => [cluster.symbol, cluster.size, cluster.wilds])).toEqual([
      ['candle', 5, 1],
      ['marigold', 5, 1],
    ])
  })

  it('never pays wilds alone or clusters of scatters', () => {
    // Five wilds and five scatters, touching nothing but each other.
    const alone = grid('WWWWW', 'SSSSS', 'CMTRG', 'MTRGK', 'TRGKC')
    expect(engine.findClusters(alone)).toEqual([])
  })

  it('reads the paytable by size band', () => {
    const pays = EXPLOSIVO_CONFIG.paytable.calavera.map((value) => Math.round(value * PAY_UNITS_PER_STAKE))
    expect(engine.pay('calavera', 4)).toBe(0)
    expect(engine.pay('calavera', 5)).toBe(pays[0])
    expect(engine.pay('calavera', 11)).toBe(pays[5]) // 10
    expect(engine.pay('calavera', 14)).toBe(pays[6]) // 12
    expect(engine.pay('calavera', 25)).toBe(pays[10])
  })
})

describe('avalanche', () => {
  const sample = rounds(400, 'avalanche')

  function settle(holes: HoleGrid, step: RoundOutcome['spins'][number]['steps'][number]): (SymbolId | null)[][] {
    const next = holes.map((col) => col.slice())
    for (const fall of step.falls) {
      expect(next[fall.col]![fall.fromRow]).toBe(fall.symbol)
      next[fall.col]![fall.fromRow] = null
    }
    for (const fall of step.falls) next[fall.col]![fall.toRow] = fall.symbol
    for (const entry of step.entries) {
      expect(entry.fromRow).toBeLessThan(0)
      expect(next[entry.col]![entry.toRow]).toBeNull()
      next[entry.col]![entry.toRow] = entry.symbol
    }
    return next
  }

  it('replays every recorded step exactly and leaves the grid full', () => {
    let steps = 0
    for (const round of sample) {
      for (const result of round.spins) {
        let current = result.grid
        let won = 0
        for (const step of result.steps) {
          steps += 1
          expect(step.grid).toEqual(current)
          expect(engine.findClusters(step.grid)).toEqual(step.clusters)
          const removed = new Set(step.removed.map(({ col, row }) => `${col},${row}`))
          for (const { col, row } of step.removed) expect(step.holes[col]![row]).toBeNull()
          for (const { col, row } of step.wilds) expect(step.holes[col]![row]).toBe('wild')
          const holes = step.holes.flat().filter((cell) => cell === null).length
          expect(holes).toBe(removed.size)
          expect(step.entries).toHaveLength(holes)
          expect(settle(step.holes, step)).toEqual(step.after)
          expect(step.after.flat().every((cell) => cell !== null)).toBe(true)
          expect(step.pay).toBe(step.clusters.reduce((sum, cluster) => sum + cluster.pay, 0))
          if (!step.capped) expect(step.win).toBe(step.pay * step.multiplier)
          won += step.win
          current = step.after
        }
        expect(result.final).toEqual(current)
        expect(engine.findClusters(result.final).length === 0 || result.capped).toBe(true)
        expect(result.win).toBe(won)
      }
    }
    expect(steps).toBeGreaterThan(100)
  })

  it('climbs the ladder once per winning resolution, resetting each paid spin', () => {
    for (const round of sample) {
      expect(round.spins[0]!.ladderStart).toBe(0)
      for (const result of round.spins) {
        const ladder = result.free ? EXPLOSIVO_CONFIG.ladder.free : EXPLOSIVO_CONFIG.ladder.base
        let index = result.ladderStart
        for (const step of result.steps) {
          expect(step.ladderIndex).toBe(index)
          expect(step.multiplier).toBe(ladder[index])
          expect(step.nextLadderIndex).toBe(Math.min(ladder.length - 1, index + 1 + step.wilds.length * EXPLOSIVO_CONFIG.wilds.ladderBonus))
          index = step.nextLadderIndex
        }
        expect(result.ladderEnd).toBe(index)
      }
    }
  })

  it('is reproducible from its seed, and the fast path matches it draw for draw', () => {
    const again = rounds(400, 'avalanche')
    expect(again.map((round) => ({ ...round, roundId: '' }))).toEqual(sample.map((round) => ({ ...round, roundId: '' })))
    for (let i = 0; i < 3000; i += 1) {
      const full = spin(createSeededRng(`fast-${i}`), { bet: 100 })
      const fast = simulateRound(createSeededRng(`fast-${i}`), false, engine)
      expect([fast.units, fast.freeSpins, fast.capped]).toEqual([full.units, full.freeSpins, full.capped])
    }
  })
})

describe('explosivo wilds', () => {
  const round = findRound('wild', (r) => r.spins[0]!.steps.some((step) => step.wilds.length > 0))
  const step = round.spins[0]!.steps.find((s) => s.wilds.length > 0)!

  it('appear inside the calavera cluster that created them, one per cluster', () => {
    const calaveras = step.clusters.filter((cluster) => cluster.symbol === 'calavera')
    expect(step.wilds).toHaveLength(calaveras.length)
    for (const wild of step.wilds) {
      expect(calaveras.some((cluster) => cluster.cells.some((cell) => cell.col === wild.col && cell.row === wild.row))).toBe(true)
    }
  })

  it('add exactly one extra ladder step per wild', () => {
    expect(step.nextLadderIndex - step.ladderIndex).toBe(Math.min(1 + step.wilds.length, EXPLOSIVO_CONFIG.ladder.base.length - 1 - step.ladderIndex))
  })

  it('can be switched off by config', () => {
    const off: ExplosivoConfig = { ...EXPLOSIVO_CONFIG, wilds: { ...EXPLOSIVO_CONFIG.wilds, enabled: false } }
    for (const r of rounds(300, 'wild-off', { config: off })) {
      for (const s of r.spins) for (const st of s.steps) {
        expect(st.wilds).toEqual([])
        expect(st.nextLadderIndex).toBe(Math.min(st.ladderIndex + 1, (s.free ? off.ladder.free : off.ladder.base).length - 1))
      }
    }
    const noBonus: ExplosivoConfig = { ...EXPLOSIVO_CONFIG, wilds: { ...EXPLOSIVO_CONFIG.wilds, ladderBonus: 0 } }
    const r = findRound('wild', (x) => x.spins[0]!.steps.some((s) => s.wilds.length > 0), noBonus)
    const s = r.spins[0]!.steps.find((x) => x.wilds.length > 0)!
    expect(s.nextLadderIndex).toBe(Math.min(s.ladderIndex + 1, noBonus.ladder.base.length - 1))
  })
})

describe('free spins', () => {
  const triggered = findRound('feature', (r) => r.freeSpins > 0)

  it('three scatters award ten, played without stake on a ladder that never resets', () => {
    const paid = triggered.spins[0]!
    expect(paid.scatters.length).toBeGreaterThanOrEqual(3)
    expect(paid.freeSpinsAwarded).toBe(10)
    expect(triggered.cost).toBe(100)
    const free = triggered.spins.slice(1)
    expect(free.length).toBe(triggered.freeSpins)
    expect(free.every((s) => s.free)).toBe(true)
    expect(free[0]!.ladderStart).toBe(0)
    for (let i = 1; i < free.length; i += 1) expect(free[i]!.ladderStart).toBe(free[i - 1]!.ladderEnd)
    expect(free.at(-1)!.freeSpinsLeft).toBe(0)
  })

  it('two scatters retrigger five, capped at fifty in total', () => {
    const retriggered = findRound('retrigger', (r) => r.spins.some((s) => s.free && s.freeSpinsAwarded > 0))
    const spinWithAward = retriggered.spins.find((s) => s.free && s.freeSpinsAwarded > 0)!
    expect(spinWithAward.scatters.length).toBeGreaterThanOrEqual(2)
    expect(spinWithAward.freeSpinsAwarded).toBe(5)

    // A strip full of scatters retriggers every spin: the total stops at 50.
    const generous: ExplosivoConfig = {
      ...EXPLOSIVO_CONFIG,
      strips: { base: EXPLOSIVO_CONFIG.strips.base, free: EXPLOSIVO_CONFIG.strips.free.map((column) => ({ ...column, scatter: 1_000_000 })) },
      ante: { ...EXPLOSIVO_CONFIG.ante, scatterWeight: 1_000_000 },
    }
    const long = spin(createSeededRng('cap-50'), { bet: 100, ante: true }, generous)
    expect(long.freeSpins).toBe(50)
    expect(long.spins).toHaveLength(51)
    expect(long.cost).toBe(125)
  })
})

describe('ante bet', () => {
  it('costs 25% more and lands measurably more scatters on the same seeds', () => {
    let plain = 0
    let ante = 0
    for (let i = 0; i < 40_000; i += 1) {
      plain += engine.spin(createSeededRng(`ante-${i}`), 'base', 'base', 0, 0, false).scatters
      ante += engine.spin(createSeededRng(`ante-${i}`), 'ante', 'base', 0, 0, false).scatters
    }
    expect(ante / plain).toBeGreaterThan(1.1)
    expect(spin(createSeededRng('a'), { bet: 400, ante: true }).cost).toBe(500)
    expect(() => spin(createSeededRng('a'), { bet: 30 })).toThrow(RangeError)
  })
})

describe('caps and chips', () => {
  it('stops the round exactly at the maximum win', () => {
    const tight: ExplosivoConfig = { ...EXPLOSIVO_CONFIG, maxWin: 3 }
    const capped = findRound('cap', (r) => r.capped, tight)
    expect(capped.units).toBe(3 * PAY_UNITS_PER_STAKE)
    expect(capped.win).toBe(300)
    const last = capped.spins.at(-1)!
    expect(last.steps.at(-1)!.capped).toBe(true)
    expect(last.freeSpinsLeft).toBe(0)
  })

  it('pays whole chips at every bet level', () => {
    const sample = rounds(300, 'chips').filter((r) => r.units > 0)
    for (const level of EXPLOSIVO_CONFIG.betLevels) {
      for (const round of sample) expect(Number.isInteger((level * round.units) / PAY_UNITS_PER_STAKE)).toBe(true)
      expect(Number.isInteger((level * (100 + EXPLOSIVO_CONFIG.ante.costPercent)) / 100)).toBe(true)
    }
  })
})

describe('feature buy', () => {
  it('plays a scatter spin that grants the bonus, then the free spins', () => {
    const round = buyBonus(createSeededRng('buy-1'), { bet: 100, seed: 'buy-1' })
    expect(round.bonusBuy).toBe(true)
    expect(round.ante).toBe(false)
    expect(round.cost).toBe(9340)
    expect(bonusCost(100)).toBe(9340)
    const trigger = round.spins[0]!
    expect(trigger.free).toBe(false)
    expect(trigger.scatters.length).toBeGreaterThanOrEqual(EXPLOSIVO_CONFIG.freeSpins.trigger)
    expect(trigger.freeSpinsAwarded).toBe(EXPLOSIVO_CONFIG.bonusBuy.award)
    expect(round.spins.slice(1).every((s) => s.free && s.index > 0)).toBe(true)
    expect(round.freeSpins).toBeGreaterThanOrEqual(EXPLOSIVO_CONFIG.bonusBuy.award)
    expect(round.freeSpins).toBeLessThanOrEqual(EXPLOSIVO_CONFIG.freeSpins.maxTotal)
    expect(round.units).toBeLessThanOrEqual(EXPLOSIVO_CONFIG.maxWin * PAY_UNITS_PER_STAKE)
    expect(() => buyBonus(createSeededRng('buy-x'), { bet: 30 })).toThrow(RangeError)
  })

  it('shows the scatters it announces, from the first drop to the resting grid', () => {
    const rng = createSeededRng('buy-visible')
    const scattersIn = (grid: Grid) => grid.flat().filter((symbol) => symbol === 'scatter').length
    for (let i = 0; i < 300; i += 1) {
      const trigger = buyBonus(rng, { bet: 100 }).spins[0]!
      expect(scattersIn(trigger.grid)).toBeGreaterThanOrEqual(EXPLOSIVO_CONFIG.freeSpins.trigger)
      expect(scattersIn(trigger.final)).toBe(trigger.scatters.length)
      for (const { col, row } of trigger.scatters) expect(trigger.final[col]![row]).toBe('scatter')
      // Every cascade starts from the grid the previous one left behind.
      trigger.steps.forEach((step, k) => expect(step.grid).toEqual(k === 0 ? trigger.grid : trigger.steps[k - 1]!.after))
      expect(trigger.steps.at(-1)?.after ?? trigger.grid).toEqual(trigger.final)
    }
  })

  it('prices the trigger spin plus feature from the recorded means so it cannot be farmed', () => {
    const rtp = (CALIBRATION.buyTriggerSpin + CALIBRATION.featureMean) / EXPLOSIVO_CONFIG.bonusBuy.costMultiplier
    expect(rtp).toBeGreaterThanOrEqual(0.96)
    expect(rtp).toBeLessThanOrEqual(0.965)
    // The buy uses the same free engine, so its sampled value matches the record.
    const rng = createSeededRng('buy-rtp')
    let sum = 0
    const n = 20_000
    for (let i = 0; i < n; i += 1) sum += buyBonus(rng, { bet: 100 }).units / PAY_UNITS_PER_STAKE
    // High volatility: one feature has SD ~230x, so 20k samples give ~0.017 RTP se.
    expect(Math.abs(sum / n / EXPLOSIVO_CONFIG.bonusBuy.costMultiplier - rtp)).toBeLessThan(0.07)
  }, 30_000)
})

/**
 * Economy. The band is established by the large calibration run recorded in
 * calibration.ts (method and confidence interval there). A 200k-spin test cannot
 * verify a ±0.25% band for this game — its 95% interval is about ±7% — so this test
 * (1) pins the config to the calibrated fingerprint, (2) checks that the recorded
 * interval lies inside the band, and (3) re-measures each component with a fixed
 * seed and requires it to agree with the record within 4.5 standard errors.
 */
describe('return to player', () => {
  const rng: Rng = createSeededRng('explosivo-rtp-v1')

  it('uses the calibrated config', () => {
    expect(configFingerprint()).toBe(CALIBRATION.fingerprint)
  })

  it('was calibrated inside 96.0–96.5% for both stakes, with the interval inside the band', () => {
    for (const mode of [CALIBRATION.base, CALIBRATION.ante]) {
      expect(mode.ci95[0]).toBeGreaterThanOrEqual(0.96)
      expect(mode.ci95[1]).toBeLessThanOrEqual(0.965)
    }
  })

  it('reproduces the paid-spin component and the trigger rate (seeded, 200k spins each)', () => {
    for (const [mode, record] of [['base', CALIBRATION.base], ['ante', CALIBRATION.ante]] as const) {
      const n = 200_000
      let sum = 0
      let sumSq = 0
      let triggers = 0
      for (let i = 0; i < n; i += 1) {
        const result = engine.spin(rng, mode, 'base', 0, 0, false)
        const x = result.units / PAY_UNITS_PER_STAKE
        sum += x
        sumSq += x * x
        if (result.scatters >= EXPLOSIVO_CONFIG.freeSpins.trigger) triggers += 1
      }
      const mean = sum / n
      const se = Math.sqrt((sumSq / n - mean * mean) / n)
      expect(Math.abs(mean - record.paidSpin)).toBeLessThan(4.5 * se)
      const p = 1 / record.triggerOneIn
      expect(Math.abs(triggers / n - p)).toBeLessThan(4.5 * Math.sqrt((p * (1 - p)) / n))
    }
  })

  it('reproduces the feature value (seeded, 15k features)', () => {
    const m = 15_000
    let sum = 0
    for (let i = 0; i < m; i += 1) sum += simulateFeature(rng, 0, engine).units / PAY_UNITS_PER_STAKE
    expect(Math.abs(sum / m - CALIBRATION.featureMean)).toBeLessThan((4.5 * CALIBRATION.featureSd) / Math.sqrt(m))
  })

  it('never pays more than 2,000× in a seeded run of 200k full rounds', () => {
    const local = createEngine()
    const sim = createSeededRng('explosivo-rounds-v1')
    let staked = 0
    let returned = 0
    let max = 0
    for (let i = 0; i < 200_000; i += 1) {
      const round = simulateRound(sim, false, local)
      staked += PAY_UNITS_PER_STAKE
      returned += round.units
      max = Math.max(max, round.units)
    }
    expect(max).toBeLessThanOrEqual(EXPLOSIVO_CONFIG.maxWin * PAY_UNITS_PER_STAKE)
    // Only a smoke check: the 95% interval of 200k rounds is about ±7 points.
    expect(Math.abs(returned / staked - CALIBRATION.base.rtp)).toBeLessThan(4.5 * (CALIBRATION.base.plainSdPerRound / Math.sqrt(200_000)))
  })
})
