/**
 * The hero blackjack table, seen from the players' side in the retrowave hall:
 * deep teal felt with a woven nap and a printed layout (neon-inked betting circles,
 * the 3:2 and S17 arcs, an insurance band), a padded violet leather rail with
 * stitched seams, chrome trim, a chip rack, a dealing shoe, a discard tray and a
 * table-limits plaque. Neon runs under the rail and along the dealer edge.
 *
 *   const table = buildHeroTable(bag, { envMap, detail })
 *   table.setShoe(0..1)       // fraction of the shoe left
 *   table.setDiscard(cards)   // cards in the discard tray
 */
import {
  BoxGeometry,
  CatmullRomCurve3,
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
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Texture,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { DisposeBag } from '@/three/core'
import { color, materials, palette } from '@/three/look'
import { canvasTexture, paintOnce, paintRng, SANS_FONT, type Ctx } from '@/three/kit/canvas'
import type { NeonStroke } from '@/three/kit/neon'
import { DISCARD, FELT_Y, RACK, SEAT_FRAMES, SHOE, TABLE_BACK, TABLE_R } from './layout'

const FELT = '#0c4c6b'
const MAGENTA = '#ff2a8a'
const CYAN = '#19d3ff'
const INK = 'rgba(214, 246, 255, 0.92)'
const LEATHER = 0x2b1d4a
/** Printed canvas px per metre at detail 1. */
const PX = 1900
const RAIL_R = 0.062
const SHOE_CARDS = 312

export interface HeroTable {
  group: Group
  strokes: NeonStroke[]
  felt: MeshPhysicalMaterial
  /** Fraction of the shoe still to deal, 0..1. */
  setShoe(fraction: number): void
  /** Cards in the discard tray. */
  setDiscard(cards: number): void
}

type Track = <T extends { dispose(): void }>(x: T) => T

function letterSpacing(g: Ctx, value: string) {
  if ('letterSpacing' in g) (g as Ctx & { letterSpacing: string }).letterSpacing = value
}

/** Felt print in world units: canvas x = (x + R)·PX, canvas y = (z + BACK)·PX. */
function paintFelt(g: Ctx, glow: boolean) {
  const W = 2 * TABLE_R * PX
  const H = (TABLE_R + TABLE_BACK) * PX
  const X = (x: number) => (x + TABLE_R) * PX
  const Y = (z: number) => (z + TABLE_BACK) * PX
  const cx = X(0)
  const cy = Y(0)
  if (glow) {
    g.fillStyle = '#000'
    g.fillRect(0, 0, W, H)
  } else {
    const base = g.createRadialGradient(cx, Y(0.35), 0, cx, Y(0.35), W * 0.62)
    base.addColorStop(0, '#0f6286')
    base.addColorStop(0.6, FELT)
    base.addColorStop(1, '#06283a')
    g.fillStyle = base
    g.fillRect(0, 0, W, H)
    // Woven nap: two faint diagonal thread sets and a little mottle.
    g.globalAlpha = 0.05
    g.lineWidth = 1
    g.strokeStyle = '#ffffff'
    for (let i = -H; i < W; i += 5) {
      g.beginPath()
      g.moveTo(i, 0)
      g.lineTo(i + H, H)
      g.stroke()
    }
    g.strokeStyle = '#000000'
    for (let i = 0; i < W + H; i += 5) {
      g.beginPath()
      g.moveTo(i, 0)
      g.lineTo(i - H, H)
      g.stroke()
    }
    g.globalAlpha = 1
    const rand = paintRng(41)
    for (let i = 0; i < 2600; i += 1) {
      g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.035)'
      const r = 6 + rand() * 30
      g.beginPath()
      g.arc(rand() * W, rand() * H, r, 0, Math.PI * 2)
      g.fill()
    }
  }

  const arcLine = (r: number, width: number, colour: string, from = 0.13, to = 0.87) => {
    g.beginPath()
    g.lineWidth = width
    g.strokeStyle = colour
    g.arc(cx, cy, r * PX, from * Math.PI, to * Math.PI)
    g.stroke()
  }
  const arcText = (text: string, r: number, size: number, weight: number, colour: string, spacing = 0.66) => {
    g.save()
    g.font = `${weight} ${size}px ${SANS_FONT}`
    g.fillStyle = colour
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const chars = [...text]
    const step = size * spacing
    const total = step * (chars.length - 1)
    chars.forEach((ch, i) => {
      const along = -total / 2 + i * step
      const a = Math.PI / 2 - along / (r * PX)
      g.save()
      g.translate(cx + Math.cos(a) * r * PX, cy + Math.sin(a) * r * PX)
      g.rotate(a - Math.PI / 2)
      g.fillText(ch, 0, 0)
      g.restore()
    })
    g.restore()
  }

  // House arcs: the payout line and the dealer rule, then the insurance band.
  if (!glow) {
    arcText('BLACKJACK  PAYS  3  TO  2', 0.322, 64, 600, INK, 0.7)
    arcText('DEALER MUST STAND ON ALL 17s', 0.25, 34, 500, 'rgba(214,246,255,0.7)', 0.72)
    arcText('INSURANCE  PAYS  2  TO  1', 0.468, 38, 600, 'rgba(255, 196, 92, 0.95)', 0.74)
  }
  arcLine(0.43, glow ? 5 : 4, glow ? '#ffb347' : 'rgba(255,196,92,0.85)', 0.2, 0.8)
  arcLine(0.505, glow ? 5 : 4, glow ? '#ffb347' : 'rgba(255,196,92,0.85)', 0.2, 0.8)
  arcLine(0.37, glow ? 3 : 2, glow ? CYAN : 'rgba(25,211,255,0.7)')

  // Betting circles: a magenta ring, a fine cyan ring and a small sun inside.
  for (const frame of SEAT_FRAMES) {
    const x = X(frame.circle.x)
    const y = Y(frame.circle.z)
    g.beginPath()
    g.lineWidth = glow ? 9 : 7
    g.strokeStyle = MAGENTA
    g.arc(x, y, 0.07 * PX, 0, Math.PI * 2)
    g.stroke()
    g.beginPath()
    g.lineWidth = glow ? 3 : 2.5
    g.strokeStyle = CYAN
    g.arc(x, y, 0.058 * PX, 0, Math.PI * 2)
    g.stroke()
    if (!glow) {
      g.save()
      g.translate(x, y)
      g.rotate(frame.angle - Math.PI / 2)
      sunPrint(g, 0, 0.05 * PX, 0.02 * PX, 'rgba(255,42,138,0.2)')
      g.restore()
    }
  }

  // The dealer's mark: a big banded sun and the house name.
  if (!glow) {
    sunPrint(g, cx, Y(0.02), 0.2 * PX, 'rgba(255, 42, 138, 0.16)', 8)
    g.font = `500 42px ${SANS_FONT}`
    letterSpacing(g, '26px')
    g.fillStyle = 'rgba(214,246,255,0.34)'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('LEGACY', cx + 13, Y(0.175))
    letterSpacing(g, '0px')
  }
}

function sunPrint(g: Ctx, cx: number, cy: number, radius: number, colour: string, bands = 5) {
  g.save()
  g.beginPath()
  g.arc(cx, cy, radius, Math.PI, 0)
  g.closePath()
  g.clip()
  g.fillStyle = colour
  g.fillRect(cx - radius, cy - radius, radius * 2, radius)
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < bands; i += 1) {
    const t = i / bands
    g.fillRect(cx - radius, cy - radius * 0.55 * (1 - t) - radius * 0.02, radius * 2, radius * (0.02 + 0.05 * t))
  }
  g.restore()
}

/** The D outline in shape space (shape +Y = world -Z). */
function outline(r: number, back: number): Shape {
  const shape = new Shape()
  shape.moveTo(-r, back)
  shape.lineTo(r, back)
  shape.lineTo(r, 0)
  shape.absarc(0, 0, r, 0, -Math.PI, true)
  shape.lineTo(-r, back)
  return shape
}

function flatFelt(): BufferGeometry {
  const geometry = new ShapeGeometry(outline(TABLE_R, TABLE_BACK), 128)
  const pos = geometry.attributes.position!
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i += 1) {
    uv[i * 2] = (pos.getX(i) + TABLE_R) / (2 * TABLE_R)
    // Canvas y grows toward the players; flipY maps canvas top to v = 1 (the dealer edge).
    uv[i * 2 + 1] = (pos.getY(i) + TABLE_R) / (TABLE_R + TABLE_BACK)
  }
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

function slab(shape: Shape, depth: number, bevel: number): BufferGeometry {
  const geometry = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 96,
  })
  geometry.rotateX(-Math.PI / 2)
  geometry.translate(0, -depth - bevel, 0)
  return geometry
}

/** Card-edge stripes for the shoe block and the discard pile. */
function edgeStripes() {
  return paintOnce('bj:card-edges:v1', 64, 256, (g) => {
    for (let y = 0; y < 256; y += 2) {
      g.fillStyle = (y / 2) % 3 === 0 ? '#cfc8ba' : '#f1ede4'
      g.fillRect(0, y, 64, 2)
    }
  })
}

/** Chip roll seen from the side: one chip per 1/24 of the length, inserts round the edge. */
function chipRoll() {
  return paintOnce('bj:chip-roll:v1', 256, 768, (g) => {
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, 256, 768)
    const per = 768 / 24
    for (let k = 0; k < 24; k += 1) {
      const y = k * per
      g.fillStyle = 'rgba(0,0,0,0.55)'
      g.fillRect(0, y, 256, 2.5)
      g.fillStyle = 'rgba(255,255,255,1)'
      for (let i = 0; i < 6; i += 1) g.fillRect(((i + (k % 2) * 0.5) / 6) * 256 + 8, y + 5, 18, per - 10)
    }
  })
}

function plaqueCanvas() {
  return paintOnce('bj:plaque:v1', 512, 320, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 320)
    grad.addColorStop(0, '#12051f')
    grad.addColorStop(1, '#05010b')
    g.fillStyle = grad
    g.fillRect(0, 0, 512, 320)
    g.strokeStyle = MAGENTA
    g.lineWidth = 6
    g.strokeRect(10, 10, 492, 300)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = CYAN
    g.font = `600 30px ${SANS_FONT}`
    letterSpacing(g, '10px')
    g.fillText('TABLE 2', 261, 62)
    g.fillStyle = '#ffffff'
    g.font = `700 64px ${SANS_FONT}`
    letterSpacing(g, '2px')
    g.fillText('10 – 5,000', 257, 148)
    g.fillStyle = '#ffb347'
    g.font = `500 28px ${SANS_FONT}`
    letterSpacing(g, '6px')
    g.fillText('6 DECKS · S17 · 3:2', 259, 232)
    letterSpacing(g, '0px')
  })
}

export function buildHeroTable(bag: DisposeBag, options: { envMap: Texture; detail?: number }): HeroTable {
  const track: Track = (x) => bag.track(x)
  const { envMap } = options
  const detail = Math.max(0.4, Math.min(1, options.detail ?? 1))
  const env = <T extends MeshPhysicalMaterial>(m: T, k = 1): T => {
    m.envMap = envMap
    m.envMapIntensity = k
    return m
  }
  const group = new Group()
  group.name = 'hero-blackjack-table'
  const noShadow = (mesh: Mesh) => {
    mesh.userData.noContactShadow = true
    return mesh
  }

  // ---- Felt.
  const fw = Math.round(2 * TABLE_R * PX * detail)
  const fh = Math.round((TABLE_R + TABLE_BACK) * PX * detail)
  const painter = (glow: boolean) => (g: Ctx) => {
    g.scale(detail, detail)
    paintFelt(g, glow)
  }
  const print = track(canvasTexture(paintOnce(`bj:felt:v1:${fw}`, fw, fh, painter(false)), { anisotropy: 16 }))
  const glowPrint = track(canvasTexture(paintOnce(`bj:felt-glow:v1:${fw}`, fw, fh, painter(true)), { anisotropy: 16 }))
  const felt = env(track(materials.felt({ color: 0xffffff, repeat: 14, sheen: 0.5 })), 0.35)
  felt.map?.dispose()
  felt.map = print
  felt.emissiveMap = glowPrint
  felt.emissive = new Color(1, 1, 1)
  felt.emissiveIntensity = 0.42
  felt.color.setScalar(0.72)
  felt.sheenColor = color(0x2aa6d8, 0.9)
  const feltMesh = noShadow(new Mesh(track(flatFelt()), felt))
  feltMesh.position.y = FELT_Y
  feltMesh.receiveShadow = true
  group.add(feltMesh)

  const lacquer = env(track(materials.lacquer({ color: 0x07040c, clearcoatRoughness: 0.05, smudge: 0.5 })), 1)
  const chrome = env(track(materials.chrome({ roughness: 0.06 })), 1.3)
  const leather = env(track(materials.leather({ color: LEATHER, repeat: 10 })), 0.55)
  leather.clearcoat = 0.35
  leather.clearcoatRoughness = 0.35

  // ---- Body: a lacquer apron under the felt and the dealer edge.
  const apron = noShadow(new Mesh(track(slab(outline(TABLE_R + 0.07, TABLE_BACK + 0.05), 0.11, 0.02)), lacquer))
  apron.position.y = FELT_Y - 0.003
  apron.castShadow = true
  apron.receiveShadow = true
  group.add(apron)

  // ---- Padded rail with stitched seams.
  const railPoints: Vector3[] = []
  for (let i = 0; i <= 64; i += 1) {
    const a = Math.PI * (i / 64)
    railPoints.push(new Vector3(Math.cos(a) * (TABLE_R + 0.035), 0, Math.sin(a) * (TABLE_R + 0.035)))
  }
  // Run the rail a little past the dealer line at both ends.
  railPoints.unshift(new Vector3(TABLE_R + 0.035, 0, -TABLE_BACK + 0.02))
  railPoints.push(new Vector3(-TABLE_R - 0.035, 0, -TABLE_BACK + 0.02))
  const railCurve = new CatmullRomCurve3(railPoints, false, 'centripetal')
  const rail = noShadow(new Mesh(track(new TubeGeometry(railCurve, 220, RAIL_R, 28, false)), leather))
  rail.scale.y = 0.72
  rail.position.y = FELT_Y + 0.028
  rail.castShadow = true
  rail.receiveShadow = true
  group.add(rail)
  for (const cap of [railPoints[0]!, railPoints[railPoints.length - 1]!]) {
    const end = noShadow(new Mesh(track(new CylinderGeometry(RAIL_R, RAIL_R, 0.01, 28)), leather))
    end.rotation.x = Math.PI / 2
    end.scale.set(1, 1, 0.72)
    end.position.set(cap.x, FELT_Y + 0.028, cap.z - 0.005)
    group.add(end)
  }
  // Stitching: a dashed thread just inside and outside the top of the rail.
  const stitch = canvasTexture(
    paintOnce('bj:stitch:v1', 64, 8, (g) => {
      g.clearRect(0, 0, 64, 8)
      g.fillStyle = '#d9cdee'
      g.fillRect(6, 0, 40, 8)
    }),
  )
  track(stitch)
  stitch.wrapS = RepeatWrapping
  stitch.repeat.set(900, 1)
  const thread = track(new MeshStandardMaterial({ color: 0xd9cdee, map: stitch, alphaTest: 0.5, roughness: 0.7 }))
  for (const [radial, lift] of [
    [-0.045, 0.038],
    [0.045, 0.038],
  ] as const) {
    const pts = railPoints.map((p) => {
      const len = Math.hypot(p.x, p.z) || 1
      return new Vector3(p.x + (p.x / len) * radial, lift, p.z + (p.z / len) * radial)
    })
    const seam = noShadow(new Mesh(track(new TubeGeometry(new CatmullRomCurve3(pts, false, 'centripetal'), 400, 0.0013, 4, false)), thread))
    seam.position.y = FELT_Y + 0.028
    group.add(seam)
  }

  // Chrome: the felt's edge bead and the dealer edge.
  const bead = noShadow(
    new Mesh(
      track(
        new TubeGeometry(
          new CatmullRomCurve3(
            railPoints.slice(1, -1).map((p) =>
              p
                .clone()
                .multiplyScalar((TABLE_R - 0.004) / (TABLE_R + 0.035))
                .setY(0.004),
            ),
          ),
          220,
          0.0045,
          10,
          false,
        ),
      ),
      chrome,
    ),
  )
  bead.position.y = FELT_Y
  group.add(bead)
  const edge = noShadow(new Mesh(track(new RoundedBoxGeometry(2 * TABLE_R + 0.14, 0.045, 0.06, 3, 0.012)), lacquer))
  edge.position.set(0, FELT_Y + 0.004, -TABLE_BACK - 0.03)
  group.add(edge)
  const edgeTrim = noShadow(new Mesh(track(new CylinderGeometry(0.005, 0.005, 2 * TABLE_R + 0.12, 10)), chrome))
  edgeTrim.rotation.z = Math.PI / 2
  edgeTrim.position.set(0, FELT_Y + 0.027, -TABLE_BACK - 0.002)
  group.add(edgeTrim)

  // ---- Pedestal.
  const column = noShadow(new Mesh(track(new CylinderGeometry(0.2, 0.3, FELT_Y - 0.12, 40)), lacquer))
  column.position.set(0, (FELT_Y - 0.12) / 2, 0.25)
  column.castShadow = true
  group.add(column)
  const foot = noShadow(new Mesh(track(new CylinderGeometry(0.44, 0.47, 0.035, 56)), chrome))
  foot.position.set(0, 0.0175, 0.25)
  group.add(foot)

  // ---- Chip rack: a lacquer tray with eight rolls of chips lying in their troughs.
  const rack = new Mesh(track(new RoundedBoxGeometry(0.62, 0.036, 0.14, 3, 0.01)), lacquer)
  rack.position.set(RACK.x, FELT_Y + 0.018, RACK.z)
  rack.castShadow = true
  group.add(rack)
  const rackLip = new Mesh(track(new RoundedBoxGeometry(0.63, 0.008, 0.012, 2, 0.003)), chrome)
  rackLip.position.set(RACK.x, FELT_Y + 0.037, RACK.z + 0.07)
  group.add(rackLip)
  const rollMap = track(canvasTexture(chipRoll()))
  const rollMaterial = env(
    track(new MeshPhysicalMaterial({ name: 'chip-roll', map: rollMap, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.4 })),
    0.6,
  )
  const rollGeometry = track(new CylinderGeometry(0.0195, 0.0195, 0.118, 28, 1))
  const ROLLS = [0xc69c52, 0x1b1814, 0x17523f, 0x17523f, 0x7d1f2a, 0x7d1f2a, 0xe7dcc4, 0xe7dcc4]
  const rolls = new InstancedMesh(rollGeometry, rollMaterial, ROLLS.length)
  const rollMatrix = new Matrix4()
  const rollQuat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)
  ROLLS.forEach((hex, i) => {
    const x = RACK.x + (i - (ROLLS.length - 1) / 2) * 0.072
    rollMatrix.compose(new Vector3(x, FELT_Y + 0.036, RACK.z), rollQuat, new Vector3(1, 1, 1))
    rolls.setMatrixAt(i, rollMatrix)
    rolls.setColorAt(i, color(hex))
  })
  rolls.castShadow = true
  group.add(rolls)

  // ---- Shoe: a lacquer body with a smoked top, the card block inside and a chrome face.
  const shoe = new Group()
  shoe.position.set(SHOE.x, FELT_Y, SHOE.z)
  shoe.rotation.y = Math.PI + SHOE.yaw
  shoe.scale.setScalar(0.82)
  const profile = new Shape()
  profile.moveTo(-0.17, 0)
  profile.lineTo(0.16, 0)
  profile.lineTo(0.16, 0.035)
  profile.lineTo(0.11, 0.07)
  profile.lineTo(-0.17, 0.125)
  profile.closePath()
  const body = new Mesh(
    track(new ExtrudeGeometry(profile, { depth: 0.15, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 3 })),
    lacquer,
  )
  body.geometry.translate(0, 0, -0.075)
  body.castShadow = true
  shoe.add(body)
  const face = new Mesh(track(new BoxGeometry(0.012, 0.042, 0.16)), chrome)
  face.position.set(0.163, 0.022, 0)
  shoe.add(face)
  const edgeMap = track(canvasTexture(edgeStripes()))
  edgeMap.wrapT = RepeatWrapping
  const cardStock = env(track(new MeshPhysicalMaterial({ name: 'card-block', map: edgeMap, color: 0xb8b4ac, roughness: 0.7 })), 0.3)
  const block = new Mesh(track(new BoxGeometry(0.2, 0.09, 0.126)), cardStock)
  block.position.set(-0.04, 0.07, 0)
  block.rotation.z = Math.atan2(0.055, 0.28)
  shoe.add(block)
  const lid = new Mesh(track(new PlaneGeometry(0.26, 0.15)), track(materials.smokedGlass({ opacity: 0.55 })))
  lid.rotation.x = -Math.PI / 2
  lid.rotation.y = Math.atan2(0.055, 0.28)
  lid.position.set(-0.03, 0.1, 0)
  shoe.add(lid)
  group.add(shoe)

  // ---- Discard tray: smoked walls round a growing pile.
  const tray = new Group()
  tray.position.set(DISCARD.x, FELT_Y, DISCARD.z)
  tray.rotation.y = DISCARD.yaw
  const glass = track(materials.smokedGlass({ opacity: 0.45 }))
  for (const [w, d, x, z] of [
    [0.1, 0.004, 0, 0.068],
    [0.1, 0.004, 0, -0.068],
    [0.004, 0.136, 0.05, 0],
    [0.004, 0.136, -0.05, 0],
  ] as const) {
    const wall = new Mesh(track(new BoxGeometry(w, 0.05, d)), glass)
    wall.position.set(x, 0.025, z)
    tray.add(wall)
  }
  const trayBase = new Mesh(track(new BoxGeometry(0.104, 0.004, 0.14)), lacquer)
  trayBase.position.y = 0.002
  tray.add(trayBase)
  const pile = new Mesh(track(new BoxGeometry(0.063, 1, 0.088)), cardStock)
  pile.castShadow = true
  tray.add(pile)
  group.add(tray)

  // ---- Limits plaque.
  const plaqueMap = track(canvasTexture(plaqueCanvas()))
  const plaque = new Mesh(
    track(new PlaneGeometry(0.12, 0.075)),
    track(
      new MeshStandardMaterial({
        name: 'plaque',
        color: 0x000000,
        emissive: 0xffffff,
        emissiveMap: plaqueMap,
        emissiveIntensity: 1.6,
        roughness: 0.3,
      }),
    ),
  )
  const plaqueStand = new Mesh(track(new RoundedBoxGeometry(0.128, 0.083, 0.012, 2, 0.003)), glass)
  const plaqueGroup = new Group()
  plaqueGroup.position.set(-0.37, FELT_Y + 0.045, -TABLE_BACK + 0.05)
  plaqueGroup.rotation.set(-0.18, 0.12, 0)
  plaque.position.z = 0.0065
  plaqueGroup.add(plaqueStand, plaque)
  const plaqueFoot = new Mesh(track(new BoxGeometry(0.13, 0.01, 0.035)), chrome)
  plaqueFoot.position.set(-0.37, FELT_Y + 0.005, -TABLE_BACK + 0.05)
  group.add(plaqueGroup, plaqueFoot)

  // ---- Neon: under the rail and along the dealer edge.
  const strokes: NeonStroke[] = [
    {
      points: Array.from({ length: 49 }, (_, i) => {
        const a = Math.PI * (i / 48)
        return [Math.cos(a) * (TABLE_R + 0.085), FELT_Y - 0.075, Math.sin(a) * (TABLE_R + 0.085)] as [number, number, number]
      }),
      smooth: true,
      radius: 0.007,
      color: palette.studioMagenta,
      intensity: 4.2,
      group: 1,
    },
    {
      points: [
        [-TABLE_R - 0.06, FELT_Y - 0.03, -TABLE_BACK - 0.062],
        [TABLE_R + 0.06, FELT_Y - 0.03, -TABLE_BACK - 0.062],
      ],
      radius: 0.006,
      color: palette.studioCyan,
      intensity: 4,
      group: 1,
    },
    {
      points: Array.from({ length: 49 }, (_, i) => {
        const a = (i / 48) * Math.PI * 2
        return [Math.cos(a) * 0.5, 0.006, 0.25 + Math.sin(a) * 0.5] as [number, number, number]
      }),
      smooth: true,
      closed: true,
      radius: 0.006,
      color: palette.studioCyan,
      intensity: 3,
      group: 2,
    },
  ]

  const setShoe = (fraction: number) => {
    const f = Math.max(0.04, Math.min(1, fraction))
    block.scale.x = f
    block.position.x = -0.04 - (0.2 * (1 - f)) / 2
  }
  const setDiscard = (cards: number) => {
    const h = Math.max(0.0004, Math.min(SHOE_CARDS, cards) * 0.00028)
    pile.visible = cards > 0
    pile.scale.y = h
    pile.position.y = 0.004 + h / 2
  }
  setShoe(1)
  setDiscard(0)
  return { group, strokes, felt, setShoe, setDiscard }
}
