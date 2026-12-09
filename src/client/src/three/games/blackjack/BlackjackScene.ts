/**
 * Blackjack — the 3D presenter (PLAN.md §11.5) at a hero table in the retrowave hall.
 *
 * Draws what the store says and never decides anything:
 * - Every frame's rest state is `layout(snapshot)`: card poses, chip stacks, the turn
 *   ring and the DOM anchors all come from the snapshot. `sync()` jumps there.
 * - `play(event)` reads the snapshot as of that event (the store sets it before it
 *   plays the event; see `setSource`) and animates from what is on the table to that
 *   layout, in the style the event calls for: a card dealt from the shoe on an arc, a
 *   hole card peeked or flipped, chips pushed out from a seat or the rack, cards swept
 *   to the discard tray. Its end state is therefore exactly `sync(snapshot)`.
 * - A hidden card arrives as `{ id, hidden: true }` and is drawn with a blank face; its
 *   identity never reaches this scene until the snapshot reveals it.
 * Cosmetic randomness (stack lean) is seeded from the round and hand ids.
 */
import {
  Color,
  Fog,
  HemisphereLight,
  Mesh,
  PerspectiveCamera,
  RingGeometry,
  Scene,
  Vector3,
  type RectAreaLight,
  type SpotLight,
} from 'three'
import { sfx, type SfxName, type SfxOptions } from '@/audio'
import { isHidden } from '@/shared/cards'
import type { BlackjackEvent, BlackjackSnapshot } from '@/shared/blackjack/events'
import type { GameScene, PostSettings, StageContext, Viewport } from '@/three/core/types'
import { AssetLoader, CameraRig, createTimeline, DisposeBag, disposeObject, playTimeline, type Timeline } from '@/three/core'
import { applyShadowQuality, areaLight, ContactShadows, keyLight, materials, palette, ReflectiveFloor } from '@/three/look'
import { CHIP, ChipStacks, type ChipStack } from '@/three/kit/chips'
import type { CardFace } from '@/three/kit/cards'
import { HERO_CARD, HeroCards, type HeroCardPose } from '@/three/kit/heroCards'
import { NeonSet, type NeonStroke } from '@/three/kit/neon'
import { buildHall, NEON_ROOM, type Hall } from '@/three/kit/retroHall'
import { buildHeroTable, type HeroTable } from './heroTable'
import {
  DEALER_BADGE,
  DEALER_Z,
  DISCARD,
  DISCARD_TOP,
  FELT_Y,
  RACK_TOP,
  SEAT_FRAMES,
  SHOE,
  SHOE_MOUTH,
  dealerCard,
  handBadge,
  handBet,
  handCard,
} from './layout'

export interface BlackjackScene extends GameScene<BlackjackSnapshot, BlackjackEvent> {
  /** HUD heights in CSS px, so the table is framed in the free band between them. */
  setInsets(insets: { top: number; bottom: number }): void
  /** The store's snapshot as of the event being played (the store sets it first). */
  setSource(get: (() => BlackjackSnapshot | undefined) | null): void
  /** 'play' frames the table between the HUD bars; 'hero' is the wide still. */
  setShot(shot: 'play' | 'hero'): void
}

const BASE_POST: PostSettings = {
  exposure: 1.0,
  bloomIntensity: 0.55,
  bloomThreshold: 1.1,
  bloomRadius: 0.6,
  aoRadius: 0.12,
  aoIntensity: 1.4,
  vignette: 0.4,
  focusRange: 1.1,
  bokehScale: 1.1,
  grain: 0.02,
  contrast: 1.0,
  saturation: 1.0,
  toneMapping: 'neutral',
}

/** HUD chip colours (CasinoChip), so the felt shows the chips the player picked. */
const DENOMS: [number, number][] = [
  [1000, 0xc69c52],
  [500, 0x1b1814],
  [100, 0x17523f],
  [50, 0x7d1f2a],
  [10, 0xe7dcc4],
]
const COLUMN = 14

interface Pose {
  x: number
  y: number
  z: number
  yaw: number
  tilt: number
  pitch: number
  bend: number
}
type CardMotionKind = 'deal' | 'slide' | 'flip' | 'peek' | 'sweep'
interface Motion<P> {
  kind: CardMotionKind
  from: P
  to: P
  p: { t: number }
  remove: boolean
}
interface CardItem {
  id: string
  face: CardFace | null
  pose: Pose
  motion: Motion<Pose> | null
}
interface Spot {
  x: number
  y: number
  z: number
}
interface StackItem {
  key: string
  amount: number
  at: Spot
  /** Columns spread along this direction (the seat's right). */
  rx: number
  rz: number
  seed: string
  seat: number
  motion: (Omit<Motion<Spot>, 'kind'> & { kind: 'chips' }) | null
}
interface Layout {
  cards: Map<string, { face: CardFace | null; pose: Pose }>
  stacks: Map<string, Omit<StackItem, 'motion' | 'key'>>
  anchors: { id: string; position: Vector3 }[]
  discard: number
  shoe: number
}

const ease = {
  out: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  /** Ends a hair past 1 and settles back: a card sliding to rest on felt. */
  settle: (t: number) => {
    const c = 0.9
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2
  },
}
const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
function lerpAngle(a: number, b: number, t: number) {
  const d = ((((b - a) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI
  return a + d * t
}
const poseOf = (x: number, y: number, z: number, yaw: number, down: boolean): Pose => ({
  x,
  y,
  z,
  yaw,
  tilt: down ? Math.PI : 0,
  pitch: 0,
  bend: 0,
})
const SHOE_POSE: Pose = { ...poseOf(SHOE_MOUTH.x, SHOE_MOUTH.y, SHOE_MOUTH.z, SHOE.yaw, true), pitch: -0.2 }

function chipColumns(amount: number): number[][] {
  const chips: number[] = []
  let rest = Math.max(0, Math.round(amount))
  for (const [value, hex] of DENOMS) {
    while (rest >= value && chips.length < COLUMN * 3) {
      chips.push(hex)
      rest -= value
    }
  }
  if (rest > 0 || !chips.length) chips.push(DENOMS[DENOMS.length - 1]![1])
  const columns: number[][] = []
  for (let i = 0; i < chips.length; i += COLUMN) columns.push(chips.slice(i, i + COLUMN))
  return columns
}

export function createBlackjackScene(context: StageContext): BlackjackScene {
  const scene = new Scene()
  const camera = new PerspectiveCamera(34, 16 / 10, 0.05, 60)
  const rig = new CameraRig(camera, context)
  const bag = new DisposeBag()
  const post: PostSettings = { ...BASE_POST }

  let table!: HeroTable
  let hall!: Hall
  let neon!: NeonSet
  let floor!: ReflectiveFloor
  let felt!: ContactShadows
  let keyLamp!: SpotLight
  let rims: RectAreaLight[] = []
  let cardMesh!: HeroCards
  let chipMesh!: ChipStacks
  let ring!: Mesh<RingGeometry, ReturnType<typeof materials.glow>>
  let loaded = false
  let source: (() => BlackjackSnapshot | undefined) | null = null

  const cards = new Map<string, CardItem>()
  const stacks = new Map<string, StackItem>()
  let anchors: { id: string; position: Vector3 }[] = []
  let anchorsDirty = true
  let roundId = ''
  /** Insurance outcome per seat this round, from the events (the snapshot keeps the stake only). */
  const insurance = new Map<number, 'paid' | 'lost'>()
  /** The hand whose turn it is (from the turn event while the store is still pumping). */
  let active: { seat: number; handId: string } | null = null
  const ringGlow = { value: 0 }
  let ringAt = new Vector3()
  let yourSeat = 2
  let discardShown = 0
  let moving = false

  let viewport: Viewport = { width: 1440, height: 900, pixelRatio: 1, portrait: false }
  let insets = { top: 0, bottom: 0 }
  let shot: 'play' | 'hero' = 'play'
  const basePose = { position: new Vector3(0, 1.8, 2), target: new Vector3(0, FELT_Y, 0.3) }
  /** The cards and circles of every seat, for the deal and the payout. */
  const roundPose = { position: new Vector3(), target: new Vector3() }
  const focusPose = { position: new Vector3(), target: new Vector3() }
  const goalPose = { position: new Vector3(0, 1.8, 2), target: new Vector3(0, FELT_Y, 0.3) }
  const camPose = { position: new Vector3(0, 1.8, 2), target: new Vector3(0, FELT_Y, 0.3) }
  let camReady = false
  let focus: { kind: 'table' } | { kind: 'hand'; seat: number; handId: string; mine: boolean } | { kind: 'dealer' } = { kind: 'table' }
  let focusKey = ''
  let wide = true

  const play = (name: SfxName, options?: SfxOptions) => sfx.play(name, options)
  const panOf = (x: number) => Math.max(-0.8, Math.min(0.8, x / 1.1))

  // ------------------------------------------------------------------ build

  function build() {
    const s = context.settings
    scene.background = new Color(0x030008)
    scene.fog = new Fog(0x05010d, 7, 22)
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
    hall.group.position.set(0, 0, 0.6)
    scene.add(hall.group)

    const detail = s.tier === 'high' ? 0.8 : s.tier === 'medium' ? 0.62 : 0.45
    table = buildHeroTable(bag, { envMap: env, detail })
    scene.add(table.group)

    const room: NeonStroke[] = hall.strokes.map((stroke) => ({
      ...stroke,
      points: stroke.points?.map((p) => (Array.isArray(p) ? ([p[0], p[1], p[2] + 0.6] as const) : p)),
    }))
    neon = new NeonSet(bag, [...room, ...table.strokes])
    neon.setGroup(NEON_ROOM, 0.3)
    neon.setGroup(1, 0.75)
    neon.setGroup(2, 0.5)
    scene.add(neon)

    cardMesh = bag.track(new HeroCards({ capacity: 64, envMap: env, detail: s.tier === 'high' ? 1 : s.tier === 'medium' ? 0.8 : 0.6 }))
    scene.add(cardMesh)
    chipMesh = bag.track(new ChipStacks({ capacity: 640, envMap: env }))
    scene.add(chipMesh)

    const ringMaterial = bag.track(materials.glow({ color: palette.studioCyan, intensity: 2.4, opacity: 0 }))
    ring = new Mesh(bag.track(new RingGeometry(0.07, 0.0745, 72)), ringMaterial)
    ring.rotation.x = -Math.PI / 2
    ring.userData.noContactShadow = true
    ring.renderOrder = 2
    scene.add(ring)

    // A warm-white pendant over the felt, violet and cyan rims, the hall's glow behind.
    keyLamp = keyLight(s, {
      position: [0.25, 3.1, 0.9],
      target: [0, FELT_Y, 0.25],
      intensity: 30,
      angle: 0.62,
      penumbra: 0.75,
      near: 1.2,
      far: 6,
      color: 0xfff1e6,
    })
    scene.add(keyLamp, keyLamp.target)
    rims = [
      areaLight({
        position: [-2.2, 1.9, -0.8],
        target: [0, FELT_Y, 0.2],
        width: 0.4,
        height: 2.2,
        color: palette.studioMagenta,
        intensity: 4,
      }),
      areaLight({ position: [2.2, 1.9, -0.8], target: [0, FELT_Y, 0.2], width: 0.4, height: 2.2, color: palette.studioCyan, intensity: 4 }),
    ]
    scene.add(...rims)

    felt = bag.track(
      new ContactShadows({ size: [2.4, 1.5], resolution: s.contactShadowSize, height: 0.12, blur: 2.2, darkness: 1.8, opacity: 0.8 }),
    )
    felt.position.set(0, FELT_Y + 0.0001, 0.42)
    scene.add(felt)
  }

  // ------------------------------------------------------------------ layout

  function dealerNatural(snap: BlackjackSnapshot) {
    const d = snap.dealer
    return d.holeRevealed && d.cards.length === 2 && d.visibleTotal === 21
  }

  function layout(snap: BlackjackSnapshot): Layout {
    const out: Layout = { cards: new Map(), stacks: new Map(), anchors: [], discard: 0, shoe: 1 }
    const natural = dealerNatural(snap)
    let onTable = 0
    // Dealer.
    snap.dealer.cards.forEach((card, k) => {
      const spot = dealerCard(k)
      const hidden = isHidden(card)
      out.cards.set(card.id, {
        face: hidden ? null : { rank: card.rank, suit: card.suit },
        pose: poseOf(spot.x, spot.y, spot.z, spot.yaw, hidden),
      })
      onTable += 1
    })
    out.anchors.push({ id: 'dealer', position: DEALER_BADGE.clone() })
    // Seats.
    for (const seat of snap.seats) {
      const f = SEAT_FRAMES[seat.seat]
      if (!f) continue
      out.anchors.push({ id: `seat:${seat.seat}`, position: f.edge.clone().setY(FELT_Y + 0.07) })
      const n = seat.hands.length
      const stack = (key: string, amount: number, at: Vector3, seed: string) => {
        if (amount > 0)
          out.stacks.set(key, { amount, at: { x: at.x, y: FELT_Y, z: at.z }, rx: f.right.x, rz: f.right.z, seed, seat: seat.seat })
      }
      if (!n && seat.isYou && seat.baseBet > 0 && (snap.phase === 'WAITING_FOR_BETS' || seat.playing))
        stack(`bet:${seat.seat}:0`, seat.baseBet, handBet(seat.seat, 0, 1), `${snap.roundId}:${seat.seat}`)
      seat.hands.forEach((hand, i) => {
        hand.cards.forEach((card, k) => {
          const spot = handCard(seat.seat, i, n, k, hand.doubled && k === 2)
          out.cards.set(card.id, { face: { rank: card.rank, suit: card.suit }, pose: poseOf(spot.x, spot.y, spot.z, spot.yaw, false) })
          onTable += 1
        })
        out.anchors.push({ id: `hand:${hand.id}`, position: handBadge(seat.seat, i, n) })
        // Chips: the stake in the circle, a double beside it toward the dealer,
        // winnings toward the player. Busted and lost stakes go to the rack.
        const collected = hand.endReason === 'bust' || hand.outcome === 'lose' || hand.outcome === 'bust'
        const at = handBet(seat.seat, i, n)
        const key = i === 0 ? `bet:${seat.seat}:0` : `bet:${hand.id}`
        const seed = `${snap.roundId}:${hand.id}`
        if (!collected) {
          stack(key, hand.doubled ? hand.bet / 2 : hand.bet, at, seed)
          if (hand.doubled)
            stack(`dbl:${hand.id}`, hand.bet / 2, at.clone().addScaledVector(f.out, -0.046).addScaledVector(f.right, 0.012), `${seed}:d`)
        }
        const won = hand.outcome === 'win' || hand.outcome === 'blackjack' || hand.outcome === 'even-money'
        if (won && hand.paid)
          stack(
            `pay:${hand.id}`,
            hand.paid - hand.bet,
            at.clone().addScaledVector(f.out, 0.045).addScaledVector(f.right, -0.014),
            `${seed}:p`,
          )
      })
      // Insurance sits on the insurance line until the dealer's peek settles it.
      const ins = insurance.get(seat.seat) ?? (natural && snap.phase === 'PAYOUT' ? 'paid' : undefined)
      if (seat.insurance > 0 && ins !== 'lost' && (snap.phase === 'INSURANCE' || natural || ins === 'paid')) {
        stack(`ins:${seat.seat}`, seat.insurance, f.insurance, `${snap.roundId}:${seat.seat}:i`)
        if (ins === 'paid')
          stack(
            `inspay:${seat.seat}`,
            seat.insurance * 2,
            f.insurance.clone().addScaledVector(f.right, -0.044),
            `${snap.roundId}:${seat.seat}:ip`,
          )
      }
    }
    out.discard = Math.max(0, snap.shoe.size - snap.shoe.remaining - onTable)
    out.shoe = snap.shoe.size ? snap.shoe.remaining / snap.shoe.size : 1
    return out
  }

  function noteRound(snap: BlackjackSnapshot) {
    if (snap.roundId !== roundId) {
      roundId = snap.roundId
      insurance.clear()
    }
    const you = snap.seats.find((s) => s.isYou)
    const seat = you?.seat ?? 2
    if (seat !== yourSeat) {
      yourSeat = seat
      frame()
    }
  }

  // ------------------------------------------------------------------ motion

  function finish() {
    for (const [id, card] of cards) {
      if (!card.motion) continue
      if (card.motion.remove) cards.delete(id)
      else card.pose = card.motion.to
      card.motion = null
    }
    for (const [key, stack] of stacks) {
      if (!stack.motion) continue
      if (stack.motion.remove) stacks.delete(key)
      else stack.at = stack.motion.to
      stack.motion = null
    }
  }

  /** Jump to a layout (sync). */
  function apply(next: Layout) {
    finish()
    cards.clear()
    for (const [id, target] of next.cards) cards.set(id, { id, face: target.face, pose: target.pose, motion: null })
    stacks.clear()
    for (const [key, target] of next.stacks) stacks.set(key, { key, ...target, motion: null })
    setAnchors(next.anchors)
    table.setShoe(next.shoe)
    discardShown = next.discard
    table.setDiscard(discardShown)
  }

  function setAnchors(next: Layout['anchors']) {
    anchors = next
    anchorsDirty = true
  }

  function cardMotion(tl: Timeline, item: CardItem, kind: CardMotionKind, to: Pose, at: number, duration: number, remove = false) {
    const motion: Motion<Pose> = { kind, from: { ...item.pose }, to, p: { t: 0 }, remove }
    item.motion = motion
    tl.fromTo(motion.p, { t: 0 }, { t: 1, duration, ease: 'none', immediateRender: false }, at)
  }

  function stackMotion(tl: Timeline, item: StackItem, from: Spot, to: Spot, at: number, duration: number, remove = false) {
    const motion = { kind: 'chips' as const, from, to, p: { t: 0 }, remove }
    item.motion = motion
    tl.fromTo(motion.p, { t: 0 }, { t: 1, duration, ease: 'none', immediateRender: false }, at)
  }

  /** Animate from what is on the table to `next`, styled by the event. Returns the end time. */
  function animate(tl: Timeline, next: Layout, event: BlackjackEvent): number {
    let end = 0.05
    const clearing = event.type === 'table-cleared'
    // ---- Cards leaving: swept to the discard tray, most recent first.
    let sweep = 0
    for (const [id, item] of cards) {
      if (next.cards.has(id)) continue
      if (clearing) {
        const to: Pose = { x: DISCARD_TOP.x, y: DISCARD_TOP.y, z: DISCARD_TOP.z, yaw: DISCARD.yaw, tilt: Math.PI, pitch: 0, bend: 0 }
        const at = 0.15 + sweep * 0.035
        cardMotion(tl, item, 'sweep', to, at, 0.55, true)
        end = Math.max(end, at + 0.55)
        sweep += 1
      } else cards.delete(id)
    }
    if (sweep) {
      tl.call(() => play('card-slide', { volume: 0.7 }), [], 0.15)
      tl.call(() => play('card-slide', { volume: 0.5, rate: 0.9 }), [], 0.15 + sweep * 0.035)
      tl.call(
        () => {
          discardShown = next.discard
          table.setDiscard(discardShown)
        },
        [],
        0.15 + sweep * 0.035 + 0.5,
      )
    }
    // ---- Cards arriving, turning over, or shifting.
    let dealt = 0
    for (const [id, target] of next.cards) {
      const item = cards.get(id)
      if (!item) {
        const fresh: CardItem = { id, face: target.face, pose: { ...SHOE_POSE }, motion: null }
        cards.set(id, fresh)
        const at = dealt * 0.14
        cardMotion(tl, fresh, 'deal', target.pose, at, 0.5)
        tl.call(() => play('card-deal', { pan: panOf(SHOE_MOUTH.x), rate: 0.96 + (dealt % 3) * 0.04 }), [], at)
        tl.call(() => play('card-slide', { pan: panOf(target.pose.x), volume: 0.35 }), [], at + 0.42)
        end = Math.max(end, at + 0.62)
        dealt += 1
        continue
      }
      const revealed = !item.face && !!target.face
      if (revealed) {
        item.face = target.face
        cardMotion(tl, item, 'flip', target.pose, 0.05, 0.85)
        tl.call(() => play('card-flip', { pan: panOf(item.pose.x) }), [], 0.35)
        end = Math.max(end, 1)
        continue
      }
      const p = item.pose
      const t = target.pose
      if (Math.hypot(p.x - t.x, p.z - t.z) > 0.001 || Math.abs(p.tilt - t.tilt) > 0.01 || Math.abs(p.yaw - t.yaw) > 0.01) {
        cardMotion(tl, item, 'slide', t, 0.05, 0.42)
        tl.call(() => play('card-slide', { pan: panOf(t.x), volume: 0.5 }), [], 0.08)
        end = Math.max(end, 0.5)
      }
      item.face = target.face
    }
    // The dealer checks the hole card for blackjack without turning it.
    if (event.type === 'peek') {
      const hole = [...cards.values()].find((c) => !c.face && Math.abs(c.pose.z - DEALER_Z) < 0.01)
      if (hole) {
        cardMotion(tl, hole, 'peek', { ...hole.pose }, 0.1, 0.9)
        tl.call(() => play('check-knock', { volume: 0.4 }), [], 0.35)
      }
      end = Math.max(end, 1.1)
    }
    // ---- Chips.
    const toRack = !clearing
    let chipsIn = 0
    let chipsOut = 0
    for (const [key, item] of stacks) {
      const target = next.stacks.get(key)
      if (target) continue
      const dest = toRack ? { ...RACK_TOP, x: RACK_TOP.x + (item.at.x > 0 ? 0.12 : -0.12) } : (SEAT_FRAMES[item.seat]?.edge ?? RACK_TOP)
      const at = 0.1 + chipsOut * 0.05
      stackMotion(tl, item, { ...item.at }, { x: dest.x, y: dest.y, z: dest.z }, at, 0.55, true)
      tl.call(() => play(toRack ? 'chip-collect' : 'chip-stack', { pan: panOf(item.at.x), volume: 0.7 }), [], at + (toRack ? 0.35 : 0))
      end = Math.max(end, at + 0.6)
      chipsOut += 1
    }
    for (const [key, target] of next.stacks) {
      const item = stacks.get(key)
      if (!item) {
        const payout = key.startsWith('pay:') || key.startsWith('inspay:')
        const fromSpot = payout
          ? { ...RACK_TOP, x: RACK_TOP.x + (target.at.x > 0 ? 0.12 : -0.12) }
          : (SEAT_FRAMES[target.seat]?.edge ?? RACK_TOP)
        const fresh: StackItem = { key, ...target, at: { x: fromSpot.x, y: fromSpot.y, z: fromSpot.z }, motion: null }
        stacks.set(key, fresh)
        const at = 0.05 + chipsIn * 0.08
        stackMotion(tl, fresh, fresh.at, target.at, at, 0.5)
        tl.call(() => play(payout ? 'chip-stack' : 'chip-place', { pan: panOf(target.at.x) }), [], at + 0.42)
        end = Math.max(end, at + 0.6)
        chipsIn += 1
        continue
      }
      item.amount = target.amount
      item.seed = target.seed
      if (Math.hypot(item.at.x - target.at.x, item.at.z - target.at.z) > 0.001) {
        stackMotion(tl, item, { ...item.at }, target.at, 0.05, 0.4)
        end = Math.max(end, 0.5)
      }
    }
    table.setShoe(next.shoe)
    if (!sweep && next.discard !== discardShown) {
      discardShown = next.discard
      table.setDiscard(discardShown)
    }
    setAnchors(next.anchors)
    return end
  }

  function cardPose(item: CardItem): HeroCardPose | null {
    const m = item.motion
    let pose = item.pose
    if (m) {
      const t = clamp01(m.p.t)
      const a = m.from
      const b = m.to
      if (m.kind === 'deal') {
        if (m.p.t <= 0) return null
        const e = ease.out(t)
        const s = ease.settle(t)
        const dist = Math.hypot(b.x - a.x, b.z - a.z)
        pose = {
          x: lerp(a.x, b.x, s),
          z: lerp(a.z, b.z, s),
          y: lerp(a.y, b.y, e) + Math.sin(Math.PI * Math.min(1, t * 1.25)) * (0.012 + dist * 0.05),
          yaw: lerpAngle(a.yaw, b.yaw, e),
          tilt: lerp(a.tilt, b.tilt, ease.inOut(clamp01((t - 0.12) / 0.55))),
          pitch: lerp(a.pitch, b.pitch, e),
          bend: Math.sin(Math.PI * t) * 0.0028,
        }
      } else if (m.kind === 'flip') {
        // Lift the far edge (a peek), then turn the card over toward the players.
        const lift = Math.sin(Math.PI * clamp01(t / 0.35)) * 0.32 * (t < 0.35 ? 1 : 0)
        const f = ease.inOut(clamp01((t - 0.3) / 0.7))
        pose = {
          ...b,
          tilt: lerp(a.tilt, b.tilt, f),
          pitch: lift,
          y: b.y + Math.sin(Math.PI * f) * 0.012,
          bend: Math.sin(Math.PI * f) * 0.002,
        }
      } else if (m.kind === 'peek') {
        pose = { ...b, pitch: Math.sin(Math.PI * t) ** 2 * 0.26, bend: Math.sin(Math.PI * t) * 0.0012 }
      } else if (m.kind === 'sweep') {
        const e = ease.inOut(t)
        pose = {
          x: lerp(a.x, b.x, e),
          z: lerp(a.z, b.z, e),
          y: lerp(a.y, b.y, e) + Math.sin(Math.PI * t) * 0.03,
          yaw: lerpAngle(a.yaw, b.yaw, e),
          tilt: lerp(a.tilt, b.tilt, ease.inOut(clamp01(t / 0.6))),
          pitch: 0,
          bend: 0,
        }
      } else {
        const e = ease.inOut(t)
        pose = {
          ...b,
          x: lerp(a.x, b.x, e),
          z: lerp(a.z, b.z, e),
          y: lerp(a.y, b.y, e) + Math.sin(Math.PI * t) * 0.006,
          yaw: lerpAngle(a.yaw, b.yaw, e),
          tilt: lerp(a.tilt, b.tilt, e),
        }
      }
    }
    // Keep a turning or lifted card clear of the felt.
    // A face-down card is the same card turned over: lift it by its own thickness.
    const lift =
      Math.abs(Math.sin(pose.tilt)) * (HERO_CARD.width / 2) +
      Math.abs(Math.sin(pose.pitch)) * (HERO_CARD.height / 2) +
      (1 - Math.cos(pose.tilt)) * 0.5 * (HERO_CARD.thickness + 0.0004)
    return { face: item.face, x: pose.x, y: pose.y + lift, z: pose.z, yaw: pose.yaw, tilt: pose.tilt, pitch: pose.pitch, bend: pose.bend }
  }

  const chipList: ChipStack[] = []
  function drawChips() {
    chipList.length = 0
    for (const item of stacks.values()) {
      let at = item.at
      const m = item.motion
      if (m) {
        if (m.p.t <= 0 && !m.remove) continue
        const t = clamp01(m.p.t)
        if (m.remove && t >= 1) continue
        const e = ease.inOut(t)
        const dist = Math.hypot(m.to.x - m.from.x, m.to.z - m.from.z)
        at = {
          x: lerp(m.from.x, m.to.x, e),
          z: lerp(m.from.z, m.to.z, e),
          y: lerp(m.from.y, m.to.y, e) + Math.sin(Math.PI * t) * (0.01 + dist * 0.06),
        }
      }
      const columns = chipColumns(item.amount)
      columns.forEach((column, c) => {
        const off = (c - (columns.length - 1) / 2) * CHIP.radius * 2.15
        let y = at.y
        let k = 0
        while (k < column.length) {
          let j = k
          while (j < column.length && column[j] === column[k]) j += 1
          // ChipStacks lifts each stack 0.8 mm off its base; only the first run sits on the felt.
          chipList.push({
            x: at.x + item.rx * off,
            y: k ? y - 0.0008 : y,
            z: at.z + item.rz * off,
            count: j - k,
            color: column[k]!,
            seed: `${item.seed}:${c}:${k}`,
            mess: 0.18,
          })
          y += (j - k) * CHIP.height
          k = j
        }
      })
    }
    chipMesh.setStacks(chipList)
  }

  const cardList: HeroCardPose[] = []
  function drawCards() {
    cardList.length = 0
    for (const item of cards.values()) {
      const pose = cardPose(item)
      if (pose) cardList.push(pose)
    }
    cardMesh.setCards(cardList)
  }

  // ------------------------------------------------------------------ events

  function noteEvent(event: BlackjackEvent) {
    switch (event.type) {
      case 'insurance-settled':
        insurance.set(event.seat, event.paid > 0 ? 'paid' : 'lost')
        break
      case 'turn':
        active = { seat: event.seat, handId: event.handId }
        break
      case 'hand-done':
      case 'hole-revealed':
      case 'round-end':
      case 'table-cleared':
        active = null
        break
    }
  }

  function focusFor(event: BlackjackEvent | null, snap: BlackjackSnapshot) {
    if (event) {
      if (event.type === 'turn') return { kind: 'hand' as const, seat: event.seat, handId: event.handId, mine: event.seat === yourSeat }
      if (
        event.type === 'hole-revealed' ||
        event.type === 'dealer-done' ||
        (event.type === 'card-dealt' && !('seat' in event) && snap.phase === 'DEALER_TURN')
      )
        return { kind: 'dealer' as const }
      if (event.type === 'round-end' || event.type === 'table-cleared' || event.type === 'round-start') return { kind: 'table' as const }
      return focus
    }
    const turn = snap.turn
    if (turn?.kind === 'play' && turn.handId)
      return { kind: 'hand' as const, seat: turn.seat, handId: turn.handId, mine: turn.seat === yourSeat }
    if (snap.phase === 'DEALER_TURN') return { kind: 'dealer' as const }
    return { kind: 'table' as const }
  }

  function setFocus(next: typeof focus, snap: BlackjackSnapshot) {
    focus = next
    wide = snap.phase === 'WAITING_FOR_BETS'
    const key = next.kind === 'hand' ? `hand:${next.handId}` : next.kind
    if (key !== focusKey) {
      focusKey = key
      frameFocus(snap)
    }
    aim()
  }

  /** Where the camera is heading: the wide betting shot, the round shot, or a lean toward a hand or the dealer. */
  function aim() {
    if (shot === 'hero' || (wide && focus.kind === 'table')) {
      goalPose.position.copy(basePose.position)
      goalPose.target.copy(basePose.target)
      return
    }
    const k = context.reducedMotion ? 0 : focus.kind === 'hand' ? (focus.mine ? 0.8 : 0.4) : focus.kind === 'dealer' ? 0.6 : 0
    goalPose.position.lerpVectors(roundPose.position, focusPose.position, k)
    goalPose.target.lerpVectors(roundPose.target, focusPose.target, k)
  }

  function sounds(tl: Timeline, event: BlackjackEvent, snap: BlackjackSnapshot) {
    if (event.type === 'shuffle') {
      for (let k = 0; k < 6; k += 1)
        tl.call(() => play('card-slide', { rate: 0.8 + k * 0.06, volume: 0.5, pan: panOf(SHOE.x) }), [], k * 0.09)
    } else if (event.type === 'turn' && event.seat === yourSeat) {
      tl.call(() => play('turn-alert', { volume: 0.6 }), [], 0.05)
    } else if (event.type === 'hand-settled' && event.seat === yourSeat) {
      const name: SfxName | null =
        event.outcome === 'blackjack'
          ? 'win-big'
          : event.outcome === 'win' || event.outcome === 'even-money'
            ? 'win-small'
            : event.outcome === 'push'
              ? null
              : 'lose'
      if (name) tl.call(() => play(name, { volume: name === 'lose' ? 0.5 : 0.8 }), [], 0.4)
      if (event.outcome === 'blackjack') tl.call(() => context.emit({ type: 'blackjack', seat: event.seat, handId: event.handId }), [], 0.4)
    }
    void snap
  }

  /** Minimum on-screen time per event, so bots and the dealer keep a readable pace. */
  const HOLD: Partial<Record<BlackjackEvent['type'], number>> = {
    shuffle: 0.7,
    'bet-placed': 0.2,
    'card-dealt': 0.42,
    'hole-revealed': 1.0,
    peek: 1.1,
    split: 0.5,
    double: 0.45,
    'hand-done': 0.25,
    'hand-settled': 0.55,
    'insurance-settled': 0.4,
    'dealer-done': 0.3,
    'round-end': 0.3,
    'table-cleared': 0.9,
  }

  // ------------------------------------------------------------------ framing

  const fitCam = new PerspectiveCamera()
  const ndc = new Vector3()
  const up = new Vector3()
  const right = new Vector3()

  /** Closest camera along `dir` (unit, target → camera) that shows every point in the free band. */
  function fit(points: Vector3[], dir: Vector3, fov: number, out: { position: Vector3; target: Vector3 }) {
    const { width, height } = viewport
    const aspect = width / height
    const top = shot === 'hero' ? 0 : insets.top
    const bottom = shot === 'hero' ? 0 : insets.bottom
    const yt = 1 - (2 * top) / height - 0.05
    const yb = -1 + (2 * bottom) / height + 0.05
    const xm = viewport.portrait ? 0.97 : 0.94
    fitCam.fov = fov
    fitCam.aspect = aspect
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
    let d = 2
    for (let pass = 0; pass < 4; pass += 1) {
      let lo = 0.2
      let hi = 14
      for (let i = 0; i < 28; i += 1) {
        const mid = (lo + hi) / 2
        place(mid)
        const b = bounds()
        if (b && b.x0 >= -xm && b.x1 <= xm && b.y0 >= yb && b.y1 <= yt) hi = mid
        else lo = mid
      }
      d = hi
      place(d)
      const b = bounds()
      if (!b) break
      // Centre the content in the band.
      const halfH = d * Math.tan((fov * Math.PI) / 360)
      const halfW = halfH * aspect
      up.setFromMatrixColumn(fitCam.matrixWorld, 1)
      right.setFromMatrixColumn(fitCam.matrixWorld, 0)
      const dy = ((b.y0 + b.y1) / 2 - (yt + yb) / 2) * halfH
      const dx = ((b.x0 + b.x1) / 2) * halfW
      target.addScaledVector(up, dy).addScaledVector(right, dx)
    }
    out.target.copy(target)
    out.position.copy(target).addScaledVector(dir, d)
    return d
  }

  function viewDir(elevation: number, yaw: number) {
    return new Vector3(Math.sin(yaw) * Math.cos(elevation), Math.sin(elevation), Math.cos(yaw) * Math.cos(elevation))
  }

  const fov = () => (viewport.portrait ? 44 : shot === 'hero' ? 30 : 34)

  function yourYaw() {
    const f = SEAT_FRAMES[yourSeat] ?? SEAT_FRAMES[2]!
    return Math.PI / 2 - f.angle
  }

  function frame() {
    const { width, height, portrait } = viewport
    if (!width || !height) return
    const points: Vector3[] = []
    const f = SEAT_FRAMES[yourSeat] ?? SEAT_FRAMES[2]!
    if (portrait && shot !== 'hero') {
      // Phone: your seat and the dealer, with the neighbours cropped.
      const c = f.cards
      points.push(
        c.clone().addScaledVector(f.right, -0.17),
        c.clone().addScaledVector(f.right, 0.2),
        f.circle.clone().addScaledVector(f.out, 0.08),
        new Vector3(-0.2, FELT_Y, DEALER_Z - 0.06),
        new Vector3(0.12, FELT_Y, DEALER_Z - 0.06),
      )
      // Betting: back far enough to show the rack and the shoe as well.
      fit(
        [...points, new Vector3(-0.3, FELT_Y + 0.04, -0.2), new Vector3(0.3, FELT_Y + 0.04, -0.2)],
        viewDir(0.95, yourYaw() * 0.8),
        fov(),
        basePose,
      )
      fit(points, viewDir(0.95, yourYaw() * 0.8), fov(), roundPose)
    } else {
      for (const s of SEAT_FRAMES) points.push(s.edge.clone().setY(FELT_Y + 0.1), s.cards.clone().addScaledVector(s.out, -0.06))
      points.push(new Vector3(0.55, FELT_Y + 0.1, -0.14), new Vector3(-0.55, FELT_Y + 0.05, -0.14), new Vector3(0, FELT_Y + 0.05, -0.22))
      if (shot === 'hero')
        points.push(new Vector3(-1.15, FELT_Y, -0.3), new Vector3(1.15, FELT_Y, -0.3), new Vector3(0, FELT_Y + 0.3, -0.3))
      fit(points, viewDir(shot === 'hero' ? 0.5 : 0.68, yourYaw() * 0.25), fov(), basePose)
      const inner: Vector3[] = []
      for (const s of SEAT_FRAMES) inner.push(s.circle.clone().addScaledVector(s.out, 0.08), s.cards.clone().addScaledVector(s.out, -0.06))
      inner.push(new Vector3(-0.3, FELT_Y, DEALER_Z - 0.06), new Vector3(0.1, FELT_Y, DEALER_Z - 0.06))
      fit(inner, viewDir(0.74, yourYaw() * 0.25), fov(), roundPose)
    }
    rig.set({ position: basePose.position, target: basePose.target, fov: fov() })
    rig.parallax = portrait ? 0.006 : 0.012
    rig.sway = 0.003
    post.focusDistance = basePose.position.distanceTo(basePose.target)
    const snap = source?.()
    if (snap) frameFocus(snap)
    aim()
    if (!camReady) {
      camReady = true
      camPose.position.copy(goalPose.position)
      camPose.target.copy(goalPose.target)
    }
  }

  function frameFocus(snap: BlackjackSnapshot) {
    const portrait = viewport.portrait
    const points: Vector3[] = []
    if (focus.kind === 'hand') {
      const seat = snap.seats.find((s) => s.seat === (focus as { seat: number }).seat)
      const hands = seat?.hands ?? []
      const index = Math.max(
        0,
        hands.findIndex((h) => h.id === (focus as { handId: string }).handId),
      )
      const n = Math.max(1, hands.length)
      const seatNo = (focus as { seat: number }).seat
      const f = SEAT_FRAMES[seatNo] ?? SEAT_FRAMES[2]!
      const c = handCard(seatNo, index, n, 1, false)
      const centre = new Vector3(c.x, FELT_Y, c.z)
      points.push(
        centre.clone().addScaledVector(f.right, -0.14),
        centre.clone().addScaledVector(f.right, 0.2),
        centre.clone().addScaledVector(f.out, 0.2),
        new Vector3(-0.16, FELT_Y, DEALER_Z - 0.05),
        new Vector3(0.1, FELT_Y, DEALER_Z - 0.05),
      )
      fit(points, viewDir(portrait ? 1.0 : 0.82, (Math.PI / 2 - f.angle) * (portrait ? 0.8 : 0.45)), fov(), focusPose)
    } else if (focus.kind === 'dealer') {
      points.push(
        new Vector3(-0.36, FELT_Y, DEALER_Z + 0.1),
        new Vector3(0.2, FELT_Y, DEALER_Z + 0.1),
        new Vector3(-0.36, FELT_Y, DEALER_Z - 0.06),
        new Vector3(0.2, FELT_Y, DEALER_Z - 0.06),
      )
      if (!portrait) points.push(SEAT_FRAMES[yourSeat]!.cards.clone())
      fit(points, viewDir(portrait ? 1.0 : 0.85, yourYaw() * 0.3), fov(), focusPose)
    } else {
      focusPose.position.copy(roundPose.position)
      focusPose.target.copy(roundPose.target)
    }
  }

  // ------------------------------------------------------------------ scene

  function teardown() {
    finish()
    keyLamp?.shadow.dispose()
    const children = [...scene.children]
    scene.remove(...children)
    for (const child of children) disposeObject(child)
    bag.dispose()
    cards.clear()
    stacks.clear()
  }

  const self: BlackjackScene = {
    scene,
    camera,
    post,

    async load(onProgress) {
      if (loaded) {
        teardown()
        loaded = false
      }
      const loader = new AssetLoader(onProgress)
      await loader.track(async () => {
        if (typeof document !== 'undefined' && document.fonts) {
          await Promise.all([
            document.fonts.load(`700 98px "Jost Variable"`),
            document.fonts.load(`italic 700 150px "Jost Variable"`),
            document.fonts.load(`500 42px "Jost Variable"`),
          ]).catch(() => undefined)
        }
      }, 1)
      await loader.run(() => build(), 3)
      loaded = true
    },

    sync(snapshot) {
      if (!loaded) return
      noteRound(snapshot)
      active = snapshot.turn?.kind === 'play' && snapshot.turn.handId ? { seat: snapshot.turn.seat, handId: snapshot.turn.handId } : null
      apply(layout(snapshot))
      setFocus(focusFor(null, snapshot), snapshot)
      ringGlow.value = active ? 1 : 0
      felt.needsUpdate = true
      context.emit({ type: 'shown' })
      context.invalidate()
    },

    async play(event, options) {
      if (!loaded) return
      finish()
      const snap = source?.()
      if (!snap) return
      noteRound(snap)
      noteEvent(event)
      const tl = createTimeline()
      let end = animate(tl, layout(snap), event)
      sounds(tl, event, snap)
      setFocus(focusFor(event, snap), snap)
      tl.to(ringGlow, { value: active ? 1 : 0, duration: 0.3 }, 0)
      end = Math.max(end, HOLD[event.type] ?? 0.12)
      tl.to({}, { duration: 0.01 }, end)
      moving = true
      await playTimeline(tl, options)
      finish()
      moving = false
      felt.needsUpdate = true
      // The DOM totals follow what the table shows, not what the store already knows.
      context.emit({ type: 'shown' })
    },

    update(dt, elapsed) {
      if (!loaded) return
      const still = context.reducedMotion
      drawCards()
      drawChips()
      if (moving) felt.needsUpdate = true

      // Turn ring under the active hand.
      if (active) {
        const snap = source?.()
        const seat = snap?.seats.find((s) => s.seat === active!.seat)
        const hands = seat?.hands ?? []
        const index = hands.findIndex((h) => h.id === active!.handId)
        if (index >= 0) {
          const c = handCard(active.seat, index, hands.length, Math.min(1, hands[index]!.cards.length - 1), false)
          ringAt = new Vector3(c.x, FELT_Y + 0.0012, c.z)
        }
      }
      ring.position.lerp(ringAt, dt > 0 ? Math.min(1, dt * 10) : 1)
      const pulse = still ? 1 : 0.75 + 0.25 * Math.sin(elapsed * 4)
      ring.material.opacity = ringGlow.value * pulse
      ring.visible = ringGlow.value > 0.01

      // Room.
      hall.screen.uniforms.gain!.value = 0.26
      hall.update(still ? 0 : elapsed)
      neon.update(still ? 0 : elapsed)

      // Camera: ease toward the focus pose (static under reduced motion).
      const k = still || dt <= 0 ? 1 : 1 - Math.exp(-dt * 1.8)
      camPose.position.lerp(goalPose.position, k)
      camPose.target.lerp(goalPose.target, k)
      rig.position.copy(camPose.position)
      rig.target.copy(camPose.target)
      rig.update(dt, elapsed)
      if (post.focusDistance !== undefined) post.focusDistance = rig.position.distanceTo(rig.target)
      if (camPose.position.distanceToSquared(goalPose.position) > 1e-7) context.invalidate()

      if (anchorsDirty) {
        anchorsDirty = false
        context.setAnchors(anchors)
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

    setSource(get) {
      source = get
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
      felt.setResolution(s.contactShadowSize)
      felt.needsUpdate = true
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
