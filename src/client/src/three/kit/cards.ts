/**
 * Playing cards kit: every card in one instanced draw call.
 *
 *   const cards = bag.track(new CardSet({ capacity: 24 }))
 *   cards.setCards([{ card: { rank: 'A', suit: 'spades' }, x, y, z, yaw }, { card: null, x, ... }])
 *
 * - Real size (63 × 88 mm), rounded corners, a face and a back in one mesh.
 * - Faces and the house back (Art Deco fan on oxblood lacquer) come from one
 *   painted atlas, cached for the page's lifetime; the texture is disposed with the set.
 * - `card: null` lays the card face down. `lift` raises it (stacking), `tilt` tips it
 *   about its long edge (0 = flat on the felt, PI = flipped).
 * Positions are in the set's local space; the card lies in the XZ plane.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Euler,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshPhysicalMaterial,
  Quaternion,
  Shape,
  ShapeGeometry,
  Vector3,
  type Texture,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { palette } from '@/three/look'
import { canvasTexture, css, DISPLAY_FONT, fan, paintOnce, paintRng, suitPath, type Ctx } from './canvas'

export type CardSuit = 'spades' | 'hearts' | 'diamonds' | 'clubs'
export type CardRank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A'
export interface CardFace {
  rank: CardRank
  suit: CardSuit
}

export const CARD_SIZE = { width: 0.063, height: 0.088, radius: 0.0035 }

const RANK_ORDER: readonly CardRank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']
const SUIT_ORDER: readonly CardSuit[] = ['spades', 'hearts', 'diamonds', 'clubs']
const COLS = 13
const ROWS = 5
const CELL_W = 176
const CELL_H = 246
const BACK_CELL = 4 * COLS

export function cardIndex(card: CardFace): number {
  return SUIT_ORDER.indexOf(card.suit) * COLS + RANK_ORDER.indexOf(card.rank)
}

const RED = '#a3122a'
const INK = '#141110'

function paintFace(g: Ctx, x: number, y: number, rank: CardRank, suit: CardSuit) {
  const w = CELL_W
  const h = CELL_H
  const ivory = g.createLinearGradient(x, y, x + w, y + h)
  ivory.addColorStop(0, '#fbf6ea')
  ivory.addColorStop(1, '#efe6d2')
  g.fillStyle = ivory
  g.fillRect(x, y, w, h)
  const ink = suit === 'hearts' || suit === 'diamonds' ? RED : INK
  g.fillStyle = ink
  // Indices, top-left and (rotated) bottom-right.
  const corner = (flip: boolean) => {
    g.save()
    if (flip) {
      g.translate(x + w, y + h)
      g.rotate(Math.PI)
    } else g.translate(x, y)
    g.font = `600 ${rank === '10' ? 34 : 40}px ${DISPLAY_FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'alphabetic'
    g.fillText(rank, 26, 46)
    suitPath(g, suit, 26, 66, 26)
    g.restore()
  }
  corner(false)
  corner(true)
  const cx = x + w / 2
  const cy = y + h / 2
  if (rank === 'J' || rank === 'Q' || rank === 'K') {
    // Court cards: a brass-framed monogram under the house fan (no figures).
    g.strokeStyle = css(palette.brassDark)
    g.lineWidth = 2
    g.strokeRect(x + 40, y + 44, w - 80, h - 88)
    fan(g, cx, cy + 4, 44, css(palette.brassDark), { rays: 11, line: 2 })
    g.fillStyle = ink
    g.font = `italic 600 64px ${DISPLAY_FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(rank, cx, cy + 34)
    suitPath(g, suit, cx, cy - 58, 22)
  } else if (rank === 'A') {
    suitPath(g, suit, cx, cy, 82)
  } else {
    // Pip layouts on a 3 × 7 lattice.
    const n = Number(rank)
    const L = x + w * 0.33
    const C = cx
    const R = x + w * 0.67
    const row = (k: number) => y + 46 + ((h - 92) * k) / 6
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
        suitPath(g, suit, 0, 0, 30)
        g.restore()
      } else suitPath(g, suit, px, py, 30)
    }
  }
}

function paintBack(g: Ctx, x: number, y: number) {
  const w = CELL_W
  const h = CELL_H
  g.fillStyle = '#f3ecdc'
  g.fillRect(x, y, w, h)
  const body = g.createLinearGradient(x, y, x, y + h)
  body.addColorStop(0, '#4a0f18')
  body.addColorStop(1, '#2c070d')
  g.fillStyle = body
  g.fillRect(x + 10, y + 10, w - 20, h - 20)
  const gold = css(palette.brass)
  g.strokeStyle = gold
  g.lineWidth = 2
  g.strokeRect(x + 16, y + 16, w - 32, h - 32)
  // Fine diagonal guilloche.
  g.save()
  g.beginPath()
  g.rect(x + 18, y + 18, w - 36, h - 36)
  g.clip()
  g.globalAlpha = 0.22
  g.lineWidth = 1
  for (let i = -h; i < w + h; i += 9) {
    g.beginPath()
    g.moveTo(x + i, y)
    g.lineTo(x + i + h, y + h)
    g.stroke()
    g.beginPath()
    g.moveTo(x + i + h, y)
    g.lineTo(x + i, y + h)
    g.stroke()
  }
  g.restore()
  fan(g, x + w / 2, y + h / 2 + 22, 52, gold, { rays: 13, line: 2.2 })
  g.save()
  g.translate(x + w / 2, y + h / 2 - 22)
  g.rotate(Math.PI)
  fan(g, 0, 0, 52, gold, { rays: 13, line: 2.2 })
  g.restore()
}

function atlasCanvas() {
  return paintOnce('kit:cards', COLS * CELL_W, ROWS * CELL_H, (g) => {
    for (const suit of SUIT_ORDER)
      for (const rank of RANK_ORDER) {
        const i = cardIndex({ rank, suit })
        paintFace(g, (i % COLS) * CELL_W, Math.floor(i / COLS) * CELL_H, rank, suit)
      }
    paintBack(g, 0, 4 * CELL_H)
    // Faint print grain.
    const rand = paintRng(11)
    g.globalAlpha = 0.04
    g.fillStyle = '#000'
    for (let i = 0; i < 9000; i += 1) g.fillRect(rand() * COLS * CELL_W, rand() * ROWS * CELL_H, 1, 1)
    g.globalAlpha = 1
  })
}

function cardGeometry(): BufferGeometry {
  const { width: w, height: h, radius: r } = CARD_SIZE
  const shape = new Shape()
  shape.moveTo(-w / 2 + r, -h / 2)
  shape.lineTo(w / 2 - r, -h / 2)
  shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r)
  shape.lineTo(w / 2, h / 2 - r)
  shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2)
  shape.lineTo(-w / 2 + r, h / 2)
  shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r)
  shape.lineTo(-w / 2, -h / 2 + r)
  shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2)
  const side = (back: boolean) => {
    const geometry = new ShapeGeometry(shape, 4)
    const pos = geometry.attributes.position!
    const uv = new Float32Array(pos.count * 2)
    const flag = new Float32Array(pos.count).fill(back ? 1 : 0)
    for (let i = 0; i < pos.count; i += 1) {
      const u = pos.getX(i) / w + 0.5
      uv[i * 2] = back ? 1 - u : u
      uv[i * 2 + 1] = pos.getY(i) / h + 0.5
    }
    geometry.setAttribute('uv', new BufferAttribute(uv, 2))
    geometry.setAttribute('aBack', new BufferAttribute(flag, 1))
    if (back) {
      geometry.rotateY(Math.PI)
      geometry.translate(0, 0, -0.0003)
    }
    return geometry
  }
  const front = side(false)
  const rear = side(true)
  const merged = mergeGeometries([front, rear])!
  front.dispose()
  rear.dispose()
  // Lie flat: face up (+Y), long side along Z.
  merged.rotateX(-Math.PI / 2)
  // Sit clearly above the felt (depth precision at lobby distances).
  merged.translate(0, 0.0012, 0)
  return merged
}

export interface CardPlacement {
  /** Null = face down. */
  card: CardFace | null
  x: number
  y: number
  z: number
  /** Rotation about the vertical axis (radians). */
  yaw?: number
  /** Tip about the card's long axis (radians); PI flips the card over. */
  tilt?: number
}

const m = new Matrix4()
const q = new Quaternion()
const e = new Euler()
const p = new Vector3()
const one = new Vector3(1, 1, 1)

export class CardSet extends InstancedMesh<BufferGeometry, MeshPhysicalMaterial> {
  private readonly cellAttribute: InstancedBufferAttribute
  private readonly atlas: Texture

  constructor(options: { capacity?: number; envMap?: Texture | null } = {}) {
    const capacity = options.capacity ?? 16
    const atlas = canvasTexture(atlasCanvas())
    const material = new MeshPhysicalMaterial({
      name: 'cards',
      map: atlas,
      roughness: 0.42,
      metalness: 0,
      clearcoat: 0.35,
      clearcoatRoughness: 0.32,
      specularIntensity: 0.4,
      envMap: options.envMap ?? null,
      envMapIntensity: 0.5,
    })
    // Card stock reflects ~60%: keeps faces from blowing out under table lamps.
    material.color.setScalar(0.6)
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aBack;\nattribute float aCell;')
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
          {
            float cell = aBack > 0.5 ? ${BACK_CELL.toFixed(1)} : aCell;
            vec2 at = vec2(mod(cell, ${COLS.toFixed(1)}), floor(cell / ${COLS.toFixed(1)}));
            vMapUv = vec2((at.x + uv.x) / ${COLS.toFixed(1)}, 1.0 - (at.y + 1.0 - uv.y) / ${ROWS.toFixed(1)});
          }`,
        )
    }
    material.customProgramCacheKey = () => 'kit-cards'
    super(cardGeometry(), material, capacity)
    this.atlas = atlas
    this.name = 'cards'
    this.cellAttribute = new InstancedBufferAttribute(new Float32Array(capacity), 1)
    this.geometry.setAttribute('aCell', this.cellAttribute)
    this.count = 0
    this.castShadow = true
    this.receiveShadow = true
    this.frustumCulled = false
  }

  setCards(cards: readonly CardPlacement[]): void {
    const n = Math.min(cards.length, this.instanceMatrix.count)
    for (let i = 0; i < n; i += 1) {
      const c = cards[i]!
      e.set(0, c.yaw ?? 0, c.tilt ?? 0, 'YXZ')
      // Face down = flipped about the long (Z) axis.
      if (!c.card) e.z += Math.PI
      q.setFromEuler(e)
      p.set(c.x, c.y + (c.card ? 0 : 0.0003), c.z)
      m.compose(p, q, one)
      this.setMatrixAt(i, m)
      this.cellAttribute.setX(i, c.card ? cardIndex(c.card) : BACK_CELL)
    }
    this.count = n
    this.instanceMatrix.needsUpdate = true
    this.cellAttribute.needsUpdate = true
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
    this.atlas.dispose()
    super.dispose()
  }
}
