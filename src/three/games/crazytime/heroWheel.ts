/**
 * The hero money wheel of the Crazy Time studio (our own design, retrowave dress).
 *
 *   const wheel = buildHeroWheel(bag, { envMap })
 *   wheel.setAngle(deg)                  // clockwise degrees, pointer at the top (shared/crazytime/wheel)
 *   wheel.step(dt, angle)                // flapper physics; returns true when a peg snaps off it
 *   wheel.setHighlight(segment, amount)  // light one segment, dim the rest
 *
 * Built in layers like the real thing: a black backing plate; 54 raised, bevelled
 * enamel segments (one merged mesh, planar UVs into one painted face); chrome
 * divider fins in the gaps; chrome pegs on a deep lacquer drum with a ring of LEDs;
 * a chrome hub. A sprung flapper hangs over the pegs at the top and is pushed and
 * released by them. Convention as `segmentAtAngle`: at angle 0 segment 0 starts
 * under the pointer and segments run clockwise seen from the front (+Z).
 *
 * Draw calls: plate, segments, fins, rings, pegs, peg heads, drum, hub collar, hub cap,
 * LEDs (+halos), flapper, pivot, halo frame, stand pieces.
 */
import {
  BufferAttribute,
  CircleGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type MeshStandardMaterial,
  type Texture,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { DisposeBag } from '@/three/core'
import { MarqueeBulbs } from '@/three/fx'
import { materials, palette } from '@/three/look'
import { canvasTexture, paintOnce, SANS_FONT, type Ctx } from '@/three/kit/canvas'
import { SEGMENT_DEG } from '@/shared/crazytime/wheel'

export interface HeroSegment {
  /** sRGB css colour. */
  color: string
  label: string
  kind: 'number' | 'bonus'
  /** Font size of a radial (bonus) label on the 2048 px face. Default 56. */
  size?: number
}

/** Face radius (outer edge of the segments). */
export const WHEEL_R = 1.62
/** Inner edge of the segments; the hub covers the rest. */
const INNER_R = 0.6
export const HUB_Y = 2.32
/** Pegs stand on this radius. */
export const PEG_R = WHEEL_R + 0.065
const PEG_RADIUS = 0.012
/** Flapper: pivot above the top peg, arm length, the angle at which a peg slips off its tip. */
const FLAP_L = 0.3
const FLAP_TIP = 0.012
const FLAP_MAX = (23 * Math.PI) / 180
export const FLAPPER_PIVOT = new Vector3(0, HUB_Y + PEG_R + 0.27, 0.105)
/** Outer frame radius (fixed). */
export const FRAME_R = WHEEL_R + 0.4

const SIZE = 2048
const DEG = Math.PI / 180

/**
 * Rotational motion blur of the painted face: average samples along the arc the
 * face travels in one shutter (uBlur radians). The face UVs are planar, centred on 0.5.
 */
const SPIN_BLUR = /* glsl */ `
vec4 spinSample(sampler2D tex, vec2 uv) {
  if (uBlur < 0.002) return texture2D(tex, uv);
  vec4 sum = vec4(0.0);
  vec2 d = uv - 0.5;
  for (int k = 0; k < 9; k++) {
    float a = uBlur * (float(k) / 8.0 - 0.5);
    float c = cos(a);
    float s = sin(a);
    sum += texture2D(tex, vec2(c * d.x - s * d.y, s * d.x + c * d.y) + 0.5);
  }
  return sum / 9.0;
}`

export interface HeroWheel {
  group: Group
  rotor: Group
  /** LEDs on the drum (rotate with the wheel). */
  leds: MarqueeBulbs
  /** Bulbs on the fixed frame. */
  bulbs: MarqueeBulbs
  faceMaterial: MeshPhysicalMaterial
  setAngle(degrees: number): void
  /** Light one segment (others dim) by `amount` 0..1. */
  setHighlight(segment: number, amount: number): void
  /** Face self-light, 1 = normal. */
  setGlow(value: number): void
  /** Rotational blur of the face, radians swept per shutter. */
  setBlur(radians: number): void
  /** Tint of the drum LEDs (linear colour, HDR ok). */
  setLedColor(color: Color): void
  /** Advance the flapper for this frame. Returns true when a peg snapped off it. */
  step(dt: number, angle: number): boolean
  /** Put the flapper at rest for this angle (sync). */
  settle(angle: number): void
}

// ------------------------------------------------------------------ painting

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
function shade(hex: string, k: number, alpha = 1): string {
  const [r, g, b] = rgb(hex).map((v) => Math.min(255, Math.round(v * k)))
  return `rgba(${r},${g},${b},${alpha})`
}
/** Light enamel gets dark ink, dark enamel white. */
function inkFor(hex: string): 'dark' | 'light' {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.3 ? 'dark' : 'light'
}

/** Canvas pixel for local wheel coords (x right, y up, metres). */
const px = (v: number) => (v / WHEEL_R) * (SIZE / 2)

function label(g: Ctx, seg: HeroSegment, mid: number, emissive: boolean) {
  const c = SIZE / 2
  const ink = inkFor(seg.color)
  g.save()
  g.translate(c, c)
  g.rotate(mid)
  if (seg.kind === 'number') {
    const two = seg.label.length > 1
    g.font = `700 ${two ? 132 : 156}px ${SANS_FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    if ('letterSpacing' in g) (g as unknown as { letterSpacing: string }).letterSpacing = two ? '-4px' : '0px'
    const y = -px(WHEEL_R * 0.84)
    // Two digits are set condensed to fit the segment.
    if (two) g.scale(seg.label.length > 2 ? 0.48 : 0.66, 1)
    if (emissive) {
      g.fillStyle = ink === 'dark' ? '#000' : 'rgba(255,255,255,0.9)'
    } else {
      g.shadowColor = ink === 'dark' ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.55)'
      g.shadowBlur = 4
      g.shadowOffsetY = ink === 'dark' ? 2 : 3
      g.fillStyle = ink === 'dark' ? '#140a1e' : '#fffaf4'
    }
    g.fillText(seg.label, 0, y)
  } else {
    // Bonus names read outward along the radius.
    g.rotate(-Math.PI / 2)
    g.font = `700 ${seg.size ?? 56}px ${SANS_FONT}`
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    if ('letterSpacing' in g) (g as unknown as { letterSpacing: string }).letterSpacing = '5px'
    if (emissive) g.fillStyle = ink === 'dark' ? '#000' : 'rgba(255,255,255,0.95)'
    else {
      g.shadowColor = 'rgba(0,0,0,0.5)'
      g.shadowBlur = 4
      g.fillStyle = ink === 'dark' ? '#140a1e' : '#fffaf4'
    }
    g.fillText(seg.label.toUpperCase(), px(WHEEL_R * 0.955), 0)
  }
  g.restore()
}

function paintFace(g: Ctx, segments: readonly HeroSegment[], emissive: boolean) {
  const c = SIZE / 2
  const R = c
  const step = (Math.PI * 2) / segments.length
  const at = (a: number) => a - Math.PI / 2
  g.fillStyle = '#000'
  g.fillRect(0, 0, SIZE, SIZE)
  segments.forEach((seg, i) => {
    const grad = g.createRadialGradient(c, c, px(INNER_R), c, c, R)
    if (emissive) {
      grad.addColorStop(0, shade(seg.color, 0.12))
      grad.addColorStop(0.7, shade(seg.color, 0.42))
      grad.addColorStop(1, shade(seg.color, 0.62))
    } else {
      // Enamel: deep toward the hub, bright at the rim, a pale band where the drum light hits.
      grad.addColorStop(0, shade(seg.color, 0.38))
      grad.addColorStop(0.5, shade(seg.color, 0.8))
      grad.addColorStop(0.9, shade(seg.color, 1.06))
      grad.addColorStop(0.955, shade(seg.color, 1.32))
      grad.addColorStop(1, shade(seg.color, 0.82))
    }
    g.beginPath()
    g.moveTo(c, c)
    g.arc(c, c, R, at(i * step), at((i + 1) * step))
    g.closePath()
    g.fillStyle = grad
    g.fill()
  })
  segments.forEach((seg, i) => label(g, seg, (i + 0.5) * step, emissive))
}

// ------------------------------------------------------------------ geometry

/** One bevelled annular sector centred on the top, planar UVs into the face texture. */
function wedgeGeometry(): BufferGeometry {
  const gap = 0.024
  const half = (SEGMENT_DEG / 2) * DEG
  const r0 = INNER_R + 0.012
  const r1 = WHEEL_R - 0.006
  const p = (r: number, a: number) => new Vector2(Math.sin(a) * r, Math.cos(a) * r)
  const shape = new Shape()
  const steps = 10
  const da = (r: number) => half - gap / 2 / r
  shape.moveTo(...p(r0, -da(r0)).toArray())
  for (let k = 0; k <= steps; k += 1) shape.lineTo(...p(r1, -da(r1) + (2 * da(r1) * k) / steps).toArray())
  for (let k = steps; k >= 0; k -= 1) shape.lineTo(...p(r0, -da(r0) + (2 * da(r0) * k) / steps).toArray())
  const bevel = 0.007
  const geometry = new ExtrudeGeometry(shape, {
    depth: 0.024,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: 0.005,
    bevelSegments: 3,
    curveSegments: 1,
  })
  geometry.translate(0, 0, bevel + 0.004)
  return geometry
}

function planarUv(geometry: BufferGeometry) {
  const pos = geometry.getAttribute('position')
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i += 1) {
    uv[i * 2] = pos.getX(i) / (2 * WHEEL_R) + 0.5
    uv[i * 2 + 1] = pos.getY(i) / (2 * WHEEL_R) + 0.5
  }
  geometry.setAttribute('uv', new BufferAttribute(uv, 2))
}

function lathe(profile: [number, number][], segments: number): LatheGeometry {
  // Profile is (radius, z); the lathe spins around Y, so rotate it to face +Z.
  const geometry = new LatheGeometry(
    profile.map(([r, z]) => new Vector2(r, z)),
    segments,
  )
  geometry.rotateX(Math.PI / 2)
  return geometry
}

/** A tapered tongue hanging down from the origin, sampled along its length so it can bend. */
function flapperGeometry(): BufferGeometry {
  const shape = new Shape()
  const n = 12
  const widthAt = (t: number) => 0.034 * (1 - t) + 0.011 * t
  const pts: Vector2[] = []
  for (let k = 0; k <= n; k += 1) {
    const t = k / n
    pts.push(new Vector2(-widthAt(t), -0.02 - t * (FLAP_L - 0.03)))
  }
  pts.push(new Vector2(0, -FLAP_L))
  for (let k = n; k >= 0; k -= 1) {
    const t = k / n
    pts.push(new Vector2(widthAt(t), -0.02 - t * (FLAP_L - 0.03)))
  }
  shape.setFromPoints(pts)
  const geometry = new ExtrudeGeometry(shape, {
    depth: 0.028,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 1,
  })
  geometry.translate(0, 0, -0.014)
  return geometry
}

// ------------------------------------------------------------------ build

export function buildHeroWheel(
  bag: DisposeBag,
  options: { segments: readonly HeroSegment[]; envMap: Texture; /** Face texture scale, 1 = 2048 px. */ detail?: number },
): HeroWheel {
  const { segments, envMap } = options
  const n = segments.length
  const track = <T extends { dispose(): void }>(x: T) => bag.track(x)
  const env = <T extends MeshPhysicalMaterial>(m: T, k = 1): T => {
    m.envMap = envMap
    m.envMapIntensity = k
    return m
  }

  const group = new Group()
  group.name = 'hero-wheel'
  const rotor = new Group()
  rotor.position.set(0, HUB_Y, 0)
  group.add(rotor)

  // Materials.
  const chrome = env(track(materials.chrome({ roughness: 0.06 })), 1.25)
  const satin = env(track(materials.chrome({ roughness: 0.22 })), 1.1)
  const black = env(track(materials.lacquer({ color: 0x07040c, clearcoatRoughness: 0.05, smudge: 0.4 })), 1)
  const plum = env(track(materials.lacquer({ color: 0x140726, clearcoatRoughness: 0.04, smudge: 0.3 })), 1)

  // Backing plate seen through the gaps.
  const plate = new Mesh(track(new CircleGeometry(WHEEL_R + 0.02, 160)), black)
  rotor.add(plate)

  // Segments.
  const key = segments.map((s) => s.color + s.label + s.kind + (s.size ?? '')).join('|')
  // Painted in SIZE units; the canvas itself is scaled up so close shots stay sharp.
  const res = Math.round(SIZE * (options.detail ?? 1))
  const painter = (emissive: boolean) => (g: Ctx) => {
    g.scale(res / SIZE, res / SIZE)
    paintFace(g, segments, emissive)
  }
  const faceMap = track(canvasTexture(paintOnce(`ct:hero-face:v3:${res}:${key}`, res, res, painter(false)), { anisotropy: 16 }))
  const glowMap = track(canvasTexture(paintOnce(`ct:hero-glow:v3:${res}:${key}`, res, res, painter(true)), { anisotropy: 16 }))
  const faceMaterial = env(
    track(
      new MeshPhysicalMaterial({
        name: 'hero-face',
        map: faceMap,
        emissiveMap: glowMap,
        emissive: 0xffffff,
        emissiveIntensity: 0.5,
        roughness: 0.32,
        metalness: 0.05,
        clearcoat: 1,
        clearcoatRoughness: 0.035,
        specularIntensity: 0.5,
      }),
    ),
    0.9,
  )
  const highlight = { uWin: { value: -1 }, uWinAmt: { value: 0 }, uGlow: { value: 1 }, uBlur: { value: 0 } }
  faceMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, highlight)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSeg;\nvarying float vSeg;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeg = aSeg;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying float vSeg;\nuniform float uWin;\nuniform float uWinAmt;\nuniform float uGlow;\nuniform float uBlur;\n${SPIN_BLUR}`,
      )
      .replace(
        '#include <map_fragment>',
        'diffuseColor *= spinSample(map, vMapUv);\nfloat isWin = 1.0 - step(0.5, abs(vSeg - uWin));\ndiffuseColor.rgb *= mix(1.0, mix(0.3, 1.15, isWin), uWinAmt);',
      )
      .replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance *= spinSample(emissiveMap, vEmissiveMapUv).rgb;\ntotalEmissiveRadiance *= uGlow * mix(1.0, mix(0.18, 3.6, isWin), uWinAmt);',
      )
  }
  faceMaterial.customProgramCacheKey = () => 'ct-hero-face'

  const template = wedgeGeometry()
  const parts: BufferGeometry[] = []
  for (let i = 0; i < n; i += 1) {
    const g = template.clone()
    g.rotateZ(-(i + 0.5) * SEGMENT_DEG * DEG)
    const seg = new Float32Array(g.getAttribute('position').count).fill(i)
    g.setAttribute('aSeg', new BufferAttribute(seg, 1))
    parts.push(g)
  }
  template.dispose()
  const faceGeometry = track(mergeGeometries(parts, false)!)
  for (const g of parts) g.dispose()
  planarUv(faceGeometry)
  faceGeometry.computeVertexNormals()
  const face = new Mesh(faceGeometry, faceMaterial)
  face.receiveShadow = true
  rotor.add(face)

  // Chrome fins in the gaps, chrome pegs on the drum (borders between segments).
  const finLen = WHEEL_R - INNER_R + 0.02
  const fins = new InstancedMesh(track(new RoundedBoxGeometry(0.009, finLen, 0.06, 2, 0.003)), chrome, n)
  const pegs = new InstancedMesh(track(new CylinderGeometry(PEG_RADIUS, PEG_RADIUS, 0.13, 14)), chrome, n)
  const heads = new InstancedMesh(track(new SphereGeometry(0.019, 16, 10)), chrome, n)
  const mtx = new Matrix4()
  const q = new Quaternion()
  const qPeg = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
  const pos = new Vector3()
  const one = new Vector3(1, 1, 1)
  const Z = new Vector3(0, 0, 1)
  for (let i = 0; i < n; i += 1) {
    const a = i * SEGMENT_DEG * DEG
    const sx = Math.sin(a)
    const cy = Math.cos(a)
    q.setFromAxisAngle(Z, -a)
    const mid = INNER_R - 0.01 + finLen / 2
    fins.setMatrixAt(i, mtx.compose(pos.set(sx * mid, cy * mid, 0.03), q, one))
    pegs.setMatrixAt(i, mtx.compose(pos.set(sx * PEG_R, cy * PEG_R, 0.095), qPeg, one))
    heads.setMatrixAt(i, mtx.compose(pos.set(sx * PEG_R, cy * PEG_R, 0.162), q, one))
  }
  for (const mesh of [fins, pegs, heads]) mesh.castShadow = true
  rotor.add(fins, pegs, heads)

  // Chrome rings at the inner and outer edge of the segments.
  const rings = [
    new Mesh(track(new TorusGeometry(INNER_R, 0.016, 12, 160)), chrome),
    new Mesh(track(new TorusGeometry(WHEEL_R + 0.008, 0.017, 12, 220)), chrome),
  ]
  for (const ring of rings) {
    ring.position.z = 0.034
    rotor.add(ring)
  }

  // The drum: a deep plum lacquer lip that carries pegs and LEDs, wrapped in satin chrome.
  const lip = new Mesh(
    track(
      lathe(
        [
          [WHEEL_R + 0.02, 0.026],
          [WHEEL_R + 0.13, 0.03],
          [WHEEL_R + 0.15, 0.022],
          [WHEEL_R + 0.155, 0.0],
        ],
        220,
      ),
    ),
    plum,
  )
  const band = new Mesh(
    track(
      lathe(
        [
          [WHEEL_R + 0.155, 0.0],
          [WHEEL_R + 0.17, -0.02],
          [WHEEL_R + 0.175, -0.12],
          [WHEEL_R + 0.172, -0.24],
          [WHEEL_R + 0.15, -0.27],
          [WHEEL_R - 0.2, -0.28],
        ],
        220,
      ),
    ),
    satin,
  )
  band.castShadow = true
  rotor.add(lip, band)

  // LEDs on the lip, two per segment between the pegs.
  const ledPoints: [number, number, number][] = []
  for (let i = 0; i < n * 2; i += 1) {
    const a = (i + 0.5) * (SEGMENT_DEG / 2) * DEG
    const r = WHEEL_R + 0.1
    ledPoints.push([Math.sin(a) * r, Math.cos(a) * r, 0.036])
  }
  const leds = track(
    new MarqueeBulbs({
      points: ledPoints,
      radius: 0.011,
      color: 0xffffff,
      intensity: 3.2,
      chasePeriod: 9,
      chaseHz: 0.6,
      floor: 0.35,
      halo: false,
    }),
  )
  rotor.add(leds)

  // Hub: a chrome collar and a lacquer cap with our sunset mark.
  const collar = new Mesh(
    track(
      lathe(
        [
          [INNER_R + 0.012, 0.03],
          [INNER_R - 0.02, 0.06],
          [INNER_R - 0.07, 0.085],
          [INNER_R - 0.12, 0.09],
          [INNER_R - 0.125, 0.084],
        ],
        128,
      ),
    ),
    chrome,
  )
  collar.castShadow = true
  rotor.add(collar)
  const capMap = track(canvasTexture(paintOnce('ct:hub-cap:v1', 1024, 1024, paintCap)))
  const cap = new Mesh(
    track(new CircleGeometry(INNER_R - 0.124, 96)),
    env(
      track(
        new MeshPhysicalMaterial({
          name: 'hub-cap',
          map: capMap,
          emissiveMap: capMap,
          emissive: 0xffffff,
          emissiveIntensity: 0.55,
          roughness: 0.3,
          clearcoat: 1,
          clearcoatRoughness: 0.03,
        }),
      ),
      0.8,
    ),
  )
  cap.position.z = 0.086
  rotor.add(cap)

  // ---- Fixed parts: frame ring with bulbs, flapper, stand.
  const frame = new Mesh(track(new TorusGeometry(FRAME_R, 0.05, 20, 220)), chrome)
  frame.position.set(0, HUB_Y, -0.06)
  frame.castShadow = true
  group.add(frame)
  const bulbPoints: [number, number, number][] = []
  const bulbCount = 72
  for (let i = 0; i < bulbCount; i += 1) {
    const a = ((i + 0.5) / bulbCount) * Math.PI * 2
    bulbPoints.push([Math.sin(a) * (FRAME_R - 0.105), HUB_Y + Math.cos(a) * (FRAME_R - 0.105), -0.02])
  }
  const bulbs = track(
    new MarqueeBulbs({
      points: bulbPoints,
      radius: 0.019,
      color: palette.bulb,
      intensity: 3.6,
      chasePeriod: 8,
      chaseHz: 0.35,
      floor: 0.32,
    }),
  )
  group.add(bulbs)
  // Back ring that carries the bulbs.
  const carrier = new Mesh(
    track(
      lathe(
        [
          [FRAME_R - 0.04, -0.05],
          [FRAME_R - 0.17, -0.05],
        ],
        180,
      ),
    ),
    black,
  )
  carrier.position.y = HUB_Y
  group.add(carrier)

  // Flapper: a bracket from the frame, a chrome pivot, a magenta acrylic tongue that bends.
  const flapMaterial = env(
    track(
      new MeshPhysicalMaterial({
        name: 'flapper',
        color: 0xff4fa8,
        emissive: new Color(palette.studioMagenta),
        emissiveIntensity: 0.9,
        roughness: 0.18,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
        transmission: 0,
      }),
    ),
    1,
  )
  const bend = { uBend: { value: 0 } }
  flapMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, bend)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uBend;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nfloat t = clamp(-position.y / ${FLAP_L.toFixed(3)}, 0.0, 1.0);\ntransformed.x += uBend * t * t;`,
      )
  }
  flapMaterial.customProgramCacheKey = () => 'ct-flapper'
  const flapper = new Mesh(track(flapperGeometry()), flapMaterial)
  flapper.castShadow = true
  const flapPivot = new Group()
  flapPivot.position.copy(FLAPPER_PIVOT)
  flapPivot.add(flapper)
  group.add(flapPivot)
  const pivot = new Mesh(track(new CylinderGeometry(0.04, 0.04, 0.07, 32)), chrome)
  pivot.rotation.x = Math.PI / 2
  pivot.position.copy(FLAPPER_PIVOT)
  group.add(pivot)
  const bracket = new Mesh(track(new RoundedBoxGeometry(0.09, FRAME_R + HUB_Y - FLAPPER_PIVOT.y + 0.08, 0.05, 2, 0.012)), satin)
  bracket.position.set(0, (FLAPPER_PIVOT.y + HUB_Y + FRAME_R) / 2 + 0.02, 0.06)
  group.add(bracket)

  // Stand: a plinth and two chrome struts up to the axle behind the wheel.
  const plinth = new Mesh(track(new RoundedBoxGeometry(2.6, 0.32, 1.1, 4, 0.05)), black)
  plinth.position.set(0, 0.16, -0.2)
  plinth.castShadow = true
  plinth.receiveShadow = true
  group.add(plinth)
  const strutGeo = track(new CylinderGeometry(0.045, 0.06, 1, 24))
  for (const side of [-1, 1]) {
    const from = new Vector3(side * 0.95, 0.3, -0.45)
    const to = new Vector3(side * 0.06, HUB_Y, -0.45)
    const strut = new Mesh(strutGeo, satin)
    strut.position.copy(from).add(to).multiplyScalar(0.5)
    strut.scale.y = from.distanceTo(to)
    strut.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.clone().sub(from).normalize())
    strut.castShadow = true
    group.add(strut)
  }
  const axle = new Mesh(track(new CylinderGeometry(0.1, 0.12, 0.2, 32)), chrome)
  axle.rotation.x = Math.PI / 2
  axle.position.set(0, HUB_Y, -0.38)
  group.add(axle)

  // ---- Flapper physics: a damped spring that pegs push and release.
  const flap = { phi: 0, omega: 0 }
  const SPRING = 2 * Math.PI * 7.5
  const DAMP = 0.16
  /** Horizontal offset of the peg at angle `a` (deg, clockwise from the top). */
  const pegX = (a: number) => Math.sin(a * DEG) * PEG_R
  /** Deflection a peg at clockwise angle `a` forces on the tip, or -1 when not touching. */
  const reach = PEG_RADIUS + FLAP_TIP
  const contact = (a: number) => {
    const x = pegX(a) + reach
    if (x <= 0) return -1
    const s = x / FLAP_L
    if (s >= Math.sin(FLAP_MAX)) return -1
    return Math.asin(s)
  }
  /** The peg slips off the tip at this clockwise angle. */
  const slipDeg = Math.asin((FLAP_L * Math.sin(FLAP_MAX) - reach) / PEG_R) / DEG
  const tickIndex = (angle: number) => Math.floor((angle - slipDeg) / SEGMENT_DEG)
  let lastTick = Number.NaN
  const forced = (angle: number) => {
    // Pegs sit on segment borders: angles d - s (approaching) and d (just past the top).
    const d = ((angle % SEGMENT_DEG) + SEGMENT_DEG) % SEGMENT_DEG
    return Math.max(contact(d), contact(d - SEGMENT_DEG))
  }
  /**
   * A stopped wheel must not leave the tongue bent past a peg, where its tip would
   * point at the neighbouring segment. Every landing angle leaves room to hang
   * straight (jitter keeps pegs well over this far from the top).
   */
  const clearDeg = Math.asin(reach / PEG_R) / DEG
  const hangsClear = (angle: number) => {
    const d = ((angle % SEGMENT_DEG) + SEGMENT_DEG) % SEGMENT_DEG
    return d >= clearDeg && d <= SEGMENT_DEG - clearDeg
  }
  /** Below this wheel speed (deg/s) the sprung tongue slips back off its peg. */
  const RELEASE_SPEED = 4
  let lastAngle = Number.NaN
  const applyFlap = () => {
    flapPivot.rotation.z = flap.phi * 0.62
    bend.uBend.value = Math.sin(flap.phi * 0.38) * FLAP_L
  }

  return {
    group,
    rotor,
    leds,
    bulbs,
    faceMaterial,
    setAngle(degrees) {
      rotor.rotation.z = -degrees * DEG
    },
    setHighlight(segment, amount) {
      highlight.uWin.value = segment
      highlight.uWinAmt.value = amount
    },
    setGlow(value) {
      highlight.uGlow.value = value
    },
    setBlur(radians) {
      highlight.uBlur.value = Math.min(radians, 0.35)
    },
    setLedColor(color) {
      ;(leds.bulbs.material as MeshStandardMaterial).emissive.copy(color)
    },
    step(dt, angle) {
      const h = Math.min(dt, 0.05)
      const sub = Math.max(1, Math.ceil(h / 0.004))
      for (let k = 0; k < sub; k += 1) {
        const dts = h / sub
        flap.omega += (-SPRING * SPRING * flap.phi - 2 * DAMP * SPRING * flap.omega) * dts
        flap.phi += flap.omega * dts
      }
      const stopped = dt > 0 && Math.abs(angle - lastAngle) / dt < RELEASE_SPEED
      lastAngle = angle
      const push = stopped && hangsClear(angle) ? -1 : forced(angle)
      if (push >= 0 && flap.phi < push) {
        flap.omega = Math.max(flap.omega, (push - flap.phi) / Math.max(h, 1e-3))
        flap.phi = push
      }
      // The tip cannot swing through the peg on its left either.
      flap.phi = Math.max(flap.phi, -FLAP_MAX)
      applyFlap()
      const tick = tickIndex(angle)
      const snapped = !Number.isNaN(lastTick) && tick > lastTick
      lastTick = tick
      return snapped
    },
    settle(angle) {
      flap.phi = hangsClear(angle) ? 0 : Math.max(0, forced(angle))
      flap.omega = 0
      lastAngle = angle
      lastTick = tickIndex(angle)
      applyFlap()
    },
  }
}

/** Hub cap: a striped synthwave sun on plum lacquer, ringed in cyan. */
function paintCap(g: Ctx, w: number, h: number) {
  const c = w / 2
  g.fillStyle = '#12061f'
  g.fillRect(0, 0, w, h)
  const glow = g.createRadialGradient(c, c, 0, c, c, c)
  glow.addColorStop(0, '#3a0d4f')
  glow.addColorStop(1, '#0c0416')
  g.fillStyle = glow
  g.beginPath()
  g.arc(c, c, c, 0, Math.PI * 2)
  g.fill()
  // Sun.
  const sunR = c * 0.5
  const sunY = c * 0.98
  g.save()
  g.beginPath()
  g.arc(c, sunY, sunR, Math.PI, 0)
  g.closePath()
  g.clip()
  const sun = g.createLinearGradient(0, sunY - sunR, 0, sunY)
  sun.addColorStop(0, '#ffe066')
  sun.addColorStop(0.5, '#ff7a3d')
  sun.addColorStop(1, '#ff2a8a')
  g.fillStyle = sun
  g.fillRect(c - sunR, sunY - sunR, sunR * 2, sunR)
  g.fillStyle = '#12061f'
  for (let k = 0; k < 5; k += 1) {
    const y = sunY - sunR * 0.42 + k * sunR * 0.11
    g.fillRect(c - sunR, y, sunR * 2, 3 + k * 3)
  }
  g.restore()
  // Wordmark.
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `italic 700 118px ${SANS_FONT}`
  if ('letterSpacing' in g) (g as unknown as { letterSpacing: string }).letterSpacing = '8px'
  const text = g.createLinearGradient(0, c * 1.12, 0, c * 1.42)
  text.addColorStop(0, '#ffffff')
  text.addColorStop(1, '#19d3ff')
  g.shadowColor = 'rgba(25,211,255,0.9)'
  g.shadowBlur = 18
  g.fillStyle = text
  g.fillText('CRAZY', c, c * 1.22)
  g.font = `italic 700 92px ${SANS_FONT}`
  g.shadowColor = 'rgba(255,42,138,0.9)'
  g.fillStyle = '#ff5fb0'
  g.fillText('TIME', c, c * 1.5)
  g.shadowBlur = 0
  // Rings.
  g.strokeStyle = '#19d3ff'
  g.lineWidth = 14
  g.beginPath()
  g.arc(c, c, c * 0.93, 0, Math.PI * 2)
  g.stroke()
  g.strokeStyle = 'rgba(255,42,138,0.8)'
  g.lineWidth = 5
  g.beginPath()
  g.arc(c, c, c * 0.84, 0, Math.PI * 2)
  g.stroke()
}
