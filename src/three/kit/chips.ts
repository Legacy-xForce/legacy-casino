/**
 * Casino chips kit: every chip in one instanced draw call.
 *
 *   const chips = bag.track(new ChipStacks({ capacity: 200 }))
 *   chips.setStacks([{ x, y, z, count: 6, value: 25, seed: 'seat-3' }])
 *
 * - 39 mm × 3.3 mm clay chips with ivory edge inserts and a printed brass fan inlay.
 * - The body colour comes from the denomination (per-instance colour); the inserts
 *   and inlay are printed in the texture's opaque areas, so they are not tinted.
 * - Stacks lean and twist a little, seeded, so they never look like copies.
 * Positions are in the set's local space; y is the felt height under the stack.
 */
import {
  Color,
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  MeshPhysicalMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Texture,
} from 'three'
import { hashSeed } from '@/three/core/rng'
import { color, palette } from '@/three/look'
import { canvasTexture, css, fan, paintOnce, paintRng } from './canvas'

export const CHIP = { radius: 0.0195, height: 0.0033 }

/** Denomination → body colour (sRGB hex from the palette). */
export const CHIP_COLOURS: Record<number, number> = {
  1: palette.ivory,
  5: palette.ruby,
  25: palette.emerald,
  100: 0x15120f,
  500: palette.amethyst,
  1000: palette.brass,
}
export const CHIP_VALUES = [1, 5, 25, 100, 500, 1000] as const

const TEX_W = 512
const CAP = 512
const SIDE = 64
const TEX_H = CAP + SIDE

function chipCanvas() {
  return paintOnce('kit:chips', TEX_W, TEX_H, (g) => {
    g.clearRect(0, 0, TEX_W, TEX_H)
    const ivory = css(palette.ivory)
    // --- Cap (square 512 × 512 at the top of the canvas).
    const c = CAP / 2
    // Edge inserts: 8 rectangles on the rim.
    g.fillStyle = ivory
    for (let i = 0; i < 8; i += 1) {
      g.save()
      g.translate(c, c)
      g.rotate((i / 8) * Math.PI * 2)
      g.fillRect(-26, -c, 52, 58)
      g.restore()
    }
    // Printed inlay: a lacquered disc with a brass ring and the fan.
    g.beginPath()
    g.arc(c, c, c * 0.6, 0, Math.PI * 2)
    g.fillStyle = '#f1e7d0'
    g.fill()
    g.beginPath()
    g.arc(c, c, c * 0.56, 0, Math.PI * 2)
    g.strokeStyle = css(palette.brassDark)
    g.lineWidth = 5
    g.stroke()
    g.beginPath()
    g.arc(c, c, c * 0.5, 0, Math.PI * 2)
    g.lineWidth = 2
    g.stroke()
    fan(g, c, c + 34, 92, css(palette.brassDark), { rays: 11, line: 5 })
    // A dashed ring of "stitches" just outside the inlay (tinted, so transparent holes).
    g.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < 48; i += 1) {
      g.save()
      g.translate(c, c)
      g.rotate((i / 48) * Math.PI * 2)
      g.fillRect(-3, -c * 0.66, 6, 8)
      g.restore()
    }
    g.globalCompositeOperation = 'source-over'
    // --- Side strip (512 × 64 at the bottom): 8 inserts matching the cap.
    g.fillStyle = ivory
    for (let i = 0; i < 8; i += 1) {
      const x = (i / 8) * TEX_W + TEX_W / 16 - 14
      g.fillRect(x, CAP, 28, SIDE)
    }
    // Slight wear on the inserts.
    const rand = paintRng(5)
    g.globalCompositeOperation = 'destination-out'
    g.globalAlpha = 0.25
    for (let i = 0; i < 1800; i += 1) g.fillRect(rand() * TEX_W, rand() * TEX_H, 2, 2)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
  })
}

function chipGeometry(): BufferGeometry {
  const geometry = new CylinderGeometry(CHIP.radius, CHIP.radius, CHIP.height, 40, 1, false)
  // Groups: 0 = side, 1 = top, 2 = bottom. Remap their UVs into one atlas.
  const uv = geometry.attributes.uv!
  const done = new Set<number>()
  const indices = geometry.index!
  for (const [index, group] of geometry.groups.entries()) {
    for (let k = group.start; k < group.start + group.count; k += 1) {
      const i = indices.getX(k)
      if (done.has(i)) continue
      done.add(i)
      const u = uv.getX(i)
      const v = uv.getY(i)
      if (index === 0) uv.setXY(i, u, (v * SIDE) / TEX_H)
      else uv.setXY(i, u, (SIDE + v * CAP) / TEX_H)
    }
  }
  geometry.clearGroups()
  geometry.translate(0, CHIP.height / 2, 0)
  return geometry
}

export interface ChipStack {
  x: number
  y: number
  z: number
  count: number
  /** Denomination; sets the colour. */
  value?: number
  /** Or an explicit colour (sRGB hex). */
  color?: number
  /** Seed for lean and twist. */
  seed?: string
  /** Slack between chips, 0..1 (0 = a perfect column). */
  mess?: number
}

const m = new Matrix4()
const q = new Quaternion()
const p = new Vector3()
const s = new Vector3(1, 1, 1)
const axis = new Vector3(0, 1, 0)
const tint = new Color()

export class ChipStacks extends InstancedMesh<BufferGeometry, MeshPhysicalMaterial> {
  private readonly texture: Texture

  constructor(options: { capacity?: number; envMap?: Texture | null } = {}) {
    const capacity = options.capacity ?? 120
    const texture = canvasTexture(chipCanvas())
    const material = new MeshPhysicalMaterial({
      name: 'chips',
      map: texture,
      roughness: 0.48,
      metalness: 0,
      clearcoat: 0.25,
      clearcoatRoughness: 0.4,
      sheen: 0.3,
      sheenRoughness: 0.6,
      sheenColor: new Color(0.12, 0.12, 0.12),
      specularIntensity: 0.5,
      envMap: options.envMap ?? null,
      envMapIntensity: 0.6,
    })
    material.onBeforeCompile = (shader) => {
      // Inserts and inlay (texture alpha) keep their printed colour; the body takes the instance colour.
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
            vec4 chipTex = texture2D( map, vMapUv );
          #endif`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          #ifdef USE_MAP
            diffuseColor.rgb = mix( diffuseColor.rgb, chipTex.rgb, chipTex.a );
          #endif`,
        )
    }
    material.customProgramCacheKey = () => 'kit-chips'
    super(chipGeometry(), material, capacity)
    this.texture = texture
    this.name = 'chips'
    this.count = 0
    this.castShadow = true
    this.receiveShadow = true
    this.frustumCulled = false
    this.setColorAt(0, tint.set(1, 1, 1))
  }

  setStacks(stacks: readonly ChipStack[]): void {
    let n = 0
    const capacity = this.instanceMatrix.count
    for (const stack of stacks) {
      const rand = paintRng(hashSeed(stack.seed ?? `${stack.x}:${stack.z}`))
      const mess = stack.mess ?? 0.35
      const leanX = (rand() - 0.5) * 0.0016 * mess
      const leanZ = (rand() - 0.5) * 0.0016 * mess
      const hex = stack.color ?? CHIP_COLOURS[stack.value ?? 25] ?? palette.ruby
      tint.copy(color(hex))
      for (let k = 0; k < stack.count && n < capacity; k += 1) {
        const jitter = 0.0009 * mess
        p.set(
          stack.x + leanX * k + (rand() - 0.5) * jitter,
          stack.y + 0.0008 + k * CHIP.height,
          stack.z + leanZ * k + (rand() - 0.5) * jitter,
        )
        q.setFromAxisAngle(axis, rand() * Math.PI * 2)
        m.compose(p, q, s)
        this.setMatrixAt(n, m)
        this.setColorAt(n, tint)
        n += 1
      }
    }
    this.count = n
    this.instanceMatrix.needsUpdate = true
    if (this.instanceColor) this.instanceColor.needsUpdate = true
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
    this.texture.dispose()
    super.dispose()
  }
}

/** Break an amount into a few stacks of standard denominations (largest first). */
export function stacksFor(amount: number, maxStacks = 3): { value: number; count: number }[] {
  const out: { value: number; count: number }[] = []
  let rest = Math.max(0, Math.round(amount))
  for (const value of [...CHIP_VALUES].reverse()) {
    if (out.length >= maxStacks) break
    const count = Math.floor(rest / value)
    if (count > 0) {
      out.push({ value, count: Math.min(count, 20) })
      rest -= count * value
    }
  }
  return out.length ? out : [{ value: 1, count: 1 }]
}
