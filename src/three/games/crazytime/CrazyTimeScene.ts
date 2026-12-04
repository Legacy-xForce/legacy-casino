/**
 * Crazy Time — the 3D presenter (PLAN.md §11.6) in the retrowave hall.
 *
 * Draws what the store's events say and never decides anything:
 * - The wheel angle comes only from `wheelAngle(event.spin, t)`; a timeline drives `t`,
 *   so a late joiner seeks straight to the right angle. Flapper and ticks follow the
 *   angle (pegs push the flapper; a tick when one snaps off it).
 * - The top slot reels land on the event's top slot.
 * - Coin Flip, Cash Hunt and Pachinko are 3D rooms (rooms/) that take the wheel's place. The other bonus
 *   rounds are DOM boards over the stage for now, with the room dimmed behind them.
 *   Every bonus event also goes to `setDom().present` (captions, banners, picks).
 * `sync(snapshot)` puts everything at rest for the snapshot. Cosmetic randomness is
 * seeded from the round id.
 */
import { Color, Fog, HemisphereLight, MathUtils, PerspectiveCamera, Scene, Vector3, type RectAreaLight, type SpotLight } from 'three'
import { sfx, type SfxName, type SfxOptions } from '@/audio'
import { CRAZY_SPOTS, TOP_SLOT_MULTIPLIERS, WHEEL_ORDER, spotConfig } from '@/shared/crazytime/config'
import type { CrazyEvent, CrazySnapshot, TopSlot as TopSlotResult, WheelSpin } from '@/shared/crazytime/events'
import { pegsPassed, wheelAngle } from '@/shared/crazytime/wheel'
import type { PlayOptions } from '@/shared/stage'
import type { GameScene, PostSettings, StageContext, Viewport } from '@/three/core/types'
import { AssetLoader, CameraRig, createRng, createTimeline, DisposeBag, disposeObject, playTimeline, type Timeline } from '@/three/core'
import { applyShadowQuality, areaLight, color, ContactShadows, keyLight, materials, palette, ReflectiveFloor } from '@/three/look'
import { ParticleBurst } from '@/three/fx'
import { NeonSet, type NeonStroke } from '@/three/kit/neon'
import { buildHall, NEON_ROOM, type Hall } from '@/three/kit/retroHall'
import { buildHeroWheel, FRAME_R, HUB_Y, WHEEL_R, type HeroSegment, type HeroWheel } from './heroWheel'
import { buildCashHuntRoom } from './rooms/cashHuntRoom'
import { buildCoinFlipRoom, COIN_Y } from './rooms/coinFlipRoom'
import { buildPachinkoRoom } from './rooms/pachinkoRoom'
import type { BonusRoom } from './rooms/types'
import { angleFor, buildTopSlot, SLOT_H, SLOT_W, type ReelFace, type TopSlot } from './topSlot'

/** The DOM boards that present bonus rounds over the stage. */
export interface CrazyDom {
  present(event: CrazyEvent, options: PlayOptions): Promise<void>
  sync(): void
}

export interface CrazyTimeScene extends GameScene<CrazySnapshot, CrazyEvent> {
  /** HUD heights in CSS px, so the wheel is framed in the free band between them. */
  setInsets(insets: { top: number; bottom: number }): void
  /** 'play' frames wheel and top slot between the HUD bars; 'hero' is the whole set (stills). */
  setShot(shot: 'play' | 'hero'): void
  setDom(dom: CrazyDom | null): void
}

const SLOT_Y = HUB_Y + FRAME_R + 0.1 + SLOT_H / 2
const WINNER_Y = HUB_Y + WHEEL_R * 0.83
const BONUS_EXPOSURE = 0.62
const DOOR_EXPOSURE = 0.08

const BASE_POST: PostSettings = {
  exposure: 1.0,
  bloomIntensity: 0.6,
  bloomThreshold: 1.15,
  bloomRadius: 0.62,
  aoRadius: 0.3,
  aoIntensity: 1.6,
  vignette: 0.42,
  focusRange: 2.2,
  bokehScale: 1.4,
  grain: 0.022,
  contrast: 1.0,
  saturation: 1.0,
  toneMapping: 'neutral',
}

/** Segment enamel: the bet spot colours, with the 1s lifted to pearl so 21 of them do not read grey. */
const ENAMEL: Record<string, string> = { ONE: '#c3cde0' }
const SEGMENTS: HeroSegment[] = WHEEL_ORDER.map((spot) => {
  const config = spotConfig(spot)
  return {
    color: ENAMEL[spot] ?? config.color,
    label: config.multiplier ? String(config.multiplier) : config.label,
    kind: config.multiplier ? 'number' : 'bonus',
  }
})
const SPOT_FACES: ReelFace[] = CRAZY_SPOTS.map((s) => ({
  label: s.multiplier ? String(s.multiplier) : s.label,
  color: ENAMEL[s.spot] ?? s.color,
}))
const MULT_COLORS = ['#ffe066', '#ffd04d', '#ffb84a', '#ff9f45', '#ff8a4a', '#ff6f6f', '#ff5f9a', '#ff4fc0', '#d65cff', '#19d3ff']
const MULT_FACES: ReelFace[] = TOP_SLOT_MULTIPLIERS.map(([m], i) => ({ label: `${m}×`, color: MULT_COLORS[i] ?? '#ffe066' }))

function reelTargets(top: TopSlotResult | null | undefined) {
  const spot = Math.max(
    0,
    CRAZY_SPOTS.findIndex((s) => s.spot === top?.spot),
  )
  const mult = Math.max(
    0,
    TOP_SLOT_MULTIPLIERS.findIndex(([m]) => m === top?.multiplier),
  )
  return { spot: angleFor(spot, SPOT_FACES.length), mult: angleFor(mult, MULT_FACES.length) }
}

/** The smallest angle ≥ from + turns·2π that is ≡ target (mod 2π). */
function rollTo(from: number, target: number, turns: number) {
  const TAU = Math.PI * 2
  return from + turns * TAU + ((((target - from) % TAU) + TAU) % TAU)
}

function circle(radius: number, y: number, z: number, count = 96): [number, number, number][] {
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2
    return [Math.sin(a) * radius, y + Math.cos(a) * radius, z] as [number, number, number]
  })
}

export function createCrazyTimeScene(context: StageContext): CrazyTimeScene {
  const scene = new Scene()
  const camera = new PerspectiveCamera(30, 16 / 10, 0.1, 60)
  const rig = new CameraRig(camera, context)
  const bag = new DisposeBag()
  const post: PostSettings = { ...BASE_POST }

  let wheel!: HeroWheel
  let slot!: TopSlot
  let hall!: Hall
  let neon!: NeonSet
  /** The wheel's and top slot's own tubes (groups 1 and 2), hidden with them. */
  let wheelNeon!: NeonSet
  let floor!: ReflectiveFloor
  let shadows!: ContactShadows
  let keyLamp!: SpotLight
  let rims: RectAreaLight[] = []
  let coins!: ParticleBurst
  let confetti!: ParticleBurst
  let loaded = false
  /** Bonus rounds that have a 3D room, by spot. */
  const rooms = new Map<string, BonusRoom>()
  /** The room that is on stage or behind the door. */
  let active: BonusRoom | null = null
  // `shown` > 0.5: the bonus room has taken the wheel's place.
  const room = { shown: 0 }
  let inRoom: BonusRoom | null = null
  const roomPose = { position: new Vector3(), target: new Vector3() }
  let dom: CrazyDom | null = null

  // Wheel state: at rest `angle`; while a spin plays, wheelAngle(spin, clock.ms).
  let angle = 0
  let spin: WheelSpin | null = null
  const clock = { ms: 0 }
  let speed = 0
  let stopLoop: (() => void) | null = null
  const reels = { spot: angleFor(0, SPOT_FACES.length), mult: angleFor(0, MULT_FACES.length) }
  // Bonus wheel ticks (the DOM draws that wheel; the sound is ours).
  let bonusSpin: WheelSpin | null = null
  const bonusClock = { ms: 0 }
  let bonusPegs = 0

  const push = { value: 0 }
  const glow = { winner: 0, lit: 0, dim: 1, surge: 0, flash: 0 }
  let winner = -1
  const ledTint = new Color(1, 1, 1)
  const ledTarget = new Color(1, 1, 1)
  const burstClock = { coins: -1, confetti: -1 }
  const phases = { bulbs: 0, leds: 0, slot: 0 }

  let viewport: Viewport = { width: 1440, height: 900, pixelRatio: 1, portrait: false }
  let insets = { top: 0, bottom: 0 }
  let shot: 'play' | 'hero' = 'play'
  const basePose = { position: new Vector3(), target: new Vector3() }
  const closePose = { position: new Vector3(), target: new Vector3() }
  let anchorsDirty = true

  const play = (name: SfxName, options?: SfxOptions) => sfx.play(name, options)

  // ------------------------------------------------------------------ build

  function build() {
    const s = context.settings
    scene.background = new Color(0x030008)
    scene.fog = new Fog(0x05010d, 10, 26)
    const env = context.environment('studio')
    scene.environment = env
    scene.environmentIntensity = 0.55
    scene.add(new HemisphereLight(0x8a7cff, 0x2a0e30, 0.85))

    floor = bag.track(
      new ReflectiveFloor({
        size: [34, 34],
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

    wheel = buildHeroWheel(bag, { segments: SEGMENTS, envMap: env, detail: s.tier === 'high' ? 2 : s.tier === 'medium' ? 1.5 : 1 })
    scene.add(wheel.group)
    slot = buildTopSlot(bag, { envMap: env, y: SLOT_Y, spots: SPOT_FACES, multipliers: MULT_FACES })
    scene.add(slot.group)

    rooms.set('COIN_FLIP', buildCoinFlipRoom(bag, { envMap: env }))
    rooms.set('CASH_HUNT', buildCashHuntRoom(bag, { envMap: env }))
    rooms.set('PACHINKO', buildPachinkoRoom(bag, { envMap: env }))
    for (const built of rooms.values()) {
      built.group.visible = false
      scene.add(built.group)
    }
    active = null
    inRoom = null

    // Neon: the room, a magenta halo round the wheel, a cyan inner line, the top slot in amber.
    const room: NeonStroke[] = hall.strokes.map((stroke) => ({
      ...stroke,
      points: stroke.points?.map((p) => (Array.isArray(p) ? ([p[0], p[1], p[2] + 0.6] as const) : p)),
    }))
    const sw = SLOT_W / 2 + 0.05
    const sh = SLOT_H / 2 + 0.05
    neon = new NeonSet(bag, room)
    wheelNeon = new NeonSet(bag, [
      {
        points: circle(FRAME_R + 0.085, HUB_Y, -0.05),
        closed: true,
        smooth: true,
        radius: 0.016,
        color: palette.studioMagenta,
        intensity: 5,
        group: 1,
      },
      {
        points: circle(FRAME_R + 0.16, HUB_Y, -0.12),
        closed: true,
        smooth: true,
        radius: 0.009,
        color: palette.studioCyan,
        intensity: 4,
        group: 1,
      },
      {
        points: [
          [-1.3, 0.335, 0.36],
          [1.3, 0.335, 0.36],
        ],
        radius: 0.012,
        color: palette.studioCyan,
        intensity: 4.5,
        group: 1,
      },
      {
        points: [
          [-sw, SLOT_Y - sh, 0.12],
          [sw, SLOT_Y - sh, 0.12],
          [sw, SLOT_Y + sh, 0.12],
          [-sw, SLOT_Y + sh, 0.12],
        ],
        closed: true,
        radius: 0.011,
        color: palette.studioAmber,
        intensity: 4.5,
        group: 2,
      },
    ])
    neon.setGroup(NEON_ROOM, 0.35)
    wheelNeon.setGroup(1, 0.7)
    wheelNeon.setGroup(2, 0.6)
    scene.add(neon, wheelNeon)

    // Light: a cool key from above-front, magenta and cyan rims, soft violet fill.
    keyLamp = keyLight(s, {
      position: [1.2, 7.2, 5.2],
      target: [0, 2.4, 0],
      intensity: 85,
      angle: 0.4,
      penumbra: 0.85,
      near: 3,
      far: 16,
      color: 0xe2d8ff,
    })
    scene.add(keyLamp, keyLamp.target)
    rims = [
      areaLight({ position: [-3, 3.2, -1.2], target: [0, 2.4, 0], width: 0.4, height: 3.6, color: palette.studioMagenta, intensity: 6 }),
      areaLight({ position: [3, 3.2, -1.2], target: [0, 2.4, 0], width: 0.4, height: 3.6, color: palette.studioCyan, intensity: 6 }),
    ]
    scene.add(...rims)

    shadows = bag.track(
      new ContactShadows({ size: [3.6, 2.4], resolution: s.contactShadowSize, height: 1.4, blur: 3, darkness: 1.6, opacity: 0.9 }),
    )
    shadows.position.set(0, 0.003, -0.2)
    scene.add(shadows)

    const coinMaterial = bag.track(materials.polishedBrass({ roughness: 0.18 }))
    coinMaterial.emissive = color(palette.gold)
    coinMaterial.emissiveIntensity = 0.45
    coinMaterial.envMapIntensity = 1.8
    coins = bag.track(new ParticleBurst({ kind: 'coins', count: Math.round(180 * s.particleScale), material: coinMaterial }))
    confetti = bag.track(new ParticleBurst({ kind: 'confetti', count: Math.round(400 * s.particleScale) }))
    scene.add(coins, confetti)

    for (const bulbs of [wheel.bulbs, wheel.leds, slot.bulbs]) bulbs.chaseHz = 1
  }

  // ------------------------------------------------------------------ state

  function stopSpinSound() {
    stopLoop?.()
    stopLoop = null
  }

  function clearTransient() {
    stopSpinSound()
    spin = null
    bonusSpin = null
    coins?.stop()
    confetti?.stop()
    burstClock.coins = -1
    burstClock.confetti = -1
    glow.surge = 0
    glow.flash = 0
    Object.assign(post, BASE_POST, { focusDistance: post.focusDistance, exposure: post.exposure })
  }

  function setWinner(segment: number) {
    winner = segment
    const hex = SEGMENTS[segment]?.color
    if (hex) ledTarget.set(hex).multiplyScalar(1.4)
  }

  // ------------------------------------------------------------------ events

  function spinEvent(tl: Timeline, event: Extract<CrazyEvent, { type: 'spin' }>) {
    const D = event.spin.durationMs / 1000
    spin = event.spin
    angle = event.spin.fromAngle
    clock.ms = 0
    ledTarget.setRGB(1, 1, 1)
    // State.
    tl.to(glow, { winner: 0, lit: 0, dim: 1, duration: 0.3, ease: 'power2.out' }, 0)
    tl.to(post, { exposure: BASE_POST.exposure, duration: 0.4 }, 0)
    tl.fromTo(clock, { ms: 0 }, { ms: event.spin.durationMs, duration: D, ease: 'none' }, 0)
    const target = reelTargets(event.topSlot)
    const stop = event.topSlotStopMs / 1000
    tl.fromTo(reels, { spot: reels.spot }, { spot: rollTo(reels.spot, target.spot, 6), duration: stop - 0.45, ease: 'back.out(0.9)' }, 0)
    tl.fromTo(reels, { mult: reels.mult }, { mult: rollTo(reels.mult, target.mult, 8), duration: stop, ease: 'back.out(0.9)' }, 0)
    tl.call(() => play('topslot-stop', { pan: -0.3 }), [], stop - 0.45)
    tl.call(() => play('topslot-stop', { pan: 0.3, rate: 1.06 }), [], stop)
    // The camera leans in as the wheel slows and holds on the winner.
    if (!context.reducedMotion) tl.to(push, { value: 1, duration: D * 0.42, ease: 'sine.inOut' }, D * 0.52)
    tl.call(() => setWinner(event.winningSegment), [], D)
    tl.to(glow, { winner: 1, duration: 0.35, ease: 'power2.out' }, D)
    tl.to(glow, { flash: 1, duration: 0.08 }, D)
    tl.to(glow, { flash: 0, duration: 0.6, ease: 'power2.in' }, D + 0.08)
    tl.call(
      () => {
        context.emit({ type: 'land', spot: event.winningSpot, segment: event.winningSegment })
      },
      [],
      D,
    )
    tl.to({}, { duration: 0.01 }, D + 0.5)
  }

  function topSlotEvent(tl: Timeline, event: Extract<CrazyEvent, { type: 'top-slot' }>) {
    if (event.applies) {
      tl.call(
        () => {
          play('multiplier-up', { rate: 1.1 })
          context.emit({ type: 'top-slot', applies: true, multiplier: event.topMultiplier, spot: event.winningSpot })
        },
        [],
        0.02,
      )
      tl.to(glow, { lit: 1, duration: 0.25, ease: 'power2.out' }, 0)
      tl.to(glow, { surge: 0.7, duration: 0.25 }, 0)
      tl.to(glow, { surge: 0, duration: 0.8 }, 0.6)
      tl.to(post, { bloomIntensity: (BASE_POST.bloomIntensity ?? 0.6) * 1.5, duration: 0.2 }, 0)
      tl.to(post, { bloomIntensity: BASE_POST.bloomIntensity, duration: 0.8 }, 0.5)
      tl.call(() => ledTarget.copy(color(palette.studioAmber, 1.6)), [], 0)
      tl.to({}, { duration: 0.01 }, 1.3)
    } else {
      tl.to(glow, { dim: 0.35, duration: 0.4, ease: 'power2.out' }, 0)
      tl.to({}, { duration: 0.01 }, 0.7)
    }
  }

  /** Chooses the room behind the door; `frame` fits the camera to it. */
  function openRoom(next: BonusRoom) {
    if (active === next) return
    active = next
    next.setPortrait(viewport.portrait)
    frame()
  }

  function bonusIntro(tl: Timeline, event: Extract<CrazyEvent, { type: 'bonus-intro' }>) {
    tl.call(() => play('bonus-intro'), [], 0)
    tl.to(glow, { flash: 1, duration: 0.15, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0)
    tl.to(glow, { surge: 1, duration: 0.3 }, 0)
    tl.to(glow, { surge: 0.25, duration: 0.8 }, 0.5)
    tl.to(push, { value: 0, duration: 0.9, ease: 'sine.inOut' }, 0.2)
    const next = rooms.get(event.bonus)
    if (!next) {
      tl.to(post, { exposure: BONUS_EXPOSURE, duration: 0.9, ease: 'sine.inOut' }, 0.3)
      return
    }
    openRoom(next)
    next.enter(tl, 0.95, event.roundId)
    // Through the door: dip to black, swap the wheel for the room, come back up.
    tl.to(post, { exposure: DOOR_EXPOSURE, duration: 0.4, ease: 'power2.in' }, 0.55)
    tl.set(room, { shown: 1 }, 0.95)
    tl.to(post, { exposure: BASE_POST.exposure, duration: 0.45, ease: 'power2.out' }, 0.96)
  }

  function bonusSounds(tl: Timeline, event: CrazyEvent) {
    const kind =
      event.type === 'coin-flip'
        ? 'COIN_FLIP'
        : event.type === 'cash-hunt-reveal'
          ? 'CASH_HUNT'
          : event.type === 'pachinko-drop'
            ? 'PACHINKO'
            : event.type === 'bonus-pick'
              ? event.bonus
              : null
    const staged = kind ? rooms.get(kind) : undefined
    if (staged) {
      // A late joiner arrives with no intro: the room is simply there.
      openRoom(staged)
      tl.set(room, { shown: 1 }, 0)
      tl.to(post, { exposure: BASE_POST.exposure, duration: 0.2 }, 0)
      staged.play(tl, event)
    }
    if (event.type === 'coin-flip') {
      tl.call(() => play('coin-flip'), [], 1.2)
      tl.call(() => play('coin', { volume: 0.8 }), [], 2.8)
      if (!context.reducedMotion) {
        // Coin burst as the overlay reveals the winning side.
        tl.call(
          () => {
            coins.emit({
              origin: new Vector3(0, COIN_Y, 0.4),
              direction: [0, 1, 0.25],
              spread: 0.8,
              speed: [1.8, 3.4],
              size: [0.03, 0.045],
              time: 0,
              seed: `${event.roundId}:coinflip`,
              life: 2.8,
              stagger: 0.6,
            })
          },
          [],
          2.8,
        )
        tl.fromTo(burstClock, { coins: 0 }, { coins: 3.6, duration: 3.6, ease: 'none', immediateRender: false }, 2.8)
      }
    } else if (event.type === 'cash-hunt-reveal') {
      for (let k = 0; k < 6; k += 1) tl.call(() => play('tile-flip', { rate: 0.9 + k * 0.05, volume: 0.7 }), [], 0.2 + k * 0.2)
    } else if (event.type === 'pachinko-drop') {
      const rng = createRng(`${event.roundId}:pachinko:${event.drop.index}`)
      for (let k = 0; k < 7; k += 1)
        tl.call(() => play('peg-hit', { rate: 0.9 + rng.next() * 0.3, pan: rng.next() - 0.5 }), [], 0.35 + Math.sqrt(k / 7) * 1.15)
    } else if (event.type === 'crazy-spin') {
      bonusSpin = event.spin.spin
      bonusPegs = pegsPassed(event.spin.spin.fromAngle)
      tl.fromTo(bonusClock, { ms: 0 }, { ms: event.spin.spin.durationMs, duration: event.spin.spin.durationMs / 1000, ease: 'none' }, 0)
    }
  }

  function payout(tl: Timeline, event: Extract<CrazyEvent, { type: 'payout' }>) {
    tl.to(push, { value: 0, duration: 1.2, ease: 'sine.inOut' }, 0.2)
    if (room.shown > 0.5) {
      // Back through the door to the wheel before the chips are counted.
      tl.to(post, { exposure: DOOR_EXPOSURE, duration: 0.25, ease: 'power2.in' }, 0)
      tl.set(room, { shown: 0 }, 0.26)
      tl.to(post, { exposure: BASE_POST.exposure, duration: 0.45 }, 0.27)
    } else tl.to(post, { exposure: BASE_POST.exposure, duration: 0.6 }, 0)
    const big = event.tier === 'big' || event.tier === 'huge'
    const huge = event.tier === 'huge'
    if (event.amount > 0) {
      tl.call(
        () => {
          play(huge ? 'win-huge' : big ? 'win-big' : 'win-small')
          if (big) context.emit({ type: 'big-win', tier: event.tier, amount: event.amount, multiplier: event.multiplier })
        },
        [],
        0.02,
      )
      tl.call(() => ledTarget.copy(color(palette.gold, 1.8)), [], 0)
      tl.to(glow, { flash: 1, duration: 0.12 }, 0)
      tl.to(glow, { flash: 0, duration: 0.8 }, 0.2)
    }
    if (big) {
      const origin = new Vector3(0, WINNER_Y - 0.3, 0.5)
      coins.emit({
        origin,
        direction: [0, 1, 0.25],
        spread: 0.6,
        speed: [2.6, 4.6],
        size: [0.04, 0.055],
        time: 0,
        seed: `${event.roundId}:coins`,
        life: 2.8,
        stagger: huge ? 1.2 : 0.6,
      })
      burstClock.coins = -1
      tl.fromTo(burstClock, { coins: 0 }, { coins: 3.6, duration: 3.6, ease: 'none', immediateRender: false }, 0.1)
      if (huge) {
        confetti.emit({
          origin: new Vector3(0, WINNER_Y + 0.4, 0.6),
          direction: [0, 1, 0.3],
          spread: 0.9,
          speed: [2.5, 5],
          time: 0,
          seed: `${event.roundId}:confetti`,
        })
        tl.fromTo(burstClock, { confetti: 0 }, { confetti: 4, duration: 4, ease: 'none', immediateRender: false }, 0.3)
      }
      tl.to(glow, { surge: 1, duration: 0.35, ease: 'power2.out' }, 0.05)
      tl.to(glow, { surge: 0, duration: 1.2, ease: 'power2.inOut' }, 2.4)
      tl.to(post, { bloomIntensity: (BASE_POST.bloomIntensity ?? 0.6) * 1.5, duration: 0.5 }, 0.05)
      tl.to(post, { bloomIntensity: BASE_POST.bloomIntensity, duration: 1 }, 2.4)
    }
    const end = huge ? 3.4 : big ? 2.6 : event.amount > 0 ? 1.4 : 0.9
    tl.to(glow, { winner: 0, lit: 0, dim: 1, duration: 0.6, ease: 'power2.inOut' }, end - 0.5)
    tl.call(() => ledTarget.setRGB(1, 1, 1), [], end - 0.5)
    tl.to({}, { duration: 0.01 }, end)
  }

  // ------------------------------------------------------------------ framing

  function frame() {
    const { width, height, portrait } = viewport
    if (!width || !height) return
    const aspect = width / height
    const hero = shot === 'hero'
    const fov = portrait ? 36 : 30
    const tan = Math.tan((fov * Math.PI) / 360)
    const free = hero ? 1 : Math.max(0.35, (height - insets.top - insets.bottom) / height)
    const usedTop = hero ? 0 : insets.top
    const usedBottom = hero ? 0 : insets.bottom
    const top = SLOT_Y + SLOT_H / 2 + (hero ? 0.4 : portrait ? 0.08 : 0.12)
    const bottom = hero ? 0 : HUB_Y - FRAME_R - (portrait ? 0.08 : 0.15)
    const regionW = hero ? 7 : 2 * FRAME_R + (portrait ? 0.75 : 0.6)
    const distH = (top - bottom) / (2 * tan * free)
    const distW = regionW / (2 * tan * aspect)
    const distance = Math.max(distH, distW)
    const visibleH = 2 * tan * distance
    const bandOffset = ((usedBottom - usedTop) / 2 / height) * visibleH
    let targetY = (top + bottom) / 2 - bandOffset
    if (portrait && distW > distH) targetY = top - visibleH / 2 + (usedTop / height) * visibleH
    const yaw = portrait ? 0.05 : hero ? 0.22 : 0.14
    const lift = portrait ? 0.02 : 0.05
    basePose.target.set(0, targetY, 0)
    basePose.position.set(Math.sin(yaw) * distance, targetY + distance * lift, Math.cos(yaw) * distance)

    // Push-in: the top of the wheel (winner under the flapper) and the top slot fill the band.
    const cTop = SLOT_Y + SLOT_H / 2 + 0.1
    const cBottom = HUB_Y - WHEEL_R * 0.05
    const cW = SLOT_W + 1.6
    const cDist = Math.max((cTop - cBottom) / (2 * tan * free), cW / (2 * tan * aspect))
    const cVisible = 2 * tan * cDist
    const cOffset = ((usedBottom - usedTop) / 2 / height) * cVisible
    const cY = (cTop + cBottom) / 2 - cOffset
    const cYaw = yaw * 0.35
    closePose.target.set(0, cY, 0)
    closePose.position.set(Math.sin(cYaw) * cDist, cY + cDist * 0.015, Math.cos(cYaw) * cDist)

    // The bonus room, fitted into the same free band.
    if (active) {
      active.setPortrait(portrait)
      const bounds = active.bounds(portrait)
      const rDist = Math.max((bounds.top - bounds.bottom) / (2 * tan * free), bounds.width / (2 * tan * aspect))
      const rOffset = ((usedBottom - usedTop) / 2 / height) * 2 * tan * rDist
      const rY = (bounds.top + bounds.bottom) / 2 - rOffset
      roomPose.target.set(0, rY, 0)
      // Level for rooms with DOM controls over them, slightly from above otherwise.
      roomPose.position.set(0, rY + (active.steady ? 0 : rDist * 0.06), rDist)
    }

    rig.set({ position: basePose.position, target: basePose.target, fov })
    post.focusDistance = distance
    anchorsDirty = true
  }

  // ------------------------------------------------------------------ scene

  function teardown() {
    clearTransient()
    keyLamp?.shadow.dispose()
    const children = [...scene.children]
    scene.remove(...children)
    for (const child of children) disposeObject(child)
    bag.dispose()
  }

  const self: CrazyTimeScene = {
    scene,
    camera,
    post,

    async load(onProgress) {
      if (loaded) {
        teardown()
        loaded = false
      }
      const loader = new AssetLoader(onProgress)
      // Labels are painted in Jost; wait for it so the cached canvases are right.
      await loader.track(async () => {
        if (typeof document !== 'undefined' && document.fonts) {
          await Promise.all([
            document.fonts.load(`700 120px "Jost Variable"`),
            document.fonts.load(`italic 700 120px "Jost Variable"`),
          ]).catch(() => undefined)
        }
      }, 1)
      await loader.run(() => build(), 3)
      loaded = true
    },

    sync(snapshot) {
      if (!loaded) return
      clearTransient()
      angle = snapshot.angle
      wheel.setAngle(angle)
      wheel.settle(angle)
      speed = 0
      const round = snapshot.round
      const target = reelTargets(round?.topSlot)
      reels.spot = target.spot
      reels.mult = target.mult
      const live = snapshot.phase !== 'betting' && !!round
      const bonus = snapshot.phase === 'bonus-intro' || snapshot.phase === 'bonus-pick' || snapshot.phase === 'bonus-reveal'
      if (live) setWinner(round.winningSegment)
      else ledTarget.setRGB(1, 1, 1)
      glow.winner = live ? 1 : 0
      glow.lit = live && round.topSlotApplies ? (snapshot.phase === 'top-slot' ? 1 : 0.5) : 0
      glow.dim = live && !round.topSlotApplies ? 0.35 : 1
      if (live && round.topSlotApplies) ledTarget.copy(color(palette.studioAmber, 1.6))
      ledTint.copy(ledTarget)
      push.value = !context.reducedMotion && snapshot.phase === 'top-slot' ? 1 : 0
      const staged = bonus && round ? rooms.get(round.winningSpot) : undefined
      room.shown = staged ? 1 : 0
      if (staged) {
        openRoom(staged)
        staged.sync(snapshot)
      }
      post.exposure = bonus && !staged ? BONUS_EXPOSURE : BASE_POST.exposure
      dom?.sync()
      context.invalidate()
    },

    async play(event, options) {
      if (!loaded) return
      clearTransient()
      const tl = createTimeline()
      let toDom = false
      switch (event.type) {
        case 'spin':
          spinEvent(tl, event)
          break
        case 'top-slot':
          topSlotEvent(tl, event)
          break
        case 'bonus-intro':
          bonusIntro(tl, event)
          toDom = true
          break
        case 'payout':
          payout(tl, event)
          toDom = true
          break
        default:
          bonusSounds(tl, event)
          tl.to({}, { duration: 0.01 })
          toDom = true
      }
      if (event.type === 'spin' && !options.signal.aborted && event.spin.durationMs - options.startOffsetMs > 1500) {
        stopLoop = play('wheel-spin')
      }
      const done = playTimeline(tl, options)
      await Promise.all([done, toDom && dom ? dom.present(event, options) : Promise.resolve()])
      if (event.type === 'spin') {
        angle = event.spin.toAngle
        spin = null
      }
      bonusSpin = null
      stopSpinSound()
    },

    update(dt, elapsed) {
      if (!loaded) return
      const still = context.reducedMotion
      // Which set is on stage.
      const onStage = room.shown > 0.5 ? active : null
      const showRoom = !!onStage
      if (onStage !== inRoom) {
        inRoom = onStage
        for (const built of rooms.values()) built.group.visible = built === onStage
        wheel.group.visible = !showRoom
        slot.group.visible = !showRoom
        wheelNeon.visible = !showRoom
        shadows.needsUpdate = true
        anchorsDirty = true
        frame()
      }
      onStage?.update()

      // Wheel.
      const previous = angle
      if (spin) angle = wheelAngle(spin, clock.ms)
      wheel.setAngle(angle)
      const instant = dt > 0 ? Math.abs(angle - previous) / dt : 0
      speed = MathUtils.lerp(speed, instant, dt > 0 ? Math.min(1, dt * 12) : 0)
      const snapped = wheel.step(dt, angle)
      if (snapped && spin && dt > 0 && Math.abs(angle - previous) < 40) {
        const slow = MathUtils.clamp(1 - speed / 700, 0, 1)
        play('wheel-tick', { volume: 0.45 + slow * 0.55, rate: 0.92 + slow * 0.14, pan: 0.05 })
      }
      // The bearing rumble fades out as the wheel crawls toward the pointer.
      if (stopLoop && spin && clock.ms > 800 && speed < 70) stopSpinSound()
      // Bonus wheel ticks.
      if (bonusSpin) {
        const pegs = pegsPassed(wheelAngle(bonusSpin, bonusClock.ms))
        if (pegs !== bonusPegs && Math.abs(pegs - bonusPegs) < 6) play('wheel-tick', { volume: 0.5, rate: 1.1 })
        bonusPegs = pegs
      }

      // Top slot.
      slot.setReels(reels.spot, reels.mult)
      slot.setLit(glow.lit)
      slot.setDim(glow.dim)

      // Lights: chases run with the wheel's speed; the winner and celebrations tint them.
      const pace = MathUtils.clamp(speed / 260, 0, 2.6)
      if (!still) {
        phases.bulbs += dt * (0.3 + pace)
        phases.leds += dt * (0.5 + pace * 0.8)
        phases.slot += dt * (0.6 + glow.lit * 2.2 + pace * 0.5)
      }
      const chase = still ? 0 : 1 - glow.flash
      wheel.bulbs.chase = chase
      wheel.leds.chase = still ? 0 : (1 - glow.winner * 0.6) * (1 - glow.flash)
      slot.bulbs.chase = still ? 0 : Math.max(0.2, 1 - glow.lit * 0.5)
      wheel.bulbs.update(phases.bulbs)
      wheel.leds.update(phases.leds)
      slot.bulbs.update(phases.slot)
      ledTint.lerp(ledTarget, dt > 0 ? Math.min(1, dt * 5) : 1)
      wheel.setLedColor(ledTint)
      wheel.setHighlight(winner, glow.winner)
      wheel.setGlow(1 + glow.flash * 0.8)
      // Smear only a fast spin; once the camera pushes in the labels must be crisp.
      wheel.setBlur(still ? 0 : (Math.max(0, speed - 240) * Math.PI) / 180 / 50)

      // Room.
      hall.screen.uniforms.gain!.value = 0.3 * (1 + glow.surge * 0.9)
      neon.setGroup(NEON_ROOM, 0.35 * (1 + glow.surge * 1.4))
      wheelNeon.setGroup(1, 0.7 * (1 + glow.surge * 0.8 + glow.flash * 0.6))
      wheelNeon.setGroup(2, 0.6 * (1 + glow.lit * 1.6) * (0.5 + glow.dim * 0.5))
      hall.update(still ? 0 : elapsed)
      neon.update(still ? 0 : elapsed)
      wheelNeon.update(still ? 0 : elapsed)
      if (burstClock.coins >= 0) coins.update(burstClock.coins)
      if (burstClock.confetti >= 0) confetti.update(burstClock.confetti)

      // Camera.
      const p = still ? 0 : push.value
      rig.position.lerpVectors(basePose.position, closePose.position, p)
      rig.target.lerpVectors(basePose.target, closePose.target, p)
      if (onStage) {
        rig.position.copy(roomPose.position)
        rig.target.copy(roomPose.target)
      }
      const steady = !!onStage?.steady
      rig.parallax = steady ? 0 : viewport.portrait ? 0.01 : 0.018
      rig.sway = steady ? 0 : 0.004
      rig.update(dt, elapsed)
      // Keep the wheel face in focus as the camera pushes in.
      if (post.focusDistance !== undefined) post.focusDistance = rig.position.distanceTo(rig.target)

      if (anchorsDirty) {
        anchorsDirty = false
        context.setAnchors(
          onStage
            ? (onStage.anchors?.() ?? [])
            : [
                { id: 'winner', position: new Vector3(0, WINNER_Y, 0.12) },
                { id: 'top-slot', position: new Vector3(0, SLOT_Y - SLOT_H / 2 - 0.02, 0.25) },
              ],
        )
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

    setDom(next) {
      dom = next
    },

    setQuality() {
      const s = context.settings
      floor.setResolution(s.reflectionSize)
      applyShadowQuality(keyLamp, s)
      shadows.setResolution(s.contactShadowSize)
      shadows.needsUpdate = true
    },

    dispose() {
      teardown()
      rig.dispose()
      context.setAnchors([])
      dom = null
      loaded = false
    },
  }
  return self
}
