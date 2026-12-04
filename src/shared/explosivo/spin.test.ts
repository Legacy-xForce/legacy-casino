import { describe, expect, it } from 'vitest'
import { createSeededRng, type Rng } from '../rng'
import { CALIBRATION } from './calibration'
import {
  bonusCost,
  configFingerprint,
  EXPLOSIVO_CONFIG,
  ladderFor,
  meterLevel,
  PAY_UNITS_PER_STAKE,
  triggerAward,
  type ExplosivoConfig,
} from './config'
import { createEngine } from './evaluate'
import { buyBonus, engineFor, simulateFeature, simulateRound, spin } from './spin'
import type { Grid, HoleGrid, RoundOutcome, SymbolId } from './types'

const engine = engineFor()

/** Rows as strings, top row first: one letter per column. */
const LETTERS: Record<string, SymbolId> = {
  C: 'candle',
  M: 'marigold',
  T: 'tequila',
  R: 'trumpet',
  G: 'guitar',
  K: 'calavera',
  W: 'wild',
  S: 'scatter',
}
function grid(...rows: string[]): Grid {
  return Array.from({ length: 5 }, (_, col) => rows.map((line) => LETTERS[line[col]!]!))
}

function rounds(count: number, label: string, options: { ante?: boolean; config?: ExplosivoConfig } = {}): RoundOutcome[] {
  return Array.from({ length: count }, (_, i) =>
    spin(createSeededRng(`${label}-${i}`), { bet: 100, ante: options.ante, seed: `${label}-${i}` }, options.config),
  )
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

  it('climbs the ladder once per avalanche, starting over on every spin', () => {
    for (const round of sample) {
      for (const result of round.spins) {
        const ladder = ladderFor(result.level)
        result.steps.forEach((step, k) => {
          expect(step.ladderIndex).toBe(Math.min(k, ladder.length - 1))
          expect(step.multiplier).toBe(ladder[step.ladderIndex])
          expect(step.nextLadderIndex).toBe(Math.min(k + 1, ladder.length - 1))
        })
      }
    }
  })

  it('doubles on every step, and doubles the whole ladder per meter level', () => {
    expect(EXPLOSIVO_CONFIG.ladder).toEqual([1, 2, 4, 8, 16, 32])
    expect(ladderFor(0)).toEqual([...EXPLOSIVO_CONFIG.ladder])
    expect(ladderFor(1)).toEqual([2, 4, 8, 16, 32, 64])
    expect(ladderFor(EXPLOSIVO_CONFIG.meter.levels).at(-1)).toBe(1024)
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
  const sample = rounds(1500, 'blast')
  const steps = sample.flatMap((round) => round.spins.flatMap((result) => result.steps))
  const same = (a: { col: number; row: number }, b: { col: number; row: number }) => a.col === b.col && a.row === b.row

  it('all explode in the avalanche in which they show', () => {
    let detonations = 0
    for (const step of steps) {
      const showing = step.grid.flatMap((column, col) => column.flatMap((symbol, row) => (symbol === 'wild' ? [{ col, row }] : [])))
      expect(step.detonated).toEqual(showing)
      detonations += showing.length
      // Only a wild created in this step is left standing.
      for (const [col, column] of step.holes.entries()) {
        column.forEach((symbol, row) => {
          if (symbol === 'wild') expect(step.wilds.some((wild) => same(wild, { col, row }))).toBe(true)
        })
      }
    }
    expect(detonations).toBeGreaterThan(50)
  })

  it('clear the 3×3 around them, sparing top skulls and scatters', () => {
    let spared = 0
    for (const step of steps) {
      const clusterCells = step.clusters.flatMap((cluster) => cluster.cells)
      const near = (cell: { col: number; row: number }) =>
        step.detonated.some((w) => Math.abs(w.col - cell.col) <= 1 && Math.abs(w.row - cell.row) <= 1)
      for (const cell of step.blasted) expect(near(cell)).toBe(true)
      for (let col = 0; col < 5; col += 1) {
        for (let row = 0; row < 5; row += 1) {
          const cell = { col, row }
          const symbol = step.grid[col]![row]!
          const gone = step.removed.some((r) => same(r, cell))
          if (clusterCells.some((c) => same(c, cell))) continue
          if (!near(cell)) expect(gone).toBe(false)
          else if (EXPLOSIVO_CONFIG.wilds.spares.includes(symbol) && symbol !== 'wild') {
            expect(gone).toBe(false)
            spared += 1
          } else expect(gone).toBe(true)
        }
      }
    }
    expect(spared).toBeGreaterThan(10)
  })

  it('make an avalanche of their own when nothing pays', () => {
    const alone = steps.find((step) => step.clusters.length === 0)!
    expect(alone.win).toBe(0)
    expect(alone.detonated.length).toBeGreaterThan(0)
    expect(alone.nextLadderIndex).toBe(Math.min(alone.ladderIndex + 1, EXPLOSIVO_CONFIG.ladder.length - 1))
  })

  it('are created one per winning calavera cluster, in place of one of its skulls', () => {
    const step = steps.find((s) => s.wilds.length > 0)!
    const calaveras = step.clusters.filter((cluster) => cluster.symbol === 'calavera')
    expect(step.wilds).toHaveLength(calaveras.length)
    for (const wild of step.wilds) {
      expect(calaveras.some((cluster) => cluster.cells.some((cell) => same(cell, wild)))).toBe(true)
      expect(step.grid[wild.col]![wild.row]).toBe('calavera')
    }
  })

  it('can be switched off by config', () => {
    const off: ExplosivoConfig = { ...EXPLOSIVO_CONFIG, wilds: { ...EXPLOSIVO_CONFIG.wilds, enabled: false } }
    for (const r of rounds(300, 'wild-off', { config: off })) {
      for (const s of r.spins)
        for (const st of s.steps) {
          expect(st.wilds).toEqual([])
          expect(st.detonated).toEqual([])
          expect(st.clusters.length).toBeGreaterThan(0)
        }
    }
  })

  it('refuses a config in which explosions could destroy scatters', () => {
    expect(() => createEngine({ ...EXPLOSIVO_CONFIG, wilds: { ...EXPLOSIVO_CONFIG.wilds, spares: ['calavera'] } })).toThrow(RangeError)
  })
})

describe('free spins', () => {
  const triggered = findRound('feature', (r) => r.freeSpins > 0)

  it('award more for more scatters: 10, 12, 14', () => {
    expect([2, 3, 4, 5].map((n) => triggerAward(n))).toEqual([0, 10, 12, 14])
    const paid = triggered.spins[0]!
    expect(paid.scatters.length).toBeGreaterThanOrEqual(3)
    expect(paid.freeSpinsAwarded).toBe(triggerAward(paid.scatters.length))
    expect(triggered.cost).toBe(100)
    const free = triggered.spins.slice(1)
    expect(free.length).toBe(triggered.freeSpins)
    expect(free.every((s) => s.free)).toBe(true)
    expect(free.at(-1)!.freeSpinsLeft).toBe(0)
  })

  it('fill the meter with exploded wilds: three double the ladder and add a spin', () => {
    expect([0, 2, 3, 5, 6, 15, 40].map((n) => meterLevel(n))).toEqual([0, 0, 1, 1, 2, 5, 5])
    const round = findRound('upgrade', (r) => r.spins.some((s) => s.upgrade && r.spins.length > s.index + 1))
    let wilds = 0
    let level = 0
    let total = 0
    for (const result of round.spins) {
      total += result.freeSpinsAwarded + (result.upgrade?.freeSpins ?? 0)
      if (!result.free) {
        expect(result).toMatchObject({ level: 0, meterWilds: 0, upgrade: null })
        continue
      }
      // The ladder in play is the level reached before this spin.
      expect(result.level).toBe(level)
      wilds += result.steps.reduce((sum, step) => sum + step.detonated.length, 0)
      expect(result.meterWilds).toBe(wilds)
      if (result.capped) break
      const reached = meterLevel(wilds)
      if (reached > level) {
        expect(result.upgrade!.level).toBe(reached)
        expect(result.upgrade!.freeSpins).toBeLessThanOrEqual((reached - level) * EXPLOSIVO_CONFIG.meter.spinsPerLevel)
      } else expect(result.upgrade).toBeNull()
      level = reached
    }
    expect(total).toBe(round.freeSpins)
  })

  it('two scatters retrigger five, capped at fifty in total', () => {
    const retriggered = findRound('retrigger', (r) => r.spins.some((s) => s.free && s.freeSpinsAwarded > 0))
    const spinWithAward = retriggered.spins.find((s) => s.free && s.freeSpinsAwarded > 0)!
    expect(spinWithAward.scatters.length).toBeGreaterThanOrEqual(2)
    expect(spinWithAward.freeSpinsAwarded).toBe(5)

    // A strip full of scatters retriggers every spin: the total stops at 50.
    const generous: ExplosivoConfig = {
      ...EXPLOSIVO_CONFIG,
      strips: {
        base: EXPLOSIVO_CONFIG.strips.base,
        free: EXPLOSIVO_CONFIG.strips.free.map((column) => ({ ...column, scatter: 1_000_000 })),
      },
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
      plain += engine.spin(createSeededRng(`ante-${i}`), 'base', 0, 0, false).scatters
      ante += engine.spin(createSeededRng(`ante-${i}`), 'ante', 0, 0, false).scatters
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
    expect(round.cost).toBe(7910)
    expect(bonusCost(100)).toBe(7910)
    const trigger = round.spins[0]!
    expect(trigger.free).toBe(false)
    expect(trigger.scatters.length).toBeGreaterThanOrEqual(EXPLOSIVO_CONFIG.freeSpins.trigger)
    expect(trigger.freeSpinsAwarded).toBe(triggerAward(trigger.scatters.length))
    expect(round.spins.slice(1).every((s) => s.free && s.index > 0)).toBe(true)
    expect(round.freeSpins).toBeGreaterThanOrEqual(EXPLOSIVO_CONFIG.freeSpins.award)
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

  it('is priced from the recorded value of a bought round so it cannot be farmed', () => {
    const rtp = CALIBRATION.buyValue / EXPLOSIVO_CONFIG.bonusBuy.costMultiplier
    expect(rtp).toBeGreaterThanOrEqual(0.96)
    expect(rtp).toBeLessThanOrEqual(0.965)
    for (const bet of EXPLOSIVO_CONFIG.betLevels) expect(bet * EXPLOSIVO_CONFIG.bonusBuy.costMultiplier).toBeCloseTo(bonusCost(bet), 6)
    // And the engine still measures what the record says.
    const rng = createSeededRng('buy-rtp')
    let sum = 0
    const n = 20_000
    for (let i = 0; i < n; i += 1) sum += buyBonus(rng, { bet: 100 }).units / PAY_UNITS_PER_STAKE
    expect(Math.abs(sum / n - CALIBRATION.buyValue)).toBeLessThan((4.5 * CALIBRATION.buySd) / Math.sqrt(n))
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
    for (const [mode, record] of [
      ['base', CALIBRATION.base],
      ['ante', CALIBRATION.ante],
    ] as const) {
      const n = 200_000
      let sum = 0
      let sumSq = 0
      let triggers = 0
      for (let i = 0; i < n; i += 1) {
        const result = engine.spin(rng, mode, 0, 0, false)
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

  it('reproduces the feature value (seeded, 15k ten-spin and longer features)', () => {
    // Features from a real spread of triggers: play paid spins until each one triggers.
    const m = 15_000
    let sum = 0
    for (let i = 0; i < m; i += 1) {
      const paid = engine.spin(rng, 'base', 0, 0, false, EXPLOSIVO_CONFIG.freeSpins.trigger)
      sum += simulateFeature(rng, paid.units, triggerAward(paid.scatters) || 10, engine).units / PAY_UNITS_PER_STAKE
    }
    // Forced triggers carry slightly different awards from natural ones, so allow a little more.
    expect(Math.abs(sum / m - CALIBRATION.featureMean)).toBeLessThan((4.5 * CALIBRATION.featureSd) / Math.sqrt(m) + 2)
  }, 30_000)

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
