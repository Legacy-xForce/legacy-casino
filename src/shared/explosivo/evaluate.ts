/**
 * Esqueleto Explosivo — the rules engine. Pure: no Vue, no three, no Math.random().
 *
 * The hot loop works on a flat `Int8Array` (index = col × rows + row, symbol codes
 * = index in SYMBOL_IDS) so the calibration can run hundreds of millions of spins.
 * When `record` is on, every step is also written out as the plain objects of
 * `types.ts` for the store and the presenters.
 */
import type { Rng } from '../rng'
import { EXPLOSIVO_CONFIG, PAY_SYMBOLS, PAY_UNITS_PER_STAKE, type ColumnWeights, type ExplosivoConfig } from './config'
import {
  SYMBOL_IDS,
  type CascadeStep,
  type Cluster,
  type Grid,
  type HoleGrid,
  type PaySymbol,
  type Position,
  type SpinOutcome,
  type SymbolId,
  type TileEntry,
  type TileFall,
} from './types'

const WILD = SYMBOL_IDS.indexOf('wild')
const SCATTER = SYMBOL_IDS.indexOf('scatter')
const EMPTY = -1
const PAY_CODES = PAY_SYMBOLS.map((id) => SYMBOL_IDS.indexOf(id)).sort((a, b) => a - b)

export type StripSet = 'base' | 'ante' | 'free'

interface Table {
  total: number
  /** cumulative[k] = sum of weights of codes 0..k. */
  cumulative: Int32Array
}

function table(weights: ColumnWeights, scatterOverride?: number): Table {
  const cumulative = new Int32Array(SYMBOL_IDS.length)
  let total = 0
  SYMBOL_IDS.forEach((id, code) => {
    const weight = id === 'scatter' && scatterOverride !== undefined ? scatterOverride : weights[id]
    if (!Number.isInteger(weight) || weight < 0) throw new RangeError(`Weight of ${id} must be a non-negative integer, got ${weight}`)
    total += weight
    cumulative[code] = total
  })
  if (total <= 0) throw new RangeError('A column needs a positive total weight')
  return { total, cumulative }
}

export interface Engine {
  readonly config: ExplosivoConfig
  readonly cells: number
  /** Pay in units for `size` tiles of `symbol` (0 below the minimum). */
  pay(symbol: PaySymbol, size: number): number
  /** Find every paying cluster in a resting grid. */
  findClusters(grid: Grid): Cluster[]
  /**
   * Play one spin from a fresh drop. `roundUnits` is the round win before this spin
   * (for the cap). `minScatters` lands at least that many scatters with the first
   * drop (feature buy). Returns the spin's own win in units.
   */
  spin(rng: Rng, strips: StripSet, ladder: 'base' | 'free', ladderStart: number, roundUnits: number, record: boolean, minScatters?: number): FlatSpin
}

export interface FlatSpin {
  units: number
  scatters: number
  ladderEnd: number
  capped: boolean
  /** Present when `record` was on. */
  detail?: Omit<SpinOutcome, 'index' | 'free' | 'freeSpinsAwarded' | 'freeSpinsLeft' | 'roundWin'>
}

export function createEngine(config: ExplosivoConfig = EXPLOSIVO_CONFIG): Engine {
  const { columns, rows, minCluster } = config
  const cells = columns * rows
  if (config.strips.base.length !== columns || config.strips.free.length !== columns) throw new RangeError('One weight table per column')

  const tables: Record<StripSet, Table[]> = {
    base: config.strips.base.map((weights) => table(weights)),
    ante: config.strips.base.map((weights) => table(weights, config.ante.scatterWeight)),
    free: config.strips.free.map((weights) => table(weights)),
  }

  // payTable[code * (cells + 1) + size] in units.
  const payTable = new Int32Array(SYMBOL_IDS.length * (cells + 1))
  for (const id of PAY_SYMBOLS) {
    const code = SYMBOL_IDS.indexOf(id)
    const pays = config.paytable[id]
    if (pays.length !== config.sizeBands.length) throw new RangeError(`Paytable of ${id} needs ${config.sizeBands.length} entries`)
    for (let size = minCluster; size <= cells; size += 1) {
      let band = -1
      config.sizeBands.forEach((limit, index) => {
        if (limit <= size) band = index
      })
      if (band < 0) continue
      const units = Math.round(pays[band]! * PAY_UNITS_PER_STAKE)
      if (Math.abs(units - pays[band]! * PAY_UNITS_PER_STAKE) > 1e-9) throw new RangeError(`Pay ${pays[band]} of ${id} is not a multiple of 0.1`)
      payTable[code * (cells + 1) + size] = units
    }
  }

  const neighbours: Int8Array[] = Array.from({ length: cells }, (_, index) => {
    const col = Math.floor(index / rows)
    const row = index % rows
    const list: number[] = []
    if (row > 0) list.push(index - 1)
    if (row < rows - 1) list.push(index + 1)
    if (col > 0) list.push(index - rows)
    if (col < columns - 1) list.push(index + rows)
    return Int8Array.from(list)
  })

  const capUnits = config.maxWin * PAY_UNITS_PER_STAKE
  const wildCode = config.wilds.enabled ? SYMBOL_IDS.indexOf(config.wilds.fromSymbol) : -2
  const ladders = { base: config.ladder.base, free: config.ladder.free }

  // Scratch buffers, reused by every call (the engine is single-threaded).
  const grid = new Int8Array(cells)
  const stamp = new Int32Array(cells)
  let stampValue = 0
  const queue = new Int8Array(cells)
  // A wild can belong to clusters of several symbols, so cells may repeat across clusters.
  const clusterCells = new Int8Array(cells * PAY_CODES.length)
  const clusterSymbol = new Int8Array(cells)
  const clusterStart = new Int16Array(cells)
  const clusterSize = new Int8Array(cells)
  const clusterWilds = new Int8Array(cells)
  const removed = new Uint8Array(cells)
  const counts = new Int8Array(SYMBOL_IDS.length)

  function draw(rng: Rng, column: Table): number {
    const roll = rng.int(column.total)
    const cumulative = column.cumulative
    let code = 0
    while (roll >= cumulative[code]!) code += 1
    return code
  }

  /** Fills `grid` from scratch. */
  function fill(rng: Rng, set: Table[]) {
    for (let col = 0; col < columns; col += 1) {
      const column = set[col]!
      for (let row = 0; row < rows; row += 1) grid[col * rows + row] = draw(rng, column)
    }
  }

  /** Tops the fresh drop up to `wanted` scatters, adding at most one per scatter-free column. */
  function landScatters(rng: Rng, wanted: number) {
    let showing = 0
    const open: number[] = []
    for (let col = 0; col < columns; col += 1) {
      let here = 0
      for (let row = 0; row < rows; row += 1) if (grid[col * rows + row] === SCATTER) here += 1
      if (here === 0) open.push(col)
      showing += here
    }
    while (showing < wanted && open.length > 0) {
      const [col] = open.splice(rng.int(open.length), 1)
      grid[col! * rows + rng.int(rows)] = SCATTER
      showing += 1
    }
  }

  /** Writes clusters into the cluster buffers; returns how many. */
  function scan(): number {
    counts.fill(0)
    for (let i = 0; i < cells; i += 1) counts[grid[i]!]! += 1
    const wilds = counts[WILD]!
    let found = 0
    let used = 0
    for (const code of PAY_CODES) {
      if (counts[code] === 0 || counts[code]! + wilds < minCluster) continue
      stampValue += 1
      for (let start = 0; start < cells; start += 1) {
        if (grid[start] !== code || stamp[start] === stampValue) continue
        // Flood fill over this symbol and wilds.
        let head = 0
        let tail = 0
        queue[tail++] = start
        stamp[start] = stampValue
        while (head < tail) {
          const cell = queue[head++]!
          const links = neighbours[cell]!
          for (let k = 0; k < links.length; k += 1) {
            const next = links[k]!
            if (stamp[next] === stampValue) continue
            const symbol = grid[next]
            if (symbol !== code && symbol !== WILD) continue
            stamp[next] = stampValue
            queue[tail++] = next
          }
        }
        // Wild cells were stamped too; un-stamp them so the next group of this symbol can use them.
        let wildCount = 0
        for (let k = 0; k < tail; k += 1) {
          if (grid[queue[k]!] === WILD) {
            wildCount += 1
            stamp[queue[k]!] = 0
          }
        }
        if (tail < minCluster || wildCount === tail) continue
        clusterSymbol[found] = code
        clusterStart[found] = used
        clusterSize[found] = tail
        clusterWilds[found] = wildCount
        for (let k = 0; k < tail; k += 1) clusterCells[used++] = queue[k]!
        found += 1
      }
    }
    return found
  }

  const position = (index: number): Position => ({ col: Math.floor(index / rows), row: index % rows })
  function toGrid(source: Int8Array): Grid {
    return Array.from({ length: columns }, (_, col) => Array.from({ length: rows }, (_, row) => SYMBOL_IDS[source[col * rows + row]!]!))
  }
  function toHoles(source: Int8Array): HoleGrid {
    return Array.from({ length: columns }, (_, col) =>
      Array.from({ length: rows }, (_, row) => {
        const code = source[col * rows + row]!
        return code === EMPTY ? null : SYMBOL_IDS[code]!
      }),
    )
  }
  function toCluster(index: number): Cluster {
    const start = clusterStart[index]!
    const size = clusterSize[index]!
    const symbol = SYMBOL_IDS[clusterSymbol[index]!] as PaySymbol
    const list: number[] = []
    for (let k = 0; k < size; k += 1) list.push(clusterCells[start + k]!)
    list.sort((a, b) => a - b)
    return {
      symbol,
      cells: list.map(position),
      size,
      wilds: clusterWilds[index]!,
      pay: payTable[clusterSymbol[index]! * (cells + 1) + size]!,
    }
  }

  function spin(rng: Rng, strips: StripSet, ladderName: 'base' | 'free', ladderStart: number, roundUnits: number, record: boolean, minScatters = 0): FlatSpin {
    const set = tables[strips]
    const ladder = ladders[ladderName]
    const top = ladder.length - 1
    fill(rng, set)
    if (minScatters > 0) landScatters(rng, minScatters)
    const steps: CascadeStep[] = []
    const startGrid = record ? toGrid(grid) : null
    let ladderIndex = Math.min(ladderStart, top)
    let units = 0
    let capped = false

    for (let stepIndex = 0; ; stepIndex += 1) {
      const found = scan()
      if (found === 0) break
      const before = record ? toGrid(grid) : null
      const clusters = record ? Array.from({ length: found }, (_, k) => toCluster(k)) : null

      let pay = 0
      removed.fill(0)
      for (let c = 0; c < found; c += 1) {
        pay += payTable[clusterSymbol[c]! * (cells + 1) + clusterSize[c]!]!
        const start = clusterStart[c]!
        for (let k = 0; k < clusterSize[c]!; k += 1) removed[clusterCells[start + k]!] = 1
      }
      const multiplier = ladder[ladderIndex]!
      let win = pay * multiplier
      if (roundUnits + units + win >= capUnits) {
        win = capUnits - roundUnits - units
        capped = true
      }
      units += win

      // Explosivo Wilds: one per winning calavera cluster, at one of its cells.
      let wildsPlaced = 0
      const wildCells: number[] = []
      for (let c = 0; c < found; c += 1) {
        if (clusterSymbol[c] !== wildCode) continue
        const cell = clusterCells[clusterStart[c]! + rng.int(clusterSize[c]!)]!
        removed[cell] = 0
        grid[cell] = WILD
        wildsPlaced += 1
        if (record) wildCells.push(cell)
      }
      const removedList: Position[] = []
      for (let i = 0; i < cells; i += 1) {
        if (!removed[i]) continue
        grid[i] = EMPTY
        if (record) removedList.push(position(i))
      }
      const holes = record ? toHoles(grid) : null

      // Avalanche: survivors slide down, new tiles fill from the top.
      const falls: TileFall[] = []
      const entries: TileEntry[] = []
      for (let col = 0; col < columns; col += 1) {
        const base = col * rows
        let target = rows - 1
        for (let row = rows - 1; row >= 0; row -= 1) {
          const code = grid[base + row]!
          if (code === EMPTY) continue
          if (target !== row) {
            grid[base + target] = code
            grid[base + row] = EMPTY
            if (record) falls.push({ col, fromRow: row, toRow: target, symbol: SYMBOL_IDS[code]! })
          }
          target -= 1
        }
        const missing = target + 1
        const column = set[col]!
        for (let row = 0; row < missing; row += 1) {
          const code = draw(rng, column)
          grid[base + row] = code
          if (record) entries.push({ col, fromRow: row - missing, toRow: row, symbol: SYMBOL_IDS[code]! })
        }
      }

      const nextLadderIndex = Math.min(top, ladderIndex + 1 + wildsPlaced * config.wilds.ladderBonus)
      if (record) {
        steps.push({
          index: stepIndex,
          grid: before!,
          clusters: clusters!,
          ladderIndex,
          multiplier,
          pay,
          win,
          removed: removedList,
          wilds: wildCells.sort((a, b) => a - b).map(position),
          holes: holes!,
          falls,
          entries,
          after: toGrid(grid),
          nextLadderIndex,
          roundWin: roundUnits + units,
          capped,
        })
      }
      ladderIndex = nextLadderIndex
      if (capped) break
    }

    let scatters = 0
    const scatterList: Position[] = []
    for (let i = 0; i < cells; i += 1) {
      if (grid[i] !== SCATTER) continue
      scatters += 1
      if (record) scatterList.push(position(i))
    }
    const result: FlatSpin = { units, scatters, ladderEnd: ladderIndex, capped }
    if (record) {
      result.detail = {
        grid: startGrid!,
        steps,
        final: toGrid(grid),
        scatters: scatterList,
        ladderStart: Math.min(ladderStart, top),
        ladderEnd: ladderIndex,
        win: units,
        capped,
      }
    }
    return result
  }

  function findClusters(source: Grid): Cluster[] {
    if (source.length !== columns || source.some((col) => col.length !== rows)) throw new RangeError(`Grid must be ${columns}×${rows}`)
    for (let col = 0; col < columns; col += 1) {
      for (let row = 0; row < rows; row += 1) {
        const code = SYMBOL_IDS.indexOf(source[col]![row]! as SymbolId)
        if (code < 0) throw new RangeError(`Unknown symbol ${source[col]![row]}`)
        grid[col * rows + row] = code
      }
    }
    const found = scan()
    return Array.from({ length: found }, (_, k) => toCluster(k))
  }

  return {
    config,
    cells,
    pay: (symbol, size) => (size < 0 || size > cells ? 0 : payTable[SYMBOL_IDS.indexOf(symbol) * (cells + 1) + size]!),
    findClusters,
    spin,
  }
}
