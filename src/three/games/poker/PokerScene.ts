/**
 * Poker — the 3D presenter (PLAN.md §11.7) at a ten-seat table in the retrowave hall.
 *
 * Draws what the store says and never decides anything:
 * - The rest state is `layout(snapshot)`: card poses, chip stacks, the dealer button
 *   and the DOM anchors. Your seat is always bottom centre; on a phone the table
 *   stands lengthways under a steeper camera.
 * - `play(event)` reads the snapshot as of that event (the store sets it first; see
 *   `setSource`) and sends cards and chips toward that layout. Motions run on the
 *   scene's own clock and may outlast their event, so a deal flows card after card.
 *   `sync()` leaves a motion alone when it is already heading to the right place and
 *   snaps everything else.
 * - Another player's card arrives as `{ id, hidden: true }` and is drawn blank; its
 *   identity never reaches this scene until the snapshot reveals it.
 * - Reduced motion: events jump straight to their result and hold briefly.
 * Cosmetic randomness (muck scatter, chip lean) is seeded from the hand id.
 */
import {
  AdditiveBlending,
  Color,
  Fog,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RingGeometry,
  Scene,
  Vector3,
  type RectAreaLight,
  type SpotLight,
} from 'three'
import { sfx, type SfxName, type SfxOptions } from '@/audio'
import { isHidden, type SeenCard } from '@/shared/cards'
import type { PokerEvent, PokerSnapshot } from '@/shared/poker/events'
import type { GameScene, PostSettings, StageContext, Viewport } from '@/three/core/types'
import { AssetLoader, CameraRig, createRng, DisposeBag, disposeObject, wait } from '@/three/core'
import { applyShadowQuality, areaLight, color, ContactShadows, keyLight, materials, palette, ReflectiveFloor } from '@/three/look'
import { ParticleBurst } from '@/three/fx'
import { canvasTexture, paintOnce } from '@/three/kit/canvas'
import { CHIP, ChipStacks, type ChipStack } from '@/three/kit/chips'
import type { CardFace } from '@/three/kit/cards'
import { HERO_CARD, HeroCards, type HeroCardPose } from '@/three/kit/heroCards'
import { NeonSet, type NeonStroke } from '@/three/kit/neon'
import { buildHall, NEON_ROOM, type Hall } from '@/three/kit/retroHall'
import { bettingColumns, stackColumns } from './chipColumns'
import { buildPokerHeroTable, type PokerHeroTable } from './heroTable'
import {
  boardCard,
  CHIP_SCALE,
  deckSpot,
  FELT_Y,
  holeCard,
  muckSpot,
  potSpot,
  RAIL_AT,
  RAIL_R,
  R,
  seatFrame,
  SIZES,
  slotOf,
  SLOTS,
  type Orientation,
} from './layout'

export interface PokerScene extends GameScene<PokerSnapshot, PokerEvent> {
  /** HUD heights in CSS px, so the table is framed in the free band between them. */
  setInsets(insets: { top: number; bottom: number }): void
  /** The store's snapshot as of the event being played (the store sets it first). */
  setSource(get: (() => PokerSnapshot | undefined) | null): void
  /** 'play' frames the table between the HUD bars; 'hero' is the wide still. */
  setShot(shot: 'play' | 'hero'): void
  /** Chips you are about to put in, shown hovering while you size a raise. Null hides them. */
  setPreview(amount: number | null): void
}

/** Card brightness under the pendant: pale stock clips to white at full strength. */
const TINT = { card: 0.7, lit: 0.88, dim: 0.3 }

const BASE_POST: PostSettings = {
  exposure: 1.0,
  bloomIntensity: 0.55,
  bloomThreshold: 1.1,
  bloomRadius: 0.6,
  aoRadius: 0.12,
  aoIntensity: 1.3,
  vignette: 0.42,
  grain: 0.02,
  contrast: 1.0,
  saturation: 1.0,
  toneMapping: 'neutral',
}

interface Pose {
  x: number
  y: number
  z: number
  yaw: number
  tilt: number
  scale: number
}
interface CardTarget {
  face: CardFace | null
  pose: Pose
  /** Winning card: raised and lit. */
  lit: boolean
  dim: boolean
}
type CardKind = 'deal' | 'street' | 'flip' | 'slide' | 'sweep'
interface Motion<P> {
  from: P
  to: P
  t: number
  delay: number
  duration: number
  /** The item leaves the table when the motion ends. */
  remove: boolean
}
interface CardItem extends CardTarget {
  motion: (Motion<Pose> & { kind: CardKind }) | null
}
interface Spot {
  x: number
  y: number
  z: number
}
type ChipKind = 'stack' | 'bet' | 'pot'
interface ChipTarget {
  kind: ChipKind
  amount: number
  at: Spot
  /** The seat's right and outward directions, to arrange the columns. */
  rx: number
  rz: number
  seed: string
}
interface ChipItem extends ChipTarget {
  motion: Motion<Spot> | null
}
interface Layout {
  cards: Map<string, CardTarget>
  chips: Map<string, ChipTarget>
  puck: Spot | null
  /** Cards gone from the deck this hand. */
  used: number
}

const ease = {
  out: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  /** Ends a hair past 1 and settles back: a card sliding to rest on felt. */
  settle: (t: number) => {
    const c = 0.8
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2
  },
}
const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
function lerpAngle(a: number, b: number, t: number) {
  const d = ((((b - a) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI
  return a + d * t
}
const near = (a: number, b: number) => Math.abs(a - b) < 0.001
const samePose = (a: Pose, b: Pose) =>
  near(a.x, b.x) && near(a.y, b.y) && near(a.z, b.z) && near(a.tilt, b.tilt) && near(a.yaw, b.yaw) && near(a.scale, b.scale)
const sameSpot = (a: Spot, b: Spot) => near(a.x, b.x) && near(a.y, b.y) && near(a.z, b.z)
const burnsFor = (board: number) => (board >= 5 ? 3 : board >= 4 ? 2 : board >= 3 ? 1 : 0)
const faceOf = (card: SeenCard): CardFace | null => (isHidden(card) ? null : { rank: card.rank, suit: card.suit })

/** Seconds an event holds the stage before the next one. */
function holdFor(event: PokerEvent): number {
  switch (event.type) {
    case 'hand-start':
      return 0.75
    case 'blind-posted':
      return 0.28
    case 'hole-dealt':
      return 0.11
    case 'turn':
      return 0.15
    case 'action':
      return event.action === 'all-in' ? 0.8 : event.action === 'check' ? 0.35 : 0.45
    case 'uncalled-returned':
      return 0.55
    case 'bets-collected':
      return 0.75
    case 'burn':
      return 0.3
    case 'street':
      return event.street === 'flop' ? 1.25 : 0.95
    case 'showdown':
      return 1.6
    case 'pot-awarded':
      return 1.3
    case 'hand-end':
      return 0.4
  }
}

/** Cluster of up to four columns, in chip diameters: [to the seat's right, toward the seat]. */
const CLUSTER: [number, number][][] = [
  [],
  [[0, 0]],
  [
    [-0.52, 0],
    [0.52, 0],
  ],
  [
    [-0.52, 0.34],
    [0.52, 0.34],
    [0, -0.56],
  ],
  [
    [-0.52, 0.45],
    [0.52, 0.45],
    [-0.52, -0.58],
    [0.52, -0.58],
  ],
]

export function createPokerScene(context: StageContext): PokerScene {
  const scene = new Scene()
  const camera = new PerspectiveCamera(32, 16 / 10, 0.05, 60)
  const rig = new CameraRig(camera, context)
  const bag = new DisposeBag()
  const post: PostSettings = { ...BASE_POST }

  let table!: PokerHeroTable
  let hall!: Hall
  let roomNeon!: NeonSet
  let tableNeon!: NeonSet
  let floor!: ReflectiveFloor
  let contact!: ContactShadows
  let keyLamp!: SpotLight
  let rims: RectAreaLight[] = []
  let cardMesh!: HeroCards
  let chipMesh!: ChipStacks
  let burst!: ParticleBurst
  let turnRing!: Mesh<RingGeometry, ReturnType<typeof materials.glow>>
  let ripple!: Mesh<RingGeometry, ReturnType<typeof materials.glow>>
  let glows: Mesh<PlaneGeometry, MeshBasicMaterial>[] = []
  let loaded = false
  let source: (() => PokerSnapshot | undefined) | null = null

  let orientation: Orientation = 'wide'
  let viewer: number | undefined
  let tableId = ''
  let handId = ''
  /** Pot indexes already paid this hand (the snapshot keeps them until the hand ends). */
  const awarded = new Set<number>()
  /** Winning five cards from the latest award, until the snapshot carries them. */
  let best = new Set<string>()
  /** The seat to act (from the turn event while the store is still pumping). */
  let active: number | null = null
  let preview: number | null = null

  const cards = new Map<string, CardItem>()
  const chips = new Map<string, ChipItem>()
  let flights = 0
  const puck: { at: Spot | null; motion: Motion<Spot> | null } = { at: null, motion: null }
  let timers: { left: number; run: () => void }[] = []
  let release: (() => void) | null = null
  const rippleState = { t: 1, duration: 0.6, size: 1 }
  let ringLevel = 0
  let glowLevel = 0
  let push = 0
  let pushLeft = 0
  let anchorsDirty = true

  let viewport: Viewport = { width: 1440, height: 900, pixelRatio: 1, portrait: false }
  let insets = { top: 0, bottom: 0 }
  let shot: 'play' | 'hero' = 'play'
  const base = { position: new Vector3(0, 2.8, 2.4), target: new Vector3(0, FELT_Y, 0) }
  const goal = { position: new Vector3(), target: new Vector3() }
  const cam = { position: new Vector3(), target: new Vector3() }
  let camReady = false

  const play = (name: SfxName, options?: SfxOptions) => sfx.play(name, options)
  const panOf = (x: number) => Math.max(-0.8, Math.min(0.8, x / 1.3))
  const later = (seconds: number, run: () => void) => timers.push({ left: seconds, run })

  // ------------------------------------------------------------------ build

  function build() {
    const s = context.settings
    scene.background = new Color(0x030008)
    scene.fog = new Fog(0x05010d, 7.5, 23)
    const env = context.environment('studio')
    scene.environment = env
    scene.environmentIntensity = 0.5
    scene.add(new HemisphereLight(0x8a7cff, 0x2a0e30, 0.7))

    floor = bag.track(
      new ReflectiveFloor({
        size: [30, 30],
        resolution: s.reflectionSize,
        roughness: 0.1,
        blur: 0.22,
        minReflectance: 0.06,
        specular: 0.08,
        color: 0x050309,
      }),
    )
    scene.add(floor)
    hall = buildHall(bag, { envMap: env })
    hall.group.position.set(0, 0, 0.2)
    scene.add(hall.group)

    const detail = s.tier === 'high' ? 0.85 : s.tier === 'medium' ? 0.66 : 0.48
    table = buildPokerHeroTable(bag, { envMap: env, detail })
    table.setOrientation(orientation)
    scene.add(table.group)

    const room: NeonStroke[] = hall.strokes.map((stroke) => ({
      ...stroke,
      points: stroke.points?.map((p) => (Array.isArray(p) ? ([p[0], p[1], p[2] + 0.2] as const) : p)),
    }))
    roomNeon = new NeonSet(bag, room)
    roomNeon.setGroup(NEON_ROOM, 0.3)
    scene.add(roomNeon)
    tableNeon = new NeonSet(bag, table.strokes)
    tableNeon.setGroup(1, 0.75)
    tableNeon.setGroup(2, 0.5)
    table.body.add(tableNeon)

    cardMesh = bag.track(new HeroCards({ capacity: 72, envMap: env, detail: s.tier === 'high' ? 1 : s.tier === 'medium' ? 0.8 : 0.6 }))
    scene.add(cardMesh)
    chipMesh = bag.track(new ChipStacks({ capacity: 900, envMap: env }))
    chipMesh.scale.setScalar(CHIP_SCALE)
    scene.add(chipMesh)

    const flat = <T extends Mesh>(mesh: T, order: number): T => {
      mesh.rotation.x = -Math.PI / 2
      mesh.userData.noContactShadow = true
      mesh.renderOrder = order
      mesh.visible = false
      scene.add(mesh)
      return mesh
    }
    turnRing = flat(
      new Mesh(
        bag.track(new RingGeometry(0.1, 0.106, 96)),
        bag.track(materials.glow({ color: palette.studioCyan, intensity: 2.6, opacity: 0 })),
      ),
      3,
    )
    ripple = flat(
      new Mesh(
        bag.track(new RingGeometry(0.09, 0.1, 72)),
        bag.track(materials.glow({ color: palette.studioMagenta, intensity: 3, opacity: 0 })),
      ),
      3,
    )

    // A soft halo under each winning card.
    const halo = bag.track(
      canvasTexture(
        paintOnce('poker:halo:v1', 192, 256, (g) => {
          g.clearRect(0, 0, 192, 256)
          g.shadowColor = 'rgba(255,255,255,0.95)'
          g.shadowBlur = 30
          g.fillStyle = 'rgba(255,255,255,0.85)'
          g.beginPath()
          g.roundRect(36, 40, 120, 176, 14)
          g.fill()
          g.fill()
        }),
      ),
    )
    const haloMaterial = bag.track(
      new MeshBasicMaterial({
        map: halo,
        color: new Color(1, 0.62, 0.2),
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    )
    const haloGeometry = bag.track(new PlaneGeometry(HERO_CARD.width * 1.6, HERO_CARD.height * 1.45))
    glows = Array.from({ length: 7 }, () => flat(new Mesh(haloGeometry, haloMaterial), 2))

    // Self-lit: plain brass has nothing bright to reflect in this hall and reads as dirt.
    const gilt = bag.track(materials.polishedBrass({ roughness: 0.18 }))
    gilt.emissive = color(palette.gold)
    gilt.emissiveIntensity = 0.6
    gilt.envMapIntensity = 1.8
    burst = bag.track(new ParticleBurst({ kind: 'coins', count: Math.round(70 * s.particleScale), material: gilt }))
    scene.add(burst)

    // A warm-white pendant over the felt, magenta and cyan rims at the ends.
    keyLamp = keyLight(s, {
      position: [0.2, 3.5, 0.7],
      target: [0, FELT_Y, 0],
      intensity: 30,
      angle: 0.72,
      penumbra: 0.8,
      near: 1.4,
      far: 7,
      color: 0xfff1e6,
    })
    scene.add(keyLamp, keyLamp.target)
    rims = [
      areaLight({ position: [-2.6, 2, -0.9], target: [0, FELT_Y, 0], width: 0.4, height: 2.4, color: palette.studioMagenta, intensity: 4 }),
      areaLight({ position: [2.6, 2, -0.9], target: [0, FELT_Y, 0], width: 0.4, height: 2.4, color: palette.studioCyan, intensity: 4 }),
    ]
    scene.add(...rims)

    contact = bag.track(
      new ContactShadows({ size: [3, 3], resolution: s.contactShadowSize, height: 0.12, blur: 2.2, darkness: 1.8, opacity: 0.75 }),
    )
    contact.position.set(0, FELT_Y + 0.0001, 0)
    scene.add(contact)
  }

  // ------------------------------------------------------------------ layout

  const frameOf = (seat: number) => seatFrame(slotOf(seat, viewer), orientation)

  function muckPose(index: number, key: string): Pose {
    const at = muckSpot(orientation)
    const rng = createRng(`${handId}:muck:${key}`)
    return {
      x: at.x + rng.range(-0.022, 0.022),
      y: FELT_Y + index * 0.0006,
      z: at.z + rng.range(-0.018, 0.018),
      yaw: rng.range(-0.55, 0.55),
      tilt: Math.PI,
      scale: SIZES[orientation].deck * 0.92,
    }
  }

  function deckPose(): Pose {
    const at = deckSpot(orientation)
    return { x: at.x, y: table.deckTop(), z: at.z, yaw: 0, tilt: Math.PI, scale: SIZES[orientation].deck }
  }

  function layout(snap: PokerSnapshot, burnPending: boolean): Layout {
    const out: Layout = { cards: new Map(), chips: new Map(), puck: null, used: 0 }
    const winning = snap.phase === 'SHOWDOWN' && snap.winningIds.length ? new Set(snap.winningIds) : best
    const judging = winning.size > 0
    const card = (key: string, face: CardFace | null, pose: Pose, id?: string) => {
      const lit = !!id && !!face && winning.has(id)
      out.cards.set(key, { face, pose: lit ? { ...pose, y: pose.y + 0.016 } : pose, lit, dim: judging && !lit })
      out.used += 1
    }
    let mucked = 0
    const toMuck = (key: string) => card(key, null, muckPose(mucked++, key))

    for (let i = 0; i < burnsFor(snap.board.length) + (burnPending ? 1 : 0); i += 1) toMuck(`${snap.handId}:burn:${i}`)

    snap.board.forEach((c, i) => {
      const spot = boardCard(i, orientation)
      card(
        `${snap.handId}:board:${i}`,
        { rank: c.rank, suit: c.suit },
        { x: spot.x, y: spot.y, z: spot.z, yaw: spot.yaw, tilt: 0, scale: spot.scale },
        c.id,
      )
    })

    for (const seat of snap.seats) {
      const slot = slotOf(seat.seat, viewer)
      const f = seatFrame(slot, orientation)
      if (seat.inHand && seat.folded) {
        toMuck(`${snap.handId}:s${seat.seat}:0`)
        toMuck(`${snap.handId}:s${seat.seat}:1`)
      } else {
        seat.cards.forEach((c, i) => {
          const face = faceOf(c)
          const mine = seat.isYou
          const spot = holeCard(slot, i, orientation, mine ? 'own' : face ? 'shown' : 'other')
          card(
            `${snap.handId}:s${seat.seat}:${i}`,
            face,
            { x: spot.x, y: spot.y, z: spot.z, yaw: spot.yaw, tilt: face ? 0 : Math.PI, scale: spot.scale },
            c.id,
          )
        })
      }
      const chip = (key: string, kind: ChipKind, amount: number, x: number, z: number) => {
        if (amount > 0)
          out.chips.set(key, { kind, amount, at: { x, y: FELT_Y, z }, rx: f.right.x, rz: f.right.z, seed: `${tableId}:${key}` })
      }
      if (seat.playerId) chip(`stack:${seat.seat}`, 'stack', seat.stack, f.stack.x, f.stack.z)
      chip(`bet:${seat.seat}`, 'bet', seat.committed, f.bet.x, f.bet.z)
    }

    snap.pots.forEach((pot, i) => {
      if (awarded.has(i) || pot.amount <= 0) return
      const at = potSpot(i, snap.pots.length, orientation)
      out.chips.set(`pot:${i}`, {
        kind: 'pot',
        amount: pot.amount,
        at: { x: at.x, y: FELT_Y, z: at.z },
        rx: 1,
        rz: 0,
        seed: `${snap.handId}:pot:${i}`,
      })
    })

    if (snap.seats.some((s) => s.seat === snap.button && s.playerId)) {
      const f = frameOf(snap.button)
      out.puck = { x: f.button.x, y: FELT_Y, z: f.button.z }
    }
    return out
  }

  /** Follow the snapshot's table, viewer and hand. */
  function note(snap: PokerSnapshot) {
    if (snap.tableId !== tableId || snap.yourSeat !== viewer) {
      tableId = snap.tableId
      viewer = snap.yourSeat
      anchorsDirty = true
      clear()
    }
    if (snap.handId !== handId) {
      handId = snap.handId
      awarded.clear()
      best = new Set()
    }
  }

  function noteEvent(event: PokerEvent, snap: PokerSnapshot) {
    active = event.type === 'turn' ? event.seat : null
    if (event.type !== 'pot-awarded') return
    // A hand won uncontested is paid as one award covering every pot.
    const total = snap.pots.reduce((sum, pot, i) => sum + (awarded.has(i) ? 0 : pot.amount), 0)
    if (event.amount >= total) snap.pots.forEach((_, i) => awarded.add(i))
    else awarded.add(event.potIndex)
    best = new Set(event.bestIds ?? [])
  }

  // ------------------------------------------------------------------ motion

  function clear() {
    cards.clear()
    chips.clear()
    puck.at = null
    puck.motion = null
    timers = []
    push = 0
    pushLeft = 0
    burst?.stop()
  }

  /** Reconcile with a layout, keeping motions already heading to the right place. */
  function reconcile(next: Layout, hard: boolean) {
    // Things may jump (a turned screen, reduced motion): redraw their shadows.
    contact.needsUpdate = true
    if (hard) {
      cards.clear()
      chips.clear()
      timers = []
      puck.motion = null
    }
    for (const [key, item] of cards) if (!next.cards.has(key) && !item.motion?.remove) cards.delete(key)
    for (const [key, target] of next.cards) {
      const item = cards.get(key)
      if (item?.motion && !item.motion.remove && samePose(item.motion.to, target.pose)) {
        Object.assign(item, { face: target.face, lit: target.lit, dim: target.dim })
        continue
      }
      cards.set(key, { ...target, motion: null })
    }
    for (const [key, item] of chips) if (!next.chips.has(key) && !item.motion?.remove) chips.delete(key)
    for (const [key, target] of next.chips) {
      const item = chips.get(key)
      if (item?.motion && !item.motion.remove && sameSpot(item.motion.to, target.at)) item.amount = target.amount
      else chips.set(key, { ...target, motion: null })
    }
    if (!(puck.motion && next.puck && sameSpot(puck.motion.to, next.puck))) {
      puck.at = next.puck
      puck.motion = null
    }
    table.setDeck(1 - next.used / 52)
  }

  function cardPoseAt(item: CardItem): Pose & { bend: number; pitch: number } {
    const m = item.motion
    if (!m) return { ...item.pose, bend: 0, pitch: 0 }
    const t = clamp01((m.t - m.delay) / m.duration)
    const a = m.from
    const b = m.to
    const dist = Math.hypot(b.x - a.x, b.z - a.z)
    const at = (move: number, turn: number, height: number, bend = 0, pitch = 0) => ({
      x: lerp(a.x, b.x, move),
      z: lerp(a.z, b.z, move),
      y: lerp(a.y, b.y, clamp01(move)) + height,
      yaw: lerpAngle(a.yaw, b.yaw, clamp01(move)),
      tilt: lerp(a.tilt, b.tilt, turn),
      scale: lerp(a.scale, b.scale, clamp01(move)),
      bend,
      pitch,
    })
    switch (m.kind) {
      case 'deal':
        return at(
          ease.settle(t),
          ease.inOut(clamp01((t - 0.35) / 0.55)),
          Math.sin(Math.PI * Math.min(1, t * 1.2)) * (0.02 + dist * 0.07),
          Math.sin(Math.PI * t) * 0.003,
        )
      case 'street': {
        // Slide out face down, then turn over toward the players.
        const move = ease.out(clamp01(t / 0.55))
        const turn = ease.inOut(clamp01((t - 0.55) / 0.45))
        return at(
          move,
          turn,
          Math.sin(Math.PI * clamp01(t / 0.55)) * 0.03 + Math.sin(Math.PI * turn) * 0.03,
          Math.sin(Math.PI * turn) * 0.002,
        )
      }
      case 'flip': {
        const turn = ease.inOut(clamp01((t - 0.25) / 0.75))
        const peek = t < 0.3 ? Math.sin(Math.PI * clamp01(t / 0.3)) * 0.28 : 0
        return at(ease.inOut(t), turn, Math.sin(Math.PI * turn) * 0.03, Math.sin(Math.PI * turn) * 0.002, peek)
      }
      case 'sweep':
        return at(ease.inOut(t), ease.inOut(clamp01(t / 0.55)), Math.sin(Math.PI * t) * 0.045)
      default:
        return at(ease.inOut(t), ease.inOut(t), Math.sin(Math.PI * t) * 0.008)
    }
  }

  function moveCard(item: CardItem, kind: CardKind, to: Pose, delay: number, duration: number, remove = false) {
    const { bend: _bend, pitch: _pitch, ...from } = cardPoseAt(item)
    item.pose = to
    item.motion = { kind, from, to, t: 0, delay, duration, remove }
  }

  /** Send everything on the table toward `next`, styled by the event. */
  function animate(next: Layout, event: PokerEvent) {
    table.setDeck(1 - next.used / 52)
    const fresh = event.type === 'hand-start'

    // ---- Cards that leave: gathered back to the deck.
    let swept = 0
    for (const [key, item] of cards) {
      if (next.cards.has(key) || item.motion?.remove) continue
      item.lit = false
      moveCard(item, 'sweep', deckPose(), swept * 0.022, 0.5, true)
      swept += 1
    }
    if (swept) play('card-slide', { volume: 0.6 })

    // ---- Cards that arrive, fold, or turn over.
    let street = 0
    let reveal = 0
    for (const [key, target] of next.cards) {
      const item = cards.get(key)
      if (!item) {
        const onBoard = key.includes(':board:')
        const created: CardItem = { ...target, pose: deckPose(), motion: null }
        cards.set(key, created)
        if (onBoard) {
          const delay = street * 0.2
          moveCard(created, 'street', target.pose, delay, 0.75)
          later(delay, () => play('card-deal', { pan: panOf(target.pose.x) }))
          later(delay + 0.45, () => play('card-flip', { pan: panOf(target.pose.x), volume: 0.6 }))
          street += 1
        } else {
          const burned = key.includes(':burn:')
          moveCard(created, 'deal', target.pose, 0, burned ? 0.35 : 0.46)
          play(burned ? 'card-slide' : 'card-deal', {
            pan: panOf(target.pose.x),
            volume: burned ? 0.4 : 0.8,
            rate: 0.95 + (cards.size % 4) * 0.035,
          })
        }
        continue
      }
      const revealed = !item.face && !!target.face
      const hidden = !!item.face && !target.face
      Object.assign(item, { face: revealed || !hidden ? target.face : item.face, lit: target.lit, dim: target.dim })
      if (samePose(item.motion?.to ?? item.pose, target.pose)) continue
      if (revealed) {
        const delay = Math.floor(reveal / 2) * 0.22
        moveCard(item, 'flip', target.pose, delay, 0.7)
        later(delay + 0.25, () => play('card-flip', { pan: panOf(target.pose.x), volume: 0.8 }))
        reveal += 1
      } else if (hidden) {
        // Folded: the face turns down on the way to the muck.
        moveCard(item, 'sweep', target.pose, 0, 0.5)
        later(0.28, () => (item.face = null))
      } else moveCard(item, 'slide', target.pose, 0, 0.45)
    }

    // ---- Chips.
    const fly = (from: Spot, to: Spot, amount: number, frame: { rx: number; rz: number }, delay: number, duration = 0.55) => {
      const key = `fly:${(flights += 1)}`
      chips.set(key, {
        kind: 'bet',
        amount,
        at: { ...to },
        rx: frame.rx,
        rz: frame.rz,
        seed: key,
        motion: { from: { ...from }, to: { ...to }, t: 0, delay, duration, remove: true },
      })
    }
    // Bets swept into pots: each seat's chips go to the last pot they are eligible for.
    if (event.type === 'bets-collected') {
      event.collected.forEach((bet, i) => {
        const item = chips.get(`bet:${bet.seat}`)
        const from = item?.at ?? { ...frameOf(bet.seat).bet, y: FELT_Y }
        let pot = 0
        event.pots.forEach((p, k) => {
          if (p.eligible.includes(bet.seat)) pot = k
        })
        const to = potSpot(pot, event.pots.length, orientation)
        fly(from, { x: to.x, y: FELT_Y, z: to.z }, bet.amount, item ?? { rx: 1, rz: 0 }, i * 0.025, 0.5)
        chips.delete(`bet:${bet.seat}`)
      })
      if (event.collected.length) later(0.3, () => play('chip-collect', { volume: 0.8 }))
    }
    if (event.type === 'pot-awarded') {
      const pot = chips.get(`pot:${event.potIndex}`)
      const from = pot?.at ?? { ...potSpot(0, 1, orientation), y: FELT_Y }
      event.winners.forEach((winner, i) => {
        const f = frameOf(winner.seat)
        fly(from, { x: f.stack.x, y: FELT_Y, z: f.stack.z }, winner.amount, { rx: f.right.x, rz: f.right.z }, 0.25 + i * 0.1, 0.7)
      })
      later(0.55, () => play('chip-collect', { pan: panOf(from.x) }))
      for (const key of [...chips.keys()]) if (key.startsWith('pot:') && !next.chips.has(key)) chips.delete(key)
    }

    for (const [key, item] of chips) if (!next.chips.has(key) && !item.motion?.remove) chips.delete(key)
    for (const [key, target] of next.chips) {
      const item = chips.get(key)
      if (!item) {
        if (target.kind === 'bet') {
          // Pushed forward from the player's stack.
          const f = frameOf(Number(key.slice(4)))
          chips.set(key, {
            ...target,
            motion: { from: { x: f.stack.x, y: FELT_Y, z: f.stack.z }, to: target.at, t: 0, delay: 0, duration: 0.42, remove: false },
          })
          later(0.34, () => play('chip-place', { pan: panOf(target.at.x) }))
        } else if (target.kind === 'pot') {
          later(0.5, () => {
            if (!awarded.has(Number(key.slice(4)))) chips.set(key, { ...target, motion: null })
          })
        } else chips.set(key, { ...target, motion: null })
        continue
      }
      const gained = target.amount - item.amount
      if (target.kind === 'bet' && gained > 0) {
        const f = frameOf(Number(key.slice(4)))
        fly({ x: f.stack.x, y: FELT_Y, z: f.stack.z }, target.at, gained, item, 0, 0.42)
        later(0.36, () => {
          item.amount = target.amount
          play('chip-place', { pan: panOf(target.at.x) })
        })
      } else if (target.kind === 'bet' && gained < 0) {
        const f = frameOf(Number(key.slice(4)))
        item.amount = target.amount
        fly(item.at, { x: f.stack.x, y: FELT_Y, z: f.stack.z }, -gained, item, 0, 0.5)
        later(0.4, () => play('chip-stack', { pan: panOf(f.stack.x), volume: 0.6 }))
      } else if (gained > 0) {
        // A stack or pot grows when the chips on their way arrive.
        later(target.kind === 'pot' ? 0.55 : 0.9, () => (item.amount = target.amount))
      } else item.amount = target.amount
      if (!item.motion) item.at = target.at
    }
    // An uncalled bet that goes back in full leaves no bet behind.
    if (event.type === 'uncalled-returned' && !next.chips.has(`bet:${event.seat}`)) {
      const f = frameOf(event.seat)
      fly(
        { x: f.bet.x, y: FELT_Y, z: f.bet.z },
        { x: f.stack.x, y: FELT_Y, z: f.stack.z },
        event.amount,
        { rx: f.right.x, rz: f.right.z },
        0,
        0.5,
      )
      later(0.4, () => play('chip-stack', { pan: panOf(f.stack.x), volume: 0.6 }))
    }

    // ---- Dealer button.
    if (next.puck && puck.at && !sameSpot(puck.at, next.puck)) {
      puck.motion = { from: { ...puck.at }, to: next.puck, t: 0, delay: 0.1, duration: fresh ? 0.6 : 0.35, remove: false }
    } else puck.motion = null
    puck.at = next.puck
  }

  function startRipple(seat: number, colour: number, size: number) {
    const f = frameOf(seat)
    ripple.position.set(f.cards.x, FELT_Y + 0.0016, f.cards.z)
    ripple.material.color.set(colour).multiplyScalar(3)
    Object.assign(rippleState, { t: 0, duration: 0.65, size })
  }

  /** Sounds and flourishes that follow an event rather than a particular card or chip. */
  function flourish(event: PokerEvent, snap: PokerSnapshot) {
    switch (event.type) {
      case 'turn':
        if (event.seat === viewer) play('turn-alert', { volume: 0.6 })
        break
      case 'action': {
        const pan = panOf(frameOf(event.seat).cards.x)
        if (event.action === 'check') {
          play('check-knock', { pan })
          startRipple(event.seat, palette.studioCyan, 1.5)
        } else if (event.action === 'all-in') {
          play('chip-stack', { pan })
          startRipple(event.seat, palette.studioMagenta, 2.6)
        }
        break
      }
      case 'street':
        pushLeft = 1.5
        break
      case 'showdown':
        pushLeft = 2.2
        break
      case 'pot-awarded': {
        const mine = event.winners.find((w) => w.seat === viewer)
        for (const w of event.winners) startRipple(w.seat, palette.studioAmber, 2.4)
        if (!mine || (event.uncontested && !snap.board.length)) {
          if (mine) later(0.6, () => play('win-small', { volume: 0.6 }))
          break
        }
        const blinds = mine.amount / snap.bigBlind
        const tier = blinds >= 100 ? 2 : blinds >= 40 ? 1 : 0
        later(0.7, () => {
          play((['win-small', 'win-big', 'win-huge'] as const)[tier]!, { volume: 0.85 })
          if (context.reducedMotion) return
          const f = frameOf(mine.seat)
          burst.emit({
            origin: [f.stack.x, FELT_Y + 0.05, f.stack.z],
            spread: 0.5 + tier * 0.12,
            speed: [0.9 + tier * 0.25, 1.8 + tier * 0.45],
            size: [0.024, 0.036],
            gravity: 3.6,
            drag: 0.5,
            life: 1.7,
            stagger: 0.2 + tier * 0.25,
            count: Math.round(burst.capacity * [0.3, 0.65, 1][tier]!),
            seed: `${snap.handId}:${event.potIndex}`,
            time: clock,
          })
        })
        break
      }
      case 'hand-end': {
        const you = snap.seats.find((s) => s.isYou)
        if (you?.shown && !event.winners.includes(you.seat)) play('lose', { volume: 0.45 })
        break
      }
    }
  }

  // ------------------------------------------------------------------ draw

  const cardList: HeroCardPose[] = []
  function drawCards(elapsed: number) {
    cardList.length = 0
    let halo = 0
    const lifted = (face: CardFace | null, pose: Pose & { bend: number; pitch: number }, tint: number): HeroCardPose => {
      // Keep a turning card clear of the felt; face down, it rests on its own thickness.
      const lift =
        (Math.abs(Math.sin(pose.tilt)) * (HERO_CARD.width / 2) +
          Math.abs(Math.sin(pose.pitch)) * (HERO_CARD.height / 2) +
          (1 - Math.cos(pose.tilt)) * 0.5 * (HERO_CARD.thickness + 0.0004)) *
        pose.scale
      return {
        face,
        x: pose.x,
        y: pose.y + lift,
        z: pose.z,
        yaw: pose.yaw,
        tilt: pose.tilt,
        pitch: pose.pitch,
        bend: pose.bend,
        scale: pose.scale,
        tint,
      }
    }
    for (const item of cards.values()) {
      const m = item.motion
      // A card still waiting on the deck is part of the deck.
      if (m && m.t < m.delay && (m.kind === 'deal' || m.kind === 'street')) continue
      const pose = cardPoseAt(item)
      cardList.push(lifted(item.face, pose, item.dim ? TINT.dim : item.lit ? TINT.lit : TINT.card))
      if (item.lit && halo < glows.length) {
        const glow = glows[halo]!
        halo += 1
        glow.position.set(pose.x, FELT_Y + 0.0014, pose.z)
        glow.rotation.set(-Math.PI / 2, 0, pose.yaw)
        glow.scale.setScalar(pose.scale)
      }
    }
    cardList.push(lifted(null, { ...deckPose(), bend: 0, pitch: 0 }, TINT.card))
    cardMesh.setCards(cardList)
    glows.forEach((glow, i) => (glow.visible = i < halo && glowLevel > 0.01))
    if (glows[0]) glows[0].material.opacity = glowLevel * (context.reducedMotion ? 0.8 : 0.7 + 0.2 * Math.sin(elapsed * 3.2))
  }

  const chipList: ChipStack[] = []
  const diameter = CHIP.radius * 2 * CHIP_SCALE * 1.03
  function drawColumns(item: ChipTarget, at: Spot) {
    const columns = item.kind === 'stack' ? stackColumns(item.amount) : bettingColumns(item.amount, item.kind === 'pot' ? 4 : 3)
    // Outward from the seat, perpendicular to its right.
    const ox = -item.rz
    const oz = item.rx
    columns.forEach((column, c) => {
      const [r, o] = CLUSTER[columns.length]![c]!
      // The chip set is drawn scaled up, so positions are given in its local units.
      chipList.push({
        x: (at.x + (item.rx * r + ox * o) * diameter) / CHIP_SCALE,
        y: at.y / CHIP_SCALE,
        z: (at.z + (item.rz * r + oz * o) * diameter) / CHIP_SCALE,
        count: column.count,
        value: column.value,
        seed: `${item.seed}:${c}`,
        mess: 0.3,
      })
    })
  }

  function drawChips(elapsed: number) {
    chipList.length = 0
    for (const item of chips.values()) {
      const m = item.motion
      let at = item.at
      if (m) {
        if (m.t < m.delay && m.remove) {
          drawColumns(item, m.from)
          continue
        }
        const t = clamp01((m.t - m.delay) / m.duration)
        const e = ease.inOut(t)
        const dist = Math.hypot(m.to.x - m.from.x, m.to.z - m.from.z)
        at = {
          x: lerp(m.from.x, m.to.x, e),
          z: lerp(m.from.z, m.to.z, e),
          y: lerp(m.from.y, m.to.y, e) + Math.sin(Math.PI * t) * (0.012 + dist * 0.07),
        }
      }
      drawColumns(item, at)
    }
    if (preview && viewer !== undefined) {
      const f = frameOf(viewer)
      const busy = chips.has(`bet:${viewer}`)
      const lift = 0.022 + (context.reducedMotion ? 0 : Math.sin(elapsed * 3) * 0.004)
      drawColumns(
        { kind: 'bet', amount: preview, at: { x: 0, y: 0, z: 0 }, rx: f.right.x, rz: f.right.z, seed: 'preview' },
        { x: f.bet.x + f.right.x * (busy ? 0.13 : 0), y: FELT_Y + lift, z: f.bet.z + f.right.z * (busy ? 0.13 : 0) },
      )
    }
    chipMesh.setStacks(chipList)
  }

  /** Advance motions and timers. True while anything is still moving. */
  function step(dt: number): boolean {
    for (const [key, item] of cards) {
      const m = item.motion
      if (!m) continue
      m.t += dt
      if (m.t < m.delay + m.duration) continue
      if (m.remove) cards.delete(key)
      else item.motion = null
    }
    for (const [key, item] of chips) {
      const m = item.motion
      if (!m) continue
      m.t += dt
      if (m.t < m.delay + m.duration) continue
      if (m.remove) chips.delete(key)
      else item.motion = null
    }
    if (puck.motion) {
      puck.motion.t += dt
      if (puck.motion.t >= puck.motion.delay + puck.motion.duration) puck.motion = null
    }
    const due: (() => void)[] = []
    timers = timers.filter((timer) => {
      timer.left -= dt
      if (timer.left > 0) return true
      due.push(timer.run)
      return false
    })
    for (const run of due) run()
    pushLeft = Math.max(0, pushLeft - dt)
    rippleState.t = Math.min(1, rippleState.t + dt / rippleState.duration)
    return (
      timers.length > 0 ||
      puck.motion !== null ||
      rippleState.t < 1 ||
      pushLeft > 0 ||
      push > 0.002 ||
      burst.active ||
      [...cards.values()].some((c) => c.motion) ||
      [...chips.values()].some((c) => c.motion)
    )
  }

  // ------------------------------------------------------------------ framing

  const fitCam = new PerspectiveCamera()
  const ndc = new Vector3()
  const up = new Vector3()
  const side = new Vector3()

  /** Closest camera along `dir` (unit, target → camera) that shows every point in the free band. */
  function fit(points: Vector3[], dir: Vector3, fov: number, pad: { x: number; top: number; bottom: number }) {
    const { width, height } = viewport
    const hero = shot === 'hero'
    const yt = 1 - (2 * ((hero ? 0 : insets.top) + pad.top)) / height
    const yb = -1 + (2 * ((hero ? 0 : insets.bottom) + pad.bottom)) / height
    const xm = 1 - (2 * pad.x) / width
    fitCam.fov = fov
    fitCam.aspect = width / height
    fitCam.near = 0.05
    fitCam.far = 40
    fitCam.updateProjectionMatrix()
    const target = new Vector3()
    for (const p of points) target.add(p)
    target.multiplyScalar(1 / points.length)
    const place = (d: number) => {
      fitCam.position.copy(target).addScaledVector(dir, d)
      fitCam.lookAt(target)
      fitCam.updateMatrixWorld(true)
    }
    const bounds = () => {
      let x0 = Infinity
      let x1 = -Infinity
      let y0 = Infinity
      let y1 = -Infinity
      for (const p of points) {
        ndc.copy(p).project(fitCam)
        if (ndc.z > 1 || ndc.z < -1) return null
        x0 = Math.min(x0, ndc.x)
        x1 = Math.max(x1, ndc.x)
        y0 = Math.min(y0, ndc.y)
        y1 = Math.max(y1, ndc.y)
      }
      return { x0, x1, y0, y1 }
    }
    let d = 3
    for (let pass = 0; pass < 5; pass += 1) {
      let lo = 0.4
      let hi = 18
      for (let i = 0; i < 28; i += 1) {
        const mid = (lo + hi) / 2
        place(mid)
        const b = bounds()
        if (b && b.x1 - b.x0 <= 2 * xm && b.y1 - b.y0 <= yt - yb) hi = mid
        else lo = mid
      }
      d = hi
      place(d)
      const b = bounds()
      if (!b) break
      // Centre the content in the band.
      const halfH = d * Math.tan((fov * Math.PI) / 360)
      const halfW = halfH * fitCam.aspect
      up.setFromMatrixColumn(fitCam.matrixWorld, 1)
      side.setFromMatrixColumn(fitCam.matrixWorld, 0)
      target.addScaledVector(up, ((b.y0 + b.y1) / 2 - (yt + yb) / 2) * halfH).addScaledVector(side, ((b.x0 + b.x1) / 2) * halfW)
    }
    base.target.copy(target)
    base.position.copy(target).addScaledVector(dir, d)
  }

  function frame() {
    const { width, height, portrait } = viewport
    if (!width || !height) return
    const points: Vector3[] = []
    // Nameplates sit on these; the pixel padding keeps their boxes on screen.
    for (let slot = 0; slot < SLOTS; slot += 1) {
      const f = seatFrame(slot, orientation)
      points.push(new Vector3(f.plate.x, FELT_Y + 0.05, f.plate.z))
      const rail = RAIL_AT - R + RAIL_R
      points.push(new Vector3(f.edge.x + f.edge.nx * rail, FELT_Y, f.edge.z + f.edge.nz * rail))
    }
    if (shot === 'hero') points.push(new Vector3(-1.5, FELT_Y, -0.6), new Vector3(1.5, FELT_Y, -0.6), new Vector3(0, FELT_Y + 0.25, -1))
    const elevation = shot === 'hero' ? 0.52 : portrait ? 1.16 : 0.86
    const fov = portrait ? 40 : shot === 'hero' ? 30 : 32
    const short = height - insets.top - insets.bottom < 420
    const pad = portrait ? { x: 36, top: 22, bottom: 20 } : short ? { x: 56, top: 14, bottom: 12 } : { x: 70, top: 28, bottom: 24 }
    fit(points, new Vector3(0, Math.sin(elevation), Math.cos(elevation)), fov, pad)
    rig.set({ position: base.position, target: base.target, fov })
    rig.parallax = portrait ? 0.008 : 0.016
    rig.sway = 0.003
    aim()
    if (!camReady) {
      camReady = true
      cam.position.copy(goal.position)
      cam.target.copy(goal.target)
    }
    anchorsDirty = true
  }

  const lean = new Vector3()
  /** The base shot, leaning a little toward whoever is to act, and in for a new street. */
  function aim() {
    goal.position.copy(base.position)
    goal.target.copy(base.target)
    if (context.reducedMotion || shot === 'hero') return
    // A phone shows the whole table edge to edge: any move would push a nameplate off it.
    if (viewport.portrait) return
    if (active !== null) {
      const f = frameOf(active)
      lean.set(f.cards.x - base.target.x, 0, f.cards.z - base.target.z).multiplyScalar(0.045)
      goal.position.add(lean)
      goal.target.add(lean)
    }
    if (push > 0) {
      lean
        .set(0, FELT_Y, 0.02)
        .sub(goal.target)
        .multiplyScalar(0.35 * push)
      goal.target.add(lean)
      goal.position.add(lean).lerp(goal.target, 0.055 * push)
    }
  }

  function publishAnchors() {
    const list: { id: string; position: Vector3 }[] = []
    for (let seat = 0; seat < SLOTS; seat += 1) {
      const f = frameOf(seat)
      list.push({ id: `seat:${seat}`, position: new Vector3(f.plate.x, FELT_Y + 0.05, f.plate.z) })
      // The bet's amount hangs just on the player's side of the chips.
      list.push({ id: `bet:${seat}`, position: new Vector3(f.bet.x + f.edge.nx * 0.075, FELT_Y, f.bet.z + f.edge.nz * 0.075) })
    }
    const pot = potSpot(0, 1, orientation)
    // Above the chips on a wide table; below them on a tall one, clear of the deck and muck.
    list.push({ id: 'pot', position: new Vector3(0, FELT_Y + 0.05, pot.z + (orientation === 'wide' ? -0.13 : 0.17)) })
    context.setAnchors(list)
  }

  /** Jump to the current snapshot, discarding anything in flight. */
  function snap(hard: boolean) {
    const current = source?.()
    if (!current) return
    note(current)
    reconcile(layout(current, false), hard)
    aim()
  }

  // ------------------------------------------------------------------ scene

  let clock = 0

  function teardown() {
    release?.()
    release = null
    clear()
    keyLamp?.shadow.dispose()
    const children = [...scene.children]
    scene.remove(...children)
    for (const child of children) disposeObject(child)
    bag.dispose()
    glows = []
  }

  const self: PokerScene = {
    scene,
    camera,
    post,
    ownsReducedMotion: true,

    async load(onProgress) {
      if (loaded) {
        teardown()
        loaded = false
      }
      const loader = new AssetLoader(onProgress)
      await loader.track(async () => {
        if (typeof document !== 'undefined' && document.fonts) {
          await Promise.all([500, 600, 700, 800].map((weight) => document.fonts.load(`${weight} 98px "Jost Variable"`))).catch(
            () => undefined,
          )
        }
      }, 1)
      await loader.run(() => build(), 3)
      loaded = true
    },

    sync(snapshot) {
      if (!loaded) return
      note(snapshot)
      active = snapshot.toAct?.seat ?? null
      reconcile(layout(snapshot, false), false)
      aim()
      contact.needsUpdate = true
      context.emit({ type: 'shown' })
      context.invalidate()
    },

    async play(event, options) {
      if (!loaded) return
      const current = source?.()
      if (!current) return
      note(current)
      noteEvent(event, current)
      const next = layout(current, event.type === 'burn')
      const still = context.reducedMotion
      if (still) reconcile(next, true)
      else animate(next, event)
      flourish(event, current)
      aim()
      context.invalidate()
      release ??= context.keepAwake()
      const hold =
        (still ? Math.min(holdFor(event), event.type === 'showdown' || event.type === 'pot-awarded' ? 0.9 : 0.28) : holdFor(event)) * 1000
      await wait(hold - options.startOffsetMs, options.signal)
      // The DOM follows what the table shows, not what the store already knows.
      if (!options.signal.aborted) context.emit({ type: 'shown' })
    },

    update(frameDt, elapsed) {
      if (!loaded) return
      const dt = Math.min(0.05, frameDt)
      clock = elapsed
      const still = context.reducedMotion
      // Reduced motion applies layouts instantly; only the timers (sounds) need to run.
      const moving = step(dt)

      push += ((pushLeft > 0 && !still ? 1 : 0) - push) * Math.min(1, dt * 3.5)
      aim()

      const lit = [...cards.values()].some((c) => c.lit)
      glowLevel = still || dt <= 0 ? (lit ? 1 : 0) : glowLevel + ((lit ? 1 : 0) - glowLevel) * Math.min(1, dt * 6)
      drawCards(elapsed)
      drawChips(elapsed)
      if (moving) contact.needsUpdate = true

      // Turn ring round the hand of whoever is to act.
      if (active !== null) {
        const f = frameOf(active)
        const own = active === viewer
        const wide = own ? 1.55 : 1.15
        lean.set(f.cards.x, FELT_Y + 0.0012, f.cards.z)
        turnRing.position.lerp(lean, ringLevel < 0.05 || still || dt <= 0 ? 1 : Math.min(1, dt * 10))
        turnRing.scale.set(wide * (orientation === 'tall' ? 1.1 : 1), own ? 1 : 0.85, 1)
        turnRing.material.color.set(own ? palette.studioAmber : palette.studioCyan).multiplyScalar(2.6)
      }
      ringLevel = still || dt <= 0 ? (active === null ? 0 : 1) : ringLevel + ((active === null ? 0 : 1) - ringLevel) * Math.min(1, dt * 8)
      turnRing.material.opacity = ringLevel * (still ? 0.9 : 0.7 + 0.25 * Math.sin(elapsed * 4))
      turnRing.visible = ringLevel > 0.01

      ripple.visible = rippleState.t < 1 && !still
      if (ripple.visible) {
        ripple.scale.setScalar(0.6 + ease.out(rippleState.t) * rippleState.size)
        ripple.material.opacity = (1 - rippleState.t) * 0.85
      }

      table.puck.visible = !!puck.at
      if (puck.at) {
        const m = puck.motion
        if (m) {
          const t = clamp01((m.t - m.delay) / m.duration)
          const e = ease.inOut(t)
          table.puck.position.set(lerp(m.from.x, m.to.x, e), FELT_Y + Math.sin(Math.PI * t) * 0.09, lerp(m.from.z, m.to.z, e))
        } else table.puck.position.set(puck.at.x, puck.at.y, puck.at.z)
      }

      burst.update(elapsed)
      hall.screen.uniforms.gain!.value = 0.26
      hall.update(still ? 0 : elapsed)
      roomNeon.update(still ? 0 : elapsed)
      tableNeon.update(still ? 0 : elapsed)

      // Camera: ease toward the goal (static under reduced motion).
      const k = still || dt <= 0 ? 1 : 1 - Math.exp(-dt * 2.2)
      cam.position.lerp(goal.position, k)
      cam.target.lerp(goal.target, k)
      rig.position.copy(cam.position)
      rig.target.copy(cam.target)
      rig.update(dt, elapsed)
      const settling = cam.position.distanceToSquared(goal.position) > 1e-7

      if (moving) release ??= context.keepAwake()
      else if (release) {
        release()
        release = null
        contact.needsUpdate = true
        context.invalidate()
      }
      if (settling) context.invalidate()

      if (anchorsDirty) {
        anchorsDirty = false
        publishAnchors()
      }
    },

    layout(next) {
      viewport = next
      const wanted: Orientation = next.portrait ? 'tall' : 'wide'
      const turned = wanted !== orientation
      orientation = wanted
      if (loaded && turned) {
        table.setOrientation(orientation)
        snap(true)
      }
      frame()
    },

    setInsets(next) {
      if (next.top === insets.top && next.bottom === insets.bottom) return
      insets = { ...next }
      frame()
      context.invalidate()
    },

    setSource(get) {
      source = get
    },

    setShot(next) {
      shot = next
      frame()
      context.invalidate()
    },

    setPreview(amount) {
      if (preview === amount) return
      preview = amount
      context.invalidate()
    },

    setQuality() {
      if (!loaded) return
      const s = context.settings
      floor.setResolution(s.reflectionSize)
      applyShadowQuality(keyLamp, s)
      contact.setResolution(s.contactShadowSize)
      contact.needsUpdate = true
    },

    dispose() {
      teardown()
      rig.dispose()
      context.setAnchors([])
      source = null
      loaded = false
    },
  }
  void rims
  return self
}
