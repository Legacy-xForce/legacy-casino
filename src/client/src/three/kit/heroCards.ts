/**
 * Hero playing cards for close table shots: real card stock with thickness and a
 * gentle crown, faces painted large enough to read at phone size. Every card is
 * one instance of one draw call.
 *
 *   const cards = bag.track(new HeroCards({ capacity: 48, detail: 1 }))
 *   cards.setCards([{ face: { rank: 'A', suit: 'spades' }, x, y, z, yaw, tilt, bend }])
 *
 * - 63 × 88 mm, 0.45 mm thick, rounded corners (cut by the atlas alpha).
 * - Faces use Jost with jumbo indices; courts are a framed monogram (no figures);
 *   the back is the house's own retrowave sun on violet.
 * - `face: null` paints a blank face: a card whose identity the viewer may not see
 *   never carries one, not even on its down side.
 * - The card lies in the XZ plane, face up, its top edge toward -Z (readable from +Z).
 *   `yaw` turns it about Y, `tilt` flips it about its long axis (PI = face down),
 *   `pitch` lifts its far edge (a peek), `bend` bows the middle up (metres).
 * - `scale` enlarges a card for a wide table; `tint` dims it (1 = normal).
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Euler,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshPhysicalMaterial,
  Quaternion,
  Vector3,
  type Texture,
} from 'three'
import { canvasTexture, paintOnce, paintRng, SANS_FONT, suitPath, type Ctx } from './canvas'
import type { CardFace, CardRank, CardSuit } from './cards'

export const HERO_CARD = { width: 0.063, height: 0.088, thickness: 0.00045 }

const RANKS: readonly CardRank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
const SUITS: readonly CardSuit[] = ['spades', 'hearts', 'diamonds', 'clubs']
const COLS = 8
const ROWS = 7
/** Base cell in canvas px (scaled by `detail`); the card sits inside with PAD on each side. */
const CELL_W = 368
const CELL_H = 512
const PAD = 6
const BACK = 52
const BLANK = 53
const EDGE = 54

const RED = '#d0103f'
const INK = '#17121f'

export function heroCardIndex(card: CardFace): number {
  return SUITS.indexOf(card.suit) * 13 + RANKS.indexOf(card.rank)
}

function letterSpacing(g: Ctx, value: string) {
  if ('letterSpacing' in g) (g as Ctx & { letterSpacing: string }).letterSpacing = value
}

function roundRect(g: Ctx, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath()
  g.roundRect(x, y, w, h, r)
}

/** Card stock: the rounded white blank every face starts from. */
function stock(g: Ctx, x: number, y: number, w: number, h: number) {
  const r = (0.0035 / HERO_CARD.width) * w
  const paper = g.createLinearGradient(x, y, x + w, y + h)
  paper.addColorStop(0, '#fdfcf9')
  paper.addColorStop(1, '#f1eee8')
  roundRect(g, x, y, w, h, r)
  g.fillStyle = paper
  g.fill()
  g.lineWidth = 2
  g.strokeStyle = 'rgba(30, 20, 40, 0.14)'
  g.stroke()
}

/** Banded sun (the house motif) opening upward from (cx, cy). */
function sun(g: Ctx, cx: number, cy: number, radius: number, fill: string | CanvasGradient, bands = 5) {
  g.save()
  g.beginPath()
  g.arc(cx, cy, radius, Math.PI, 0)
  g.closePath()
  g.clip()
  g.fillStyle = fill
  g.fillRect(cx - radius, cy - radius, radius * 2, radius)
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < bands; i += 1) {
    const t = i / bands
    g.fillRect(cx - radius, cy - radius * 0.5 * (1 - t) - radius * 0.03, radius * 2, radius * (0.03 + 0.06 * t))
  }
  g.restore()
}

function paintFace(g: Ctx, x: number, y: number, w: number, h: number, rank: CardRank, suit: CardSuit) {
  stock(g, x, y, w, h)
  const ink = suit === 'hearts' || suit === 'diamonds' ? RED : INK
  g.fillStyle = ink
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'

  // Jumbo indices, top-left and (turned) bottom-right.
  const corner = (flip: boolean) => {
    g.save()
    if (flip) {
      g.translate(x + w, y + h)
      g.rotate(Math.PI)
    } else g.translate(x, y)
    const ten = rank === '10'
    g.font = `700 ${ten ? 84 : 98}px ${SANS_FONT}`
    letterSpacing(g, ten ? '-7px' : '0px')
    g.save()
    g.translate(52, 100)
    if (ten) g.scale(0.82, 1)
    g.fillText(rank, 0, 0)
    g.restore()
    letterSpacing(g, '0px')
    suitPath(g, suit, 52, 146, 62)
    g.restore()
  }
  corner(false)
  corner(true)

  const cx = x + w / 2
  const cy = y + h / 2
  if (rank === 'J' || rank === 'Q' || rank === 'K') {
    // Courts: a framed panel with the house sun and a big monogram (no figures).
    const fx = x + 96
    const fy = y + 70
    const fw = w - 192
    const fh = h - 140
    g.save()
    roundRect(g, fx, fy, fw, fh, 16)
    g.clip()
    const tint = g.createLinearGradient(0, fy, 0, fy + fh)
    tint.addColorStop(0, suit === 'hearts' || suit === 'diamonds' ? 'rgba(208,16,63,0.10)' : 'rgba(80,40,160,0.10)')
    tint.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = tint
    g.fillRect(fx, fy, fw, fh)
    const glow = g.createLinearGradient(0, cy - 90, 0, cy)
    glow.addColorStop(0, '#ffb347')
    glow.addColorStop(1, '#ff2a8a')
    g.globalAlpha = 0.55
    sun(g, cx, cy - 6, 78, glow)
    g.globalAlpha = 1
    g.restore()
    roundRect(g, fx, fy, fw, fh, 16)
    g.lineWidth = 4
    g.strokeStyle = ink
    g.stroke()
    roundRect(g, fx + 9, fy + 9, fw - 18, fh - 18, 10)
    g.lineWidth = 1.5
    g.stroke()
    g.fillStyle = ink
    g.font = `italic 700 150px ${SANS_FONT}`
    g.textBaseline = 'middle'
    g.fillText(rank, cx, cy + 58)
    suitPath(g, suit, cx, cy - 104, 52)
    g.save()
    g.translate(cx, cy + 162)
    g.rotate(Math.PI)
    suitPath(g, suit, 0, 0, 40)
    g.restore()
    return
  }
  if (rank === 'A') {
    suitPath(g, suit, cx, cy, 170)
    g.beginPath()
    g.arc(cx, cy, 128, 0, Math.PI * 2)
    g.lineWidth = 2
    g.strokeStyle = ink
    g.globalAlpha = 0.35
    g.stroke()
    g.globalAlpha = 1
    return
  }
  // Pips on a 3 × 7 lattice clear of the jumbo indices.
  const n = Number(rank)
  const L = x + w * 0.355
  const C = cx
  const R = x + w * 0.645
  const row = (k: number) => y + h * 0.17 + (h * 0.66 * k) / 6
  const layouts: Record<number, [number, number][]> = {
    2: [
      [C, 0],
      [C, 6],
    ],
    3: [
      [C, 0],
      [C, 3],
      [C, 6],
    ],
    4: [
      [L, 0],
      [R, 0],
      [L, 6],
      [R, 6],
    ],
    5: [
      [L, 0],
      [R, 0],
      [C, 3],
      [L, 6],
      [R, 6],
    ],
    6: [
      [L, 0],
      [R, 0],
      [L, 3],
      [R, 3],
      [L, 6],
      [R, 6],
    ],
    7: [
      [L, 0],
      [R, 0],
      [C, 1.5],
      [L, 3],
      [R, 3],
      [L, 6],
      [R, 6],
    ],
    8: [
      [L, 0],
      [R, 0],
      [C, 1.5],
      [L, 3],
      [R, 3],
      [C, 4.5],
      [L, 6],
      [R, 6],
    ],
    9: [
      [L, 0],
      [R, 0],
      [L, 2],
      [R, 2],
      [C, 3],
      [L, 4],
      [R, 4],
      [L, 6],
      [R, 6],
    ],
    10: [
      [L, 0],
      [R, 0],
      [C, 1],
      [L, 2],
      [R, 2],
      [L, 4],
      [R, 4],
      [C, 5],
      [L, 6],
      [R, 6],
    ],
  }
  for (const [px, k] of layouts[n] ?? []) {
    const py = row(k)
    if (k > 3) {
      g.save()
      g.translate(px, py)
      g.rotate(Math.PI)
      suitPath(g, suit, 0, 0, 58)
      g.restore()
    } else suitPath(g, suit, px, py, 58)
  }
}

function paintBack(g: Ctx, x: number, y: number, w: number, h: number) {
  stock(g, x, y, w, h)
  const m = 16
  const ix = x + m
  const iy = y + m
  const iw = w - m * 2
  const ih = h - m * 2
  g.save()
  roundRect(g, ix, iy, iw, ih, 12)
  g.clip()
  const body = g.createLinearGradient(0, iy, 0, iy + ih)
  body.addColorStop(0, '#1c0738')
  body.addColorStop(0.5, '#2e0b52')
  body.addColorStop(1, '#1c0738')
  g.fillStyle = body
  g.fillRect(ix, iy, iw, ih)
  // Perspective grid, mirrored top and bottom so the back reads the same both ways up.
  const cx = x + w / 2
  const cy = y + h / 2
  g.strokeStyle = 'rgba(255, 42, 138, 0.55)'
  g.lineWidth = 2
  for (const dir of [1, -1]) {
    for (let i = 0; i <= 7; i += 1) {
      const t = (i / 7) ** 1.8
      const yy = cy + dir * (14 + t * (ih / 2 - 14))
      g.beginPath()
      g.moveTo(ix, yy)
      g.lineTo(ix + iw, yy)
      g.stroke()
    }
    for (let i = -6; i <= 6; i += 1) {
      g.beginPath()
      g.moveTo(cx + i * 10, cy + dir * 14)
      g.lineTo(cx + i * 70, cy + dir * (ih / 2))
      g.stroke()
    }
  }
  // The sun on the horizon, and its reflection.
  const glow = g.createLinearGradient(0, cy - 92, 0, cy)
  glow.addColorStop(0, '#ffd166')
  glow.addColorStop(0.55, '#ff7a3d')
  glow.addColorStop(1, '#ff2a8a')
  g.fillStyle = 'rgba(0,0,0,0)'
  g.save()
  g.beginPath()
  g.rect(ix, cy - 96, iw, 96)
  g.fillStyle = '#1c0738'
  g.fill()
  g.restore()
  sun(g, cx, cy - 2, 92, glow, 6)
  g.save()
  g.translate(cx, cy + 2)
  g.rotate(Math.PI)
  g.globalAlpha = 0.8
  sun(g, 0, 0, 92, glow, 6)
  g.restore()
  g.restore()
  // Double neon line round the panel.
  roundRect(g, ix + 8, iy + 8, iw - 16, ih - 16, 9)
  g.lineWidth = 4
  g.strokeStyle = '#ff2a8a'
  g.stroke()
  roundRect(g, ix + 18, iy + 18, iw - 36, ih - 36, 6)
  g.lineWidth = 2
  g.strokeStyle = '#19d3ff'
  g.stroke()
}

function atlas(detail: number) {
  const k = Math.max(0.4, Math.min(1, detail))
  const W = Math.round(COLS * CELL_W * k)
  const H = Math.round(ROWS * CELL_H * k)
  return paintOnce(`kit:hero-cards:v1:${W}`, W, H, (g) => {
    g.clearRect(0, 0, W, H)
    g.scale(W / (COLS * CELL_W), H / (ROWS * CELL_H))
    const at = (cell: number): [number, number] => [(cell % COLS) * CELL_W + PAD, Math.floor(cell / COLS) * CELL_H + PAD]
    const w = CELL_W - PAD * 2
    const h = CELL_H - PAD * 2
    for (const suit of SUITS)
      for (const rank of RANKS) {
        const [x, y] = at(heroCardIndex({ rank, suit }))
        paintFace(g, x, y, w, h, rank, suit)
      }
    paintBack(g, ...at(BACK), w, h)
    stock(g, ...at(BLANK), w, h)
    const [ex, ey] = at(EDGE)
    g.fillStyle = '#e6e1d6'
    g.fillRect(ex - PAD, ey - PAD, CELL_W, CELL_H)
    // Faint print grain over the faces.
    const rand = paintRng(23)
    g.globalAlpha = 0.035
    g.fillStyle = '#000'
    for (let i = 0; i < 16000; i += 1) g.fillRect(rand() * COLS * CELL_W, rand() * 6 * CELL_H, 1.2, 1.2)
    g.globalAlpha = 1
  })
}

/** Front (+Y), back (-Y) and the edge band; `aSide` 0 / 1 / 2. Subdivided so the card can bend. */
function cardGeometry(): BufferGeometry {
  const { width: W, height: H, thickness: T } = HERO_CARD
  const NX = 8
  const NZ = 11
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const side: number[] = []
  const index: number[] = []
  const vertex = (x: number, y: number, z: number, n: [number, number, number], u: number, v: number, s: number) => {
    pos.push(x, y, z)
    nor.push(...n)
    uv.push(u, v)
    side.push(s)
    return pos.length / 3 - 1
  }
  for (const s of [0, 1]) {
    const base = pos.length / 3
    const y = s === 0 ? T / 2 : -T / 2
    for (let j = 0; j <= NZ; j += 1)
      for (let i = 0; i <= NX; i += 1) {
        const u = i / NX
        const v = j / NZ
        vertex((u - 0.5) * W, y, (0.5 - v) * H, [0, s === 0 ? 1 : -1, 0], s === 0 ? u : 1 - u, v, s)
      }
    for (let j = 0; j < NZ; j += 1)
      for (let i = 0; i < NX; i += 1) {
        const a = base + j * (NX + 1) + i
        const b = a + 1
        const c = a + NX + 1
        const d = c + 1
        if (s === 0) index.push(a, b, c, b, d, c)
        else index.push(a, c, b, b, c, d)
      }
  }
  // Edge band round the rectangle, following the grid so it bends with the faces.
  const ring: [number, number][] = []
  for (let i = 0; i < NX; i += 1) ring.push([(i / NX - 0.5) * W, H / 2])
  for (let j = 0; j < NZ; j += 1) ring.push([W / 2, (0.5 - j / NZ) * H])
  for (let i = NX; i > 0; i -= 1) ring.push([(i / NX - 0.5) * W, -H / 2])
  for (let j = NZ; j > 0; j -= 1) ring.push([-W / 2, (0.5 - j / NZ) * H])
  const tmp = new Vector3()
  const cross = new Vector3()
  for (let k = 0; k < ring.length; k += 1) {
    const [x0, z0] = ring[k]!
    const [x1, z1] = ring[(k + 1) % ring.length]!
    const mx = (x0 + x1) / 2
    const mz = (z0 + z1) / 2
    const n = new Vector3(z1 - z0, 0, -(x1 - x0)).normalize()
    if (n.x * mx + n.z * mz < 0) n.negate()
    const nn: [number, number, number] = [n.x, 0, n.z]
    const a = vertex(x0, T / 2, z0, nn, 0.5, 0.5, 2)
    const b = vertex(x0, -T / 2, z0, nn, 0.5, 0.5, 2)
    const c = vertex(x1, T / 2, z1, nn, 0.5, 0.5, 2)
    const d = vertex(x1, -T / 2, z1, nn, 0.5, 0.5, 2)
    // Wind so the face points outward.
    tmp.set(x0, -T / 2, z0).sub(new Vector3(x0, T / 2, z0))
    cross.set(x1 - x0, 0, z1 - z0).cross(tmp)
    if (cross.dot(n) > 0) index.push(a, c, b, b, c, d)
    else index.push(a, b, c, b, d, c)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  geometry.setAttribute('aSide', new BufferAttribute(new Float32Array(side), 1))
  geometry.setIndex(index)
  // Rest just above the surface it lies on.
  geometry.translate(0, T / 2 + 0.0002, 0)
  return geometry
}

export interface HeroCardPose {
  /** Null = blank face (identity unknown to this viewer). */
  face: CardFace | null
  x: number
  y: number
  z: number
  yaw?: number
  /** About the long axis; PI = face down. */
  tilt?: number
  /** Lifts the far (top) edge, radians. */
  pitch?: number
  /** Crown at the centre, metres (+ bows up). */
  bend?: number
  /** Size multiplier. */
  scale?: number
  /** Brightness multiplier, 1 = normal. */
  tint?: number
}

const m = new Matrix4()
const q = new Quaternion()
const e = new Euler()
const p = new Vector3()
const size = new Vector3()
const shade = new Color()

export class HeroCards extends InstancedMesh<BufferGeometry, MeshPhysicalMaterial> {
  private readonly cells: InstancedBufferAttribute
  private readonly bends: InstancedBufferAttribute
  private readonly atlas: Texture

  constructor(options: { capacity?: number; envMap?: Texture | null; detail?: number } = {}) {
    const capacity = options.capacity ?? 48
    const map = canvasTexture(atlas(options.detail ?? 1), { anisotropy: 8 })
    const material = new MeshPhysicalMaterial({
      name: 'hero-cards',
      map,
      alphaTest: 0.5,
      roughness: 0.36,
      metalness: 0,
      clearcoat: 0.4,
      clearcoatRoughness: 0.28,
      specularIntensity: 0.45,
      envMap: options.envMap ?? null,
      envMapIntensity: 0.55,
    })
    // Card stock is not a perfect reflector: keeps faces off white clip under the lamp.
    material.color.setScalar(0.86)
    const hw = HERO_CARD.width / 2
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aSide;\nattribute float aCell;\nattribute float aBend;')
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
          {
            float slope = -2.0 * aBend * position.x / ${(hw * hw).toFixed(8)};
            objectNormal = normalize(vec3(objectNormal.x - slope * objectNormal.y, objectNormal.y, objectNormal.z));
          }`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          {
            float r = clamp(position.x / ${hw.toFixed(5)}, -1.0, 1.0);
            transformed.y += aBend * (1.0 - r * r);
          }`,
        )
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          {
            float cell = aSide > 1.5 ? ${EDGE.toFixed(1)} : (aSide > 0.5 ? ${BACK.toFixed(1)} : aCell);
            vec2 at = vec2(mod(cell, ${COLS.toFixed(1)}), floor(cell / ${COLS.toFixed(1)}));
            vec2 inner = vec2(${(PAD / CELL_W).toFixed(5)}, ${(PAD / CELL_H).toFixed(5)});
            vec2 c = inner + uv * (1.0 - 2.0 * inner);
            vMapUv = vec2((at.x + c.x) / ${COLS.toFixed(1)}, 1.0 - (at.y + 1.0 - c.y) / ${ROWS.toFixed(1)});
          }`,
        )
    }
    material.customProgramCacheKey = () => 'kit-hero-cards'
    super(cardGeometry(), material, capacity)
    this.atlas = map
    this.name = 'hero-cards'
    this.cells = new InstancedBufferAttribute(new Float32Array(capacity), 1)
    this.bends = new InstancedBufferAttribute(new Float32Array(capacity), 1)
    this.geometry.setAttribute('aCell', this.cells)
    this.geometry.setAttribute('aBend', this.bends)
    this.count = 0
    // Allocated up front so the shader is compiled with per-card tinting.
    this.setColorAt(0, shade.setScalar(1))
    this.castShadow = true
    this.receiveShadow = true
    this.frustumCulled = false
  }

  setCards(cards: readonly HeroCardPose[]): void {
    const n = Math.min(cards.length, this.instanceMatrix.count)
    for (let i = 0; i < n; i += 1) {
      const c = cards[i]!
      e.set(c.pitch ?? 0, c.yaw ?? 0, c.tilt ?? 0, 'YXZ')
      q.setFromEuler(e)
      p.set(c.x, c.y, c.z)
      m.compose(p, q, size.setScalar(c.scale ?? 1))
      this.setMatrixAt(i, m)
      this.setColorAt(i, shade.setScalar(c.tint ?? 1))
      this.cells.setX(i, c.face ? heroCardIndex(c.face) : BLANK)
      this.bends.setX(i, c.bend ?? 0)
    }
    this.count = n
    this.instanceMatrix.needsUpdate = true
    this.cells.needsUpdate = true
    this.bends.needsUpdate = true
    if (this.instanceColor) this.instanceColor.needsUpdate = true
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
    this.atlas.dispose()
    super.dispose()
  }
}
