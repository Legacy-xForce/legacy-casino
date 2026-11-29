/**
 * Roulette — the 3D presenter, in the retrowave hall: black lacquer and chrome
 * under magenta and cyan neon. Like every other scene here it never decides an
 * outcome: the wheel angle comes only from `wheelAngle(event.spin, t)` and a gsap
 * timeline drives `t`, so a late joiner seeks to the identical frame. The ball is
 * cosmetic and seeded by the round. Controls and result text stay in the DOM.
 */
import {
  CircleGeometry,
  Color,
  CylinderGeometry,
  Fog,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { sfx } from '@/audio'
import { TIMING } from '@/shared/roulette/config'
import type { RouletteEvent, RouletteSnapshot } from '@/shared/roulette/events'
import { fretBounce, fretDeflection, fretPhase, restingBallAngle, wheelAngle } from '@/shared/roulette/wheel'
import type { PlayOptions } from '@/shared/stage'
import { createTimeline, DisposeBag, playTimeline, wait, type Timeline } from '@/three/core'
import type { GameScene, PostSettings, StageContext, Viewport } from '@/three/core/types'
import { ParticleBurst } from '@/three/fx'
import { NeonSet, type NeonStroke } from '@/three/kit/neon'
import { buildHall, NEON_ROOM, type Hall } from '@/three/kit/retroHall'
import { areaLight, color, ContactShadows, keyLight, materials, palette, ReflectiveFloor } from '@/three/look'
import { rouletteFace } from './face'
import { addRouletteDetail } from './detail'

export interface RouletteScene extends GameScene<RouletteSnapshot, RouletteEvent> {
  /** HUD heights in CSS px, so the wheel is framed in the free band between them. */
  setInsets(insets: { top: number; bottom: number }): void
}

const HUB_Y = 0.94
/** The ball runs between the frets, not on the outer rim, so it visibly hops them. */
const BALL_R = 1.08
/** A three-quarter view from above (about 60 degrees), aimed just under the rotor. */
const AIM = new Vector3(0, 0.74, 0)
const VIEW = new Vector3(0, 0.877, 0.48).normalize()
/** What has to fit in the frame, in metres as seen from that view. */
const WHEEL_TALL = 2.95
const WHEEL_WIDE = 3.4

/** A horizontal circle for the neon tubes. */
function ring(radius: number, y: number): [number, number, number][] {
  return Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2
    return [Math.cos(a) * radius, y, Math.sin(a) * radius]
  })
}

const BASE_POST: PostSettings = {
  exposure: 1.05,
  bloomIntensity: 0.55,
  bloomThreshold: 1.1,
  bloomRadius: 0.6,
  aoRadius: 0.3,
  aoIntensity: 1.4,
  vignette: 0.44,
  focusRange: 2.4,
  bokehScale: 1.3,
  grain: 0.02,
  contrast: 1.02,
  saturation: 1.0,
  toneMapping: 'neutral',
}

export function createRouletteScene(context: StageContext): RouletteScene {
  const scene = new Scene()
  const camera = new PerspectiveCamera(34, 16 / 10, 0.1, 50)
  const bag = new DisposeBag()
  const post: PostSettings = { ...BASE_POST }

  let rotor!: Group
  let ball!: Mesh
  let coins!: ParticleBurst
  let shadows!: ContactShadows
  let hall!: Hall
  let neon!: NeonSet
  let loaded = false
  let elapsedSeconds = 0
  let insets = { top: 0, bottom: 0 }
  let lastViewport: Viewport = { width: 1440, height: 900, pixelRatio: 1, portrait: false }

  /** Ball runs counter to the wheel around the rim, then drops into the pocket. */
  const ballState = { deg: 0, radius: BALL_R, y: HUB_Y + 0.055 }
  /** Fades the fret kicks out as the ball settles, so it never rests on a divider. */
  const motion = { bounce: 0 }
  /** Seeded rim position of the ball for this round, so it does not always drop at the top. */
  let landingOffset = 0

  function applyOffset(seed: string | null | undefined) {
    landingOffset = restingBallAngle(seed)
  }

  function setRotor(degrees: number) {
    rotor.rotation.y = -MathUtils.degToRad(degrees + landingOffset)
  }

  function applyBall() {
    // The fret first knocks the ball backwards, then lets it roll on.
    const deflect = fretDeflection(ballState.deg) * motion.bounce
    const rad = MathUtils.degToRad(ballState.deg + deflect)
    const hop = fretBounce(ballState.deg) * motion.bounce
    const phase = fretPhase(ballState.deg)
    const dip = Math.sin(phase * Math.PI * 2) * motion.bounce * 0.035
    const radius = ballState.radius - hop * 0.075
    const y = Math.max(HUB_Y + 0.03, ballState.y + hop * 0.055 + dip)
    ball.position.set(Math.sin(rad) * radius, y, -Math.cos(rad) * radius)
  }

  function restBall() {
    motion.bounce = 0
    ballState.deg = landingOffset
    ballState.radius = 1.02
    ballState.y = HUB_Y + 0.022
    applyBall()
  }

  function build() {
    const s = context.settings
    scene.background = new Color(0x030008)
    scene.fog = new Fog(0x05010d, 10, 26)
    const env = context.environment('table')
    scene.environment = env
    scene.environmentIntensity = 0.55
    scene.add(new HemisphereLight(0x8a7cff, 0x2a0e30, 0.85))

    const floor = bag.track(new ReflectiveFloor({ size: [24, 24], resolution: s.reflectionSize, roughness: 0.14, blur: 0.26, minReflectance: 0.05, specular: 0.08, color: 0x050309 }))
    scene.add(floor)

    hall = buildHall(bag, { envMap: env })
    hall.group.position.set(0, 0, 0.6)
    scene.add(hall.group)

    const lacquer = bag.track(materials.lacquer({ clearcoatRoughness: 0.08, smudge: 0 }))
    const chrome = bag.track(materials.chrome({ roughness: 0.16 }))
    chrome.envMapIntensity = 1.5

    const pedestal = bag.track(new CylinderGeometry(1.42, 1.56, 0.52, 64))
    const base = new Mesh(pedestal, lacquer)
    base.position.y = 0.26
    base.castShadow = true
    scene.add(base)

    const footRing = bag.track(new TorusGeometry(1.46, 0.035, 10, 96).rotateX(Math.PI / 2))
    const footMesh = new Mesh(footRing, chrome)
    footMesh.position.y = 0.48
    scene.add(footMesh)

    rotor = new Group()
    rotor.position.y = HUB_Y
    scene.add(rotor)

    const disc = bag.track(new CircleGeometry(1.18, 128).rotateX(-Math.PI / 2))
    const faceMaterial = bag.track(
      new MeshStandardMaterial({ map: bag.track(rouletteFace()), roughness: 0.34, metalness: 0.12, envMapIntensity: 0.65 }),
    )
    rotor.add(new Mesh(disc, faceMaterial))
    addRouletteDetail(bag, rotor, 1.18)

    const body = bag.track(new CylinderGeometry(1.18, 1.15, 0.1, 96))
    const bodyMesh = new Mesh(body, lacquer)
    bodyMesh.position.y = -0.055
    rotor.add(bodyMesh)

    const spindle = bag.track(new CylinderGeometry(0.065, 0.075, 0.06, 24))
    const spindleMesh = new Mesh(spindle, chrome)
    spindleMesh.position.y = 0.05
    rotor.add(spindleMesh)

    const rim = bag.track(new TorusGeometry(1.25, 0.075, 12, 96).rotateX(Math.PI / 2))
    const rimMesh = new Mesh(rim, chrome)
    rimMesh.position.y = HUB_Y
    rimMesh.castShadow = true
    scene.add(rimMesh)

    const innerRim = bag.track(new TorusGeometry(1.2, 0.014, 8, 96).rotateX(Math.PI / 2))
    const innerMesh = new Mesh(innerRim, chrome)
    innerMesh.position.y = HUB_Y + 0.045
    scene.add(innerMesh)

    const ballGeometry = bag.track(new SphereGeometry(0.055, 20, 14))
    const ballMaterial = bag.track(materials.chrome({ roughness: 0.06 }))
    ballMaterial.envMapIntensity = 1.9
    ball = new Mesh(ballGeometry, ballMaterial)
    scene.add(ball)

    // Neon: the room's own tubes, a magenta halo under the rim, a cyan line on the foot.
    const room: NeonStroke[] = hall.strokes.map((stroke) => ({ ...stroke, points: stroke.points?.map((p) => (Array.isArray(p) ? ([p[0], p[1], p[2] + 0.6] as const) : p)) }))
    neon = new NeonSet(bag, [
      ...room,
      { points: ring(1.34, HUB_Y - 0.09), closed: true, smooth: true, radius: 0.014, color: palette.studioMagenta, intensity: 5, group: 1 },
      { points: ring(1.57, 0.05), closed: true, smooth: true, radius: 0.012, color: palette.studioCyan, intensity: 4.5, group: 1 },
    ])
    neon.setGroup(NEON_ROOM, 0.35)
    neon.setGroup(1, 0.7)
    scene.add(neon)

    // Light: a cool key from above, magenta and cyan rims.
    const key = keyLight(s, { position: [1.4, 6.2, 4.2], target: [0, 0.8, 0], intensity: 70, angle: 0.48, penumbra: 0.85, near: 2, far: 15, color: 0xe2d8ff })
    scene.add(key, key.target)
    bag.track(key)
    scene.add(
      areaLight({ position: [-2.8, 2.2, -0.6], target: [0, 0.9, 0], width: 0.35, height: 2.4, color: palette.studioMagenta, intensity: 5 }),
      areaLight({ position: [2.8, 2.2, -0.6], target: [0, 0.9, 0], width: 0.35, height: 2.4, color: palette.studioCyan, intensity: 5 }),
    )

    shadows = bag.track(new ContactShadows({ size: [3.6, 3.6], resolution: s.contactShadowSize, height: 1.2, blur: 3, darkness: 1.3, opacity: 0.85 }))
    shadows.position.y = 0.004
    scene.add(shadows)

    const coinMaterial = bag.track(materials.polishedBrass({ roughness: 0.18 }))
    coinMaterial.emissive = color(palette.gold)
    coinMaterial.emissiveIntensity = 0.45
    coins = bag.track(new ParticleBurst({ kind: 'coins', count: Math.round(160 * s.particleScale), material: coinMaterial }))
    scene.add(coins)

    applyOffset(null)
    setRotor(0)
    restBall()
    loaded = true
  }

  // ------------------------------------------------------------------ presenter

  function spinTimeline(event: Extract<RouletteEvent, { type: 'spin' }>): Timeline {
    const duration = event.spin.durationMs / 1000
    const clock = { ms: 0 }
    const tl = createTimeline()
    tl.fromTo(
      clock,
      { ms: 0 },
      { ms: event.spin.durationMs, duration, ease: 'none', onUpdate: () => setRotor(wheelAngle(event.spin, clock.ms)) },
      0,
    )
    // The ball is launched against the wheel's direction, runs the rim with a
    // tiny vertical chatter, then leaves it and drops/bounces into the pocket.
    // Four whole turns end at the seeded landing place (mod 360).
    ballState.deg = landingOffset
    ballState.radius = BALL_R
    ballState.y = HUB_Y + 0.055
    motion.bounce = 1
    // Keep the wall kicks alive while the ball circulates; fade only at the drop.
    tl.to(motion, { bounce: 0.4, duration: duration * 0.72, ease: 'power1.out' }, 0)
    tl.to(motion, { bounce: 0, duration: duration * 0.14, ease: 'power2.in' }, duration * 0.72)
    tl.to(ballState, {
      deg: landingOffset - 1440,
      duration: duration * 0.86,
      ease: 'power3.out',
      onUpdate: applyBall,
    }, 0)
    tl.to(ballState, { radius: 1.02, y: HUB_Y + 0.022, duration: duration * 0.14, ease: 'power2.in', onUpdate: applyBall }, duration * 0.86)
    tl.to(ballState, { y: HUB_Y + 0.062, duration: 0.1, ease: 'power2.out', yoyo: true, repeat: 1, onUpdate: applyBall }, duration * 0.95)
    // Roulette is a ball clicking round the rim, not the Crazy Time bearing: no
    // looping air bed. Quiet ticks that thin out and fade as the wheel settles.
    for (let t = 0.4; t < duration - 0.3; t += 0.52) {
      const fade = 1 - t / duration
      tl.call(() => sfx.play('wheel-tick', { volume: 0.12 + 0.26 * fade, rate: 0.94 + 0.09 * fade }), [], t)
    }
    tl.call(() => sfx.play('coin', { volume: 0.4 }), [], duration - 0.04)
    return tl
  }

  async function play(event: RouletteEvent, options: PlayOptions): Promise<void> {
    if (!loaded) return
    if (event.type === 'spin') {
      applyOffset(event.roundId)
      await playTimeline(spinTimeline(event), options)
      setRotor(event.spin.toAngle)
      restBall()
      return
    }
    if (event.won > 0) {
      coins.emit({
        origin: [0, HUB_Y + 0.35, 0],
        spread: 0.9,
        speed: [1.1, 2.7],
        life: 1.7,
        stagger: 0.3,
        count: event.tier === 'huge' ? undefined : 80,
        seed: event.roundId,
        time: elapsedSeconds,
      })
      sfx.play(event.tier === 'huge' ? 'win-huge' : event.tier === 'big' ? 'win-big' : 'win-small')
    }
    await wait(TIMING.payoutMs, options.signal)
  }

  function sync(snapshot: RouletteSnapshot) {
    if (!loaded) return
    applyOffset(snapshot.roundId)
    setRotor(snapshot.angle)
    restBall()
    coins.stop()
  }

  function layout(viewport: Viewport) {
    lastViewport = viewport
    const { width, height } = viewport
    const aspect = width / Math.max(1, height)
    // The wheel fills whatever band the HUD leaves: large while the felt is
    // folded away for a spin, smaller while the betting table is on screen.
    const free = Math.max(aspect < 0.85 ? 260 : 320, height - insets.top - insets.bottom)
    const tan = Math.tan(MathUtils.degToRad(camera.fov / 2))
    const forHeight = (WHEEL_TALL * height) / (2 * tan * free)
    const forWidth = WHEEL_WIDE / (2 * tan * aspect)
    const distance = MathUtils.clamp(Math.max(forHeight, forWidth), 4.6, 15)
    camera.position.copy(VIEW).multiplyScalar(distance).add(AIM)
    camera.lookAt(AIM)
    camera.aspect = aspect
    // Slide the picture so the wheel sits in the middle of that band.
    const centre = Math.min(height - free / 2, insets.top + free / 2)
    camera.setViewOffset(width, height, 0, height / 2 - centre, width, height)
    camera.updateProjectionMatrix()
    context.invalidate()
  }

  return {
    scene,
    camera,
    post,
    load: async () => {
      // Jost paints the pocket numbers and the hub; load it before drawing them.
      await Promise.all(['600 60px "Jost Variable"', 'italic 700 60px "Jost Variable"'].map((font) => document.fonts?.load(font).catch(() => undefined)))
      build()
    },
    sync,
    play,
    update(_dt, elapsed) {
      elapsedSeconds = elapsed
      coins?.update(elapsed)
      const time = context.reducedMotion ? 0 : elapsed
      hall?.update(time)
      neon?.update(time)
    },
    layout,
    setInsets(next) {
      insets = next
      if (loaded) layout(lastViewport)
    },
    setQuality() {
      // The scene is built at the tier chosen on mount, like the other rooms.
    },
    dispose() {
      bag.dispose()
    },
  }
}
