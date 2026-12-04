/**
 * Esqueleto Explosivo — the 3D presenter (PLAN.md §11.4).
 *
 * Draws exactly what the store's events say; never decides anything. Every event
 * builds one gsap timeline from the event's own data (not from what is on screen),
 * so `playTimeline` can seek a late joiner to any offset, and the end of each
 * timeline is a rest state. `sync(snapshot)` jumps straight to the resting grid.
 * Cosmetic randomness (sparks, coins) is seeded from the round id.
 */
import { Color, Fog, HemisphereLight, PerspectiveCamera, Scene, Vector3, type RectAreaLight, type SpotLight } from 'three'
import { sfx, type SfxName, type SfxOptions } from '@/audio'
import { cascadeRate, cascadeShout } from '@/audio/cascade'
import type { Cluster, ExplosivoSnapshot, HoleGrid, Position, SpinEvent } from '@/shared/explosivo'
import { EXPLOSIVO_CONFIG, ladderFor } from '@/shared/explosivo/config'
import type { GameScene, PostSettings, StageContext, Viewport } from '@/three/core/types'
import { AssetLoader, CameraRig, createTimeline, DisposeBag, disposeObject, playTimeline, type Timeline } from '@/three/core'
import { applyShadowQuality, areaLight, color, ContactShadows, keyLight, materials, palette, ReflectiveFloor } from '@/three/look'
import { GlowTube, ParticleBurst } from '@/three/fx'
import { TileGrid, type Tile } from '@/three/kit/tileGrid'
import { NeonSet } from '@/three/kit/neon'
import { buildHall, NEON_ROOM, type Hall } from '@/three/kit/retroHall'
import { buildBackdrop } from './backdrop'
import { BAND_HEIGHT, buildBand, type Band } from './band'
import { BAND_LIFT, buildCabinet, buildMeter, FRONT, GRID_Y, METER_Y, PITCH, STAGE_Y, type Cabinet, type Meter } from './cabinet'
import { Sparks, type SparkBurst } from './sparks'
import { buildSymbolAtlas, cellOf } from './symbols'

export interface ExplosivoScene extends GameScene<ExplosivoSnapshot, SpinEvent> {
  /** HUD heights in CSS px so the grid is framed in the free band between them. */
  setInsets(insets: { top: number; bottom: number }): void
  /** 'play' frames the grid between the HUD bars; 'hero' is the whole cabinet (lobby still). */
  setShot(shot: 'play' | 'hero'): void
}

const COLS = EXPLOSIVO_CONFIG.columns
const ROWS = EXPLOSIVO_CONFIG.rows
/** Every multiplier any meter level can show. */
const LADDER_LABELS = [...new Set(Array.from({ length: EXPLOSIVO_CONFIG.meter.levels + 1 }, (_, level) => ladderFor(level)).flat())]
const MAX_STEPS = EXPLOSIVO_CONFIG.ladder.length
const TILE_Z = -0.004
/** The grid's centre in this room: raised to give the band its stage. */
const BOARD_Y = GRID_Y + BAND_LIFT
/** From the stage floor up to the underside of the bottom row, where the band's necks end. */
const STAGE_ROOM = BOARD_Y - (ROWS * PITCH) / 2 + 0.012 - STAGE_Y

const key = (col: number, row: number) => `${col}:${row}`

const BASE_POST: PostSettings = {
  exposure: 1.0,
  bloomIntensity: 0.55,
  // High threshold: the neon blooms, the tile faces (self-lit below 1) stay crisp.
  bloomThreshold: 1.25,
  bloomRadius: 0.62,
  aoRadius: 0.28,
  aoIntensity: 1.8,
  vignette: 0.4,
  focusRange: 1.4,
  bokehScale: 1.6,
  grain: 0.022,
  contrast: 1.0,
  saturation: 1.0,
  // Neutral keeps the neon and the jewel tiles saturated; AgX greyed them.
  toneMapping: 'neutral',
}

/** Directed cell-border edges of a cluster, chained into closed loops (lattice coords). */
function outlineLoops(cells: Position[]): [number, number][][] {
  const inside = new Set(cells.map((c) => key(c.col, c.row)))
  const edges = new Map<string, [number, number][]>()
  const push = (a: [number, number], b: [number, number]) => {
    const k = `${a[0]},${a[1]}`
    if (!edges.has(k)) edges.set(k, [])
    edges.get(k)!.push(b)
  }
  for (const { col: c, row: r } of cells) {
    if (!inside.has(key(c, r - 1))) push([c, r], [c + 1, r])
    if (!inside.has(key(c + 1, r))) push([c + 1, r], [c + 1, r + 1])
    if (!inside.has(key(c, r + 1))) push([c + 1, r + 1], [c, r + 1])
    if (!inside.has(key(c - 1, r))) push([c, r + 1], [c, r])
  }
  const loops: [number, number][][] = []
  for (const [startKey, list] of edges) {
    while (list.length) {
      const start = startKey.split(',').map(Number) as [number, number]
      const loop: [number, number][] = [start]
      let next = list.pop()!
      let guard = 0
      while (`${next[0]},${next[1]}` !== startKey && guard < 200) {
        loop.push(next)
        const out = edges.get(`${next[0]},${next[1]}`)
        if (!out || !out.length) break
        next = out.pop()!
        guard += 1
      }
      loops.push(loop)
    }
  }
  return loops
}

export function createExplosivoScene(context: StageContext): ExplosivoScene {
  const scene = new Scene()
  const camera = new PerspectiveCamera(30, 16 / 10, 0.1, 40)
  const rig = new CameraRig(camera, context)
  const bag = new DisposeBag()
  const post: PostSettings = { ...BASE_POST }

  let cabinet!: Cabinet
  let meter!: Meter
  let band!: Band
  let hall!: Hall
  let neon!: NeonSet
  let grid!: TileGrid
  let sparks!: Sparks
  let coins!: ParticleBurst
  let confetti!: ParticleBurst
  let floor!: ReflectiveFloor
  let shadows!: ContactShadows
  let keyLamp!: SpotLight
  let rims: RectAreaLight[] = []
  let loaded = false

  /** What is on screen at rest (old tiles for the next spin to drop out). */
  let shown: HoleGrid = []
  let ladder: readonly number[] = EXPLOSIVO_CONFIG.ladder
  let outlines: GlowTube[] = []
  const mood = { value: 0 }
  const push = { value: 0 }
  /** Camera kick of an explosion: 1 at the blast, 0 at rest. */
  const shake = { value: 0 }
  const burstClock = { coins: -1, confetti: -1 }
  let clusterAnchor: Vector3 | null = null
  let anchorsDirty = true

  // Camera framing.
  let viewport: Viewport = { width: 1440, height: 900, pixelRatio: 1, portrait: false }
  let insets = { top: 0, bottom: 0 }
  let shot: 'play' | 'hero' = 'play'
  const basePose = { position: new Vector3(), target: new Vector3(), fov: 30 }
  const closePose = { position: new Vector3(), target: new Vector3() }

  // Mood colours (base game → free spins): magenta light boxes under a sunset crown,
  // then cyan boxes under a magenta sun.
  const warm = {
    panel: color(palette.studioMagenta).lerp(color(palette.studioViolet), 0.2),
    inner: color(palette.studioAmber, 2.6),
    outer: color(palette.studioMagenta, 1.1),
    key: color(0xd8ccff),
    glow: color(palette.studioCyan, 1),
    wall: 0.32,
  }
  const party = {
    panel: color(palette.studioCyan),
    inner: color(palette.studioMagenta, 2.6),
    outer: color(palette.studioViolet, 0.9),
    key: color(0xd8ccff).lerp(color(palette.studioMagenta), 0.35),
    glow: color(palette.studioAmber, 1),
    wall: 0.5,
  }
  /** Big-win surge of the room's neon and LED wall. */
  const surge = { value: 0 }
  const tmp = new Color()

  function play(name: SfxName, options?: SfxOptions) {
    sfx.play(name, options)
  }

  // ------------------------------------------------------------------ build

  async function build(atlas: Awaited<ReturnType<typeof buildSymbolAtlas>>) {
    const s = context.settings
    scene.background = new Color(0x0d031c)
    scene.fog = new Fog(0x1a0526, 9, 24)
    const env = context.environment('slots')
    scene.environment = env
    scene.environmentIntensity = 0.6
    // The lobby's soft violet fill, so lacquer and chrome read against the neon.
    scene.add(new HemisphereLight(0x8a7cff, 0x2a0e30, 0.9))

    floor = bag.track(
      new ReflectiveFloor({
        size: [30, 30],
        resolution: s.reflectionSize,
        roughness: 0.12,
        blur: 0.24,
        minReflectance: 0.06,
        specular: 0.08,
        color: 0x050309,
      }),
    )
    scene.add(floor)

    // Original Día de Muertos night scenery behind the cabinet.
    scene.add(buildBackdrop(bag))

    // The lobby's hall stays as structure; the painted backdrop supplies the mood.
    hall = buildHall(bag, { envMap: env })
    hall.group.position.set(0, 0, 0.6)
    scene.add(hall.group)

    cabinet = buildCabinet(bag, { envMap: env, lift: BAND_LIFT })
    scene.add(cabinet.group)

    // The skeleton band, one musician under each column.
    band = buildBand(bag, PITCH)
    band.group.position.set(0, STAGE_Y, 0.03)
    // Heights stretch to meet the skulls; the columns keep their pitch.
    band.group.scale.set(1, STAGE_ROOM / BAND_HEIGHT, 0.9)
    scene.add(band.group)

    meter = buildMeter(bag, MAX_STEPS, LADDER_LABELS)
    meter.setLadder(ladder)
    scene.add(meter.group)

    // Neon: the room's tubes plus a pair of magenta uprights and a cyan foot line for the machine.
    const w = cabinet.frame.width / 2 + 0.1
    const room = hall.strokes.map((stroke) => ({
      ...stroke,
      points: stroke.points?.map((p) => (Array.isArray(p) ? ([p[0], p[1], p[2] + 0.6] as const) : p)),
    }))
    neon = new NeonSet(bag, [
      ...room,
      {
        points: [
          [-w, 0.05, FRONT * 0.5],
          [-w, cabinet.frame.top, FRONT * 0.5],
        ],
        radius: 0.016,
        color: palette.studioMagenta,
        intensity: 5,
        group: 1,
      },
      {
        points: [
          [w, 0.05, FRONT * 0.5],
          [w, cabinet.frame.top, FRONT * 0.5],
        ],
        radius: 0.016,
        color: palette.gold,
        intensity: 4.5,
        group: 1,
      },
      {
        points: [
          [-w, 0.03, FRONT + 0.25],
          [w, 0.03, FRONT + 0.25],
        ],
        radius: 0.014,
        color: palette.studioAmber,
        intensity: 4.5,
        group: 1,
      },
    ])
    neon.setGroup(NEON_ROOM, 0.18)
    neon.setGroup(1, 0.7)
    scene.add(neon)

    // Free-standing skulls, a touch larger than their cell so the columns stack.
    grid = bag.track(new TileGrid({ columns: COLS, rows: ROWS, pitch: PITCH, size: PITCH * 1.07, atlas, selfLit: 1.0 }))
    grid.position.set(0, BOARD_Y, TILE_Z)
    grid.clipTop = (ROWS * PITCH) / 2 + 0.012
    grid.clipBottom = -(ROWS * PITCH) / 2 - 0.012
    scene.add(grid)

    sparks = bag.track(new Sparks(900))
    grid.add(sparks)
    // Brighter than the stock coin: the room is dark, so a pure reflector reads as grey.
    const coinMaterial = bag.track(materials.polishedBrass({ roughness: 0.18 }))
    coinMaterial.emissive = color(palette.gold)
    coinMaterial.emissiveIntensity = 0.45
    coinMaterial.envMapIntensity = 1.8
    coins = bag.track(new ParticleBurst({ kind: 'coins', count: Math.round(160 * s.particleScale), material: coinMaterial }))
    confetti = bag.track(new ParticleBurst({ kind: 'confetti', count: Math.round(380 * s.particleScale) }))
    scene.add(coins, confetti)

    // Light: a cool key from above-front, cool rims behind, magenta spill from the panels.
    keyLamp = keyLight(s, {
      position: [1.3, 5.2, 4.0],
      target: [0, 1.5 + BAND_LIFT / 2, 0],
      intensity: 62,
      angle: 0.36,
      penumbra: 0.85,
      near: 2.5,
      far: 12,
      color: palette.keyWarm,
    })
    scene.add(keyLamp, keyLamp.target)
    rims = [-1, 1].map((side) =>
      areaLight({
        position: [side * 1.9, 2.4 + BAND_LIFT, -1.3],
        target: [side * 0.3, 1.5 + BAND_LIFT / 2, 0.2],
        width: 0.35,
        height: 3.2,
        color: side < 0 ? palette.studioMagenta : palette.studioAmber,
        intensity: 7,
      }),
    )
    scene.add(...rims)

    shadows = bag.track(
      new ContactShadows({ size: [3.2, 2.2], resolution: s.contactShadowSize, height: 1.2, blur: 3, darkness: 1.6, opacity: 0.9 }),
    )
    shadows.position.set(0, 0.003, -0.1)
    scene.add(shadows)
  }

  // ------------------------------------------------------------------ state

  function clearTransient() {
    band?.reset()
    for (const tube of outlines) {
      tube.parent?.remove(tube)
      tube.dispose()
    }
    outlines = []
    shake.value = 0
    sparks?.reset()
    coins?.stop()
    confetti?.stop()
    burstClock.coins = -1
    burstClock.confetti = -1
    if (clusterAnchor) anchorsDirty = true
    clusterAnchor = null
    Object.assign(post, BASE_POST, { focusDistance: post.focusDistance })
  }

  /** Lay a (possibly holey) grid on the board at rest. Returns tiles by cell key. */
  function place(cells: HoleGrid): Map<string, Tile> {
    grid.clearTiles()
    const map = new Map<string, Tile>()
    cells.forEach((column, col) =>
      column.forEach((symbol, row) => {
        if (symbol) map.set(key(col, row), grid.spawn(cellOf(symbol), col, row))
      }),
    )
    return map
  }

  function setLadder(next: readonly number[]) {
    if (next === ladder || (next.length === ladder.length && next.every((v, i) => v === ladder[i]))) return
    ladder = next
    meter.setLadder(next)
  }

  /** A neon line round a set of cells, drawn on from `at` and gone by `until`. */
  function ring(tl: Timeline, cells: Position[], hue: number, at: number, until: number, radius = 0.0055) {
    const z = grid.depth / 2 + 0.03
    for (const loop of outlineLoops(cells)) {
      const points: [number, number, number][] = []
      const n = loop.length
      for (let i = 0; i < n; i += 1) {
        const a = loop[i]!
        const b = loop[(i + 1) % n]!
        const ax = (a[0] - COLS / 2) * PITCH
        const ay = (ROWS / 2 - a[1]) * PITCH
        const bx = (b[0] - COLS / 2) * PITCH
        const by = (ROWS / 2 - b[1]) * PITCH
        for (const t of [0.12, 0.5, 0.88]) points.push([ax + (bx - ax) * t, ay + (by - ay) * t, z])
      }
      const tube = new GlowTube({
        points,
        closed: true,
        radius,
        color: hue,
        intensity: 3.4,
        segments: Math.max(64, points.length * 6),
        progress: 0,
      })
      tube.userData.noContactShadow = true
      grid.add(tube)
      outlines.push(tube)
      tl.to(tube, { progress: 1, duration: Math.min(0.4, (until - at) / 2), ease: 'power2.out' }, at)
      tl.fromTo(tube, { pulse: 0 }, { pulse: 1, duration: until - at, ease: 'none', immediateRender: false }, at + 0.1)
      tl.to(tube, { intensity: 0, duration: 0.22, ease: 'power2.in' }, until)
    }
  }

  /** The cells each explosion reaches, clipped to the board. */
  function blastArea(centre: Position): Position[] {
    const reach = EXPLOSIVO_CONFIG.wilds.blastRadius
    const cells: Position[] = []
    for (let col = Math.max(0, centre.col - reach); col <= Math.min(COLS - 1, centre.col + reach); col += 1) {
      for (let row = Math.max(0, centre.row - reach); row <= Math.min(ROWS - 1, centre.row + reach); row += 1) cells.push({ col, row })
    }
    return cells
  }

  function local(col: number, row: number, z = 0.06) {
    return new Vector3(grid.colX(col), grid.rowY(row), z)
  }

  function landing(tl: Timeline, tile: Tile, at: number) {
    tl.to(
      tile,
      {
        keyframes: [
          { squash: 0.13, duration: 0.05, ease: 'power1.out' },
          { squash: -0.035, duration: 0.09, ease: 'sine.inOut' },
          { squash: 0, duration: 0.1, ease: 'sine.out' },
        ],
      },
      at,
    )
  }

  /** Musicians under `columns` strike up and jump `hops` times. */
  function strike(tl: Timeline, columns: Iterable<number>, at: number, hops: number, length: number, stagger = 0) {
    let i = 0
    for (const col of columns) {
      const player = band.players[col]
      if (!player) continue
      const start = at + i * stagger
      tl.to(player, { cheer: 1, duration: 0.2, ease: 'power2.out' }, start)
      tl.fromTo(player, { hop: 0 }, { hop: hops, duration: hops * 0.4, ease: 'none', immediateRender: false }, start)
      tl.to(player, { cheer: 0, duration: 0.35, ease: 'power2.inOut' }, start + Math.max(0.25, length - 0.35))
      i += 1
    }
  }

  const ALL_COLUMNS = Array.from({ length: COLS }, (_, col) => col)

  // ------------------------------------------------------------------ events

  function spinStart(tl: Timeline, event: Extract<SpinEvent, { type: 'SPIN_START' }>) {
    setLadder(event.ladder)
    const old = [...place(shown.length ? shown : event.grid).values()]
    const fresh = event.grid.flatMap((column, col) => column.map((symbol, row) => grid.spawn(cellOf(symbol), col, row)))
    shown = event.grid
    const drop = ROWS * PITCH + PITCH * 0.6
    // Button press and meter reset.
    tl.to(cabinet.spin.position, { y: cabinet.spin.position.y - 0.008, duration: 0.07, yoyo: true, repeat: 1, ease: 'power2.out' }, 0)
    tl.to(meter, { level: event.ladderIndex, duration: 0.3, ease: 'power2.inOut' }, 0)
    tl.to(mood, { value: event.free ? 1 : 0, duration: 0.6, ease: 'sine.inOut' }, 0)
    // The old grid falls out of the window, column by column.
    for (const tile of old)
      tl.to(tile, { y: tile.y - drop - 0.3, duration: 0.3, ease: 'power2.in' }, 0.03 + tile.col * 0.045 + (ROWS - 1 - tile.row) * 0.012)
    // The new one drops in with weight: bottom row first, a squash on landing.
    for (const tile of fresh) {
      const at = 0.24 + tile.col * 0.07 + (ROWS - 1 - tile.row) * 0.032
      tl.fromTo(tile, { y: tile.y + drop }, { y: tile.y, duration: 0.34, ease: 'power2.in' }, at)
      landing(tl, tile, at + 0.34)
      if (tile.row === ROWS - 1)
        tl.call(() => play('tile-drop', { pan: (tile.col - 2) * 0.3, rate: 0.94 + tile.col * 0.03 }), [], at + 0.34)
    }
  }

  /** Pay anchor for the HUD at the biggest cluster. */
  function anchorPay(clusters: Cluster[]) {
    const biggest = [...clusters].sort((a, b) => b.size - a.size)[0]
    if (!biggest) return
    const c = biggest.cells.reduce((acc, p) => ({ x: acc.x + p.col / biggest.cells.length, y: acc.y + p.row / biggest.cells.length }), {
      x: 0,
      y: 0,
    })
    clusterAnchor = grid.localToWorld(new Vector3(grid.colX(c.x), grid.rowY(c.y), 0.1))
    anchorsDirty = true
  }

  function cascade(tl: Timeline, event: Extract<SpinEvent, { type: 'CASCADE' }>) {
    const tiles = place(event.grid)
    shown = event.grid
    const removed = new Set(event.removed.map((c) => key(c.col, c.row)))
    // Wilds in a cluster light up with it but stay: their explosion follows.
    const paying = new Set(event.clusters.flatMap((cluster) => cluster.cells.map((c) => key(c.col, c.row))))
    const winners = [...tiles.entries()].filter(([k]) => removed.has(k)).map(([, t]) => t)
    const lit = [...tiles.entries()].filter(([k]) => paying.has(k)).map(([, t]) => t)
    const others = [...tiles.entries()].filter(([k]) => !paying.has(k)).map(([, t]) => t)
    const seed = `${event.roundId}:${event.spinIndex}:${event.stepIndex}`

    // Neon outline around every cluster, drawn on.
    for (const cluster of event.clusters) ring(tl, cluster.cells, palette.studioCyan, 0.05, 0.95)
    anchorPay(event.clusters)
    tl.call(
      () => {
        play('tile-flip', { rate: 1.2 })
        context.emit({ type: 'cluster-win', win: event.win, multiplier: event.multiplier, roundWin: event.roundWin })
      },
      [],
      0.1,
    )

    // Highlight: winners lift and glow, everything else steps back.
    tl.to(others, { dim: 0.62, duration: 0.3, ease: 'power2.out' }, 0.05)
    tl.to(lit, { glow: 1, z: 0.03, scale: 1.05, duration: 0.28, ease: 'power2.out' }, 0.08)
    tl.to(lit, { glow: 0.5, duration: 0.22, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.45)

    // Explosion.
    const E = 0.95
    const bursts: SparkBurst[] = []
    winners.forEach((tile, i) => {
      const origin = local(tile.col, tile.row, 0.08)
      const delay = i * 0.012
      bursts.push({ origin, delay, count: 1, kind: 'flash', size: 0.28, tint: 0 })
      bursts.push({ origin, delay, count: 12, kind: 'spark', speed: [0.7, 1.9], tint: i % 3 === 0 ? 1 : 0 })
      bursts.push({ origin, delay: delay + 0.05, count: 3, kind: 'ember', speed: [0.3, 0.8], tint: 1 })
    })
    sparks.load(bursts, seed, context.settings.particleScale > 0.5 ? 1 : 0.6)
    tl.fromTo(sparks, { time: 0 }, { time: 1.7, duration: 1.7, ease: 'none', immediateRender: false }, E)
    winners.forEach((tile, i) => {
      const at = E + i * 0.012
      tl.to(tile, { flash: 1, scale: 1.2, duration: 0.07, ease: 'power2.out' }, at)
      tl.to(tile, { scale: 0, duration: 0.17, ease: 'power3.in' }, at + 0.07)
    })
    // The musicians under the winning columns blow up with the skulls.
    strike(tl, new Set(event.removed.map((c) => c.col)), E - 0.25, 1, 0.85, 0.03)
    const top = event.clusters.some((cluster) => cluster.symbol === 'calavera')
    // Each cascade of a spin answers a step higher.
    tl.call(
      () => {
        play('skull-burst', { rate: cascadeRate(event.stepIndex) })
        if (top) play('skull-chorus', { rate: cascadeRate(event.stepIndex) })
      },
      [],
      E,
    )
    tl.call(() => play(cascadeShout(event.stepIndex)), [], E + 0.09)
    tl.to(post, { bloomIntensity: (BASE_POST.bloomIntensity ?? 0.75) * 1.35, duration: 0.08, ease: 'power2.out' }, E)
    tl.to(post, { bloomIntensity: BASE_POST.bloomIntensity, duration: 0.5, ease: 'power2.in' }, E + 0.08)
    tl.to(others, { dim: 0, duration: 0.3, ease: 'power2.inOut' }, E + 0.25)
    tl.to({}, { duration: 0.01 }, E + 0.62)
  }

  /** A new Explosivo Wild spins into the place of a burst skull. */
  function wilds(tl: Timeline, event: Extract<SpinEvent, { type: 'WILD' }>) {
    const tiles = place(event.holes)
    shown = event.holes
    const bursts: SparkBurst[] = []
    event.positions.forEach((p, i) => {
      const tile = tiles.get(key(p.col, p.row))
      if (!tile) return
      const at = 0.05 + i * 0.14
      tl.fromTo(tile, { scale: 0, spin: -Math.PI, flash: 1, glow: 1 }, { scale: 1, spin: 0, duration: 0.6, ease: 'back.out(2.2)' }, at)
      tl.to(tile, { flash: 0, duration: 0.35, ease: 'power2.out' }, at + 0.08)
      tl.to(tile, { glow: 0, duration: 0.5, ease: 'sine.inOut' }, at + 0.55)
      const origin = local(p.col, p.row, 0.08)
      bursts.push({ origin, delay: at, count: 1, kind: 'flash', size: 0.4, tint: 0 })
      bursts.push({ origin, delay: at, count: 14, kind: 'spark', speed: [0.6, 1.5], tint: 0 })
      tl.call(() => play('tile-flip', { pan: (p.col - 2) * 0.3, rate: 0.72 }), [], at)
      strike(tl, [p.col], at, 1, 0.7)
    })
    sparks.load(bursts, `${event.roundId}:${event.spinIndex}:${event.stepIndex}:wild`, context.settings.particleScale > 0.5 ? 1 : 0.6)
    tl.fromTo(sparks, { time: 0 }, { time: 1.4, duration: 1.4, ease: 'none', immediateRender: false }, 0)
  }

  /** The wilds swell, shake and explode, throwing out everything around them. */
  function blast(tl: Timeline, event: Extract<SpinEvent, { type: 'BLAST' }>) {
    const tiles = place(event.grid)
    shown = event.grid
    const fused = new Set(event.positions.map((c) => key(c.col, c.row)))
    const gone = new Set(event.removed.map((c) => key(c.col, c.row)))
    const bombs = event.positions.flatMap((p) => tiles.get(key(p.col, p.row)) ?? [])
    const caught = [...tiles.entries()].filter(([k]) => gone.has(k) && !fused.has(k)).map(([, t]) => t)
    const others = [...tiles.entries()].filter(([k]) => !gone.has(k)).map(([, t]) => t)
    const reached = new Set(event.positions.flatMap((p) => blastArea(p).map((c) => key(c.col, c.row))))
    const spared = [...tiles.entries()].filter(([k]) => reached.has(k) && !gone.has(k)).map(([, t]) => t)

    // Fuse: the wild swells and trembles while the rest steps back.
    const B = 0.55
    tl.to(others, { dim: 0.5, duration: 0.25, ease: 'power2.out' }, 0.02)
    tl.fromTo(bombs, { glow: 0.3, scale: 1 }, { glow: 1, z: 0.06, scale: 1.34, duration: B, ease: 'power2.in', immediateRender: false }, 0)
    tl.to(bombs, { keyframes: { spin: [0, -0.12, 0.14, -0.17, 0.19, -0.2, 0] }, duration: B, ease: 'none' }, 0)
    tl.to(bombs, { keyframes: { flash: [0, 0.55, 0.1, 0.75, 0.25, 1] }, duration: B, ease: 'none' }, 0)
    event.positions.forEach((p) => {
      tl.call(() => play('tile-flip', { pan: (p.col - 2) * 0.3, rate: 1.5 }), [], 0.05)
      ring(tl, blastArea(p), palette.studioAmber, B - 0.3, B + 0.35, 0.007)
    })

    // Boom.
    const bursts: SparkBurst[] = []
    event.positions.forEach((p, i) => {
      const origin = local(p.col, p.row, 0.1)
      const delay = i * 0.05
      bursts.push({ origin, delay, count: 1, kind: 'flash', size: 1.1, tint: 0 })
      bursts.push({ origin, delay, count: 48, kind: 'spark', speed: [1.2, 3.4], tint: 0 })
      bursts.push({ origin, delay: delay + 0.04, count: 22, kind: 'ember', speed: [0.5, 1.6], tint: 1 })
    })
    for (const tile of caught)
      bursts.push({ origin: local(tile.col, tile.row, 0.08), delay: 0.07, count: 8, kind: 'spark', speed: [0.6, 1.6], tint: 1 })
    sparks.load(bursts, `${event.roundId}:${event.spinIndex}:${event.stepIndex}:blast`, context.settings.particleScale > 0.5 ? 1 : 0.6)
    tl.fromTo(sparks, { time: 0 }, { time: 1.5, duration: 1.5, ease: 'none', immediateRender: false }, B)
    event.positions.forEach((p, i) => {
      tl.call(() => play('wild-boom', { pan: (p.col - 2) * 0.3 }), [], B + i * 0.05)
      strike(tl, new Set(blastArea(p).map((c) => c.col)), B - 0.1, 1, 0.8, 0.02)
    })
    tl.call(() => play('voice-ay'), [], B + 0.16)
    tl.to(bombs, { scale: 1.7, flash: 1, duration: 0.08, ease: 'power2.out' }, B)
    tl.to(bombs, { scale: 0, duration: 0.16, ease: 'power3.in' }, B + 0.08)
    // Whatever is caught is thrown away from the nearest explosion.
    caught.forEach((tile) => {
      const from = [...event.positions].sort(
        (a, b) => Math.hypot(a.col - tile.col, a.row - tile.row) - Math.hypot(b.col - tile.col, b.row - tile.row),
      )[0]!
      const dx = tile.col - from.col
      const dy = from.row - tile.row
      const length = Math.hypot(dx, dy) || 1
      const at = B + 0.04 + length * 0.025
      tl.to(
        tile,
        {
          x: tile.x + (dx / length) * PITCH * 0.8,
          y: tile.y + (dy / length) * PITCH * 0.8,
          z: 0.1,
          spin: dx < 0 ? 0.9 : -0.9,
          flash: 1,
          duration: 0.24,
          ease: 'power2.out',
        },
        at,
      )
      tl.to(tile, { scale: 0, duration: 0.2, ease: 'power2.in' }, at + 0.07)
    })
    // The survivors inside the square take the jolt.
    for (const tile of spared) landing(tl, tile, B + 0.07)
    if (!context.reducedMotion) tl.fromTo(shake, { value: 1 }, { value: 0, duration: 0.45, ease: 'power2.out', immediateRender: false }, B)
    tl.to(post, { bloomIntensity: (BASE_POST.bloomIntensity ?? 0.75) * 1.7, duration: 0.07 }, B)
    tl.to(post, { bloomIntensity: BASE_POST.bloomIntensity, duration: 0.6, ease: 'power2.in' }, B + 0.07)
    tl.to(others, { dim: 0, duration: 0.3, ease: 'power2.inOut' }, B + 0.3)
    tl.to({}, { duration: 0.01 }, B + 0.62)
  }

  /** The wild meter fills: the ladder sweeps and comes back doubled. */
  function upgrade(tl: Timeline, event: Extract<SpinEvent, { type: 'UPGRADE' }>) {
    const tiles = [...place(shown).values()]
    const top = event.ladder.length - 1
    tl.to(tiles, { dim: 0.6, duration: 0.3 }, 0)
    tl.to(meter, { level: 0, duration: 0.25, ease: 'power2.in' }, 0)
    tl.call(() => setLadder(event.ladder), [], 0.28)
    tl.to(meter, { level: top, duration: 0.9, ease: 'power1.inOut' }, 0.35)
    tl.to(meter, { level: 0, duration: 0.4, ease: 'power2.inOut' }, 1.45)
    for (let i = 0; i < 3; i += 1) tl.call(() => play('multiplier-up', { rate: 1 + i * 0.2 }), [], 0.35 + i * 0.28)
    tl.call(() => play('voice-ayayay'), [], 0.5)
    strike(tl, ALL_COLUMNS, 0.2, 3, 1.6, 0.07)
    tl.to(post, { bloomIntensity: (BASE_POST.bloomIntensity ?? 0.75) * 1.45, duration: 0.3 }, 0.28)
    tl.to(post, { bloomIntensity: BASE_POST.bloomIntensity, duration: 0.8 }, 1.1)
    tl.to(tiles, { dim: 0, duration: 0.35 }, 1.75)
    // Hold long enough for the banner to be read.
    tl.to({}, { duration: 0.01 }, 2.2)
  }

  function drop(tl: Timeline, event: Extract<SpinEvent, { type: 'DROP' }>) {
    const tiles = place(event.holes)
    shown = event.grid
    const landAt = new Map<number, number>()
    const moving: { tile: Tile; from: number; to: number; col: number }[] = []
    for (const fall of event.falls) {
      const tile = tiles.get(key(fall.col, fall.fromRow))
      if (tile) moving.push({ tile, from: fall.fromRow, to: fall.toRow, col: fall.col })
    }
    for (const entry of event.entries) {
      const tile = grid.spawn(cellOf(entry.symbol), entry.col, entry.fromRow)
      moving.push({ tile, from: entry.fromRow, to: entry.toRow, col: entry.col })
    }
    let last = 0
    for (const { tile, from, to, col } of moving) {
      const distance = (to - from) * PITCH
      const at = 0.04 + col * 0.05 + (ROWS - 1 - to) * 0.025
      const duration = 0.14 + Math.sqrt(distance) * 0.34
      tl.fromTo(tile, { y: grid.rowY(from) }, { y: grid.rowY(to), duration, ease: 'power2.in' }, at)
      landing(tl, tile, at + duration)
      last = Math.max(last, at + duration)
      if (!landAt.has(col) || landAt.get(col)! > at + duration) landAt.set(col, at + duration)
    }
    for (const [col, at] of landAt) tl.call(() => play('tile-drop', { pan: (col - 2) * 0.3, rate: 1 + col * 0.03, volume: 0.8 }), [], at)
    if (event.ladderIndex !== meter.level) {
      const up = event.ladderIndex > meter.level
      tl.to(meter, { level: event.ladderIndex, duration: 0.38, ease: 'power2.inOut' }, Math.max(0.1, last - 0.2))
      if (up) tl.call(() => play('multiplier-up', { rate: 1 + Math.min(event.ladderIndex, 9) * 0.05 }), [], Math.max(0.1, last - 0.2))
    }
    tl.to({}, { duration: 0.01 }, last + 0.24)
  }

  function freeSpins(tl: Timeline, event: Extract<SpinEvent, { type: 'FREE_SPINS' }>) {
    const tiles = place(shown)
    const hits = new Set(event.scatters.map((c) => key(c.col, c.row)))
    const scatters = [...tiles.entries()].filter(([k]) => hits.has(k)).map(([, t]) => t)
    const others = [...tiles.entries()].filter(([k]) => !hits.has(k)).map(([, t]) => t)
    tl.call(() => play('slot-scatter', { volume: 0.85 }), [], 0.02)
    tl.call(
      () => {
        play('free-spins')
        context.emit({ type: 'free-spins', awarded: event.awarded, retrigger: event.retrigger, left: event.freeSpinsLeft })
      },
      [],
      0.05,
    )
    tl.call(() => play('voice-ayayay'), [], 0.75)
    tl.to(others, { dim: 0.7, duration: 0.35 }, 0)
    strike(tl, ALL_COLUMNS, 0.2, 4, 2.1, 0.07)
    tl.to(scatters, { glow: 1, z: 0.04, scale: 1.12, duration: 0.3, ease: 'back.out(2)' }, 0.05)
    tl.to(scatters, { y: '+=0.025', duration: 0.2, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.35)
    tl.to(mood, { value: 1, duration: 1.2, ease: 'sine.inOut' }, 0.2)
    const bursts: SparkBurst[] = []
    scatters.forEach((tile, i) => {
      const origin = local(tile.col, tile.row, 0.08)
      bursts.push({ origin, delay: 0.1 + i * 0.1, count: 1, kind: 'flash', size: 0.5, tint: 2 })
      bursts.push({ origin, delay: 0.1 + i * 0.1, count: 16, kind: 'ember', speed: [0.4, 1.2], tint: 2 })
      bursts.push({ origin, delay: 0.1 + i * 0.1, count: 10, kind: 'spark', speed: [0.8, 1.8], tint: 0 })
    })
    sparks.load(bursts, `${event.roundId}:${event.spinIndex}:free`, context.settings.particleScale > 0.5 ? 1 : 0.6)
    tl.fromTo(sparks, { time: 0 }, { time: 2, duration: 2, ease: 'none', immediateRender: false }, 0)
    tl.to(scatters, { glow: 0, z: 0, scale: 1, duration: 0.4, ease: 'power2.inOut' }, 1.7)
    tl.to(others, { dim: 0, duration: 0.4 }, 1.7)
    // Hold long enough for the award to be read.
    tl.to({}, { duration: 0.01 }, 2.5)
  }

  function result(tl: Timeline, event: Extract<SpinEvent, { type: 'RESULT' }>) {
    place(event.final)
    shown = event.final
    if (!event.roundComplete) {
      tl.to({}, { duration: 0.35 })
      return
    }
    const big = event.tier === 'big' || event.tier === 'huge'
    if (big) {
      const huge = event.tier === 'huge'
      const origin = grid.localToWorld(new Vector3(0, -0.1, 0.3))
      coins.emit({
        origin,
        direction: [0, 1, 0.12],
        spread: 0.55,
        speed: [2.4, 4.2],
        size: [0.032, 0.046],
        time: 0,
        seed: `${event.roundId}:coins`,
        life: 2.6,
        stagger: huge ? 1.2 : 0.6,
      })
      burstClock.coins = -1
      tl.fromTo(burstClock, { coins: 0 }, { coins: 3.4, duration: 3.4, ease: 'none', immediateRender: false }, 0.1)
      if (huge) {
        confetti.emit({
          origin: grid.localToWorld(new Vector3(0, 0.6, 0.4)),
          direction: [0, 1, 0.3],
          spread: 0.9,
          speed: [2.5, 5],
          time: 0,
          seed: `${event.roundId}:confetti`,
        })
        tl.fromTo(burstClock, { confetti: 0 }, { confetti: 4, duration: 4, ease: 'none', immediateRender: false }, 0.3)
      }
      tl.call(
        () => {
          play(huge ? 'win-huge' : 'win-big')
          context.emit({ type: 'big-win', tier: event.tier, amount: event.roundWin, multiplier: event.roundMultiplier })
        },
        [],
        0.05,
      )
      tl.call(() => play('voice-ajua'), [], 0.35)
      if (huge) tl.call(() => play('voice-laugh'), [], 2.1)
      if (!context.reducedMotion) {
        tl.to(push, { value: 1, duration: 1.4, ease: 'power2.out' }, 0.05)
        tl.to(push, { value: 0, duration: 1.1, ease: 'power2.inOut' }, 2.6)
      }
      tl.to(post, { bloomIntensity: (BASE_POST.bloomIntensity ?? 0.75) * 1.5, exposure: 1.08, duration: 0.5 }, 0.05)
      tl.to(post, { bloomIntensity: BASE_POST.bloomIntensity, exposure: BASE_POST.exposure, duration: 1 }, 2.6)
      // The room joins in: neon and the LED wall surge, then settle.
      tl.to(surge, { value: 1, duration: 0.35, ease: 'power2.out' }, 0.05)
      tl.to(surge, { value: 0, duration: 1.2, ease: 'power2.inOut' }, 2.6)
      strike(tl, ALL_COLUMNS, 0.1, 6, 3.4, 0.09)
    } else if (event.roundWin > 0) {
      tl.call(() => play('win-small'), [], 0.02)
      strike(tl, ALL_COLUMNS, 0, 1, 0.75, 0.04)
      tl.fromTo(cabinet.fan.uniforms.uIntensity!, { value: 1 }, { value: 1.6, duration: 0.3, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0)
    }
    if (mood.value > 0 || event.free) tl.to(mood, { value: 0, duration: 0.9, ease: 'sine.inOut' }, big ? 2.6 : 0.3)
    tl.to({}, { duration: 0.01 }, big ? 3.8 : 0.9)
  }

  /**
   * Reduced motion: each event is one still picture, held long enough to read.
   * Nothing travels, shakes or bursts; lit tiles mark what pays or explodes.
   */
  function still(tl: Timeline, event: SpinEvent) {
    let hold = 0.3
    const show = (cells: HoleGrid, lit: Position[] = []) => {
      shown = cells
      const tiles = place(cells)
      for (const cell of lit) {
        const tile = tiles.get(key(cell.col, cell.row))
        if (tile) tile.glow = 1
      }
    }
    switch (event.type) {
      case 'SPIN_START':
        setLadder(event.ladder)
        meter.level = event.ladderIndex
        mood.value = event.free ? 1 : 0
        show(event.grid)
        play('tile-drop')
        hold = 0.45
        break
      case 'CASCADE': {
        show(
          event.grid,
          event.clusters.flatMap((cluster) => cluster.cells),
        )
        anchorPay(event.clusters)
        context.emit({ type: 'cluster-win', win: event.win, multiplier: event.multiplier, roundWin: event.roundWin })
        play('skull-burst', { rate: cascadeRate(event.stepIndex) })
        hold = 0.8
        break
      }
      case 'BLAST':
        show(event.grid, event.removed)
        play('wild-boom')
        play('voice-ay')
        hold = 0.7
        break
      case 'WILD':
        show(event.holes, event.positions)
        break
      case 'DROP':
        show(event.grid)
        meter.level = event.ladderIndex
        play('tile-drop')
        hold = 0.45
        break
      case 'UPGRADE':
        setLadder(event.ladder)
        meter.level = 0
        play('multiplier-up', { rate: 1.2 })
        play('voice-ayayay')
        hold = 2
        break
      case 'FREE_SPINS':
        mood.value = 1
        show(shown, event.scatters)
        context.emit({ type: 'free-spins', awarded: event.awarded, retrigger: event.retrigger, left: event.freeSpinsLeft })
        play('free-spins')
        hold = 2
        break
      case 'RESULT': {
        show(event.final)
        if (!event.roundComplete) break
        mood.value = 0
        if (event.tier === 'big' || event.tier === 'huge') {
          context.emit({ type: 'big-win', tier: event.tier, amount: event.roundWin, multiplier: event.roundMultiplier })
          play(event.tier === 'huge' ? 'win-huge' : 'win-big')
          hold = 2
        } else if (event.roundWin > 0) {
          play('win-small')
          hold = 0.8
        }
        break
      }
    }
    context.invalidate()
    tl.to({}, { duration: hold }, 0)
  }

  // ------------------------------------------------------------------ framing

  function frame() {
    const { width, height, portrait } = viewport
    if (!width || !height) return
    const aspect = width / height
    const hero = shot === 'hero'
    const fov = portrait ? 34 : hero ? 24 : 26
    const tan = Math.tan((fov * Math.PI) / 360)
    const free = Math.max(0.35, (height - insets.top - insets.bottom) / height)
    // Landscape: meter to the medallion's crown. Portrait: meter, band and grid.
    // Hero: the whole cabinet on its reflection.
    const bottom = hero ? -0.12 : portrait ? METER_Y - 0.07 : METER_Y - 0.09
    // Landscape keeps the whole crown below the top bar.
    // Play framing sits close to the machine: the grid and the top of the crown,
    // not the whole cabinet. Hero still shows the entire cabinet for lobby stills.
    const top = hero ? 3.3 + BAND_LIFT : portrait ? BOARD_Y + 0.6 : BOARD_Y + 0.85
    const regionW = hero ? 2.4 : portrait ? 1.24 : 1.9
    const regionH = top - bottom
    const distH = regionH / (2 * tan * free)
    const distW = regionW / (2 * tan * aspect)
    const distance = Math.max(distH, distW) + FRONT
    const visibleH = 2 * tan * (distance - FRONT)
    // Shift so the region's centre sits in the middle of the free band.
    const bandOffset = ((insets.bottom - insets.top) / 2 / height) * visibleH
    const centre = (top + bottom) / 2
    let targetY = centre - bandOffset
    // Portrait is width-bound, so there is spare height: hang the grid from the top of the
    // free band and let the spare fall to the deck, rather than showing half the crown.
    if (portrait && distW > distH) targetY = top + 0.02 - visibleH / 2 + (insets.top / height) * visibleH
    const yaw = portrait ? 0 : hero ? 0.16 : 0.1
    const lift = portrait ? 0.06 : hero ? 0.04 : 0.09
    basePose.target.set(0, targetY, FRONT)
    basePose.position.set(Math.sin(yaw) * distance, targetY + distance * lift, FRONT + Math.cos(yaw) * distance)
    basePose.fov = fov
    // Big-win push: a third of the way in, centred on the grid.
    closePose.target.set(0, BOARD_Y - 0.1 - bandOffset * 0.6, FRONT)
    closePose.position.copy(basePose.position).sub(basePose.target).multiplyScalar(0.72).add(closePose.target)
    rig.set({ position: basePose.position, target: basePose.target, fov })
    rig.parallax = portrait ? 0.012 : 0.022
    rig.sway = 0.004
    post.focusDistance = distance
  }

  // ------------------------------------------------------------------ scene

  /** Frees everything a load created: tracked resources, anything only reachable from the graph, the key light's shadow map. */
  function teardown() {
    clearTransient()
    keyLamp?.shadow.dispose()
    const children = [...scene.children]
    scene.remove(...children)
    for (const child of children) disposeObject(child)
    bag.dispose()
  }

  const self: ExplosivoScene = {
    ownsReducedMotion: true,
    scene,
    camera,
    post,

    async load(onProgress) {
      if (loaded) {
        // Safe to run twice: start from a clean slate.
        teardown()
        loaded = false
      }
      const loader = new AssetLoader(onProgress)
      const atlas = await loader.track(() => buildSymbolAtlas(), 3)
      bag.track(atlas.map)
      bag.track(atlas.emissiveMap)
      bag.track(atlas.normalMap)
      await loader.run(() => build(atlas), 2)
      loaded = true
      shown = []
    },

    sync(snapshot) {
      if (!loaded) return
      clearTransient()
      setLadder(snapshot.ladder)
      meter.level = snapshot.ladderIndex
      mood.value = snapshot.freeSpinsLeft > 0 ? 1 : 0
      push.value = 0
      surge.value = 0
      shown = snapshot.grid
      place(snapshot.grid)
      context.invalidate()
    },

    play(event, options) {
      if (!loaded) return Promise.resolve()
      clearTransient()
      const tl = createTimeline()
      if (context.reducedMotion) {
        still(tl, event)
        return playTimeline(tl, options)
      }
      switch (event.type) {
        case 'SPIN_START':
          spinStart(tl, event)
          break
        case 'CASCADE':
          cascade(tl, event)
          break
        case 'WILD':
          wilds(tl, event)
          break
        case 'BLAST':
          blast(tl, event)
          break
        case 'UPGRADE':
          upgrade(tl, event)
          break
        case 'DROP':
          drop(tl, event)
          break
        case 'FREE_SPINS':
          freeSpins(tl, event)
          break
        case 'RESULT':
          result(tl, event)
          break
      }
      return playTimeline(tl, options)
    },

    update(dt, elapsed) {
      if (!loaded) return
      // Camera: base framing, pushed in for big wins.
      if (push.value > 0.0001) {
        rig.position.lerpVectors(basePose.position, closePose.position, push.value)
        rig.target.lerpVectors(basePose.target, closePose.target, push.value)
      } else {
        rig.position.copy(basePose.position)
        rig.target.copy(basePose.target)
      }
      if (shake.value > 0.0001) {
        const kick = shake.value * shake.value * 0.022
        rig.position.x += Math.sin(shake.value * 43) * kick
        rig.position.y += Math.cos(shake.value * 57) * kick * 0.7
      }
      rig.update(dt, elapsed)
      // The lens follows the camera, so a push-in keeps the grid sharp.
      post.focusDistance = camera.position.distanceTo(rig.target)

      // Mood: magenta base game → cyan free spins; the room surges on big wins.
      const m = mood.value
      const breathe = context.reducedMotion ? 1 : 0.92 + 0.08 * Math.sin(elapsed * 1.3)
      for (const material of cabinet.panelMaterials) {
        material.emissive.copy(warm.panel).lerp(party.panel, m)
        material.emissiveIntensity = 0.9 * breathe
      }
      const fan = cabinet.fan.uniforms
      ;(fan.uInner!.value as Color).copy(warm.inner).lerp(party.inner, m)
      ;(fan.uOuter!.value as Color).copy(warm.outer).lerp(party.outer, m)
      keyLamp.color.copy(warm.key).lerp(party.key, m)
      tmp.copy(warm.glow).lerp(party.glow, m)
      grid.setGlowColor(tmp.r, tmp.g, tmp.b)
      cabinet.bulbs.chaseHz = context.reducedMotion ? 0 : 0.5 + m * 1.6
      cabinet.bulbs.chase = context.reducedMotion ? 0 : 0.7
      cabinet.bulbs.update(elapsed)
      cabinet.footLight.update(elapsed)

      const still = context.reducedMotion
      hall.screen.uniforms.gain!.value = (warm.wall + (party.wall - warm.wall) * m) * (1 + surge.value * 0.8)
      neon.setGroup(NEON_ROOM, 0.35 * (1 + surge.value * 1.4))
      neon.setGroup(1, 0.7 * (1 + surge.value * 0.8))
      hall.update(still ? 0 : elapsed)
      neon.update(still ? 0 : elapsed)
      meter.update()
      band.update(elapsed, mood.value, still)
      for (const tube of outlines) tube.update(elapsed)
      grid.update()
      if (burstClock.coins >= 0) coins.update(burstClock.coins)
      if (burstClock.confetti >= 0) confetti.update(burstClock.confetti)

      if (anchorsDirty) {
        anchorsDirty = false
        context.setAnchors(clusterAnchor ? [{ id: 'cluster', position: clusterAnchor }] : [])
      }
    },

    layout(next) {
      viewport = next
      frame()
    },

    setInsets(next) {
      if (next.top === insets.top && next.bottom === insets.bottom) return
      insets = { ...next }
      frame()
      context.invalidate()
    },

    setShot(next) {
      shot = next
      frame()
      context.invalidate()
    },

    setQuality() {
      const s = context.settings
      floor.setResolution(s.reflectionSize)
      applyShadowQuality(keyLamp, s)
      shadows.setResolution(s.contactShadowSize)
      shadows.needsUpdate = true
    },

    onPick() {
      // The view handles 'spin' through GameStage's @pick.
    },

    dispose() {
      teardown()
      rig.dispose()
      context.setAnchors([])
      loaded = false
    },
  }
  return self
}
