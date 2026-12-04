/**
 * Money wheel kit: a vertical studio wheel (our own design) for any segment list.
 *
 *   const wheel = buildMoneyWheel(bag, { segments, radius: 1.2, envMap })
 *   scene.add(wheel.group)
 *   wheel.setAngle(deg)          // clockwise degrees, pointer at the top (src/shared/crazytime/wheel)
 *   wheel.update(elapsed)        // bulb chase
 *
 * Convention (matches `segmentAtAngle`): at angle 0 segment 0 starts at the pointer
 * and segments run clockwise as seen from the front (+Z). The group's origin is the
 * floor under the wheel; the hub is at (0, hubY, 0).
 *
 * Draw calls: face, dividers, pegs, rim, bezel, hub, pointer, stand, bulbs (+halos).
 */
import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Object3D,
  Quaternion,
  Shape,
  TorusGeometry,
  Vector2,
  Vector3,
  type Texture,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { DisposeBag } from '@/three/core'
import { MarqueeBulbs } from '@/three/fx'
import { materials, palette } from '@/three/look'
import { canvasTexture, css, DISPLAY_FONT, fan, paintOnce, SANS_FONT, type Ctx } from './canvas'

export interface WheelSegment {
  /** sRGB css colour of the segment. */
  color: string
  /** Big upright label (numbers) or a name written along the radius (bonuses). */
  label: string
  kind: 'number' | 'bonus'
}

export interface MoneyWheel {
  group: Group
  /** Rotates about Z. Use setAngle. */
  rotor: Object3D
  bulbs: MarqueeBulbs
  hubY: number
  radius: number
  /** Emissive strength of the face (0.2 resting … 1 lit). */
  setGlow(value: number): void
  setAngle(degrees: number): void
  update(elapsed: number): void
}

const SIZE = 2048

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const r = Math.min(255, Math.round(((n >> 16) & 255) * k))
  const g = Math.min(255, Math.round(((n >> 8) & 255) * k))
  const b = Math.min(255, Math.round((n & 255) * k))
  return `rgb(${r},${g},${b})`
}

function paintFace(g: Ctx, segments: readonly WheelSegment[]) {
  const c = SIZE / 2
  const R = c * 0.995
  const n = segments.length
  const step = (Math.PI * 2) / n
  g.fillStyle = '#060505'
  g.fillRect(0, 0, SIZE, SIZE)
  // Canvas angles run clockwise from +X; ours run clockwise from the top.
  const at = (a: number) => a - Math.PI / 2
  for (let i = 0; i < n; i += 1) {
    const seg = segments[i]!
    const a0 = at(i * step)
    const a1 = at((i + 1) * step)
    const grad = g.createRadialGradient(c, c, R * 0.3, c, c, R)
    grad.addColorStop(0, shade(seg.color, 0.42))
    grad.addColorStop(0.55, shade(seg.color, 0.86))
    grad.addColorStop(0.92, shade(seg.color, 1.08))
    grad.addColorStop(1, shade(seg.color, 0.7))
    g.beginPath()
    g.moveTo(c, c)
    g.arc(c, c, R, a0, a1)
    g.closePath()
    g.fillStyle = grad
    g.fill()
  }
  // Labels.
  for (let i = 0; i < n; i += 1) {
    const seg = segments[i]!
    const mid = (i + 0.5) * step
    g.save()
    g.translate(c, c)
    g.rotate(mid)
    g.fillStyle = '#fffaf0'
    g.shadowColor = 'rgba(0,0,0,0.45)'
    g.shadowBlur = 6
    if (seg.kind === 'number') {
      const size = seg.label.length > 1 ? 86 : 112
      g.font = `600 ${size}px ${DISPLAY_FONT}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(seg.label, 0, -R * 0.84)
    } else {
      // Bonus names read outward along the radius, in the sans.
      g.rotate(-Math.PI / 2)
      g.font = `600 50px ${SANS_FONT}`
      g.textAlign = 'right'
      g.textBaseline = 'middle'
      const text = seg.label.toUpperCase().split('').join(' ')
      g.fillText(text, R * 0.93, 0)
    }
    g.restore()
  }
  // Brass divider lines (the raised ribs sit on top of these) and two inner rings.
  g.strokeStyle = css(palette.brassPale)
  g.lineWidth = 4
  for (let i = 0; i < n; i += 1) {
    const a = at(i * step)
    g.beginPath()
    g.moveTo(c + Math.cos(a) * R * 0.34, c + Math.sin(a) * R * 0.34)
    g.lineTo(c + Math.cos(a) * R, c + Math.sin(a) * R)
    g.stroke()
  }
  // The inner field: black lacquer with a ring of fans.
  g.beginPath()
  g.arc(c, c, R * 0.34, 0, Math.PI * 2)
  g.fillStyle = '#070606'
  g.fill()
  g.lineWidth = 6
  g.strokeStyle = css(palette.brass)
  g.stroke()
  g.beginPath()
  g.arc(c, c, R * 0.3, 0, Math.PI * 2)
  g.lineWidth = 2
  g.stroke()
  for (let k = 0; k < 8; k += 1) {
    g.save()
    g.translate(c, c)
    g.rotate((k / 8) * Math.PI * 2)
    fan(g, 0, -R * 0.2, R * 0.075, css(palette.brassDark), { rays: 9, line: 3 })
    g.restore()
  }
}

/** Emissive mask: segments glow, labels a bit more, the inner field stays dark. */
function paintGlow(g: Ctx, segments: readonly WheelSegment[]) {
  const c = SIZE / 2
  const R = c * 0.995
  const n = segments.length
  const step = (Math.PI * 2) / n
  g.fillStyle = '#000'
  g.fillRect(0, 0, SIZE, SIZE)
  for (let i = 0; i < n; i += 1) {
    const seg = segments[i]!
    const grad = g.createRadialGradient(c, c, R * 0.34, c, c, R)
    grad.addColorStop(0, shade(seg.color, 0.08))
    grad.addColorStop(0.8, shade(seg.color, 0.4))
    grad.addColorStop(1, shade(seg.color, 0.55))
    g.beginPath()
    g.moveTo(c, c)
    g.arc(c, c, R, i * step - Math.PI / 2, (i + 1) * step - Math.PI / 2)
    g.closePath()
    g.fillStyle = grad
    g.fill()
  }
  g.beginPath()
  g.arc(c, c, R * 0.345, 0, Math.PI * 2)
  g.fillStyle = '#000'
  g.fill()
}

function segmentsKey(segments: readonly WheelSegment[]): string {
  return segments.map((s) => `${s.color}${s.label}`).join('|')
}

export function buildMoneyWheel(
  bag: DisposeBag,
  options: { segments: readonly WheelSegment[]; radius?: number; hubY?: number; envMap?: Texture | null; bulbs?: boolean },
): MoneyWheel {
  const { segments, radius: R = 1.2, envMap = null } = options
  const hubY = options.hubY ?? R + 0.62
  const n = segments.length
  const track = <T extends { dispose(): void }>(x: T) => bag.track(x)
  const withEnv = <T extends MeshPhysicalMaterial>(mat: T, intensity = 1) => {
    if (envMap) {
      mat.envMap = envMap
      mat.envMapIntensity = intensity
    }
    return mat
  }

  const group = new Group()
  group.name = 'money-wheel'
  const rotor = new Group()
  rotor.position.set(0, hubY, 0.06)
  group.add(rotor)

  const key = segmentsKey(segments)
  const faceMap = track(
    canvasTexture(
      paintOnce(`kit:wheel:${key}`, SIZE, SIZE, (g) => paintFace(g, segments)),
      { anisotropy: 12 },
    ),
  )
  const glowMap = track(canvasTexture(paintOnce(`kit:wheel-glow:${key}`, SIZE, SIZE, (g) => paintGlow(g, segments))))
  const faceMat = withEnv(
    track(
      new MeshPhysicalMaterial({
        name: 'wheel-face',
        map: faceMap,
        emissiveMap: glowMap,
        emissive: 0xffffff,
        emissiveIntensity: 0.35,
        roughness: 0.38,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        specularIntensity: 0.4,
      }),
    ),
    0.9,
  )
  const face = new Mesh(track(new CircleGeometry(R, 216)), faceMat)
  face.receiveShadow = true
  rotor.add(face)

  const polished = withEnv(track(materials.polishedBrass({ roughness: 0.12 })), 1.2)
  const brushed = withEnv(track(materials.brass({ brushed: 'radial', roughness: 0.28 })), 1.1)
  const chrome = withEnv(track(materials.chrome({ roughness: 0.05 })), 1.2)
  const lacquer = withEnv(track(materials.lacquer({ clearcoatRoughness: 0.04, smudge: 0.5 })), 1)

  // Raised dividers (instanced thin ribs) and pegs on the rim.
  const ribLength = R * 0.66
  const ribs = new InstancedMesh(track(new BoxGeometry(0.008, ribLength, 0.012)), polished, n)
  const pegs = new InstancedMesh(track(new CylinderGeometry(0.012, 0.012, 0.07, 12)), chrome, n)
  const mtx = new Matrix4()
  const q = new Quaternion()
  const qPeg = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
  const pos = new Vector3()
  const one = new Vector3(1, 1, 1)
  const Z = new Vector3(0, 0, 1)
  for (let i = 0; i < n; i += 1) {
    // Clockwise from the top: a = i·step; x = sin a, y = cos a.
    const a = (i / n) * Math.PI * 2
    const dir = new Vector2(Math.sin(a), Math.cos(a))
    const mid = R * 0.34 + ribLength / 2
    q.setFromAxisAngle(Z, -a)
    pos.set(dir.x * mid, dir.y * mid, 0.006)
    ribs.setMatrixAt(i, mtx.compose(pos, q, one))
    pos.set(dir.x * (R + 0.035), dir.y * (R + 0.035), 0.03)
    pegs.setMatrixAt(i, mtx.compose(pos, qPeg, one))
  }
  rotor.add(ribs, pegs)

  // Rim: a lacquer drum ring behind the face, then a polished brass bezel.
  const rim = new Mesh(track(new TorusGeometry(R + 0.07, 0.07, 20, 160)), lacquer)
  rim.scale.z = 0.8
  rotor.add(rim)
  const bezel = new Mesh(track(new TorusGeometry(R + 0.005, 0.014, 12, 200)), polished)
  bezel.position.z = 0.012
  rotor.add(bezel)

  // Hub: a stepped brass dome.
  const hubProfile = [
    new Vector2(0, 0.11),
    new Vector2(0.05, 0.108),
    new Vector2(0.1, 0.095),
    new Vector2(0.14, 0.07),
    new Vector2(0.17, 0.05),
    new Vector2(0.175, 0.03),
    new Vector2(0.24, 0.026),
    new Vector2(0.25, 0.012),
    new Vector2(0.25, 0),
  ]
  // Lathe profiles run bottom to top so the faces point outward.
  const hub = new Mesh(track(new LatheGeometry(hubProfile.reverse(), 64)), brushed)
  hub.rotation.x = Math.PI / 2
  hub.castShadow = true
  rotor.add(hub)
  const jewel = new Mesh(
    track(new CylinderGeometry(0.03, 0.03, 0.02, 24)),
    withEnv(track(materials.lacquer({ color: palette.ruby, clearcoatRoughness: 0.02, smudge: 0 })), 1.4),
  )
  jewel.rotation.x = Math.PI / 2
  jewel.position.z = 0.115
  rotor.add(jewel)

  // Pointer (fixed): a brass Deco arrowhead at the top, pointing down into the wheel.
  const tip = new Shape()
  tip.moveTo(0, -0.12)
  tip.lineTo(0.07, 0.04)
  tip.quadraticCurveTo(0, 0.1, -0.07, 0.04)
  tip.closePath()
  const pointer = new Mesh(
    track(new ExtrudeGeometry(tip, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 })),
    polished,
  )
  pointer.position.set(0, hubY + R + 0.08, 0.1)
  pointer.castShadow = true
  group.add(pointer)

  // Stand: a lacquer plinth with a brushed brass collar and a yoke behind the wheel.
  const plinth = new Mesh(track(new RoundedBoxGeometry(1.3, 0.5, 0.7, 4, 0.04)), lacquer)
  plinth.position.set(0, 0.25, -0.05)
  plinth.castShadow = true
  plinth.receiveShadow = true
  group.add(plinth)
  const collar = new Mesh(
    track(new RoundedBoxGeometry(1.34, 0.05, 0.74, 3, 0.015)),
    withEnv(track(materials.brass({ brushed: 'linear', repeat: 3, roughness: 0.3 })), 1.1),
  )
  collar.position.set(0, 0.5, -0.05)
  group.add(collar)
  const yoke = new Mesh(track(new RoundedBoxGeometry(0.22, hubY - 0.5, 0.16, 3, 0.03)), lacquer)
  yoke.position.set(0, 0.5 + (hubY - 0.5) / 2, -0.16)
  yoke.castShadow = true
  group.add(yoke)

  // Marquee bulbs on a ring just outside the rim (fixed, not rotating).
  const points: [number, number, number][] = []
  const bulbCount = 54
  for (let i = 0; i < bulbCount; i += 1) {
    const a = (i / bulbCount) * Math.PI * 2
    points.push([Math.sin(a) * (R + 0.2), hubY + Math.cos(a) * (R + 0.2), 0.02])
  }
  const bulbs = track(
    new MarqueeBulbs({ points, radius: 0.016, color: palette.bulb, intensity: 4, chasePeriod: 6, chaseHz: 0.4, floor: 0.4 }),
  )
  const bulbRing = new Mesh(track(new TorusGeometry(R + 0.2, 0.03, 12, 160)), polished)
  bulbRing.position.set(0, hubY, -0.01)
  group.add(bulbRing)
  if (options.bulbs !== false) group.add(bulbs)

  return {
    group,
    rotor,
    bulbs,
    hubY,
    radius: R,
    setGlow(value) {
      faceMat.emissiveIntensity = value
    },
    setAngle(degrees) {
      rotor.rotation.z = (-degrees * Math.PI) / 180
    },
    update(elapsed) {
      bulbs.update(elapsed)
    },
  }
}
