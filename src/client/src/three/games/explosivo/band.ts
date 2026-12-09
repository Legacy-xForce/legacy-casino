/**
 * The skeleton band under the reels: five headless musicians on barrels, one per
 * column (guitar, maracas, jarana, violin, trumpet), so each stack of skulls
 * reads as sitting on a pair of bony shoulders. Built from primitives (ASSETS.md).
 *
 * All five are ONE skinned mesh with one geometry group per finish (matte and
 * polished), so the whole band costs two draw calls. Every part is rigidly bound
 * to a single bone; the barrels hang off a bone that never moves.
 *
 * The scene only tweens each player's `cheer` (0..1) and `hop` (whole numbers are
 * at rest), so timelines stay seekable; the idle groove comes from the clock.
 */
import {
  Bone,
  BufferAttribute,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Shape,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { DisposeBag } from '@/three/core'

export interface Player {
  /** 0 = grooving, 1 = playing flat out. */
  cheer: number
  /** Each whole unit is one jump. */
  hop: number
}

export interface Band {
  group: Group
  players: Player[]
  /** `still` holds the rest pose (reduced motion). `party` 0..1 is the free-spins mood. */
  update(elapsed: number, party: number, still: boolean): void
  /** Everyone back to rest. */
  reset(): void
}

/** Barrel foot to the top of the neck, in the band's own units (the group scales to fit). */
export const BAND_HEIGHT = 0.61

type Instrument = 'guitar' | 'maracas' | 'jarana' | 'violin' | 'trumpet'

/** Left to right. */
const LINE_UP: readonly Instrument[] = ['guitar', 'maracas', 'jarana', 'violin', 'trumpet']

const BONE = 0xf4e8d2
const BONE_SHADE = 0xd3bd98
const INK = 0x1a0a10
const BRASS = 0xf6c44e
const WOOD = 0xc0621c
const WOOD_PALE = 0xe0983c
const WOOD_DARK = 0x4a1e08
const BARREL = 0x6a2a62
const BARREL_DARK = 0x3a1440
const HOOP = 0x7a6a9a
const RED = 0xd81f3a
const GOLD = 0xffc62e
const TEAL = 0x17b0a8

// Bone indices within one player.
const BASE = 0
const BODY = 1
const TORSO = 2
const ARM_L = 3
const FORE_L = 4
const ARM_R = 5
const FORE_R = 6
const BONES = 7

type V = readonly [number, number, number]

const SHOULDER_Y = 0.535
/** Where each arm's elbow rests (left, right). */
const ELBOWS: Record<Instrument, readonly [V, V]> = {
  guitar: [
    [-0.09, 0.475, 0.02],
    [0.088, 0.455, 0.03],
  ],
  maracas: [
    [-0.092, 0.462, 0.025],
    [0.092, 0.462, 0.025],
  ],
  jarana: [
    [-0.086, 0.448, 0.03],
    [0.09, 0.468, 0.025],
  ],
  violin: [
    [-0.086, 0.445, 0.03],
    [0.095, 0.49, 0.025],
  ],
  trumpet: [
    [-0.07, 0.45, 0.04],
    [0.094, 0.465, 0.03],
  ],
}

/** Where each instrument puts the hands (left, right). */
const HANDS: Record<Instrument, readonly [V, V]> = {
  guitar: [
    [-0.082, 0.5, 0.075],
    [0.03, 0.41, 0.092],
  ],
  maracas: [
    [-0.066, 0.44, 0.085],
    [0.066, 0.44, 0.085],
  ],
  jarana: [
    [-0.026, 0.408, 0.09],
    [0.075, 0.49, 0.075],
  ],
  violin: [
    [-0.045, 0.452, 0.09],
    [0.082, 0.545, 0.07],
  ],
  trumpet: [
    [0.012, 0.495, 0.085],
    [0.048, 0.505, 0.09],
  ],
}

/** Joint positions in the bind pose (player space, +z toward the viewer). */
function joints(instrument: Instrument): { at: V; parent: number }[] {
  const [elbowL, elbowR] = ELBOWS[instrument]
  return [
    { at: [0, 0, 0], parent: -1 },
    { at: [0, 0.3, 0], parent: BASE },
    { at: [0, 0.36, 0], parent: BODY },
    { at: [-0.055, SHOULDER_Y, 0], parent: TORSO },
    { at: elbowL, parent: ARM_L },
    { at: [0.055, SHOULDER_Y, 0], parent: TORSO },
    { at: elbowR, parent: ARM_R },
  ]
}

type Finish = 0 | 1

/** Collects painted, bone-bound geometry per finish. */
class Parts {
  readonly buckets: BufferGeometry[][] = [[], []]
  private offset = 0
  private x = 0
  private readonly tint = new Color()
  private readonly matrix = new Matrix4()
  private readonly rotation = new Quaternion()
  private readonly unit = new Vector3(1, 1, 1)

  player(index: number, x: number) {
    this.offset = index * BONES
    this.x = x
  }

  add(
    geometry: BufferGeometry,
    colour: number,
    bone: number,
    position: V = [0, 0, 0],
    options: { finish?: Finish; euler?: V; scale?: V } = {},
  ) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    if (g !== geometry) geometry.dispose()
    const [rx, ry, rz] = options.euler ?? [0, 0, 0]
    this.rotation.setFromEuler(new Euler(rx, ry, rz))
    this.unit.set(...(options.scale ?? [1, 1, 1]))
    this.matrix.compose(new Vector3(this.x + position[0], position[1], position[2]), this.rotation, this.unit)
    g.applyMatrix4(this.matrix)
    g.deleteAttribute('uv')
    const count = g.getAttribute('position').count
    const colours = new Float32Array(count * 3)
    const index = new Uint16Array(count * 4)
    const weight = new Float32Array(count * 4)
    this.tint.setHex(colour)
    for (let i = 0; i < count; i += 1) {
      this.tint.toArray(colours, i * 3)
      index[i * 4] = this.offset + bone
      weight[i * 4] = 1
    }
    g.setAttribute('color', new BufferAttribute(colours, 3))
    g.setAttribute('skinIndex', new BufferAttribute(index, 4))
    g.setAttribute('skinWeight', new BufferAttribute(weight, 4))
    this.buckets[options.finish ?? 0]!.push(g)
  }

  /** A round limb between two points. */
  limb(from: V, to: V, radius: number, colour: number, bone: number, finish: Finish = 0) {
    const a = new Vector3(...from)
    const b = new Vector3(...to)
    const length = a.distanceTo(b)
    const geometry = new CapsuleGeometry(radius, length, 2, 8)
    geometry.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize()))
    const mid = a.add(b).multiplyScalar(0.5)
    this.add(geometry, colour, bone, [mid.x, mid.y, mid.z], { finish })
  }
}

const ball = (r: number, w = 12, h = 9) => new SphereGeometry(r, w, h)
const rod = (top: number, bottom: number, height: number, sides = 12) => new CylinderGeometry(top, bottom, height, sides)

function barrel(parts: Parts) {
  const profile = [
    new Vector2(0.001, 0),
    new Vector2(0.056, 0),
    new Vector2(0.069, 0.04),
    new Vector2(0.074, 0.083),
    new Vector2(0.069, 0.126),
    new Vector2(0.058, 0.162),
    new Vector2(0.05, 0.165),
    new Vector2(0.05, 0.157),
    new Vector2(0.001, 0.157),
  ]
  parts.add(new LatheGeometry(profile, 22), BARREL, BASE)
  // Stave seams on the front, then the iron hoops.
  for (let i = -3; i <= 3; i += 1) {
    const a = i * 0.4
    for (const [from, to] of [
      [
        [0.057, 0.006],
        [0.0745, 0.083],
      ],
      [
        [0.0745, 0.083],
        [0.059, 0.159],
      ],
    ] as const) {
      parts.limb(
        [Math.sin(a) * from[0], from[1], Math.cos(a) * from[0]],
        [Math.sin(a) * to[0], to[1], Math.cos(a) * to[0]],
        0.0016,
        BARREL_DARK,
        BASE,
      )
    }
  }
  for (const [y, r] of [
    [0.022, 0.0645],
    [0.058, 0.0735],
    [0.116, 0.0725],
    [0.15, 0.0625],
  ] as const) {
    parts.add(new TorusGeometry(r, 0.0036, 5, 30), HOOP, BASE, [0, y, 0], { euler: [Math.PI / 2, 0, 0], finish: 1 })
  }
}

/** A bare skeleton from the neck down, standing on its barrel. */
function skeleton(parts: Parts, instrument: Instrument, index: number) {
  // Feet, legs (one knee cocked, alternating) and knobbly joints.
  const lead = index % 2 ? -1 : 1
  for (const side of [-1, 1]) {
    const bent = side === lead
    const hip: V = [side * 0.024, 0.305, 0]
    const knee: V = [side * (bent ? 0.058 : 0.036), 0.235, bent ? 0.034 : 0.006]
    const ankle: V = [side * 0.036, 0.178, bent ? 0.012 : 0.002]
    parts.limb(hip, knee, 0.0075, BONE, BODY)
    parts.limb(knee, ankle, 0.0062, BONE, BODY)
    parts.add(ball(0.011), BONE, BODY, [...knee])
    parts.add(ball(0.0125), BONE, BODY, [ankle[0] + side * 0.006, 0.171, ankle[2] + 0.014], { scale: [1.1, 0.6, 1.8] })
    // Pelvis wing and hip joint.
    parts.add(ball(0.02), BONE, BODY, [side * 0.019, 0.322, 0], { scale: [1.05, 0.85, 0.5], euler: [0, 0, side * 0.5] })
    parts.add(ball(0.0105), BONE_SHADE, BODY, [...hip])
  }
  parts.add(ball(0.013), BONE_SHADE, BODY, [0, 0.31, 0.006], { scale: [1, 0.8, 0.8] })

  // Spine as a string of vertebrae, up to the neck that carries the skulls.
  for (let y = 0.34; y <= 0.605; y += 0.019)
    parts.add(ball(0.0092, 10, 7), y > 0.55 ? BONE : BONE_SHADE, y < 0.4 ? BODY : TORSO, [0, y, -0.006], { scale: [1.2, 0.75, 1] })
  // Ribcage: hoops open at the back, narrowing downwards, joined at the sternum.
  for (let i = 0; i < 5; i += 1) {
    const w = [0.03, 0.038, 0.044, 0.046, 0.038][i]!
    const y = 0.418 + i * 0.026
    parts.add(new TorusGeometry(w, 0.0044, 5, 22, Math.PI * 1.35), BONE, TORSO, [0, y, 0.002], {
      euler: [Math.PI / 2 + 0.22, 0, -Math.PI * 0.175],
      scale: [1, 0.72, 1],
    })
  }
  parts.limb([0, 0.45, 0.034], [0, 0.522, 0.032], 0.0058, BONE, TORSO)
  // Collar bones and shoulders.
  for (const side of [-1, 1]) parts.limb([0.004 * side, 0.532, 0.026], [side * 0.052, SHOULDER_Y + 0.006, 0.004], 0.0052, BONE, TORSO)

  // Arms reach for the instrument.
  const [elbowL, elbowR] = ELBOWS[instrument]
  const [handL, handR] = HANDS[instrument]
  for (const [side, upper, fore, elbow, hand] of [
    [-1, ARM_L, FORE_L, elbowL, handL],
    [1, ARM_R, FORE_R, elbowR, handR],
  ] as const) {
    const shoulder: V = [side * 0.055, SHOULDER_Y, 0]
    parts.add(ball(0.0135), BONE, upper, [...shoulder])
    parts.limb(shoulder, elbow, 0.0068, BONE, upper)
    parts.add(ball(0.0096), BONE_SHADE, fore, [...elbow])
    parts.limb(elbow, hand, 0.0056, BONE, fore)
    parts.add(ball(0.0105), BONE, fore, [...hand], { scale: [1, 1.1, 0.8] })
    // Finger bones curling over.
    for (let f = -1; f <= 1; f += 1)
      parts.limb(
        [hand[0], hand[1] + f * 0.006, hand[2]],
        [hand[0] - side * 0.016, hand[1] + f * 0.008, hand[2] + 0.008],
        0.0022,
        BONE,
        fore,
      )
  }
}

/** A figure-of-eight sound box with its neck pointing `angle` radians from upright. */
function guitar(parts: Parts, centre: V, scale: number, angle: number, wood: number) {
  const body = new Shape()
  body.moveTo(0, 0.036)
  body.bezierCurveTo(0.028, 0.037, 0.03, 0.012, 0.02, 0.004)
  body.bezierCurveTo(0.048, -0.008, 0.046, -0.052, 0, -0.054)
  body.bezierCurveTo(-0.046, -0.052, -0.048, -0.008, -0.02, 0.004)
  body.bezierCurveTo(-0.03, 0.012, -0.028, 0.037, 0, 0.036)
  const lean: V = [0, 0, angle]
  parts.add(
    new ExtrudeGeometry(body, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
      curveSegments: 12,
    }),
    wood,
    TORSO,
    [...centre],
    { euler: lean, scale: [scale, scale, 1], finish: 1 },
  )
  const face = centre[2] + 0.0212
  /** A point `along` the neck axis from the centre. */
  const along = (d: number, z: number): V => [centre[0] - Math.sin(angle) * d * scale, centre[1] + Math.cos(angle) * d * scale, z]
  parts.add(new CircleGeometry(0.012 * scale, 18), INK, TORSO, [...along(-0.006, face)])
  parts.add(new TorusGeometry(0.0136 * scale, 0.0022, 5, 20), GOLD, TORSO, [...along(-0.006, face)], { finish: 1 })
  parts.limb(along(-0.034, face + 0.003), along(-0.027, face + 0.003), 0.007 * scale, WOOD_DARK, TORSO)
  parts.limb(along(0.01, face + 0.001), along(0.11, face - 0.004), 0.0058 * scale, WOOD_DARK, TORSO)
  parts.add(rod(0.012 * scale, 0.008 * scale, 0.03 * scale, 8), WOOD_DARK, TORSO, [...along(0.12, face - 0.004)], { euler: lean })
  for (const s of [-1, 1]) parts.limb(along(-0.03, face + 0.004), along(0.112, face + 0.002 + s * 0.001), 0.0008, 0xfff4d8, TORSO)
}

function neckerchief(parts: Parts, colour: number) {
  parts.add(new TorusGeometry(0.017, 0.0065, 6, 20), colour, TORSO, [0, 0.553, -0.002], { euler: [Math.PI / 2, 0, 0] })
  parts.add(new ConeGeometry(0.03, 0.055, 4), colour, TORSO, [0, 0.522, 0.036], {
    euler: [Math.PI - 0.12, Math.PI / 4, 0],
    scale: [1, 1, 0.3],
  })
}

function dress(parts: Parts, instrument: Instrument) {
  const [left, right] = HANDS[instrument]
  switch (instrument) {
    case 'guitar':
      guitar(parts, [0.026, 0.406, 0.055], 1.28, 0.92, WOOD)
      break
    case 'maracas': {
      // A striped serape over the ribs.
      const bands = [GOLD, RED, TEAL, GOLD, 0x7a2fb0, RED]
      bands.forEach((colour, i) => {
        const y = 0.53 - i * 0.027
        const r = (k: number) => 0.044 + k * 0.0052
        parts.add(new CylinderGeometry(r(i), r(i + 1), 0.027, 24, 1, true), colour, TORSO, [0, y, 0], { scale: [1.12, 1, 0.68] })
      })
      for (let i = -4; i <= 4; i += 1)
        parts.limb([i * 0.017, 0.384, Math.cos(i * 0.3) * 0.05], [i * 0.0185, 0.362, Math.cos(i * 0.3) * 0.052], 0.0024, GOLD, TORSO)
      for (const [side, fore, hand] of [
        [-1, FORE_L, left],
        [1, FORE_R, right],
      ] as const) {
        const head: V = [hand[0] + side * 0.014, hand[1] + 0.056, hand[2] + 0.012]
        parts.limb(hand, head, 0.0048, WOOD_PALE, fore)
        parts.add(ball(0.025, 16, 12), WOOD_PALE, fore, [...head], { scale: [1, 1.25, 1], finish: 1 })
        parts.add(new TorusGeometry(0.0236, 0.0036, 5, 20), side < 0 ? RED : TEAL, fore, [...head], { euler: [Math.PI / 2, 0, 0] })
      }
      break
    }
    case 'jarana':
      guitar(parts, [-0.008, 0.418, 0.056], 0.95, -0.85, WOOD_PALE)
      break
    case 'violin': {
      guitar(parts, [-0.03, 0.455, 0.052], 0.72, -1.15, WOOD)
      // The bow moves with the right arm.
      parts.limb([right[0], right[1], right[2]], [-0.07, 0.43, 0.105], 0.0024, 0xfff4d8, FORE_R)
      parts.limb([right[0], right[1] - 0.012, right[2]], [-0.072, 0.416, 0.105], 0.0018, WOOD_DARK, FORE_R)
      break
    }
    case 'trumpet': {
      neckerchief(parts, RED)
      const mouth = new Vector3(-0.045, 0.472, 0.092)
      const end = new Vector3(0.088, 0.532, 0.098)
      const way = end.clone().sub(mouth).normalize()
      const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way)
      parts.limb([mouth.x, mouth.y, mouth.z], [end.x, end.y, end.z], 0.0065, BRASS, TORSO, 1)
      parts.limb([-0.008, 0.472, 0.09], [0.048, 0.497, 0.092], 0.0048, BRASS, TORSO, 1)
      const bell = new LatheGeometry(
        [new Vector2(0.007, 0), new Vector2(0.011, 0.02), new Vector2(0.021, 0.038), new Vector2(0.036, 0.047)],
        22,
      )
      bell.applyQuaternion(turn)
      parts.add(bell, BRASS, TORSO, [end.x, end.y, end.z], { finish: 1 })
      for (let i = 0; i < 3; i += 1) {
        const at = mouth.clone().lerp(end, 0.36 + i * 0.13)
        parts.add(rod(0.0045, 0.0045, 0.03, 8), BRASS, TORSO, [at.x, at.y + 0.014, at.z], { finish: 1 })
      }
      break
    }
  }
}

/** Musicians spaced `pitch` apart, barrels standing on the group's origin. */
export function buildBand(bag: DisposeBag, pitch: number): Band {
  const parts = new Parts()
  const bones: Bone[] = []
  const roots: Bone[] = []
  LINE_UP.forEach((instrument, index) => {
    const x = (index - (LINE_UP.length - 1) / 2) * pitch
    parts.player(index, x)
    barrel(parts)
    skeleton(parts, instrument, index)
    dress(parts, instrument)
    const rest = joints(instrument)
    for (let b = 0; b < BONES; b += 1) {
      const joint = rest[b]!
      const bone = new Bone()
      const parent = joint.parent < 0 ? null : rest[joint.parent]!
      if (parent) {
        bone.position.set(joint.at[0] - parent.at[0], joint.at[1] - parent.at[1], joint.at[2] - parent.at[2])
        bones[index * BONES + joint.parent]!.add(bone)
      } else {
        bone.position.set(x, 0, 0)
        roots.push(bone)
      }
      bones.push(bone)
    }
  })

  const merged = parts.buckets.map((bucket) => {
    const geometry = mergeGeometries(bucket)!
    bucket.forEach((g) => g.dispose())
    return geometry
  })
  const geometry = bag.track(mergeGeometries(merged, true)!)
  merged.forEach((g) => g.dispose())

  // The room is dark: part of each colour glows, so the band reads under the neon.
  const selfLit = (material: MeshStandardMaterial, amount: number) => {
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * ${amount.toFixed(3)};`,
      )
    }
    material.customProgramCacheKey = () => `explosivo-band-${amount}`
    return bag.track(material)
  }
  const matte = selfLit(
    new MeshStandardMaterial({ name: 'band-matte', vertexColors: true, roughness: 0.55, metalness: 0, side: DoubleSide }),
    0.26,
  )
  const metal = selfLit(
    new MeshStandardMaterial({ name: 'band-metal', vertexColors: true, roughness: 0.26, metalness: 0.6, side: DoubleSide }),
    0.2,
  )

  const mesh = new SkinnedMesh(geometry, [matte, metal])
  mesh.name = 'skeleton-band'
  // The bounds follow the bind pose; the band never leaves the window's footprint.
  mesh.frustumCulled = false
  mesh.userData.noContactShadow = true
  roots.forEach((root) => mesh.add(root))
  mesh.updateMatrixWorld(true)
  const rig = bag.track(new Skeleton(bones))
  mesh.bind(rig)

  const group = new Group()
  group.name = 'band'
  group.add(mesh)

  const players: Player[] = LINE_UP.map(() => ({ cheer: 0, hop: 0 }))
  const bodyRest = joints(LINE_UP[0]!)[BODY]!.at[1]

  function pose(index: number, elapsed: number, party: number, still: boolean) {
    const player = players[index]!
    const bone = (b: number) => bones[index * BONES + b]!
    const cheer = still ? 0 : player.cheer
    const energy = still ? 0 : Math.min(1.4, 0.35 + cheer * 0.85 + party * 0.35)
    // Everyone keeps the same time; neighbours lean opposite ways.
    const beat = still ? 0 : elapsed * Math.PI * 2 * 1.9
    const sway = Math.sin(beat / 2 + index * Math.PI)
    const step = Math.sin(beat)
    const jump = still ? 0 : Math.abs(Math.sin(player.hop * Math.PI))

    // A bounce at the knees, and a hop off the barrel when the column wins. The
    // shoulders stay nearly level so the skulls above keep their seat.
    const body = bone(BODY)
    body.position.y = bodyRest + jump * 0.03 - Math.max(0, step) * 0.004 * energy
    body.rotation.z = sway * 0.03 * energy
    bone(TORSO).rotation.set(step * 0.025 * energy, sway * 0.17 * energy, -sway * 0.03 * energy)

    const armL = bone(ARM_L)
    const armR = bone(ARM_R)
    const foreL = bone(FORE_L)
    const foreR = bone(FORE_R)
    armL.rotation.set(0, 0, 0)
    armR.rotation.set(0, 0, 0)
    foreL.rotation.set(0, 0, 0)
    foreR.rotation.set(0, 0, 0)
    switch (LINE_UP[index]!) {
      case 'maracas':
        armL.rotation.z = -cheer * 0.45 - step * 0.12 * energy
        armR.rotation.z = cheer * 0.45 - step * 0.12 * energy
        foreL.rotation.z = Math.sin(beat * 2) * 0.28 * energy
        foreR.rotation.z = Math.sin(beat * 2 + 1.6) * 0.28 * energy
        break
      case 'guitar':
      case 'jarana':
        foreR.rotation.z = LINE_UP[index] === 'guitar' ? Math.sin(beat * 2) * 0.26 * energy : 0
        foreL.rotation.z = LINE_UP[index] === 'jarana' ? Math.sin(beat * 2) * 0.26 * energy : 0
        break
      case 'violin':
        foreR.rotation.z = Math.sin(beat) * 0.2 * energy
        break
      case 'trumpet':
        foreR.rotation.x = Math.sin(beat * 2) * 0.03 * energy
        break
    }
  }

  return {
    group,
    players,
    update(elapsed, party, still) {
      for (let i = 0; i < players.length; i += 1) pose(i, elapsed, party, still)
    },
    reset() {
      for (const player of players) {
        player.cheer = 0
        player.hop = 0
      }
    },
  }
}
