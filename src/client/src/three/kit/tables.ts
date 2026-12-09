/**
 * Card tables kit: a half-moon blackjack table, an oval poker table, an Art Deco
 * pendant lamp and leather stools. Geometry and felt prints are generated here.
 *
 *   const bj = buildBlackjackTable(bag, { envMap })
 *   scene.add(bj.group)            // origin = floor under the table centre
 *   bj.seats[i]                    // local betting-circle centres on the felt
 *   bj.feltY                       // felt height
 *
 * Tables face +Z: players sit on the +Z side, the dealer on -Z.
 * Felt prints are cached canvases; textures are tracked in the bag.
 */
import {
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Quaternion,
  Shape,
  ShapeGeometry,
  SpotLight,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
  type Texture,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { DisposeBag } from '@/three/core'
import { color, materials, palette } from '@/three/look'
import { canvasTexture, css, DISPLAY_FONT, fan, paintOnce, SANS_FONT, speckle, type Ctx } from './canvas'

export interface TableKit {
  group: Group
  /** Felt surface height (local y). */
  feltY: number
  /** Betting spots / seat fronts on the felt, local. */
  seats: Vector3[]
  /** Where each seat's stool stands (local), facing the table. */
  stools: { position: Vector3; yaw: number }[]
  /** Dealer / board card spot, local. */
  centre: Vector3
  /** The felt material (its emissive can be raised for a highlight). */
  felt: MeshPhysicalMaterial
}

type Track = <T extends { dispose(): void }>(x: T) => T

function env<T extends MeshPhysicalMaterial>(material: T, envMap: Texture | null | undefined, intensity = 1): T {
  if (envMap) {
    material.envMap = envMap
    material.envMapIntensity = intensity
  }
  return material
}

/** ShapeGeometry lying flat (shape XY → world XZ, shape +Y = world -Z), UVs over the bounds. */
function flatShape(shape: Shape, segments: number, bounds: { x0: number; x1: number; y0: number; y1: number }): BufferGeometry {
  const geometry = new ShapeGeometry(shape, segments)
  const pos = geometry.attributes.position!
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i += 1) {
    uv[i * 2] = (pos.getX(i) - bounds.x0) / (bounds.x1 - bounds.x0)
    uv[i * 2 + 1] = (pos.getY(i) - bounds.y0) / (bounds.y1 - bounds.y0)
  }
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

/** Extruded slab lying flat, top face at y = 0, going down by `depth`. */
function flatSlab(shape: Shape, depth: number, bevel = 0.012): BufferGeometry {
  const geometry = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 64,
  })
  // Shape +Y → world -Z (same as flatShape); extrusion goes up, then drop the top to y = 0.
  geometry.rotateX(-Math.PI / 2)
  // The bevel adds `bevel` above the top cap; put the very top at y = 0.
  geometry.translate(0, -depth - (bevel > 0 ? bevel : 0), 0)
  return geometry
}

/**
 * How a table is dressed. 'deco' is the club look (Bodoni, brass fans); 'neon' is
 * the after-dark arcade look (wide caps, a striped sunset motif, chrome).
 */
export interface TableStyle {
  /** Part of the printed felt's cache key. */
  id: string
  felt: number
  /** Printed lines and house text. */
  ink: number
  /** Betting circles and the motif. */
  accent: number
  type: 'deco' | 'neon'
  metal: 'brass' | 'chrome'
  leather: number
}

export const DECO_BLACKJACK: TableStyle = {
  id: 'deco',
  felt: palette.felt,
  ink: palette.brassPale,
  accent: palette.brassPale,
  type: 'deco',
  metal: 'brass',
  leather: palette.leather,
}
export const DECO_POKER: TableStyle = {
  id: 'deco',
  felt: palette.feltWine,
  ink: palette.brassPale,
  accent: palette.brassPale,
  type: 'deco',
  metal: 'brass',
  leather: 0x1b0a08,
}

/** A setting sun cut by horizontal bands: the neon tables' motif. Opens upward from (cx, cy). */
function sunMotif(g: Ctx, cx: number, cy: number, radius: number, colour: string, bands = 6) {
  g.save()
  g.beginPath()
  g.arc(cx, cy, radius, Math.PI, 0)
  g.closePath()
  g.clip()
  g.fillStyle = colour
  g.fillRect(cx - radius, cy - radius, radius * 2, radius)
  // Bands widen toward the horizon.
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < bands; i += 1) {
    const t = i / bands
    const y = cy - radius * 0.55 * (1 - t) - radius * 0.02
    const h = radius * (0.015 + 0.05 * t)
    g.fillRect(cx - radius, y, radius * 2, h)
  }
  g.restore()
}

function motif(style: TableStyle, g: Ctx, cx: number, cy: number, radius: number, colour: string, rays: number, line: number) {
  if (style.type === 'neon') sunMotif(g, cx, cy, radius * 0.8, colour)
  else fan(g, cx, cy, radius, colour, { rays, line })
}

/** The felt material ships with a mottle map; free it before the print replaces it. */
function disposeMap(material: MeshPhysicalMaterial) {
  material.map?.dispose()
}

function metalFor(style: TableStyle, track: Track, envMap: Texture | null | undefined, roughness: number) {
  return style.metal === 'chrome'
    ? env(track(materials.chrome({ roughness: roughness * 0.6 })), envMap, 1.2)
    : env(track(materials.polishedBrass({ roughness })), envMap, 1.2)
}

function feltBase(g: Ctx, w: number, h: number, hex: number) {
  const base = color(hex)
  const r = Math.round(Math.pow(base.r, 1 / 2.2) * 255)
  const gg = Math.round(Math.pow(base.g, 1 / 2.2) * 255)
  const b = Math.round(Math.pow(base.b, 1 / 2.2) * 255)
  const grad = g.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, Math.max(w, h) * 0.7)
  grad.addColorStop(0, `rgb(${r},${gg},${b})`)
  grad.addColorStop(1, `rgb(${r * 0.62},${gg * 0.62},${b * 0.62})`)
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  speckle(g, w, h, 10)
}

// ---------------------------------------------------------------------------
// Stools

export function buildStools(
  bag: DisposeBag,
  places: { position: Vector3; yaw: number }[],
  envMap?: Texture | null,
  style: Pick<TableStyle, 'leather' | 'metal'> = DECO_BLACKJACK,
): Group {
  const track: Track = (x) => bag.track(x)
  const group = new Group()
  const n = places.length
  const seatGeometry = (() => {
    const cushion = new CylinderGeometry(0.21, 0.19, 0.09, 32)
    cushion.translate(0, 0.045, 0)
    const welt = new CylinderGeometry(0.215, 0.215, 0.02, 32)
    welt.translate(0, 0.07, 0)
    const merged = mergeGeometries([cushion, welt])!
    cushion.dispose()
    welt.dispose()
    return track(merged)
  })()
  const postGeometry = (() => {
    const post = new CylinderGeometry(0.025, 0.03, 0.6, 16)
    post.translate(0, 0.33, 0)
    const foot = new CylinderGeometry(0.17, 0.2, 0.025, 32)
    foot.translate(0, 0.0125, 0)
    const ring = new CylinderGeometry(0.16, 0.16, 0.012, 32, 1, true)
    ring.translate(0, 0.26, 0)
    const merged = mergeGeometries([post, foot, ring])!
    post.dispose()
    foot.dispose()
    ring.dispose()
    return track(merged)
  })()
  // Blackened bronze frame: the brass belongs to the tables, not the furniture around them.
  const leather = env(track(materials.leather({ color: style.leather })), envMap, 0.6)
  const brass =
    style.metal === 'chrome'
      ? env(track(materials.chrome({ color: 0x2a2a30, roughness: 0.3 })), envMap, 0.9)
      : env(track(materials.brass({ color: 0x3a2a18, brushed: 'linear', roughness: 0.4 })), envMap, 0.8)
  const seats = new InstancedMesh(seatGeometry, leather, n)
  const posts = new InstancedMesh(postGeometry, brass, n)
  const m = new Matrix4()
  const q = new Quaternion()
  const up = new Vector3(0, 1, 0)
  const s = new Vector3(1, 1, 1)
  places.forEach((place, i) => {
    q.setFromAxisAngle(up, place.yaw)
    posts.setMatrixAt(i, m.compose(place.position, q, s))
    const top = place.position.clone()
    top.y += 0.62
    seats.setMatrixAt(i, m.compose(top, q, s))
  })
  seats.castShadow = posts.castShadow = true
  seats.receiveShadow = true
  group.add(seats, posts)
  return group
}

// ---------------------------------------------------------------------------
// Blackjack

const BJ = { radius: 1.05, back: 0.22, rail: 0.065, height: 0.78 }

function blackjackPrint(seats: number, style: TableStyle) {
  const W = 2048
  const H = 1280
  const neon = style.type === 'neon'
  return paintOnce(`kit:felt-bj:${seats}:${style.id}`, W, H, (g) => {
    feltBase(g, W, H, style.felt)
    // UV space: x over [-R, R], y over [-R, back]; the arc centre is at (0, 0).
    const R = BJ.radius
    const sx = W / (2 * R)
    const sy = H / (R + BJ.back)
    const cx = W / 2
    const cy = BJ.back * sy // canvas y of shape y = 0 (canvas y grows downward = shape y decreasing)
    const toCanvas = (x: number, y: number): [number, number] => [cx + x * sx, cy - y * sy]
    const gold = css(style.accent, 0.92)
    const ivory = neon ? css(style.ink, 0.9) : css(palette.ivory, 0.88)
    g.strokeStyle = gold
    g.fillStyle = gold
    // Two printed arcs carrying the house lines.
    const arc = (r: number, width: number) => {
      g.beginPath()
      g.lineWidth = width
      g.ellipse(cx, cy, r * sx, r * sy, 0, 0.12 * Math.PI, 0.88 * Math.PI)
      g.stroke()
    }
    arc(0.62, 4)
    arc(0.5, 2)
    const text = (t: string, r: number, size: number, font: string) => {
      g.save()
      g.font = font.replace('$', String(size))
      g.fillStyle = ivory
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      const chars = t.split('')
      const spacing = size * 0.62
      const total = spacing * (chars.length - 1)
      chars.forEach((ch, i) => {
        const along = -total / 2 + i * spacing
        const a = Math.PI / 2 - along / (r * sx)
        const [x, y] = [cx + Math.cos(a) * r * sx, cy + Math.sin(a) * r * sy]
        g.save()
        g.translate(x, y)
        g.rotate(a - Math.PI / 2)
        g.fillText(ch, 0, 0)
        g.restore()
      })
      g.restore()
    }
    if (neon) {
      text('BLACKJACK  PAYS  3  TO  2', 0.565, 40, `500 $px ${SANS_FONT}`)
      text('DEALER STANDS ON ALL 17  ·  INSURANCE PAYS 2 TO 1', 0.445, 24, `400 $px ${SANS_FONT}`)
    } else {
      text('BLACKJACK PAYS 3 TO 2', 0.565, 46, `600 $px ${DISPLAY_FONT}`)
      text('DEALER STANDS ON ALL 17s  ·  INSURANCE PAYS 2 TO 1', 0.445, 26, `500 $px ${SANS_FONT}`)
    }
    // Betting circles (thin brass rings with a small fan).
    for (let i = 0; i < seats; i += 1) {
      const a = Math.PI * (0.16 + (0.68 * i) / (seats - 1))
      const [x, y] = toCanvas(Math.cos(a) * 0.8, -Math.sin(a) * 0.8)
      g.beginPath()
      g.lineWidth = 3
      g.strokeStyle = gold
      g.ellipse(x, y, 0.07 * sx, 0.07 * sy, 0, 0, Math.PI * 2)
      g.stroke()
      g.save()
      g.translate(x, y)
      g.rotate(Math.PI / 2 - a)
      motif(style, g, 0, 0.03 * sy, 0.045 * sx, css(style.accent, 0.5), 9, 2)
      g.restore()
    }
    // Dealer's fan inlay.
    const [fx, fy] = toCanvas(0, 0.02)
    motif(style, g, fx, fy, 0.22 * sx, css(style.accent, 0.35), 15, 3)
  })
}

export function buildBlackjackTable(
  bag: DisposeBag,
  options: { seats?: number; envMap?: Texture | null; style?: TableStyle } = {},
): TableKit {
  const track: Track = (x) => bag.track(x)
  const { seats = 7, envMap, style = DECO_BLACKJACK } = options
  const R = BJ.radius
  const group = new Group()
  group.name = 'blackjack-table'
  const feltY = BJ.height

  // The D outline: a straight dealer edge at +back, the arc toward the players.
  const outline = (r: number, back: number) => {
    const shape = new Shape()
    shape.moveTo(-r, back)
    shape.lineTo(r, back)
    shape.lineTo(r, 0)
    shape.absarc(0, 0, r, 0, -Math.PI, true)
    shape.lineTo(-r, back)
    return shape
  }
  const printTex = track(canvasTexture(blackjackPrint(seats, style), { anisotropy: 12 }))
  const felt = env(track(materials.felt({ color: 0xffffff, repeat: 10 })), envMap, 0.5)
  disposeMap(felt)
  felt.map = printTex
  felt.sheenColor.copy(color(style.felt, 1.6))
  const feltMesh = new Mesh(track(flatShape(outline(R, BJ.back), 96, { x0: -R, x1: R, y0: -R, y1: BJ.back })), felt)
  feltMesh.position.y = feltY
  feltMesh.receiveShadow = true
  group.add(feltMesh)

  const lacquer = env(track(materials.lacquer({ clearcoatRoughness: 0.05, smudge: 0.6 })), envMap, 1)
  const brass = metalFor(style, track, envMap, 0.16)
  const leather = env(track(materials.leather({ color: style.leather })), envMap, 0.5)

  // Apron (lacquer slab under the felt and rail).
  const apron = new Mesh(track(flatSlab(outline(R + BJ.rail, BJ.back + 0.04), 0.1, 0.02)), lacquer)
  apron.position.y = feltY - 0.004
  apron.castShadow = true
  apron.receiveShadow = true
  group.add(apron)

  // Padded leather rail along the arc.
  const arcPoints: Vector3[] = []
  for (let i = 0; i <= 48; i += 1) {
    const a = Math.PI * (i / 48)
    arcPoints.push(new Vector3(Math.cos(a) * (R + 0.02), feltY + 0.03, Math.sin(a) * (R + 0.02)))
  }
  const railCurve = new CatmullRomCurve3(arcPoints)
  const rail = new Mesh(track(new TubeGeometry(railCurve, 160, BJ.rail, 20, false)), leather)
  rail.scale.y = 0.75
  rail.position.y = feltY * 0.25
  rail.castShadow = true
  group.add(rail)
  // Brass inner trim and the dealer-edge trim.
  const trim = new Mesh(
    track(
      new TubeGeometry(
        new CatmullRomCurve3(arcPoints.map((p) => new Vector3(p.x * 0.955, feltY + 0.006, p.z * 0.955))),
        160,
        0.006,
        8,
        false,
      ),
    ),
    brass,
  )
  group.add(trim)
  const edge = new Mesh(track(new RoundedBoxGeometry(2 * R + 0.12, 0.05, 0.06, 3, 0.012)), lacquer)
  edge.position.set(0, feltY + 0.005, -BJ.back - 0.03)
  group.add(edge)
  const edgeTrim = new Mesh(track(new CylinderGeometry(0.006, 0.006, 2 * R + 0.1, 8)), brass)
  edgeTrim.rotation.z = Math.PI / 2
  edgeTrim.position.set(0, feltY + 0.032, -BJ.back - 0.002)
  group.add(edgeTrim)

  // Chip tray at the dealer edge (lacquer with brass lip).
  const tray = new Mesh(track(new RoundedBoxGeometry(0.62, 0.03, 0.14, 2, 0.01)), lacquer)
  tray.position.set(0, feltY + 0.01, -BJ.back + 0.1)
  group.add(tray)

  // Pedestal: a tapered lacquer column with a brass foot ring.
  const column = new Mesh(track(new CylinderGeometry(0.18, 0.28, feltY - 0.1, 32)), lacquer)
  column.position.set(0, (feltY - 0.1) / 2, -0.25)
  column.castShadow = true
  group.add(column)
  const foot = new Mesh(track(new CylinderGeometry(0.42, 0.45, 0.04, 48)), brass)
  foot.position.set(0, 0.02, -0.25)
  group.add(foot)

  const seatSpots: Vector3[] = []
  const stools: { position: Vector3; yaw: number }[] = []
  for (let i = 0; i < seats; i += 1) {
    const a = Math.PI * (0.16 + (0.68 * i) / (seats - 1))
    seatSpots.push(new Vector3(Math.cos(a) * 0.8, feltY, Math.sin(a) * 0.8))
    stools.push({ position: new Vector3(Math.cos(a) * (R + 0.42), 0, Math.sin(a) * (R + 0.42)), yaw: -a + Math.PI / 2 })
  }
  return { group, feltY, seats: seatSpots, stools, centre: new Vector3(0, feltY, -BJ.back + 0.22), felt }
}

// ---------------------------------------------------------------------------
// Poker

const PK = { half: 0.72, radius: 0.62, rail: 0.075, height: 0.76 }

function stadium(half: number, r: number): Shape {
  const s = new Shape()
  s.moveTo(-half, -r)
  s.lineTo(half, -r)
  s.absarc(half, 0, r, -Math.PI / 2, Math.PI / 2, false)
  s.lineTo(-half, r)
  s.absarc(-half, 0, r, Math.PI / 2, (3 * Math.PI) / 2, false)
  return s
}

function stadiumPoint(half: number, r: number, t: number): Vector3 {
  // t in [0,1) around the perimeter, starting at the near (+Z) straight.
  const straight = 2 * half
  const bend = Math.PI * r
  const total = 2 * straight + 2 * bend
  let d = (((t % 1) + 1) % 1) * total
  if (d < straight) return new Vector3(-half + d, 0, r)
  d -= straight
  if (d < bend) {
    const a = Math.PI / 2 - d / r
    return new Vector3(half + Math.cos(a) * r, 0, Math.sin(a) * r)
  }
  d -= bend
  if (d < straight) return new Vector3(half - d, 0, -r)
  d -= straight
  const a = -Math.PI / 2 - d / r
  return new Vector3(-half + Math.cos(a) * r, 0, Math.sin(a) * r)
}

function pokerPrint(style: TableStyle) {
  const W = 2048
  const H = 1024
  const neon = style.type === 'neon'
  return paintOnce(`kit:felt-poker:${style.id}`, W, H, (g) => {
    feltBase(g, W, H, style.felt)
    const sx = W / (2 * (PK.half + PK.radius))
    const sy = H / (2 * PK.radius)
    const cx = W / 2
    const cy = H / 2
    // The racetrack betting line.
    g.strokeStyle = css(style.ink, 0.8)
    g.lineWidth = 4
    const r = PK.radius * 0.72
    g.beginPath()
    g.moveTo(cx - PK.half * sx, cy - r * sy)
    g.lineTo(cx + PK.half * sx, cy - r * sy)
    g.ellipse(cx + PK.half * sx, cy, r * sx, r * sy, 0, -Math.PI / 2, Math.PI / 2)
    g.lineTo(cx - PK.half * sx, cy + r * sy)
    g.ellipse(cx - PK.half * sx, cy, r * sx, r * sy, 0, Math.PI / 2, (3 * Math.PI) / 2)
    g.stroke()
    motif(style, g, cx, cy + 0.12 * sy, 0.26 * sx, css(style.accent, neon ? 0.4 : 0.28), 17, 4)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    if (neon) {
      g.font = `500 54px ${SANS_FONT}`
      g.fillStyle = css(style.ink, 0.6)
      if ('letterSpacing' in g) (g as Ctx & { letterSpacing: string }).letterSpacing = '22px'
      g.fillText('LEGACY', cx + 11, cy + 0.22 * sy)
    } else {
      g.font = `italic 500 72px ${DISPLAY_FONT}`
      g.fillStyle = css(style.ink, 0.5)
      g.fillText('Legacy', cx, cy + 0.2 * sy)
    }
  })
}

export function buildPokerTable(bag: DisposeBag, options: { seats?: number; envMap?: Texture | null; style?: TableStyle } = {}): TableKit {
  const track: Track = (x) => bag.track(x)
  const { seats = 9, envMap, style = DECO_POKER } = options
  const { half, radius: r, rail: railR, height: feltY } = PK
  const group = new Group()
  group.name = 'poker-table'

  const printTex = track(canvasTexture(pokerPrint(style), { anisotropy: 12 }))
  const felt = env(track(materials.felt({ color: 0xffffff, repeat: 10 })), envMap, 0.5)
  disposeMap(felt)
  felt.map = printTex
  // Red saturates fast under a warm lamp; hold the wine felt down.
  if (style.type === 'deco') felt.color.setScalar(0.62)
  felt.sheenColor.copy(color(style.felt, 1.4))
  const feltMesh = new Mesh(track(flatShape(stadium(half, r), 48, { x0: -half - r, x1: half + r, y0: -r, y1: r })), felt)
  feltMesh.position.y = feltY
  feltMesh.receiveShadow = true
  group.add(feltMesh)

  const lacquer = env(track(materials.lacquer({ clearcoatRoughness: 0.05, smudge: 0.6 })), envMap, 1)
  const brass = metalFor(style, track, envMap, 0.16)
  const leather = env(track(materials.leather({ color: style.leather })), envMap, 0.5)

  // Lacquer racetrack (the wooden rim players rest drinks on) and apron.
  const rimShape = stadium(half, r + 0.16)
  rimShape.holes.push(stadium(half, r))
  const rim = new Mesh(track(flatSlab(rimShape, 0.02, 0.006)), lacquer)
  rim.position.y = feltY + 0.012
  rim.receiveShadow = true
  group.add(rim)
  const apron = new Mesh(track(flatSlab(stadium(half, r + 0.24), 0.1, 0.02)), lacquer)
  apron.position.y = feltY - 0.01
  apron.castShadow = true
  group.add(apron)

  // Padded rail around the outside.
  const railPoints: Vector3[] = []
  for (let i = 0; i < 96; i += 1) railPoints.push(stadiumPoint(half, r + 0.24, i / 96).setY(feltY + 0.02))
  const rail = new Mesh(track(new TubeGeometry(new CatmullRomCurve3(railPoints, true), 240, railR, 20, true)), leather)
  rail.castShadow = true
  group.add(rail)
  const trimPoints: Vector3[] = []
  for (let i = 0; i < 96; i += 1) trimPoints.push(stadiumPoint(half, r + 0.004, i / 96).setY(feltY + 0.014))
  const trim = new Mesh(track(new TubeGeometry(new CatmullRomCurve3(trimPoints, true), 240, 0.005, 8, true)), brass)
  group.add(trim)

  // Two pedestals.
  for (const x of [-half * 0.7, half * 0.7]) {
    const column = new Mesh(track(new CylinderGeometry(0.12, 0.2, feltY - 0.1, 32)), lacquer)
    column.position.set(x, (feltY - 0.1) / 2, 0)
    column.castShadow = true
    const foot = new Mesh(track(new CylinderGeometry(0.3, 0.33, 0.035, 40)), brass)
    foot.position.set(x, 0.018, 0)
    group.add(column, foot)
  }

  const seatSpots: Vector3[] = []
  const stools: { position: Vector3; yaw: number }[] = []
  for (let i = 0; i < seats; i += 1) {
    // Even spacing around the perimeter, leaving the dealer's place (far side centre) free.
    const total = 4 * half + 2 * Math.PI * r
    const far = (3 * half + Math.PI * r) / total
    const gap = 0.12
    const t = far + gap / 2 + ((1 - gap) * (i + 0.5)) / seats
    const p = stadiumPoint(half, r - 0.16, t)
    seatSpots.push(p.setY(feltY))
    const s = stadiumPoint(half, r + 0.62, t)
    const yaw = Math.atan2(-s.x, -s.z)
    stools.push({ position: s, yaw })
  }
  return { group, feltY, seats: seatSpots, stools, centre: new Vector3(0, feltY, -0.05), felt }
}

// ---------------------------------------------------------------------------
// Pendant lamp: three stepped brass shades on a bar, warm diffusers underneath,
// and a spot light. Origin = the bottom of the shades.

export interface PendantLamp {
  group: Group
  light: SpotLight
  diffuser: Material & { emissiveIntensity: number }
}

export function buildPendantLamp(
  bag: DisposeBag,
  options: {
    length?: number
    shades?: number
    drop?: number
    envMap?: Texture | null
    tint?: number
    metal?: 'brass' | 'chrome'
    rods?: boolean
  } = {},
): PendantLamp {
  const track: Track = (x) => bag.track(x)
  const { length = 1.4, shades = 3, drop = 1.6, envMap, tint = palette.keyWarm, metal = 'brass', rods = true } = options
  const group = new Group()
  group.name = 'pendant-lamp'
  const profile = [
    new Vector2(0.2, 0),
    new Vector2(0.196, 0.01),
    new Vector2(0.17, 0.05),
    new Vector2(0.15, 0.06),
    new Vector2(0.12, 0.11),
    new Vector2(0.1, 0.12),
    new Vector2(0.06, 0.16),
    new Vector2(0.02, 0.17),
  ]
  const parts: BufferGeometry[] = []
  const discs: BufferGeometry[] = []
  for (let i = 0; i < shades; i += 1) {
    const x = shades === 1 ? 0 : -length / 2 + (length * i) / (shades - 1)
    const lathe = new LatheGeometry(profile, 48)
    lathe.translate(x, 0, 0)
    parts.push(lathe)
    const disc = new CylinderGeometry(0.185, 0.185, 0.004, 40)
    disc.translate(x, 0.012, 0)
    discs.push(disc)
  }
  const bar = new CylinderGeometry(0.014, 0.014, length + 0.1, 12)
  bar.rotateZ(Math.PI / 2)
  bar.translate(0, 0.19, 0)
  parts.push(bar)
  for (const x of rods ? [-length * 0.35, length * 0.35] : []) {
    const rod = new CylinderGeometry(0.005, 0.005, drop, 6)
    rod.translate(x, 0.19 + drop / 2, 0)
    parts.push(rod)
  }
  const shell = mergeGeometries(parts)!
  parts.forEach((p) => p.dispose())
  const glass = mergeGeometries(discs)!
  discs.forEach((p) => p.dispose())
  const brass =
    metal === 'chrome'
      ? env(track(materials.chrome({ roughness: 0.14 })), envMap, 1.3)
      : env(track(materials.polishedBrass({ roughness: 0.2 })), envMap, 1.3)
  brass.side = DoubleSide
  const diffuser = track(materials.led({ color: tint, intensity: 2.6, base: 0x221122 }))
  group.add(new Mesh(track(shell), brass), new Mesh(track(glass), diffuser))
  const light = new SpotLight(color(tint), 30, 5, 0.62, 0.7, 2)
  light.position.set(0, 0, 0)
  light.target.position.set(0, -2, 0)
  group.add(light, light.target)
  return { group, light, diffuser }
}

export { stadiumPoint }
