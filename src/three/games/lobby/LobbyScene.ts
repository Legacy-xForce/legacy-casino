/**
 * The interactive lobby: one hall with five stations (the Esqueleto Explosivo
 * cabinet, a blackjack table, the Crazy Time wheel, a roulette wheel and a poker
 * table under a brass lamp). The view drives it:
 *
 *   scene.setHover(id)        light a station (pointer or keyboard focus)
 *   scene.select(id | null)   visit a station, or return to the overview
 *   await scene.enter(id)     fly in before the route changes
 *   scene.arrive(id)          start close to a station and pull back (returning)
 *
 * The scene decides nothing: the wheel follows the live round from the snapshot
 * (same maths as the 2D lobby) and the tables show who is seated.
 */
import {
  AdditiveBlending,
  Color,
  Fog,
  FrontSide,
  Group,
  HemisphereLight,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Scene,
  SpotLight,
  Vector3,
  type Material,
  type MeshStandardMaterial,
  type Texture,
} from 'three'
import type { GameScene, PostSettings, StageContext, Viewport } from '@/three/core/types'
import { CameraRig, createRng, DisposeBag, disposeObject, fitDistance, type CameraPose } from '@/three/core'
import { applyShadowQuality, color, ContactShadows, keyLight, materials, palette, ReflectiveFloor } from '@/three/look'
import {
  CardSet,
  ChipStacks,
  NeonSet,
  buildBlackjackTable,
  buildMoneyWheel,
  buildPendantLamp,
  buildPokerTable,
  buildStools,
  stacksFor,
  stadiumPoint,
  TileGrid,
  type CardFace,
  type CardPlacement,
  type ChipStack,
  type MoneyWheel,
  type NeonStroke,
  type PendantLamp,
  type TableKit,
  type TableStyle,
} from '@/three/kit'
import { batchStatic } from '@/three/kit/batch'
import { buildCabinet, FRONT, GRID_Y, PITCH, type Cabinet } from '@/three/games/explosivo/cabinet'
import { buildSymbolAtlas, cellOf } from '@/three/games/explosivo/symbols'
import { CRAZY_SPOTS, WHEEL_ORDER, isBonusSpot } from '@/shared/crazytime/config'
import { wheelAngle } from '@/shared/crazytime/wheel'
import { BLACKJACK_RULES } from '@/shared/blackjack/rules'
import type { SymbolId } from '@/shared/explosivo'
import { buildHall, radialTexture, type Hall } from '@/three/kit/retroHall'
import { STATION_ORDER, STATIONS, type StationId } from './stations'
import { buildMonitors, REFERENCE_VIEW, type Monitors } from './monitors'
import { MONITOR_IDS, type MonitorId, type ScreenData } from './monitorIds'
import { buildRouletteStation, ROULETTE_BASE, ROULETTE_RIM } from './rouletteStation'

export interface LobbySnapshot {
  wheel: {
    /** Resting angle (or the target once a spin is decided). */
    angle: number
    startedAt: number | null
    spin: { fromAngle: number; toAngle: number; durationMs: number } | null
  }
  /** Occupied seats, by seat index. */
  blackjack: boolean[]
  poker: boolean[]
  /** What the monitors at the back show. */
  screens: ScreenData
}

export interface LobbyScene extends GameScene<LobbySnapshot, never> {
  setHover(id: StationId | null): void
  select(id: StationId | null): void
  enter(id: StationId): Promise<void>
  arrive(id: StationId): void
  /** Light a monitor. */
  setScreenHover(id: MonitorId | null): void
  /** Fly up to a monitor before the route changes. */
  enterScreen(id: MonitorId): Promise<void>
  readonly selected: StationId | null
}

const BASE_POST: PostSettings = {
  exposure: 1.12,
  bloomIntensity: 0.6,
  bloomThreshold: 1.05,
  bloomRadius: 0.65,
  aoRadius: 0.5,
  aoIntensity: 1.6,
  vignette: 0.38,
  grain: 0.022,
  contrast: 1.0,
  saturation: 1.0,
  toneMapping: 'neutral',
}

interface Station {
  id: StationId
  root: Group
  spot: SpotLight
  spotBase: number
  pool: number
  neon: number
  heat: number
  focusWorld: Vector3
  plateWorld: Vector3
}

/** Each station's light colour: the hall is retrowave, every station has its own neon. */
const TINT: Record<StationId, number> = {
  slots: palette.studioMagenta,
  blackjack: palette.studioCyan,
  crazy: palette.studioAmber,
  roulette: palette.emerald,
  poker: palette.studioViolet,
}
const NEON_BJ: TableStyle = {
  id: 'neon-bj',
  felt: 0x16648e,
  ink: 0xc8f6ff,
  accent: palette.studioMagenta,
  type: 'neon',
  metal: 'chrome',
  leather: 0x3a2a5e,
}
const NEON_PK: TableStyle = {
  id: 'neon-pk',
  felt: 0x4c1d8e,
  ink: 0xa8f0ff,
  accent: 0xff4fa0,
  type: 'neon',
  metal: 'chrome',
  leather: 0x3a2a5e,
}
/** Cool white under the card-table lamps, so the felts keep their colour. */
const LAMP_TINT = 0xf2eaff
const poolColour = new Color()

const WHEEL_SEGMENTS = WHEEL_ORDER.map((spot) => {
  const config = CRAZY_SPOTS.find((s) => s.spot === spot)!
  return {
    color: config.color,
    label: isBonusSpot(spot) ? config.label : config.short,
    kind: isBonusSpot(spot) ? ('bonus' as const) : ('number' as const),
  }
})

const SLOT_GRID: SymbolId[][] = [
  ['candle', 'tequila', 'marigold', 'guitar', 'candle'],
  ['marigold', 'calavera', 'trumpet', 'marigold', 'tequila'],
  ['guitar', 'trumpet', 'wild', 'calavera', 'candle'],
  ['tequila', 'marigold', 'calavera', 'trumpet', 'guitar'],
  ['candle', 'guitar', 'tequila', 'marigold', 'scatter'],
]

/** Candela of the pendant lamps over the card tables. */
const LAMP = 40

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const
const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'] as const

/**
 * Layer 1 = seen by the main camera only. The planar reflection, the shadow map and
 * picking use layer 0, so small or floor-level things skip those passes.
 */
const MAIN_ONLY = 1
function mainOnly(object: Object3D) {
  object.traverse((o) => o.layers.set(MAIN_ONLY))
}

const UP = new Vector3(0, 1, 0)

/** A one-sided flat surface facing up, above the floor: the floor mirror sees only its back. */
function isUpwardSurface(mesh: Mesh): boolean {
  const material = mesh.material as Material
  if (Array.isArray(material) || material.side !== FrontSide) return false
  mesh.geometry.computeBoundingBox()
  const box = mesh.geometry.boundingBox!
  if (box.max.y - box.min.y > 1e-4 || mesh.getWorldPosition(new Vector3()).y < 0.1) return false
  const normal = mesh.geometry.getAttribute('normal')
  if (!normal || normal.getY(0) < 0.99) return false
  return UP.clone().applyQuaternion(mesh.getWorldQuaternion(new Quaternion())).y > 0.99
}

function isUnder(object: Object3D, ancestor: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (o === ancestor) return true
  return false
}

export function createLobbyScene(context: StageContext): LobbyScene {
  const scene = new Scene()
  const camera = new PerspectiveCamera(34, 16 / 9, 0.1, 60)
  camera.layers.enable(MAIN_ONLY)
  const rig = new CameraRig(camera, context)
  rig.parallax = 0.022
  rig.sway = 0.004
  const bag = new DisposeBag()
  const post: PostSettings = { ...BASE_POST }

  let loaded = false
  let floor!: ReflectiveFloor
  let shadows!: ContactShadows
  let key!: SpotLight
  let hall!: Hall
  let wheel!: MoneyWheel
  let cabinet!: Cabinet
  let grid!: TileGrid
  let blackjack!: TableKit
  let poker!: TableKit
  let lamp!: PendantLamp
  let bjLamp!: PendantLamp
  let chips!: ChipStacks
  let cards!: CardSet
  let poolMesh: InstancedMesh | null = null
  let neon: NeonSet | null = null
  let monitors!: Monitors
  let screenHover: MonitorId | null = null
  const screenHeat: Record<MonitorId, number> = { markets: 0, club: 0 }
  const stations = new Map<StationId, Station>()
  /** Secondary props: left out of the mirror and shadow passes below the high tier. */
  const detail: Object3D[] = []

  let snapshot: LobbySnapshot | null = null
  let seatsKey = ''
  let hover: StationId | null = null
  let selected: StationId | null = null
  let portrait = false
  let viewport: Viewport = { width: 1440, height: 900, pixelRatio: 1, portrait: false }
  let flying = false
  let releaseSpin: (() => void) | null = null

  // ------------------------------------------------------------------ build

  function placeStation(id: StationId, object: Group) {
    const layout = STATIONS[id]
    object.position.set(layout.x, 0, layout.z)
    object.rotation.y = layout.yaw
    object.userData.pickId = id
    scene.add(object)
  }

  /** Swap a kit's brass for chrome (the retrowave hall is chrome and neon). */
  function chromeOver(root: Object3D, envMap: Texture, skip?: Object3D) {
    const chrome = bag.track(materials.chrome({ roughness: 0.12 }))
    chrome.envMap = envMap
    chrome.envMapIntensity = 1.3
    root.traverse((o) => {
      const mesh = o as Mesh
      if (skip && isUnder(o, skip)) return
      if (mesh.isMesh && !Array.isArray(mesh.material) && /brass/.test((mesh.material as Material).name ?? '')) mesh.material = chrome
    })
  }

  /** Each station's neon, in world space (built once the stations are placed). */
  function stationNeon(): NeonStroke[] {
    const strokes: NeonStroke[] = []
    const at = (id: StationId, points: Vector3[]) => {
      const root = stations.get(id)?.root ?? (scene.children.find((c) => c.userData.pickId === id) as Object3D)
      root.updateMatrixWorld(true)
      return points.map((p) => root.localToWorld(p.clone()))
    }
    const group = (id: StationId) => STATION_ORDER.indexOf(id) + 1
    // Wheel: two rings where the bulbs were, and a strip across the plinth.
    const ring = (r: number, z: number) =>
      Array.from(
        { length: 96 },
        (_, i) => new Vector3(Math.sin((i / 96) * Math.PI * 2) * r, 1.95 + Math.cos((i / 96) * Math.PI * 2) * r, z),
      )
    strokes.push({
      points: at('crazy', ring(1.42, 0.03)),
      closed: true,
      radius: 0.02,
      color: palette.studioMagenta,
      intensity: 4.5,
      group: group('crazy'),
    })
    strokes.push({
      points: at('crazy', ring(1.5, -0.02)),
      closed: true,
      radius: 0.012,
      color: palette.studioCyan,
      intensity: 4,
      group: group('crazy'),
    })
    strokes.push({
      points: at('crazy', [new Vector3(-0.64, 0.53, 0.33), new Vector3(0.64, 0.53, 0.33)]),
      radius: 0.012,
      color: palette.studioCyan,
      intensity: 4,
      group: group('crazy'),
    })
    // Blackjack: underglow along the arc and the dealer's edge.
    const R = 1.14
    const y = 0.63
    const arc = Array.from({ length: 49 }, (_, i) => new Vector3(Math.cos(Math.PI * (i / 48)) * R, y, Math.sin(Math.PI * (i / 48)) * R))
    strokes.push({
      points: at('blackjack', [new Vector3(R, y, -0.27), ...arc, new Vector3(-R, y, -0.27)]),
      closed: true,
      radius: 0.016,
      color: palette.studioCyan,
      intensity: 5,
      group: group('blackjack'),
    })
    // Poker: underglow round the racetrack.
    const pk = Array.from({ length: 72 }, (_, i) => stadiumPoint(0.72, 0.62 + 0.25, i / 72).setY(0.62))
    strokes.push({
      points: at('poker', pk),
      closed: true,
      radius: 0.016,
      color: palette.studioMagenta,
      intensity: 5,
      group: group('poker'),
    })
    // Roulette: a ring under the rim and one round the foot.
    const circle = (r: number, y: number) =>
      Array.from({ length: 72 }, (_, i) => new Vector3(Math.sin((i / 72) * Math.PI * 2) * r, y, Math.cos((i / 72) * Math.PI * 2) * r))
    strokes.push({
      points: at('roulette', circle(ROULETTE_RIM + 0.03, 0.52)),
      closed: true,
      radius: 0.016,
      color: palette.studioCyan,
      intensity: 5,
      group: group('roulette'),
    })
    strokes.push({
      points: at('roulette', circle(ROULETTE_BASE + 0.02, 0.04)),
      closed: true,
      radius: 0.012,
      color: palette.studioMagenta,
      intensity: 4.5,
      group: group('roulette'),
    })
    // Slots: tubes up both sides of the cabinet and along its foot.
    const w = cabinet.frame.width / 2 + 0.1
    const top = cabinet.frame.top
    strokes.push({
      points: at('slots', [new Vector3(-w, 0.05, FRONT * 0.5), new Vector3(-w, top, FRONT * 0.5)]),
      radius: 0.016,
      color: palette.studioMagenta,
      intensity: 5,
      group: group('slots'),
    })
    strokes.push({
      points: at('slots', [new Vector3(w, 0.05, FRONT * 0.5), new Vector3(w, top, FRONT * 0.5)]),
      radius: 0.016,
      color: palette.studioMagenta,
      intensity: 5,
      group: group('slots'),
    })
    strokes.push({
      points: at('slots', [new Vector3(-w, 0.03, FRONT + 0.25), new Vector3(w, 0.03, FRONT + 0.25)]),
      radius: 0.014,
      color: palette.studioCyan,
      intensity: 4.5,
      group: group('slots'),
    })
    return strokes
  }

  async function build() {
    const s = context.settings
    scene.background = new Color(0x030008)
    scene.fog = new Fog(0x05010d, 12, 26)
    const env = context.environment('slots')
    const tableEnv = context.environment('table')
    scene.environment = env
    scene.environmentIntensity = 0.62
    // A soft violet fill so the furniture reads against the neon (no draw calls).
    scene.add(new HemisphereLight(0x8a7cff, 0x2a0e30, 1.1))
    const radial = radialTexture(bag)

    floor = bag.track(
      new ReflectiveFloor({
        size: [36, 26],
        resolution: s.reflectionSize,
        roughness: 0.12,
        blur: 0.22,
        minReflectance: 0.06,
        specular: 0.08,
        color: 0x050309,
        repeat: 8,
      }),
    )
    scene.add(floor)

    hall = buildHall(bag, { envMap: env })
    batchStatic(hall.group, bag)
    scene.add(hall.group)

    // --- Stations.
    const wheelRoot = new Group()
    wheel = buildMoneyWheel(bag, { segments: WHEEL_SEGMENTS, radius: 1.22, hubY: 1.95, envMap: env, bulbs: false })
    // The stand and rims go chrome; the hub and dividers stay gold, like the sun behind.
    chromeOver(wheel.group, env, wheel.rotor)
    wheelRoot.add(wheel.group)
    batchStatic(wheelRoot, bag, (mesh) => isUnder(mesh, wheel.rotor))
    batchStatic(wheel.rotor, bag)
    placeStation('crazy', wheelRoot)

    const rouletteRoot = new Group()
    rouletteRoot.add(buildRouletteStation(bag))
    placeStation('roulette', rouletteRoot)

    const slotRoot = new Group()
    // Jost paints the neon title; make sure it is loaded before the canvas is drawn.
    await document.fonts?.load('italic 700 80px "Jost Variable"').catch(() => undefined)
    cabinet = buildCabinet(bag, { envMap: env })
    slotRoot.add(cabinet.group)
    batchStatic(cabinet.group, bag)
    const atlas = await buildSymbolAtlas()
    bag.track(atlas.map)
    bag.track(atlas.emissiveMap)
    bag.track(atlas.normalMap)
    grid = bag.track(new TileGrid({ columns: 5, rows: 5, pitch: PITCH, size: PITCH * 1.06, atlas, selfLit: 1.0 }))
    grid.position.set(0, GRID_Y, -0.004)
    SLOT_GRID.forEach((column, col) => column.forEach((symbol, row) => grid.spawn(cellOf(symbol), col, row)))
    slotRoot.add(grid)
    placeStation('slots', slotRoot)

    const bjRoot = new Group()
    blackjack = buildBlackjackTable(bag, { envMap: tableEnv, seats: BLACKJACK_RULES.seats, style: NEON_BJ })
    bjLamp = buildPendantLamp(bag, { length: 0.9, shades: 2, envMap: env, tint: LAMP_TINT, metal: 'chrome', rods: false })
    bjLamp.group.position.set(0, 1.95, 0.05)
    bjLamp.light.intensity = LAMP
    bjLamp.light.distance = 4.5
    batchStatic(bjLamp.group, bag)
    const bjStools = buildStools(bag, blackjack.stools, tableEnv, NEON_BJ)
    detail.push(bjStools, bjLamp.group)
    bjRoot.add(blackjack.group, bjStools, bjLamp.group)
    batchStatic(blackjack.group, bag)
    placeStation('blackjack', bjRoot)

    const pkRoot = new Group()
    poker = buildPokerTable(bag, { envMap: tableEnv, style: NEON_PK })
    lamp = buildPendantLamp(bag, { length: 1.5, shades: 3, envMap: env, tint: LAMP_TINT, metal: 'chrome', rods: false })
    lamp.group.position.set(0, 1.95, 0)
    lamp.light.intensity = LAMP
    lamp.light.distance = 4.5
    batchStatic(lamp.group, bag)
    const pkStools = buildStools(bag, poker.stools, tableEnv, NEON_PK)
    detail.push(pkStools, lamp.group)
    pkRoot.add(poker.group, pkStools, lamp.group)
    batchStatic(poker.group, bag)
    placeStation('poker', pkRoot)

    chips = bag.track(new ChipStacks({ capacity: 420, envMap: tableEnv }))
    cards = bag.track(new CardSet({ capacity: 48, envMap: tableEnv }))
    scene.add(chips, cards)
    // Chips and cards are too small to matter in the floor mirror or the shadow map
    // (contact shadows ground them).
    mainOnly(chips)
    mainOnly(cards)

    // --- The monitors at the back, drawn with the lamps' cables.
    scene.updateMatrixWorld(true)
    const cables = (
      [
        [bjLamp, 0.9],
        [lamp, 1.5],
      ] as const
    ).flatMap(([pendant, length]) =>
      [-0.35, 0.35].map(
        (k) =>
          [
            pendant.group.localToWorld(new Vector3(k * length, 0.19, 0)),
            pendant.group.localToWorld(new Vector3(k * length, 3.6, 0)),
          ] as const,
      ),
    )
    monitors = buildMonitors(bag, { envMap: env, reference: overviewPose(REFERENCE_VIEW.width / REFERENCE_VIEW.height), cables })
    // The jointed hardware counts as detail; the lit screens always show in the floor.
    detail.push(
      ...monitors.group.children.filter(
        (child) => (child as Mesh).material && ((child as Mesh).material as Material).name === 'monitor-hardware',
      ),
    )
    scene.add(monitors.group)

    // --- Light: a shadowed key over the hall, a pool over each station.
    key = keyLight(s, { position: [1.2, 9.5, 6.5], target: [0, 0.6, -1.2], intensity: 95, angle: 0.62, penumbra: 0.9, near: 4, far: 22 })
    key.color.copy(color(0xcabfff))
    scene.add(key, key.target)
    // The LED wall throws magenta and violet light into the room.
    // High and close to the screen, so their highlights in the mirror floor stay behind the furniture.
    for (const [x, tint, power] of [
      [-4.5, palette.studioMagenta, 7],
      [4.8, palette.studioCyan, 5],
    ] as const) {
      const fill = new PointLight(color(tint), power, 10, 2)
      fill.position.set(x, 4.6, -4.9)
      scene.add(fill)
    }
    // One instanced draw for the floor pools; instance colour carries the strength.
    const pools = new InstancedMesh(
      bag.track(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
      bag.track(
        new MeshBasicMaterial({ map: radial, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false }),
      ),
      STATION_ORDER.length,
    )
    pools.userData.noContactShadow = true
    pools.renderOrder = 2
    pools.frustumCulled = false
    poolMesh = pools
    const placement = new Object3D()
    STATION_ORDER.forEach((id, index) => {
      const layout = STATIONS[id]
      const tall = id === 'crazy' || id === 'slots'
      const spot = new SpotLight(color(TINT[id]).lerp(color(0xffffff), 0.35), 0, 9, tall ? 0.36 : 0.42, 0.85, 2)
      const focus = new Vector3(...layout.focus)
      const root = scene.children.find((child) => child.userData.pickId === id) as Group
      const focusWorld = root.localToWorld(focus.clone())
      spot.position.set(focusWorld.x + 0.4, 6.4, focusWorld.z + (tall ? 3.2 : 1.2))
      spot.target.position.copy(focusWorld).setY(tall ? focusWorld.y * 0.7 : 0.6)
      scene.add(spot, spot.target)
      placement.scale.setScalar(tall ? 3.4 : 4.2)
      placement.position.set(focusWorld.x, 0.004, focusWorld.z + (tall ? 0.8 : 0))
      placement.updateMatrix()
      pools.setMatrixAt(index, placement.matrix)
      pools.setColorAt(index, color(TINT[id], 0.05))
      const spotBase = id === 'crazy' ? 30 : id === 'slots' ? 26 : 38
      spot.intensity = spotBase
      stations.set(id, {
        id,
        root,
        spot,
        spotBase,
        pool: index,
        neon: index + 1,
        heat: 0,
        focusWorld,
        plateWorld: root.localToWorld(new Vector3(...layout.plate)),
      })
    })
    mainOnly(pools)
    scene.add(pools)

    // --- Neon: the room's tubes and each station's, one draw call.
    neon = new NeonSet(bag, [...hall.strokes, ...stationNeon()])
    scene.add(neon)
    // Room neon sits back: the stations' own tubes and the furniture carry the picture.
    neon.setGroup(0, 0.35)
    // Small plain meshes (knobs, trims, buttons) and dark finishes (black lacquer and
    // leather barely show in a dark mirror) also count as detail.
    scene.updateMatrixWorld(true)
    const scale = new Vector3()
    scene.traverse((o) => {
      const mesh = o as Mesh
      if (mesh.constructor !== Mesh || o === floor) return
      if (isUpwardSurface(mesh)) return mainOnly(mesh)
      // Flat dark panels (cabinet backs, smoked glass) are invisible in a dark mirror.
      if (mesh.geometry.type === 'PlaneGeometry' && /lacquer|smoked-glass/.test((mesh.material as Material).name)) return mainOnly(mesh)
      const name = (mesh.material as Material).name ?? ''
      if (/lacquer|leather|matte/.test(name)) return void detail.push(o)
      mesh.geometry.computeBoundingSphere()
      const radius = (mesh.geometry.boundingSphere?.radius ?? 0) * Math.max(...o.getWorldScale(scale).toArray())
      if (radius < 0.35) detail.push(o)
    })
    applyDetail()

    shadows = bag.track(
      new ContactShadows({ size: [14, 10], resolution: s.contactShadowSize, height: 1.6, blur: 2.4, darkness: 1.5, opacity: 0.85 }),
    )
    shadows.position.set(0, 0.002, -1.2)
    scene.add(shadows)
    // Floor-level and additive decals never need to appear in the mirror.
    for (const name of ['floor-grid']) {
      const object = hall.group.getObjectByName(name)
      if (object) mainOnly(object)
    }
    shadows.traverse((o) => (o as Mesh).isMesh && o.layers.set(MAIN_ONLY))
  }

  // ------------------------------------------------------------------ props on the tables

  function layTables(snap: LobbySnapshot) {
    const k = `${snap.blackjack.map(Number).join('')}|${snap.poker.map(Number).join('')}`
    if (k === seatsKey) return
    seatsKey = k
    const rng = createRng('lobby:tables')
    const stacks: ChipStack[] = []
    const dealt: CardPlacement[] = []
    const v = new Vector3()
    const world = (table: TableKit, local: Vector3) => table.group.localToWorld(v.copy(local))
    const cardOf = (): CardFace => ({ rank: rng.pick(RANKS), suit: rng.pick(SUITS) })
    const yawOf = (table: TableKit) => {
      const quat = table.group.getWorldQuaternion(new Quaternion())
      return 2 * Math.atan2(quat.y, quat.w)
    }

    scene.updateMatrixWorld(true)
    // Blackjack: a bet and two cards at each taken seat, the dealer's up card and hole card.
    const bjYaw = yawOf(blackjack)
    blackjack.seats.forEach((seat, i) => {
      if (!snap.blackjack[i]) return
      const spot = world(blackjack, seat)
      const bet = stacksFor(rng.pick([50, 100, 150, 250, 500]), 2)
      bet.forEach((b, j) =>
        stacks.push({ x: spot.x + j * 0.042, y: spot.y, z: spot.z, count: b.count, value: b.value, seed: `bj${i}${j}` }),
      )
      // Cards sit just above the bet circle, on the dealer's side.
      const toward = seat.clone().multiplyScalar(0.85).setY(seat.y)
      const seatAngle = Math.atan2(seat.x, seat.z)
      for (let c = 0; c < 2; c += 1) {
        const p = world(blackjack, toward.clone().add(new Vector3(c * 0.022, 0.0004 * c, -c * 0.012)))
        dealt.push({ card: cardOf(), x: p.x, y: p.y, z: p.z, yaw: bjYaw + seatAngle + 0.1 * c })
      }
    })
    const dealer = blackjack.centre
    ;[0, 1].forEach((c) => {
      const p = world(blackjack, dealer.clone().add(new Vector3(-0.04 + c * 0.075, 0, 0)))
      dealt.push({ card: c === 0 ? cardOf() : null, x: p.x, y: p.y, z: p.z, yaw: bjYaw })
    })
    // Dealer's chip tray: six columns.
    const trayValues = [1000, 500, 100, 25, 5, 1]
    trayValues.forEach((value, i) => {
      const p = world(blackjack, new Vector3(-0.25 + i * 0.1, blackjack.feltY + 0.025, -0.12))
      stacks.push({ x: p.x, y: p.y, z: p.z, count: 9, value, seed: `tray${i}`, mess: 0.1 })
    })

    // Poker: stacks and two hole cards per taken seat, the board and the pot.
    const pkYaw = yawOf(poker)
    poker.seats.forEach((seat, i) => {
      if (!snap.poker[i]) return
      const inward = seat.clone().multiplyScalar(0.78).setY(seat.y)
      const stackSpot = world(poker, seat.clone().multiplyScalar(1.02).setY(seat.y))
      stacksFor(rng.int(400, 2400), 3).forEach((b, j) =>
        stacks.push({
          x: stackSpot.x + (j - 1) * 0.042,
          y: stackSpot.y,
          z: stackSpot.z,
          count: b.count,
          value: b.value,
          seed: `pk${i}${j}`,
        }),
      )
      const seatAngle = Math.atan2(seat.x, seat.z)
      for (let c = 0; c < 2; c += 1) {
        const p = world(poker, inward.clone().add(new Vector3(c * 0.03 - 0.015, c * 0.0004, 0)))
        dealt.push({ card: null, x: p.x, y: p.y, z: p.z, yaw: pkYaw + seatAngle + (c - 0.5) * 0.18 })
      }
    })
    for (let c = 0; c < 5; c += 1) {
      const p = world(poker, poker.centre.clone().add(new Vector3((c - 2) * 0.075, 0, -0.06)))
      dealt.push({ card: cardOf(), x: p.x, y: p.y, z: p.z, yaw: pkYaw })
    }
    stacksFor(1375, 3).forEach((b, j) => {
      const p = world(poker, poker.centre.clone().add(new Vector3((j - 1) * 0.045, 0, 0.13)))
      stacks.push({ x: p.x, y: p.y, z: p.z, count: b.count, value: b.value, seed: `pot${j}`, mess: 0.8 })
    })

    chips.setStacks(stacks)
    cards.setCards(dealt)
    shadows.needsUpdate = true
    context.invalidate()
  }

  // ------------------------------------------------------------------ camera

  const tmpDir = new Vector3()

  function overviewPose(aspect = viewport.width / Math.max(1, viewport.height)) {
    const fov = 24
    const target = new Vector3(-0.15, 1.42, -1.4)
    // The height keeps the high monitor in frame when the window is wide and short.
    const distance = fitDistance(11.6, 6.6, fov, aspect, 0.02)
    const elevation = (12 * Math.PI) / 180
    tmpDir.set(0.04, Math.sin(elevation), Math.cos(elevation)).normalize()
    return { position: target.clone().addScaledVector(tmpDir, distance), target, fov }
  }

  function stationPose(id: StationId, closeness = 1): CameraPose {
    const layout = STATIONS[id]
    const station = stations.get(id)!
    const aspect = viewport.width / Math.max(1, viewport.height)
    const fov = portrait ? 40 : 32
    const [w, h] = layout.frame
    const distance = fitDistance(w, h, fov, aspect, portrait ? 0.1 : 0.35) * closeness
    const elevation = (layout.elevation * Math.PI) / 180
    // Look from in front of the station, a little toward the room centre.
    const yaw = layout.yaw * 0.8
    tmpDir.set(Math.sin(yaw) * Math.cos(elevation), Math.sin(elevation), Math.cos(yaw) * Math.cos(elevation))
    const target = station.focusWorld.clone()
    // In portrait, shift the target down so the station sits above the DOM card.
    if (portrait) target.y += h * 0.08
    return { position: target.clone().addScaledVector(tmpDir, distance), target, fov }
  }

  function currentPose(): CameraPose {
    return selected ? stationPose(selected) : overviewPose()
  }

  /** Square on to a monitor, close enough that it nearly fills the picture. */
  function screenPose(id: MonitorId): CameraPose {
    const view = monitors.views[id]
    const fov = 30
    const distance = fitDistance(view.width, view.height, fov, viewport.width / Math.max(1, viewport.height), 0.12)
    return { position: view.centre.clone().addScaledVector(view.normal, distance), target: view.centre.clone(), fov }
  }

  function frame(animate: boolean) {
    if (!loaded) return
    const pose = currentPose()
    if (animate && !context.reducedMotion) {
      flying = true
      void rig.moveTo(pose, { duration: 1.1, ease: 'power2.inOut' }).then(() => (flying = false))
    } else rig.set(pose)
    context.invalidate()
  }

  // ------------------------------------------------------------------ per-frame

  function wheelNow(): number {
    const w = snapshot?.wheel
    if (!w) return 0
    if (w.spin && w.startedAt !== null && !context.reducedMotion) {
      const elapsed = Date.now() - w.startedAt
      if (elapsed >= 0 && elapsed < w.spin.durationMs) {
        releaseSpin ??= context.keepAwake()
        return wheelAngle(w.spin, elapsed)
      }
    }
    if (releaseSpin) {
      releaseSpin()
      releaseSpin = null
    }
    return w.angle
  }

  /**
   * Below the high tier the hall drops its key shadow map (contact shadows still
   * ground the furniture) and keeps secondary props out of the mirror: the mirror
   * re-renders the scene, so this is what keeps medium inside its draw-call budget.
   */
  function applyDetail() {
    const full = context.settings.tier === 'high'
    for (const object of detail) object.traverse((o) => o.layers.set(full ? 0 : MAIN_ONLY))
    // Things lying on a table top are hidden from the floor mirror at every tier.
    scene.traverse((o) => o.name === 'tabletop' && mainOnly(o))
    if (key && !full) key.castShadow = false
  }

  function applyHeat(dt: number) {
    const k = dt > 0 ? 1 - Math.exp(-dt * 7) : 1
    let moving = false
    for (const station of stations.values()) {
      const target = station.id === hover || station.id === selected ? 1 : 0
      const next = station.heat + (target - station.heat) * k
      if (Math.abs(next - target) > 0.002) moving = true
      station.heat = Math.abs(next - target) < 0.002 ? target : next
      const h = station.heat
      station.spot.intensity = station.spotBase * (1 + 0.4 * h)
      poolMesh?.setColorAt(station.pool, poolColour.set(TINT[station.id]).multiplyScalar(0.05 + 0.4 * h))
      neon?.setGroup(station.neon, 0.6 + 0.8 * h)
    }
    if (poolMesh?.instanceColor) poolMesh.instanceColor.needsUpdate = true
    const crazy = stations.get('crazy')!.heat
    wheel.setGlow(0.8 + 0.4 * crazy)
    hall.screen.uniforms.gain!.value = 0.3 + 0.1 * crazy
    const slots = stations.get('slots')!.heat
    cabinet.bulbs.chase = context.reducedMotion ? 0 : 0.5 + 0.3 * slots
    for (const material of cabinet.panelMaterials as MeshStandardMaterial[]) material.emissiveIntensity = 0.6 + 0.25 * slots
    const pk = stations.get('poker')!.heat
    lamp.diffuser.emissiveIntensity = 2.2 + 1.2 * pk
    lamp.light.intensity = LAMP * (1 + 0.2 * pk)
    const bj = stations.get('blackjack')!.heat
    bjLamp.diffuser.emissiveIntensity = 2.2 + 1.2 * bj
    bjLamp.light.intensity = LAMP * (1 + 0.2 * bj)
    blackjack.felt.emissiveIntensity = 0
    for (const id of MONITOR_IDS) {
      const target = id === screenHover ? 1 : 0
      const next = screenHeat[id] + (target - screenHeat[id]) * k
      if (Math.abs(next - target) > 0.002) moving = true
      screenHeat[id] = Math.abs(next - target) < 0.002 ? target : next
      monitors.setHeat(id, screenHeat[id])
    }
    return moving
  }

  let releaseHeat: (() => void) | null = null

  const self: LobbyScene = {
    scene,
    camera,
    post,
    get selected() {
      return selected
    },

    async load(onProgress) {
      if (loaded) teardown()
      onProgress(0.1)
      await build()
      onProgress(0.8)
      // Neon dress: magenta light boxes (the game itself keeps marigold).
      for (const material of cabinet.panelMaterials)
        material.emissive.copy(color(palette.studioMagenta).lerp(color(palette.studioViolet), 0.2))
      cabinet.bulbs.chaseHz = context.reducedMotion ? 0 : 0.5
      loaded = true
      if (snapshot) {
        layTables(snapshot)
        monitors.show(snapshot.screens)
      }
      context.setAnchors([...STATION_ORDER.map((id) => ({ id, position: stations.get(id)!.plateWorld })), ...monitors.anchors])
      onProgress(1)
    },

    sync(next) {
      snapshot = next
      if (!loaded) return
      layTables(next)
      monitors.show(next.screens)
      wheel.setAngle(wheelNow())
      context.invalidate()
    },

    play() {
      return Promise.resolve()
    },

    update(dt, elapsed) {
      if (!loaded) return
      rig.update(dt, elapsed)
      wheel.setAngle(wheelNow())
      const moving = applyHeat(dt)
      if (moving && !releaseHeat) releaseHeat = context.keepAwake()
      else if (!moving && releaseHeat) {
        releaseHeat()
        releaseHeat = null
      }
      const t = context.reducedMotion ? 0 : elapsed
      wheel.update(t)
      cabinet.bulbs.update(t)
      cabinet.footLight.update(t)
      hall.update(t)
      neon?.update(t)
      grid.update()
    },

    layout(next) {
      viewport = next
      const wasPortrait = portrait
      portrait = next.portrait || next.width / Math.max(1, next.height) < 0.9
      if (portrait && !selected) selected = 'crazy'
      // Portrait: the floating controls sit at the top and the station card covers
      // the bottom, so lift the picture into the band between them.
      if (portrait) camera.setViewOffset(next.width, next.height, 0, next.height * 0.07, next.width, next.height)
      else camera.clearViewOffset()
      if (!portrait && wasPortrait) selected = null
      if (!flying) frame(false)
    },

    setQuality() {
      const s = context.settings
      floor.setResolution(s.reflectionSize)
      applyShadowQuality(key, s)
      applyDetail()
      shadows.setResolution(s.contactShadowSize)
      shadows.needsUpdate = true
    },

    setHover(id) {
      if (hover === id) return
      hover = id
      context.invalidate()
    },

    select(id) {
      const next = portrait && !id ? selected : id
      if (next === selected) return
      selected = next
      frame(true)
    },

    async enter(id) {
      if (!loaded) return
      selected = id
      hover = id
      if (context.reducedMotion) return
      flying = true
      await rig.moveTo(stationPose(id, 0.42), { duration: 0.95, ease: 'power2.in' })
      flying = false
    },

    arrive(id) {
      if (!loaded || context.reducedMotion) return
      rig.set(stationPose(id, 0.42))
      frame(true)
    },

    setScreenHover(id) {
      if (screenHover === id) return
      screenHover = id
      context.invalidate()
    },

    async enterScreen(id) {
      if (!loaded || context.reducedMotion) return
      screenHover = id
      flying = true
      await rig.moveTo(screenPose(id), { duration: 0.95, ease: 'power2.inOut' })
      flying = false
    },

    onPick() {
      // The view routes picks (GameStage @pick).
    },

    dispose() {
      teardown()
      rig.dispose()
      context.setAnchors([])
    },
  }

  function teardown() {
    releaseSpin?.()
    releaseSpin = null
    releaseHeat?.()
    releaseHeat = null
    // Shadow maps and textures materials picked up from the look library are not in the bag.
    key?.shadow.dispose()
    for (const child of [...scene.children]) disposeObject(child)
    bag.dispose()
    stations.clear()
    detail.length = 0
    poolMesh = null
    neon = null
    screenHover = null
    scene.clear()
    seatsKey = ''
    loaded = false
  }

  return self
}
