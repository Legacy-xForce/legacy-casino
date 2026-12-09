/**
 * The ten-seat hero poker table in the retrowave hall: violet felt with a woven
 * nap and a neon betting line, a gloss racetrack with chrome cup holders, a padded
 * black leather rail with stitched seams, twin pedestals and neon under the rail.
 * The felt's lettering and board outlines are a separate decal, so they read from
 * the viewer whichever way the table stands.
 *
 *   const table = buildPokerHeroTable(bag, { envMap, detail })
 *   table.setOrientation('tall')   // phone: the table stands lengthways
 *   table.setDeck(0..1)            // height of the dealer's deck
 */
import {
  BoxGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Texture,
} from 'three'
import type { DisposeBag } from '@/three/core'
import { color, materials, palette } from '@/three/look'
import { canvasTexture, paintOnce, paintRng, SANS_FONT, type Ctx } from '@/three/kit/canvas'
import type { NeonStroke } from '@/three/kit/neon'
import {
  boardCard,
  CARD_H,
  CARD_W,
  deckSpot,
  FELT_Y,
  HALF,
  perimeter,
  PERIMETER,
  R,
  RAIL_AT,
  RAIL_R,
  SIZES,
  SLOTS,
  TRACK,
  type Orientation,
} from './layout'

const MAGENTA = '#ff2a8a'
const CYAN = '#19d3ff'
const LEATHER = 0x1c1230
/** Printed canvas px per metre at detail 1. */
const PX = 1500
const OUTER = R + TRACK + 0.1
/** The decal covers this much felt, metres. */
const DECAL = { w: 1.1, h: 0.8 }

export interface PokerHeroTable {
  /** Everything on the table; add to the scene. */
  group: Group
  /** The part that turns with the orientation; table neon belongs here. */
  body: Group
  strokes: NeonStroke[]
  /** The dealer button puck, positioned by the scene. */
  puck: Group
  setOrientation(o: Orientation): void
  /** Height of the dealer's deck, 0..1. */
  setDeck(fraction: number): void
  /** World height of the top of the deck. */
  deckTop(): number
}

type Track = <T extends { dispose(): void }>(x: T) => T

function letterSpacing(g: Ctx, value: string) {
  if ('letterSpacing' in g) (g as Ctx & { letterSpacing: string }).letterSpacing = value
}

function stadiumPath(g: Ctx, cx: number, cy: number, half: number, r: number) {
  g.beginPath()
  g.moveTo(cx - half, cy - r)
  g.lineTo(cx + half, cy - r)
  g.arc(cx + half, cy, r, -Math.PI / 2, Math.PI / 2)
  g.lineTo(cx - half, cy + r)
  g.arc(cx - half, cy, r, Math.PI / 2, (Math.PI * 3) / 2)
  g.closePath()
}

/** The felt in wide orientation; canvas x = (x + HALF + R)·PX, y = (z + R)·PX. */
function paintFelt(g: Ctx, glow: boolean) {
  const W = 2 * (HALF + R) * PX
  const H = 2 * R * PX
  const cx = W / 2
  const cy = H / 2
  if (glow) {
    g.fillStyle = '#000'
    g.fillRect(0, 0, W, H)
  } else {
    const base = g.createRadialGradient(cx, cy, 0, cx, cy, W * 0.55)
    base.addColorStop(0, '#4a2390')
    base.addColorStop(0.55, '#2d1362')
    base.addColorStop(1, '#16083a')
    g.fillStyle = base
    g.fillRect(0, 0, W, H)
    // Woven nap: two faint thread sets and a little mottle.
    g.lineWidth = 1
    for (const [dir, stroke] of [
      [1, 'rgba(255,255,255,0.05)'],
      [-1, 'rgba(0,0,0,0.07)'],
    ] as const) {
      g.strokeStyle = stroke
      for (let i = -H; i < W + H; i += 5) {
        g.beginPath()
        g.moveTo(i, 0)
        g.lineTo(i + H * dir, H)
        g.stroke()
      }
    }
    const rand = paintRng(53)
    for (let i = 0; i < 2600; i += 1) {
      g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.035)'
      g.beginPath()
      g.arc(rand() * W, rand() * H, 5 + rand() * 26, 0, Math.PI * 2)
      g.fill()
    }
  }
  const line = (inset: number, width: number, colour: string) => {
    stadiumPath(g, cx, cy, HALF * PX, (R - inset) * PX)
    g.lineWidth = width
    g.strokeStyle = colour
    g.stroke()
  }
  // The betting line, double struck, and a fine ring near the rail.
  line(0.285, glow ? 8 : 6, glow ? MAGENTA : 'rgba(255,42,138,0.78)')
  line(0.302, glow ? 3 : 2, glow ? CYAN : 'rgba(25,211,255,0.6)')
  line(0.032, glow ? 5 : 3, glow ? CYAN : 'rgba(25,211,255,0.72)')
}

/** House mark, board outlines and the game line, in the decal's own metres. */
function paintDecal(g: Ctx, o: Orientation, k: number) {
  const W = DECAL.w * PX * k
  const H = DECAL.h * PX * k
  g.clearRect(0, 0, W, H)
  const s = PX * k
  const X = (x: number) => W / 2 + x * s
  const Y = (z: number) => H / 2 + z * s
  // Banded sun behind the pot.
  const sunY = Y(o === 'wide' ? -0.075 : -0.16)
  const radius = 0.2 * s
  g.save()
  g.beginPath()
  g.arc(X(0), sunY, radius, Math.PI, 0)
  g.closePath()
  g.clip()
  const heat = g.createLinearGradient(0, sunY - radius, 0, sunY)
  heat.addColorStop(0, 'rgba(255,179,71,0.34)')
  heat.addColorStop(1, 'rgba(255,42,138,0.3)')
  g.fillStyle = heat
  g.fillRect(X(0) - radius, sunY - radius, radius * 2, radius)
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 7; i += 1)
    g.fillRect(X(0) - radius, sunY - radius * 0.56 * (1 - i / 7) - radius * 0.02, radius * 2, radius * (0.016 + 0.006 * i))
  g.restore()
  // Five board outlines.
  g.strokeStyle = 'rgba(214,246,255,0.26)'
  g.lineWidth = 3 * k
  const scale = SIZES[o].board
  for (let i = 0; i < 5; i += 1) {
    const c = boardCard(i, o)
    const w = (CARD_W * scale + 0.006) * s
    const h = (CARD_H * scale + 0.006) * s
    g.beginPath()
    g.roundRect(X(c.x) - w / 2, Y(c.z) - h / 2, w, h, 0.009 * s)
    g.stroke()
  }
  const bottom = boardCard(2, o).z + (CARD_H * scale) / 2
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = 'rgba(224,248,255,0.78)'
  g.font = `600 ${0.046 * s}px ${SANS_FONT}`
  letterSpacing(g, `${0.022 * s}px`)
  g.fillText('LEGACY', X(0) + 0.011 * s, Y(bottom + 0.042))
  g.fillStyle = 'rgba(255,204,110,0.82)'
  g.font = `600 ${0.025 * s}px ${SANS_FONT}`
  letterSpacing(g, `${0.004 * s}px`)
  g.fillText("NO-LIMIT HOLD'EM · 5 / 10", X(0), Y(bottom + 0.088))
  letterSpacing(g, '0px')
}

/** Stadium shape in shape space (shape +Y = world -Z), long axis along X. */
function stadium(half: number, r: number): Shape {
  const shape = new Shape()
  shape.moveTo(-half, r)
  shape.lineTo(half, r)
  shape.absarc(half, 0, r, Math.PI / 2, -Math.PI / 2, true)
  shape.lineTo(-half, -r)
  shape.absarc(-half, 0, r, (Math.PI * 3) / 2, Math.PI / 2, true)
  return shape
}

function flatFelt(): BufferGeometry {
  const geometry = new ShapeGeometry(stadium(HALF, R), 96)
  const pos = geometry.attributes.position!
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i += 1) {
    uv[i * 2] = (pos.getX(i) + HALF + R) / (2 * (HALF + R))
    uv[i * 2 + 1] = (pos.getY(i) + R) / (2 * R)
  }
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

/** A flat extruded slab whose top face sits at y = 0. */
function slab(shape: Shape, depth: number, bevel: number): BufferGeometry {
  const geometry = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 72,
  })
  geometry.rotateX(-Math.PI / 2)
  geometry.translate(0, -depth - bevel, 0)
  return geometry
}

/** A closed loop `offset` metres outside the felt edge. */
function loop(offset: number, y: number, steps = 160): Vector3[] {
  return Array.from({ length: steps }, (_, i) => {
    const p = perimeter((i / steps) * PERIMETER, 'wide')
    return new Vector3(p.x + p.nx * offset, y, p.z + p.nz * offset)
  })
}

function edgeStripes() {
  return paintOnce('poker:card-edges:v1', 64, 64, (g) => {
    for (let y = 0; y < 64; y += 4) {
      g.fillStyle = (y / 4) % 2 ? '#cbc3d6' : '#f1ede4'
      g.fillRect(0, y, 64, 4)
    }
  })
}

function puckCanvas() {
  return paintOnce('poker:puck:v1', 256, 256, (g) => {
    g.fillStyle = '#f4efff'
    g.fillRect(0, 0, 256, 256)
    g.strokeStyle = MAGENTA
    g.lineWidth = 14
    g.beginPath()
    g.arc(128, 128, 106, 0, Math.PI * 2)
    g.stroke()
    g.fillStyle = '#170a2e'
    g.font = `800 140px ${SANS_FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('D', 130, 138)
  })
}

export function buildPokerHeroTable(bag: DisposeBag, options: { envMap: Texture; detail?: number }): PokerHeroTable {
  const track: Track = (x) => bag.track(x)
  const { envMap } = options
  const detail = Math.max(0.4, Math.min(1, options.detail ?? 1))
  const env = <T extends MeshPhysicalMaterial>(m: T, k = 1): T => {
    m.envMap = envMap
    m.envMapIntensity = k
    return m
  }
  const group = new Group()
  group.name = 'hero-poker-table'
  const body = new Group()
  group.add(body)
  const add = <T extends Mesh>(mesh: T, to: Group = body): T => {
    mesh.userData.noContactShadow = true
    to.add(mesh)
    return mesh
  }

  // ---- Felt.
  const fw = Math.round(2 * (HALF + R) * PX * detail)
  const fh = Math.round(2 * R * PX * detail)
  const painter = (glow: boolean) => (g: Ctx) => {
    g.scale(detail, detail)
    paintFelt(g, glow)
  }
  const print = track(canvasTexture(paintOnce(`poker:felt:v1:${fw}`, fw, fh, painter(false)), { anisotropy: 16 }))
  const glowPrint = track(canvasTexture(paintOnce(`poker:felt-glow:v1:${fw}`, fw, fh, painter(true)), { anisotropy: 16 }))
  const felt = env(track(materials.felt({ color: 0xffffff, repeat: 14, sheen: 0.5 })), 0.35)
  felt.map?.dispose()
  felt.map = print
  felt.emissiveMap = glowPrint
  felt.emissive = new Color(1, 1, 1)
  felt.emissiveIntensity = 0.45
  felt.color.setScalar(0.74)
  felt.sheenColor = color(0x8a5cff, 0.7)
  const feltMesh = add(new Mesh(track(flatFelt()), felt))
  feltMesh.position.y = FELT_Y
  feltMesh.receiveShadow = true

  const lacquer = env(track(materials.lacquer({ color: 0x07040c, clearcoatRoughness: 0.34, smudge: 0.35 })), 1)
  // Semi-gloss: seen from above on a tall screen, a mirror ledge reflects the pendant whole.
  const wood = env(track(materials.lacquer({ color: 0x1a0b2c, clearcoatRoughness: 0.5, smudge: 0 })), 0.9)
  wood.clearcoat = 0.35
  wood.specularIntensity = 0.05
  const chrome = env(track(materials.chrome({ roughness: 0.07 })), 1.3)
  const leather = env(track(materials.leather({ color: LEATHER, repeat: 12 })), 0.55)
  leather.clearcoat = 0.12
  leather.clearcoatRoughness = 0.5

  // ---- Racetrack: the gloss ledge for drinks, level with the rail's shoulder.
  const ring = stadium(HALF, R + TRACK + 0.04)
  ring.holes.push(stadium(HALF, R))
  const racetrack = add(new Mesh(track(slab(ring, 0.016, 0.004)), wood))
  racetrack.position.y = FELT_Y + 0.012
  racetrack.receiveShadow = true
  // The apron stays satin: a glossy bevel catches the pendant as one blinding spot.
  const satinBlack = env(track(materials.lacquer({ color: 0x07040c, clearcoatRoughness: 0.5, smudge: 0 })), 0.7)
  satinBlack.clearcoat = 0.25
  satinBlack.specularIntensity = 0.05
  const apron = add(new Mesh(track(slab(stadium(HALF, OUTER), 0.1, 0.022)), satinBlack))
  apron.position.y = FELT_Y - 0.004
  apron.castShadow = true

  // ---- Chrome beads either side of the racetrack: satin, since a thin mirror tube
  // turns the pendant into a glint that blooms into a white ball.
  const satin = env(track(materials.chrome({ roughness: 0.34 })), 1.1)
  for (const [offset, y, radius] of [
    [0.002, 0.012, 0.0045],
    [TRACK + 0.002, 0.014, 0.004],
  ] as const) {
    const bead = add(
      new Mesh(track(new TubeGeometry(new CatmullRomCurve3(loop(offset, 0), true, 'centripetal'), 320, radius, 8, true)), satin),
    )
    bead.position.y = FELT_Y + y
  }

  // ---- Padded rail with stitched seams.
  const railCurve = new CatmullRomCurve3(loop(RAIL_AT - R, 0), true, 'centripetal')
  const rail = add(new Mesh(track(new TubeGeometry(railCurve, 320, RAIL_R, 24, true)), leather))
  rail.scale.y = 0.68
  rail.position.y = FELT_Y + 0.02
  rail.castShadow = true
  rail.receiveShadow = true
  const stitch = track(
    canvasTexture(
      paintOnce('poker:stitch:v1', 64, 8, (g) => {
        g.clearRect(0, 0, 64, 8)
        g.fillStyle = '#c9b8f2'
        g.fillRect(6, 0, 40, 8)
      }),
    ),
  )
  stitch.wrapS = RepeatWrapping
  stitch.repeat.set(1100, 1)
  const thread = track(new MeshStandardMaterial({ color: 0xc9b8f2, map: stitch, alphaTest: 0.5, roughness: 0.7 }))
  for (const radial of [-0.043, 0.043]) {
    const seam = add(
      new Mesh(
        track(new TubeGeometry(new CatmullRomCurve3(loop(RAIL_AT - R + radial, 0), true, 'centripetal'), 640, 0.0013, 4, true)),
        thread,
      ),
    )
    seam.position.y = FELT_Y + 0.02 + 0.0365
  }

  // ---- Cup holders between the seats: a chrome ring round a dark well.
  const rings = new InstancedMesh(track(new TorusGeometry(0.031, 0.0036, 10, 40)), chrome, SLOTS)
  const wells = new InstancedMesh(track(new CircleGeometry(0.029, 40)), lacquer, SLOTS)
  add(rings)
  add(wells)
  const matrix = new Matrix4()
  const flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2)
  const unit = new Vector3(1, 1, 1)
  /** Cup positions depend on where the seats fall, which differs when the table stands up. */
  const placeCups = (o: Orientation) => {
    for (let i = 0; i < SLOTS; i += 1) {
      const p = perimeter(((i + 0.5) / SLOTS) * PERIMETER, o)
      const world = new Vector3(p.x + p.nx * (TRACK / 2 + 0.002), FELT_Y + 0.0165, p.z + p.nz * (TRACK / 2 + 0.002))
      // The body is turned a quarter in tall orientation: express the spot in its space.
      if (o === 'tall') world.set(-world.z, world.y, world.x)
      rings.setMatrixAt(i, matrix.compose(world, flat, unit))
      wells.setMatrixAt(i, matrix.compose(world.setY(FELT_Y + 0.0128), flat, unit))
    }
    rings.instanceMatrix.needsUpdate = true
    wells.instanceMatrix.needsUpdate = true
    rings.computeBoundingSphere()
    wells.computeBoundingSphere()
  }

  // ---- Twin pedestals.
  const columnGeometry = track(new CylinderGeometry(0.14, 0.22, FELT_Y - 0.13, 40))
  const footGeometry = track(new CylinderGeometry(0.33, 0.36, 0.035, 56))
  for (const x of [-0.55, 0.55]) {
    const column = add(new Mesh(columnGeometry, lacquer))
    column.position.set(x, (FELT_Y - 0.13) / 2, 0)
    column.castShadow = true
    add(new Mesh(footGeometry, chrome)).position.set(x, 0.0175, 0)
  }

  // ---- Decal: house mark and board outlines, always facing the viewer.
  const decalMaterial = track(
    new MeshStandardMaterial({
      name: 'poker-decal',
      transparent: true,
      depthWrite: false,
      roughness: 0.9,
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.3,
    }),
  )
  const decal = add(new Mesh(track(new PlaneGeometry(DECAL.w, DECAL.h)), decalMaterial), group)
  decal.rotation.x = -Math.PI / 2
  decal.position.y = FELT_Y + 0.0006
  decal.renderOrder = 1
  const decals = new Map<Orientation, Texture>()
  const decalFor = (o: Orientation) => {
    let texture = decals.get(o)
    if (!texture) {
      const k = detail
      const canvas = paintOnce(
        `poker:decal:v3:${o}:${Math.round(k * 100)}`,
        Math.round(DECAL.w * PX * k),
        Math.round(DECAL.h * PX * k),
        (g) => paintDecal(g, o, k),
      )
      texture = track(canvasTexture(canvas, { anisotropy: 16 }))
      decals.set(o, texture)
    }
    return texture
  }

  // ---- The dealer's deck.
  const stripes = track(canvasTexture(edgeStripes()))
  const stock = env(track(new MeshPhysicalMaterial({ name: 'poker-deck', map: stripes, color: 0xb8b4ac, roughness: 0.7 })), 0.3)
  const deck = new Mesh(track(new BoxGeometry(CARD_W * 0.985, 1, CARD_H * 0.985)), stock)
  deck.castShadow = true
  group.add(deck)

  // ---- Dealer button.
  const puck = new Group()
  const puckBody = new Mesh(
    track(new CylinderGeometry(0.034, 0.036, 0.012, 40)),
    env(track(materials.lacquer({ color: 0xd9d0f5, clearcoatRoughness: 0.1 })), 0.8),
  )
  puckBody.position.y = 0.006
  puckBody.castShadow = true
  const puckPrint = track(canvasTexture(puckCanvas()))
  const puckFace = new Mesh(
    track(new CircleGeometry(0.0335, 40)),
    track(
      new MeshStandardMaterial({
        name: 'puck-face',
        map: puckPrint,
        roughness: 0.4,
        emissive: 0xffffff,
        emissiveMap: puckPrint,
        emissiveIntensity: 0.25,
      }),
    ),
  )
  puckFace.rotation.x = -Math.PI / 2
  puckFace.position.y = 0.0123
  puck.add(puckBody, puckFace)
  group.add(puck)

  // ---- Neon: under the rail, a ledge line, and a ring round each pedestal.
  const closed = (offset: number, y: number) => loop(offset, y, 72).map((p) => [p.x, p.y, p.z] as [number, number, number])
  const strokes: NeonStroke[] = [
    {
      points: closed(OUTER - R + 0.018, FELT_Y - 0.082),
      smooth: true,
      closed: true,
      radius: 0.007,
      color: palette.studioMagenta,
      intensity: 4.2,
      group: 1,
    },
    {
      points: closed(OUTER - R - 0.03, FELT_Y - 0.135),
      smooth: true,
      closed: true,
      radius: 0.0045,
      color: palette.studioCyan,
      intensity: 3.4,
      group: 1,
    },
    ...[-0.55, 0.55].map((x): NeonStroke => ({
      points: Array.from({ length: 49 }, (_, i) => {
        const a = (i / 48) * Math.PI * 2
        return [x + Math.cos(a) * 0.39, 0.006, Math.sin(a) * 0.39] as [number, number, number]
      }),
      smooth: true,
      closed: true,
      radius: 0.006,
      color: palette.studioCyan,
      intensity: 3,
      group: 2,
    })),
  ]

  let orientation: Orientation = 'wide'
  let deckFill = 1
  const placeDeck = () => {
    const at = deckSpot(orientation)
    const scale = SIZES[orientation].deck
    const h = 0.008 + 0.026 * deckFill
    deck.scale.set(scale, h, scale)
    deck.position.set(at.x, FELT_Y + h / 2, at.z)
  }
  const setOrientation = (o: Orientation) => {
    orientation = o
    body.rotation.y = o === 'tall' ? Math.PI / 2 : 0
    decalMaterial.map = decalFor(o)
    decalMaterial.emissiveMap = decalMaterial.map
    decalMaterial.needsUpdate = true
    placeCups(o)
    placeDeck()
  }
  const setDeck = (fraction: number) => {
    deckFill = Math.max(0, Math.min(1, fraction))
    placeDeck()
  }
  setOrientation('wide')
  const deckTop = () => deck.position.y + deck.scale.y / 2
  return { group, body, strokes, puck, setOrientation, setDeck, deckTop }
}
