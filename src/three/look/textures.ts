/**
 * Procedural textures: no downloaded files. All tile seamlessly and are cached
 * per process; `tiled(texture, x, y)` returns a clone with its own repeat that
 * shares the GPU upload. Disposing any of them is safe (three re-uploads).
 */
import {
  CanvasTexture,
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  Texture,
  UnsignedByteType,
} from 'three'
import { createRng } from '../core/rng'

let maxAnisotropy = 8
/** Called by the stage with renderer.capabilities.getMaxAnisotropy(). */
export function setTextureAnisotropy(value: number): void {
  maxAnisotropy = Math.max(1, Math.min(16, value))
}

const cache = new Map<string, Texture>()
function cached<T extends Texture>(key: string, build: () => T): T {
  let texture = cache.get(key) as T | undefined
  if (!texture) {
    texture = build()
    cache.set(key, texture)
  }
  return texture
}

// ---------------------------------------------------------------------------
// Tileable noise

function lattice(count: number, seed: number): Float32Array {
  const rng = createRng(seed)
  const values = new Float32Array(count)
  for (let i = 0; i < values.length; i += 1) values[i] = rng.next()
  return values
}

const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)

/** Periodic value noise in [0,1]; x,y in lattice cells; lattice is px × py. */
function valueNoise(values: Float32Array, px: number, py: number, x: number, y: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const fx = smooth(x - xi)
  const fy = smooth(y - yi)
  const x0 = ((xi % px) + px) % px
  const y0 = ((yi % py) + py) % py
  const x1 = (x0 + 1) % px
  const y1 = (y0 + 1) % py
  const a = values[y0 * px + x0]!
  const b = values[y0 * px + x1]!
  const c = values[y1 * px + x0]!
  const d = values[y1 * px + x1]!
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
}

/** Tileable fractal noise over a size² image. Returns values ~[0,1]. */
export function fbm(
  size: number,
  options: { frequency: number; octaves?: number; gain?: number; seed?: number; stretchX?: number },
): Float32Array {
  const { frequency, octaves = 5, gain = 0.5, seed = 1, stretchX = 1 } = options
  const out = new Float32Array(size * size)
  let amplitude = 1
  let total = 0
  for (let o = 0; o < octaves; o += 1) {
    const fy = frequency * 2 ** o
    const fx = Math.max(1, Math.round(fy / stretchX))
    const values = lattice(fx * fy, seed * 131 + o * 17)
    for (let y = 0; y < size; y += 1) {
      const ny = (y / size) * fy
      for (let x = 0; x < size; x += 1) {
        out[y * size + x]! += amplitude * valueNoise(values, fx, fy, (x / size) * fx, ny)
      }
    }
    total += amplitude
    amplitude *= gain
  }
  for (let i = 0; i < out.length; i += 1) out[i]! /= total
  return out
}

/** Tileable Voronoi: returns F1 and F2-F1 distances (in cell units). */
function voronoi(size: number, cells: number, seed: number): { f1: Float32Array; edge: Float32Array } {
  const rng = createRng(seed)
  const points = new Float32Array(cells * cells * 2)
  for (let i = 0; i < points.length; i += 1) points[i] = rng.range(0.1, 0.9)
  const f1 = new Float32Array(size * size)
  const edge = new Float32Array(size * size)
  for (let y = 0; y < size; y += 1) {
    const py = (y / size) * cells
    const cy = Math.floor(py)
    for (let x = 0; x < size; x += 1) {
      const px = (x / size) * cells
      const cx = Math.floor(px)
      let d1 = 9
      let d2 = 9
      for (let j = -1; j <= 1; j += 1) {
        for (let i = -1; i <= 1; i += 1) {
          const gx = cx + i
          const gy = cy + j
          const wx = ((gx % cells) + cells) % cells
          const wy = ((gy % cells) + cells) % cells
          const k = (wy * cells + wx) * 2
          const dx = gx + points[k]! - px
          const dy = gy + points[k + 1]! - py
          const d = Math.sqrt(dx * dx + dy * dy)
          if (d < d1) {
            d2 = d1
            d1 = d
          } else if (d < d2) d2 = d
        }
      }
      f1[y * size + x] = d1
      edge[y * size + x] = d2 - d1
    }
  }
  return { f1, edge }
}

/** Tangent-space normal map (RGBA8) from a wrapped height field. */
export function heightToNormal(height: Float32Array, size: number, strength: number): Uint8Array {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    const yu = ((y - 1 + size) % size) * size
    const yd = ((y + 1) % size) * size
    for (let x = 0; x < size; x += 1) {
      const xl = (x - 1 + size) % size
      const xr = (x + 1) % size
      const dx = (height[y * size + xr]! - height[y * size + xl]!) * strength
      const dy = (height[yd + x]! - height[yu + x]!) * strength
      const len = Math.sqrt(dx * dx + dy * dy + 1)
      const i = (y * size + x) * 4
      data[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255)
      data[i + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255)
      data[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255)
      data[i + 3] = 255
    }
  }
  return data
}

function dataTexture(data: Uint8Array, size: number, options: { srgb?: boolean; repeat?: boolean } = {}): DataTexture {
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType)
  const wrap = options.repeat === false ? ClampToEdgeWrapping : RepeatWrapping
  texture.wrapS = wrap
  texture.wrapT = wrap
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = maxAnisotropy
  texture.colorSpace = options.srgb ? SRGBColorSpace : NoColorSpace
  texture.needsUpdate = true
  return texture
}

/** Grey value (0..1) into all channels; roughness/metalness read G/B. */
function greyData(values: Float32Array, map: (v: number, i: number) => number): Uint8Array {
  const data = new Uint8Array(values.length * 4)
  for (let i = 0; i < values.length; i += 1) {
    const v = Math.round(Math.min(1, Math.max(0, map(values[i]!, i))) * 255)
    data[i * 4] = v
    data[i * 4 + 1] = v
    data[i * 4 + 2] = v
    data[i * 4 + 3] = 255
  }
  return data
}

// ---------------------------------------------------------------------------
// Library

/** Felt fibres: dense high-frequency noise with a faint nap. */
export function feltNormal(): DataTexture {
  return cached('felt-normal', () => {
    const size = 512
    const fine = fbm(size, { frequency: 128, octaves: 2, seed: 11 })
    const nap = fbm(size, { frequency: 16, octaves: 3, seed: 12, stretchX: 4 })
    const height = new Float32Array(size * size)
    for (let i = 0; i < height.length; i += 1) height[i] = fine[i]! * 0.8 + nap[i]! * 0.35
    return dataTexture(heightToNormal(height, size, 6), size)
  })
}

/** Subtle mottling for felt colour (multiply into the base colour). */
export function feltMottle(): DataTexture {
  return cached('felt-mottle', () => {
    const size = 256
    const values = fbm(size, { frequency: 4, octaves: 5, seed: 13 })
    return dataTexture(
      greyData(values, (v) => 0.82 + v * 0.3),
      size,
      { srgb: true },
    )
  })
}

/** Pebbled leather grain normal map. */
export function leatherNormal(): DataTexture {
  return cached('leather-normal', () => {
    const size = 512
    const { edge } = voronoi(size, 40, 21)
    const wrinkle = fbm(size, { frequency: 8, octaves: 4, seed: 22 })
    const height = new Float32Array(size * size)
    for (let i = 0; i < height.length; i += 1) height[i] = Math.min(edge[i]! * 2.2, 1) * 0.7 + wrinkle[i]! * 0.3
    return dataTexture(heightToNormal(height, size, 3.2), size)
  })
}

/** Leather roughness: shinier pebble tops, duller creases. */
export function leatherRoughness(): DataTexture {
  return cached('leather-roughness', () => {
    const size = 256
    const { edge } = voronoi(size, 20, 21)
    return dataTexture(
      greyData(edge, (v) => 0.85 - Math.min(v * 2.2, 1) * 0.3),
      size,
    )
  })
}

/** Brushed metal roughness streaks along U. Use with anisotropy. */
export function brushedRoughness(): DataTexture {
  return cached('brushed-roughness', () => {
    const size = 512
    const streaks = fbm(size, { frequency: 64, octaves: 3, seed: 31, stretchX: 64 })
    const broad = fbm(size, { frequency: 2, octaves: 3, seed: 32 })
    return dataTexture(
      greyData(streaks, (v, i) => 0.62 + (v - 0.5) * 0.55 + (broad[i]! - 0.5) * 0.25),
      size,
    )
  })
}

/**
 * Anisotropy direction map for circular brushing on a disc whose UVs map the
 * unit square (CircleGeometry, cylinder caps). RG = direction, B = strength.
 */
export function radialBrushDirection(): DataTexture {
  return cached('radial-brush', () => {
    const size = 256
    const data = new Uint8Array(size * size * 4)
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = x / size - 0.5
        const dy = y / size - 0.5
        const len = Math.hypot(dx, dy) || 1
        const i = (y * size + x) * 4
        data[i] = Math.round((-dy / len) * 127.5 + 127.5)
        data[i + 1] = Math.round((dx / len) * 127.5 + 127.5)
        data[i + 2] = 255
        data[i + 3] = 255
      }
    }
    return dataTexture(data, size, { repeat: false })
  })
}

/** Concentric lathe rings for the faces of discs (roughness). */
export function radialBrushRoughness(): DataTexture {
  return cached('radial-brush-rough', () => {
    const size = 512
    const rng = createRng(41)
    const rings = new Float32Array(256)
    for (let i = 0; i < rings.length; i += 1) rings[i] = rng.next()
    const values = new Float32Array(size * size)
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const r = Math.hypot(x / size - 0.5, y / size - 0.5) * 2 * 255
        const k = Math.floor(r)
        const f = r - k
        values[y * size + x] = rings[k % 256]! * (1 - f) + rings[(k + 1) % 256]! * f
      }
    }
    return dataTexture(
      greyData(values, (v) => 0.55 + (v - 0.5) * 0.45),
      size,
      { repeat: false },
    )
  })
}

/**
 * Smudges and faint fingerprints as a roughness multiplier (for
 * clearcoatRoughnessMap / roughnessMap). Mostly ~0.25 with brighter smears.
 */
export function smudges(): CanvasTexture {
  return cached('smudges', () => {
    const size = 1024
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const g = canvas.getContext('2d')!
    g.fillStyle = 'rgb(64,64,64)'
    g.fillRect(0, 0, size, size)
    const rng = createRng(51)
    // Wrap-around drawing so the texture tiles.
    const wrapDraw = (draw: (ox: number, oy: number) => void) => {
      for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) draw(ox, oy)
    }
    for (let i = 0; i < 40; i += 1) {
      const x = rng.range(0, size)
      const y = rng.range(0, size)
      const r = rng.range(30, 160)
      const a = rng.range(0.04, 0.14)
      wrapDraw((ox, oy) => {
        const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r)
        grad.addColorStop(0, `rgba(255,255,255,${a})`)
        grad.addColorStop(1, 'rgba(255,255,255,0)')
        g.fillStyle = grad
        g.beginPath()
        g.arc(x + ox, y + oy, r, 0, Math.PI * 2)
        g.fill()
      })
    }
    // Fingerprints: sets of concentric elliptical ridges.
    for (let i = 0; i < 7; i += 1) {
      const x = rng.range(0, size)
      const y = rng.range(0, size)
      const rot = rng.range(0, Math.PI)
      const scale = rng.range(0.6, 1.1)
      const alpha = rng.range(0.1, 0.22)
      wrapDraw((ox, oy) => {
        g.save()
        g.translate(x + ox, y + oy)
        g.rotate(rot)
        g.scale(scale, scale * 1.35)
        g.lineWidth = 1.6
        for (let ring = 2; ring < 26; ring += 1) {
          g.strokeStyle = `rgba(255,255,255,${alpha * (1 - ring / 28)})`
          g.beginPath()
          g.ellipse(0, 0, ring * 2.4, ring * 2.9, 0, rng.range(0, 0.8), Math.PI * 2 - rng.range(0, 0.8))
          g.stroke()
        }
        g.restore()
      })
    }
    // Wipe streaks.
    g.lineCap = 'round'
    for (let i = 0; i < 18; i += 1) {
      const x = rng.range(0, size)
      const y = rng.range(0, size)
      const len = rng.range(120, 420)
      const angle = rng.range(-0.4, 0.4) + (rng.next() < 0.5 ? 0 : Math.PI / 2)
      const width = rng.range(10, 40)
      const alpha = rng.range(0.025, 0.07)
      wrapDraw((ox, oy) => {
        g.strokeStyle = `rgba(255,255,255,${alpha})`
        g.lineWidth = width
        g.beginPath()
        g.moveTo(x + ox, y + oy)
        g.lineTo(x + ox + Math.cos(angle) * len, y + oy + Math.sin(angle) * len)
        g.stroke()
      })
    }
    const texture = new CanvasTexture(canvas)
    texture.wrapS = RepeatWrapping
    texture.wrapT = RepeatWrapping
    texture.anisotropy = maxAnisotropy
    texture.colorSpace = NoColorSpace
    return texture
  })
}

/** Polished floor: broad roughness variation (G) for a believable, not perfect, mirror. */
export function floorRoughness(): DataTexture {
  return cached('floor-roughness', () => {
    const size = 512
    const broad = fbm(size, { frequency: 3, octaves: 5, seed: 61 })
    const fine = fbm(size, { frequency: 48, octaves: 2, seed: 62 })
    return dataTexture(
      greyData(broad, (v, i) => 0.35 + (v - 0.5) * 0.7 + (fine[i]! - 0.5) * 0.15),
      size,
    )
  })
}

/** Gentle undulation normal map for large polished surfaces (breaks perfect mirrors). */
export function floorNormal(): DataTexture {
  return cached('floor-normal', () => {
    const size = 512
    const broad = fbm(size, { frequency: 4, octaves: 4, seed: 63 })
    return dataTexture(heightToNormal(broad, size, 2.5), size)
  })
}

/** Generic tileable grey fbm (shaders: dust, flicker, breakup). */
export function noise(): DataTexture {
  return cached('noise', () => {
    const size = 256
    const values = fbm(size, { frequency: 8, octaves: 5, seed: 71 })
    const data = greyData(values, (v) => (v - 0.5) * 1.6 + 0.5)
    return dataTexture(data, size)
  })
}

/** A clone with its own repeat (shares the GPU texture with the original). */
export function tiled<T extends Texture>(texture: T, x: number, y = x): T {
  const clone = texture.clone() as T
  clone.repeat.set(x, y)
  clone.needsUpdate = true
  return clone
}

/** Render text into a canvas texture (white on black), e.g. as an LED matrix source. */
export function textTexture(
  text: string,
  options: {
    /** Canvas width in px, or 'fit' to size it to the text (seamless scrolling loops). */
    width?: number | 'fit'
    height?: number
    font?: string
    align?: CanvasTextAlign
    padding?: number
  } = {},
): CanvasTexture {
  const { height = 64, font = `700 ${Math.round((options.height ?? 64) * 0.78)}px "Inter", system-ui, sans-serif`, padding = 0 } = options
  let { width = 512, align = 'center' } = options
  if (width === 'fit') {
    const probe = document.createElement('canvas').getContext('2d')!
    probe.font = font
    width = Math.ceil(probe.measureText(text).width + padding * 2)
    align = 'left'
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, width, height)
  g.fillStyle = '#fff'
  g.font = font
  g.textAlign = align
  g.textBaseline = 'middle'
  const x = align === 'center' ? width / 2 : align === 'right' || align === 'end' ? width - padding : padding
  g.fillText(text, x, height / 2 + height * 0.04)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = NoColorSpace
  texture.wrapS = RepeatWrapping
  texture.wrapT = ClampToEdgeWrapping
  texture.minFilter = LinearFilter
  texture.generateMipmaps = false
  return texture
}

/** Drop everything cached (e.g. after context loss nothing is needed: three re-uploads). */
export function clearTextureCache(): void {
  cache.forEach((texture) => texture.dispose())
  cache.clear()
}
