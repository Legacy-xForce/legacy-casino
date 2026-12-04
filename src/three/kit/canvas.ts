/**
 * Canvas painting helpers for the kit. Painted canvases are cached per key for
 * the page's lifetime (painting is the slow part), while the GPU textures made
 * from them are owned and disposed by each scene. So leaving a room and coming
 * back re-uploads a texture but never repaints it.
 */
import { CanvasTexture, LinearSRGBColorSpace, SRGBColorSpace } from 'three'

export type Ctx = CanvasRenderingContext2D

const painted = new Map<string, HTMLCanvasElement>()

/** Paint once per key, then reuse the same canvas. */
export function paintOnce(
  key: string,
  width: number,
  height: number,
  paint: (g: Ctx, width: number, height: number) => void,
): HTMLCanvasElement {
  let canvas = painted.get(key)
  if (!canvas) {
    canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const g = canvas.getContext('2d')!
    paint(g, width, height)
    painted.set(key, canvas)
  }
  return canvas
}

/** A new texture over a (cached) canvas. The caller disposes it. */
export function canvasTexture(canvas: HTMLCanvasElement, options: { srgb?: boolean; anisotropy?: number } = {}): CanvasTexture {
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = options.srgb === false ? LinearSRGBColorSpace : SRGBColorSpace
  texture.anisotropy = options.anisotropy ?? 8
  texture.needsUpdate = true
  return texture
}

/** Small deterministic PRNG for paint jitter (mulberry32). */
export function paintRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** sRGB hex number → css colour. */
export const css = (hex: number, alpha = 1) =>
  alpha >= 1 ? `#${hex.toString(16).padStart(6, '0')}` : `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${alpha})`

export const SANS_FONT = '"Jost Variable", Jost, "Helvetica Neue", Arial, sans-serif'
/** Headline lettering: the same family as the interface. */
export const DISPLAY_FONT = SANS_FONT

/** Fine speckle so painted felt is not a flat colour (the felt normal map does the fibres). */
export function speckle(g: Ctx, width: number, height: number, strength: number, seed = 7): void {
  const rand = paintRng(seed)
  const image = g.getImageData(0, 0, width, height)
  const d = image.data
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * strength
    d[i] = Math.max(0, Math.min(255, d[i]! + n))
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1]! + n))
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2]! + n))
  }
  g.putImageData(image, 0, 0)
}

/**
 * The house motif: an Art Deco fan (half sunburst) opening upward from (cx, cy).
 * Drawn as alternating long and short rays inside two arcs.
 */
export function fan(
  g: Ctx,
  cx: number,
  cy: number,
  radius: number,
  colour: string,
  options: { rays?: number; line?: number; spread?: number } = {},
): void {
  const { rays = 13, line = Math.max(1, radius * 0.02), spread = Math.PI } = options
  g.save()
  g.strokeStyle = colour
  g.fillStyle = colour
  g.lineWidth = line
  g.lineCap = 'round'
  const start = -Math.PI / 2 - spread / 2
  g.beginPath()
  g.arc(cx, cy, radius, start, start + spread)
  g.stroke()
  g.beginPath()
  g.arc(cx, cy, radius * 0.62, start, start + spread)
  g.stroke()
  for (let i = 0; i < rays; i += 1) {
    const a = start + (spread * (i + 0.5)) / rays
    const inner = radius * 0.2
    const outer = radius * (i % 2 === 0 ? 0.96 : 0.62)
    g.beginPath()
    g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner)
    g.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer)
    g.stroke()
  }
  g.beginPath()
  g.arc(cx, cy, radius * 0.16, start, start + spread)
  g.closePath()
  g.fill()
  g.restore()
}

// ---- Suit glyphs as paths (no font dependency). Unit box centred on 0,0, about 1 tall.

export function suitPath(g: Ctx, suit: 'spades' | 'hearts' | 'diamonds' | 'clubs', x: number, y: number, size: number): void {
  g.save()
  g.translate(x, y)
  g.scale(size, size)
  g.beginPath()
  if (suit === 'hearts') {
    g.moveTo(0, 0.42)
    g.bezierCurveTo(-0.62, -0.02, -0.5, -0.52, -0.25, -0.5)
    g.bezierCurveTo(-0.1, -0.5, 0, -0.38, 0, -0.26)
    g.bezierCurveTo(0, -0.38, 0.1, -0.5, 0.25, -0.5)
    g.bezierCurveTo(0.5, -0.52, 0.62, -0.02, 0, 0.42)
  } else if (suit === 'diamonds') {
    g.moveTo(0, -0.5)
    g.quadraticCurveTo(0.18, -0.2, 0.38, 0)
    g.quadraticCurveTo(0.18, 0.2, 0, 0.5)
    g.quadraticCurveTo(-0.18, 0.2, -0.38, 0)
    g.quadraticCurveTo(-0.18, -0.2, 0, -0.5)
  } else if (suit === 'spades') {
    g.moveTo(0, -0.5)
    g.bezierCurveTo(0.12, -0.3, 0.55, -0.1, 0.46, 0.14)
    g.bezierCurveTo(0.4, 0.32, 0.14, 0.32, 0.04, 0.18)
    g.quadraticCurveTo(0.06, 0.36, 0.2, 0.5)
    g.lineTo(-0.2, 0.5)
    g.quadraticCurveTo(-0.06, 0.36, -0.04, 0.18)
    g.bezierCurveTo(-0.14, 0.32, -0.4, 0.32, -0.46, 0.14)
    g.bezierCurveTo(-0.55, -0.1, -0.12, -0.3, 0, -0.5)
  } else {
    g.arc(0, -0.24, 0.21, 0, Math.PI * 2)
    g.moveTo(0.43, 0.07)
    g.arc(0.22, 0.07, 0.21, 0, Math.PI * 2)
    g.moveTo(-0.01, 0.07)
    g.arc(-0.22, 0.07, 0.21, 0, Math.PI * 2)
    g.moveTo(0.05, 0.05)
    g.quadraticCurveTo(0.06, 0.36, 0.2, 0.5)
    g.lineTo(-0.2, 0.5)
    g.quadraticCurveTo(-0.06, 0.36, -0.05, 0.05)
  }
  g.closePath()
  g.fill()
  g.restore()
}
