/**
 * Canvas painting helpers for the Explosivo scene: blur, relief normal maps and
 * canvas textures. Everything here is generated at load; nothing is downloaded.
 */
import {
  CanvasTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three'

/** Separable box blur (3 passes ≈ gaussian) on one channel, in place. */
export function blur(values: Float32Array, width: number, height: number, radius: number): void {
  const tmp = new Float32Array(values.length)
  const scale = 1 / (radius * 2 + 1)
  const pass = (src: Float32Array, dst: Float32Array, horizontal: boolean) => {
    const n = horizontal ? width : height
    const lines = horizontal ? height : width
    for (let l = 0; l < lines; l += 1) {
      const at = (i: number) => {
        const c = i < 0 ? 0 : i >= n ? n - 1 : i
        return horizontal ? l * width + c : c * width + l
      }
      let sum = 0
      for (let i = -radius; i <= radius; i += 1) sum += src[at(i)]!
      for (let i = 0; i < n; i += 1) {
        dst[at(i)] = sum * scale
        sum += src[at(i + radius + 1)]! - src[at(i - radius)]!
      }
    }
  }
  for (let k = 0; k < 3; k += 1) {
    pass(values, tmp, true)
    pass(tmp, values, false)
  }
}

/**
 * Tangent-space normal map from a height field laid out like a canvas (row 0 at the
 * top). The texture is stored bottom-up so it lines up with a flipY CanvasTexture.
 */
export function normalTexture(height: (x: number, y: number) => number, width: number, rows: number, strength: number): DataTexture {
  const data = new Uint8Array(width * rows * 4)
  for (let y = 0; y < rows; y += 1) {
    const out = rows - 1 - y
    for (let x = 0; x < width; x += 1) {
      const dx = (height(x + 1, y) - height(x - 1, y)) * strength
      const dv = (height(x, y - 1) - height(x, y + 1)) * strength
      const len = Math.hypot(dx, dv, 1)
      const i = (out * width + x) * 4
      data[i] = Math.round((-dx / len) * 127.5 + 127.5)
      data[i + 1] = Math.round((-dv / len) * 127.5 + 127.5)
      data[i + 2] = Math.round((1 / len) * 127.5 + 127.5)
      data[i + 3] = 255
    }
  }
  const texture = new DataTexture(data, width, rows, RGBAFormat, UnsignedByteType)
  texture.colorSpace = NoColorSpace
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

/** Sample a Float32 field with clamped coordinates. */
export function sampler(values: Float32Array, width: number, height: number): (x: number, y: number) => number {
  return (x, y) => values[(y < 0 ? 0 : y >= height ? height - 1 : y) * width + (x < 0 ? 0 : x >= width ? width - 1 : x)]!
}

export function canvas(width: number, height: number): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return { canvas: c, g: c.getContext('2d', { willReadFrequently: true })! }
}

export function canvasTexture(source: HTMLCanvasElement, srgb = true): CanvasTexture {
  const texture = new CanvasTexture(source)
  texture.colorSpace = srgb ? SRGBColorSpace : NoColorSpace
  texture.anisotropy = 8
  return texture
}

/** One channel (alpha or luminance) of a canvas as 0..1 floats. */
export function channel(g: CanvasRenderingContext2D, width: number, height: number, which: 'alpha' | 'luma'): Float32Array {
  const data = g.getImageData(0, 0, width, height).data
  const out = new Float32Array(width * height)
  for (let i = 0; i < out.length; i += 1) out[i] = which === 'alpha' ? data[i * 4 + 3]! / 255 : data[i * 4]! / 255
  return out
}
