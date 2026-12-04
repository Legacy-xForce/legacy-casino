/**
 * /lab material study: lacquer, brass, felt, leather, smoked glass, chrome,
 * a glossy floor, LEDs, bulbs, a beam and particles, through the full
 * pipeline. It is also the reference GameScene: every engine helper is used
 * here the way a game scene should use it.
 *
 * Everything animates from `elapsed`, so ?t=<seconds> renders a frozen,
 * deterministic frame for screenshots.
 */
import {
  CircleGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Fog,
  Group,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type RectAreaLight,
  type SpotLight,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { GameScene, PostSettings, QualityTier, StageContext, Viewport } from '../core/types'
import { CameraRig, fitDistance } from '../core/camera'
import { AssetLoader } from '../core/assets'
import { DisposeBag, disposeObject } from '../core/dispose'
import { createRng } from '../core/rng'
import { palette } from './palette'
import * as materials from './materials'
import { ReflectiveFloor } from './reflector'
import { ContactShadows } from './contactShadows'
import { applyShadowQuality, areaLight, keyLight } from './lights'
import { textTexture } from './textures'
import { GlowTube, LedPanel, ledColumnsFor, LightBeam, MarqueeBulbs, ParticleBurst } from '../fx'

export interface LabParams {
  environmentIntensity: number
  keyIntensity: number
  rimIntensity: number
  beam: number
  floorMirror: number
  floorBlur: number
  bulbs: number
  bursts: boolean
  labels: boolean
}

export interface LabScene extends GameScene<null, null> {
  params: LabParams
  /** Apply params after editing them. */
  refresh(): void
  /** Fire a coin (or confetti) burst now. */
  burst(kind: 'coins' | 'confetti'): void
}

const PLINTH_TOP = 0.5
const BURST_EVERY = 7

export function createLabScene(context: StageContext): LabScene {
  const scene = new Scene()
  const camera = new PerspectiveCamera(30, 16 / 9, 0.1, 60)
  const rig = new CameraRig(camera, context)
  const bag = new DisposeBag()
  const assets = new AssetLoader()
  let elapsedNow = 0
  let lastBurst = -1

  const params: LabParams = {
    environmentIntensity: 0.9,
    keyIntensity: 70,
    rimIntensity: 7,
    beam: 0.14,
    floorMirror: 1,
    floorBlur: 0.55,
    bulbs: 0.65,
    bursts: true,
    labels: true,
  }

  const post: PostSettings = {
    exposure: 1.05,
    bloomIntensity: 0.9,
    bloomThreshold: 1.05,
    bloomRadius: 0.72,
    aoRadius: 0.45,
    aoIntensity: 2.4,
    vignette: 0.5,
    focusDistance: 4.7,
    focusRange: 2.2,
    bokehScale: 1.4,
    grain: 0.03,
    contrast: 1.08,
    saturation: 1.04,
  }

  // Filled in load().
  let floor!: ReflectiveFloor
  let shadows!: ContactShadows
  let key!: SpotLight
  let rim!: RectAreaLight
  let beam!: LightBeam
  let bulbs!: MarqueeBulbs
  let ledStrip!: LedPanel
  let neon!: GlowTube
  let coins!: ParticleBurst
  let confetti!: ParticleBurst
  let medallion!: Group
  const anchorPoints: { id: string; position: Vector3 }[] = []
  let portrait = false

  function build() {
    const s = context.settings
    scene.background = new Color(0x020202)
    scene.fog = new Fog(0x020202, 7.5, 17)
    scene.environment = context.environment('slots')
    scene.environmentIntensity = params.environmentIntensity

    // --- Floor and room
    floor = bag.track(
      new ReflectiveFloor({ size: [36, 36], resolution: s.reflectionSize, roughness: 0.3, blur: params.floorBlur, specular: 0.08 }),
    )
    scene.add(floor)

    const wallMaterial = bag.track(materials.lacquer({ color: 0x080706, clearcoatRoughness: 0.2, repeat: 3 }))
    wallMaterial.roughness = 0.6
    const wall = new Mesh(bag.track(new PlaneGeometry(16, 7)), wallMaterial)
    wall.position.set(0, 3.5, -2.1)
    wall.receiveShadow = true
    scene.add(wall)

    // --- Art Deco fan on the wall: brushed brass rays, hub, marquee bulbs.
    const fan = new Group()
    fan.position.set(0, PLINTH_TOP - 0.05, -2.06)
    const R = 1.75
    const rays: BufferGeometry[] = []
    const rayCount = 17
    for (let i = 0; i < rayCount; i += 1) {
      const a = (Math.PI * (i + 0.5)) / rayCount
      const long = i % 2 === 0
      const r0 = 0.48
      const r1 = long ? R : R * 0.8
      const half = long ? 0.034 : 0.026
      const shape = new Shape()
      shape.moveTo(Math.cos(a - half * 0.35) * r0, Math.sin(a - half * 0.35) * r0)
      shape.lineTo(Math.cos(a - half) * r1, Math.sin(a - half) * r1)
      shape.lineTo(Math.cos(a + half) * r1, Math.sin(a + half) * r1)
      shape.lineTo(Math.cos(a + half * 0.35) * r0, Math.sin(a + half * 0.35) * r0)
      shape.closePath()
      rays.push(new ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 2 }))
    }
    const hubShape = new Shape()
    hubShape.absarc(0, 0, 0.4, 0, Math.PI, false)
    hubShape.closePath()
    rays.push(
      new ExtrudeGeometry(hubShape, {
        depth: 0.03,
        bevelEnabled: true,
        bevelThickness: 0.01,
        bevelSize: 0.01,
        bevelSegments: 3,
        curveSegments: 48,
      }),
    )
    const fanGeometry = bag.track(mergeGeometries(rays)!)
    rays.forEach((g) => g.dispose())
    // UVs span the fan's bounding square, so the radial brush map is centred on the hub.
    const pos = fanGeometry.getAttribute('position')
    const uv = fanGeometry.getAttribute('uv')
    for (let i = 0; i < pos.count; i += 1) uv.setXY(i, pos.getX(i) / (2 * R) + 0.5, pos.getY(i) / (2 * R) + 0.5)
    uv.needsUpdate = true
    const fanMaterial = bag.track(materials.brass({ brushed: 'linear', repeat: 3, roughness: 0.26, anisotropy: 0.6 }))
    const fanMesh = new Mesh(fanGeometry, fanMaterial)
    fanMesh.castShadow = true
    fanMesh.receiveShadow = true
    fan.add(fanMesh)
    const bulbPoints: [number, number, number][] = []
    const bulbCount = 25
    for (let i = 0; i < bulbCount; i += 1) {
      const a = (Math.PI * i) / (bulbCount - 1)
      bulbPoints.push([Math.cos(a) * (R + 0.14), Math.sin(a) * (R + 0.14), 0.05])
    }
    bulbs = bag.track(new MarqueeBulbs({ points: bulbPoints, radius: 0.018, intensity: 6, chasePeriod: 5, chaseHz: 0.6, floor: 0.2 }))
    bulbs.chase = params.bulbs
    fan.add(bulbs)
    scene.add(fan)

    // --- Plinth: black lacquer on a recessed toe-kick with a neon under-light.
    const lacquer = bag.track(materials.lacquer())
    const plinth = new Mesh(bag.track(new RoundedBoxGeometry(4.4, PLINTH_TOP - 0.07, 1.25, 4, 0.025)), lacquer)
    plinth.position.y = 0.07 + (PLINTH_TOP - 0.07) / 2
    plinth.castShadow = true
    plinth.receiveShadow = true
    scene.add(plinth)
    const kick = new Mesh(bag.track(new RoundedBoxGeometry(4.25, 0.08, 1.1, 2, 0.01)), bag.track(materials.matte({ color: 0x050505 })))
    kick.position.y = 0.04
    scene.add(kick)
    // A brass band just under the top edge (it stands 5 mm proud of the faces).
    const trim = new Mesh(
      bag.track(new RoundedBoxGeometry(4.41, 0.016, 1.26, 2, 0.006)),
      bag.track(materials.brass({ brushed: 'linear', repeat: 6, roughness: 0.3 })),
    )
    trim.position.y = PLINTH_TOP - 0.035
    scene.add(trim)
    neon = bag.track(
      new GlowTube({
        points: [
          [-2.08, 0.03, 0.56],
          [2.08, 0.03, 0.56],
        ],
        radius: 0.004,
        color: palette.bulb,
        intensity: 1.1,
        segments: 8,
      }),
    )
    scene.add(neon)

    // LED marquee inset in the plinth's front face.
    const ledSource = bag.track(
      textTexture('THE LEGACY CLUB   ·   AFTER HOURS   ·   ', {
        width: 'fit',
        height: 40,
        font: '500 30px "Jost Variable", "Inter", system-ui, sans-serif',
      }),
    )
    // Cells are square: columns follow the panel aspect; the source repeats across it.
    const ledRows = 14
    const ledColumns = Math.round((2.6 / 0.13) * ledRows)
    ledStrip = bag.track(
      new LedPanel({
        width: 2.6,
        height: 0.13,
        columns: ledColumns,
        rows: ledRows,
        source: ledSource,
        sourceColumns: ledColumnsFor(ledSource, ledRows),
        intensity: 2.4,
        scroll: 6,
        color: palette.bulb,
      }),
    )
    ledStrip.position.set(0, 0.29, 0.626)
    scene.add(ledStrip)
    const ledBezel = new Mesh(
      bag.track(new RoundedBoxGeometry(2.7, 0.19, 0.01, 2, 0.004)),
      bag.track(materials.smokedGlass({ opacity: 0.5 })),
    )
    ledBezel.position.set(0, 0.29, 0.631)
    scene.add(ledBezel)

    // --- 1. Smoked glass block with a chrome sphere inside.
    const glass = new Mesh(
      bag.track(new RoundedBoxGeometry(0.62, 0.62, 0.62, 5, 0.035)),
      bag.track(materials.smokedGlass({ opacity: 0.28 })),
    )
    glass.position.set(-1.5, PLINTH_TOP + 0.31, 0.05)
    glass.rotation.y = 0.5
    glass.renderOrder = 2
    scene.add(glass)
    const chromeBall = new Mesh(bag.track(new SphereGeometry(0.15, 64, 32)), bag.track(materials.chrome()))
    chromeBall.position.copy(glass.position)
    chromeBall.castShadow = true
    scene.add(chromeBall)
    anchorPoints.push({ id: 'glass', position: new Vector3(-1.5, 0.0, 0.95) })

    // --- 2. A small felt table: lacquer base, felt, leather rail, brass bead, coin stacks.
    const table = new Group()
    table.position.set(-0.45, PLINTH_TOP, 0.05)
    const base = new Mesh(bag.track(new CylinderGeometry(0.5, 0.52, 0.07, 96)), lacquer)
    base.position.y = 0.035
    base.castShadow = true
    base.receiveShadow = true
    const feltTop = new Mesh(bag.track(new CircleGeometry(0.43, 96)), bag.track(materials.felt({ repeat: 2 })))
    feltTop.rotation.x = -Math.PI / 2
    feltTop.position.y = 0.071
    feltTop.receiveShadow = true
    const rail = new Mesh(bag.track(new TorusGeometry(0.455, 0.05, 32, 128)), bag.track(materials.leather({ repeat: 1 })))
    rail.rotation.x = -Math.PI / 2
    rail.scale.z = 0.8
    rail.position.y = 0.09
    rail.castShadow = true
    rail.receiveShadow = true
    const bead = new Mesh(bag.track(new TorusGeometry(0.408, 0.006, 12, 128)), bag.track(materials.polishedBrass()))
    bead.rotation.x = -Math.PI / 2
    bead.position.y = 0.074
    table.add(base, feltTop, rail, bead)
    const coinGeometry = bag.track(new CylinderGeometry(0.055, 0.055, 0.011, 48))
    const coinMaterial = bag.track(materials.polishedBrass({ roughness: 0.2 }))
    const rng = createRng('lab-coins')
    for (const [cx, cz, n] of [
      [0.08, 0.05, 7],
      [-0.12, -0.08, 4],
      [0.02, -0.17, 2],
    ] as const) {
      for (let i = 0; i < n; i += 1) {
        const coin = new Mesh(coinGeometry, coinMaterial)
        coin.position.set(cx + rng.range(-0.004, 0.004), 0.077 + i * 0.0115, cz + rng.range(-0.004, 0.004))
        coin.rotation.y = rng.range(0, Math.PI)
        coin.castShadow = true
        coin.receiveShadow = true
        table.add(coin)
      }
    }
    scene.add(table)
    anchorPoints.push({ id: 'felt', position: new Vector3(-0.45, 0.0, 0.95) })

    // --- 3. Piano lacquer sphere on a polished brass ring.
    const sphere = new Mesh(bag.track(new SphereGeometry(0.27, 96, 48)), bag.track(materials.lacquer({ clearcoatRoughness: 0.04 })))
    sphere.position.set(0.55, PLINTH_TOP + 0.27 + 0.012, 0.05)
    sphere.castShadow = true
    sphere.receiveShadow = true
    const ring = new Mesh(bag.track(new TorusGeometry(0.11, 0.014, 16, 96)), bag.track(materials.polishedBrass()))
    ring.rotation.x = -Math.PI / 2
    ring.position.set(0.55, PLINTH_TOP + 0.012, 0.05)
    ring.castShadow = true
    scene.add(sphere, ring)
    anchorPoints.push({ id: 'lacquer', position: new Vector3(0.55, 0.0, 0.95) })

    // --- 4. Brushed brass medallion (radial brushing on the faces) in a lacquer cradle.
    medallion = new Group()
    medallion.position.set(1.5, PLINTH_TOP + 0.36, 0.0)
    const disc = new Mesh(bag.track(new CylinderGeometry(0.3, 0.3, 0.045, 128, 1)), [
      bag.track(materials.brass({ brushed: 'linear', repeat: 8, roughness: 0.28 })) as Material,
      bag.track(materials.brass({ brushed: 'radial', roughness: 0.3, anisotropy: 0.9 })) as Material,
      bag.track(materials.brass({ brushed: 'radial', roughness: 0.3, anisotropy: 0.9 })) as Material,
    ])
    disc.rotation.x = Math.PI / 2
    disc.castShadow = true
    disc.receiveShadow = true
    const inlay = new Mesh(bag.track(new TorusGeometry(0.24, 0.006, 12, 128)), bag.track(materials.polishedBrass({ roughness: 0.1 })))
    inlay.position.z = 0.024
    medallion.add(disc, inlay)
    scene.add(medallion)
    const cradle = new Mesh(bag.track(new RoundedBoxGeometry(0.34, 0.08, 0.16, 3, 0.02)), lacquer)
    cradle.position.set(1.5, PLINTH_TOP + 0.04, 0.0)
    cradle.castShadow = true
    cradle.receiveShadow = true
    scene.add(cradle)
    anchorPoints.push({ id: 'brass', position: new Vector3(1.5, 0.0, 0.95) })

    // --- Light: warm key pool over the felt, cool rim strip behind, beam.
    key = keyLight(s, {
      position: [-0.3, 4.4, 1.4],
      target: [-0.3, PLINTH_TOP, 0],
      intensity: params.keyIntensity,
      angle: 0.62,
      penumbra: 0.9,
      near: 2,
      far: 8,
    })
    scene.add(key, key.target)
    rim = areaLight({ position: [0, 2.6, -1.4], target: [0, 0.4, 0.6], width: 5, height: 0.25, intensity: params.rimIntensity })
    scene.add(rim)
    beam = bag.track(new LightBeam({ length: 4.6, radius: 1.05, sourceRadius: 0.08, intensity: params.beam, color: palette.keyWarm }))
    beam.aim([-0.3, 4.4, 1.4], [-0.38, 0, -0.35])
    scene.add(beam)

    // --- Soft contact shadows on the plinth top (static: rendered once).
    shadows = bag.track(
      new ContactShadows({ size: [4.4, 1.25], resolution: s.contactShadowSize * 2, height: 0.6, blur: 2.5, darkness: 1.6, opacity: 0.9 }),
    )
    shadows.position.y = PLINTH_TOP + 0.001
    scene.add(shadows)
    const floorShadows = bag.track(
      new ContactShadows({ size: [6, 3], resolution: s.contactShadowSize, height: 0.6, blur: 4, darkness: 1.2, opacity: 0.8 }),
    )
    floorShadows.position.y = 0.002
    scene.add(floorShadows)

    // --- Particles.
    coins = bag.track(new ParticleBurst({ kind: 'coins', count: Math.round(140 * s.particleScale) }))
    confetti = bag.track(new ParticleBurst({ kind: 'confetti', count: Math.round(420 * s.particleScale) }))
    scene.add(coins, confetti)

    rig.set({ position: [0, 1.2, 4.9], target: [0, 0.62, 0], fov: 30 })
    rig.parallax = 0.03
  }

  function burst(kind: 'coins' | 'confetti', at = elapsedNow, seed: string | number = `lab:${at}`) {
    const origin: [number, number, number] = [-0.45, PLINTH_TOP + 0.15, 0.05]
    if (kind === 'coins') coins.emit({ origin, time: at, seed, speed: [2.6, 4.8], spread: 0.42 })
    else confetti.emit({ origin: [-0.45, PLINTH_TOP + 0.3, 0.1], time: at, seed, speed: [3, 6], spread: 0.65 })
  }

  function refresh() {
    scene.environmentIntensity = params.environmentIntensity
    key.intensity = params.keyIntensity
    rim.intensity = params.rimIntensity
    beam.intensity = params.beam
    floor.mirror = params.floorMirror
    floor.blur = params.floorBlur
    bulbs.chase = params.bulbs
    if (!params.bursts) {
      coins.stop()
      confetti.stop()
    }
    context.setAnchors(params.labels && !portrait ? anchorPoints : [])
    context.invalidate()
  }

  return {
    scene,
    camera,
    post,
    params,
    refresh,
    burst: (kind) => burst(kind),

    async load(onProgress) {
      const loader = new AssetLoader(onProgress)
      // Procedural textures are generated lazily by the materials; count the build as work.
      await loader.run(() => build(), 3)
      refresh()
    },

    sync() {
      // The lab has no game state.
    },

    async play() {},

    update(dt, elapsed) {
      elapsedNow = elapsed
      rig.update(dt, elapsed)
      // Medallion sways slowly so its anisotropic highlight travels.
      medallion.rotation.y = -0.35 + Math.sin(elapsed * 0.35) * 0.32
      bulbs.update(elapsed)
      ledStrip.update(elapsed)
      beam.update(elapsed)
      neon.update(elapsed)
      if (params.bursts) {
        // Deterministic schedule: burst k fires at 1.5 + 7k seconds.
        const k = Math.floor((elapsed - 1.5) / BURST_EVERY)
        if (k >= 0 && k !== lastBurst) {
          lastBurst = k
          const at = 1.5 + k * BURST_EVERY
          burst(k % 3 === 2 ? 'confetti' : 'coins', at, `lab:${k}`)
        }
      }
      coins.update(elapsed)
      confetti.update(elapsed)
    },

    layout(viewport: Viewport) {
      const aspect = viewport.width / viewport.height
      const fov = viewport.portrait ? 40 : 30
      // Portrait frames the four objects (the plinth ends may crop) from a little higher.
      const distance = Math.max(5, fitDistance(viewport.portrait ? 3.7 : 5.4, 2.2, fov, aspect, 0.04))
      const target = new Vector3(0, viewport.portrait ? 0.85 : 0.72, 0)
      const position = new Vector3(0, viewport.portrait ? 0.3 : 0.2, 1).normalize().multiplyScalar(distance).add(target)
      rig.set({ position, target, fov })
      // Labels would overlap on narrow screens.
      if (portrait !== viewport.portrait) {
        portrait = viewport.portrait
        refresh()
      }
      post.focusDistance = camera.position.distanceTo(new Vector3(-0.45, 0.6, 0.05))
    },

    setQuality(_tier: QualityTier) {
      const s = context.settings
      floor.setResolution(s.reflectionSize)
      applyShadowQuality(key, s)
      shadows.setResolution(s.contactShadowSize * 2)
    },

    dispose() {
      rig.dispose()
      scene.remove(...scene.children)
      bag.dispose()
      assets.dispose()
      disposeObject(scene)
      context.setAnchors([])
    },
  }
}
