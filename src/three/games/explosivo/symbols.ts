/**
 * Esqueleto Explosivo symbol atlas, painted in code (original art, see ASSETS.md).
 *
 * The sugar skulls come from the shared path data (skullArt.ts), the piñata is
 * painted here. Every symbol is drawn with Canvas2D into a 3×3 atlas (one cell per SymbolId,
 * in SYMBOL_IDS order) as three layers:
 *   map          the symbol on a transparent ground (the grid cuts it out)
 *   emissiveMap  what glows: a fraction of the symbol (self-lit) plus hot spots
 *   normalMap    an embossed relief from the blurred symbol silhouette
 *
 * Each symbol has its own colour and prop so a 5×5 grid reads at phone size.
 * Object colours (like the 2D SVG art), not UI theme.
 */
import type { CanvasTexture, DataTexture } from 'three'
import { SYMBOL_IDS, type SymbolId } from '@/shared/explosivo'
import { SKULL_ART, type ArtPaint, type SkullArt } from '@/shared/explosivo/skullArt'
import { blur, canvasTexture, normalTexture, sampler } from './paint'

export const ATLAS_COLUMNS = 3
export const ATLAS_ROWS = 3
const CELL = 400
const SIZE = CELL * ATLAS_COLUMNS
/** How much of its cell a symbol fills, and the margin that centres it. */
const FILL = 0.98
const INSET = (1 - FILL) / 2

export interface SymbolAtlas {
  map: CanvasTexture
  emissiveMap: CanvasTexture
  normalMap: DataTexture
  columns: number
  rows: number
}

export const cellOf = (symbol: SymbolId): number => SYMBOL_IDS.indexOf(symbol)

type Ctx = CanvasRenderingContext2D
type Stops = [number, string][]

/** How much of the symbol glows by itself (keeps it candy-bright in a dark room; under 1, so bloom leaves it crisp). */
const SELF_LIT: Record<SymbolId, number> = {
  calavera: 0.62,
  guitar: 0.6,
  trumpet: 0.56,
  tequila: 0.58,
  marigold: 0.56,
  candle: 0.62,
  wild: 0.6,
  scatter: 0.55,
}

function lin(g: Ctx, x0: number, y0: number, x1: number, y1: number, stops: Stops): CanvasGradient {
  const gradient = g.createLinearGradient(x0, y0, x1, y1)
  for (const [at, colour] of stops) gradient.addColorStop(at, colour)
  return gradient
}

function rad(g: Ctx, x: number, y: number, r: number, stops: Stops, x0 = x, y0 = y, r0 = 0): CanvasGradient {
  const gradient = g.createRadialGradient(x0, y0, r0, x, y, r)
  for (const [at, colour] of stops) gradient.addColorStop(at, colour)
  return gradient
}

function fillPath(g: Ctx, d: string | Path2D, fill: string | CanvasGradient, stroke?: string, width = 2) {
  const path = typeof d === 'string' ? new Path2D(d) : d
  g.fillStyle = fill
  g.fill(path)
  if (stroke) {
    g.strokeStyle = stroke
    g.lineWidth = width
    g.lineJoin = 'round'
    g.stroke(path)
  }
  return path
}

function circle(g: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient, stroke?: string, width = 1) {
  g.beginPath()
  g.arc(x, y, r, 0, Math.PI * 2)
  g.fillStyle = fill
  g.fill()
  if (stroke) {
    g.strokeStyle = stroke
    g.lineWidth = width
    g.stroke()
  }
}

function ellipse(g: Ctx, x: number, y: number, rx: number, ry: number, rotation: number, fill: string | CanvasGradient) {
  g.beginPath()
  g.ellipse(x, y, rx, ry, rotation, 0, Math.PI * 2)
  g.fillStyle = fill
  g.fill()
}

// ---------------------------------------------------------------------------
// Symbols, painted in a 100×100 space

function artPaint(g: Ctx, paint: ArtPaint): string | CanvasGradient {
  return typeof paint === 'string' ? paint : rad(g, paint.cx, paint.cy, paint.r, paint.stops as Stops)
}

/** A sugar skull from the shared path data. */
function character(g: Ctx, art: SkullArt) {
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const shape of art.shapes) {
    const path = new Path2D(shape.d)
    g.globalAlpha = shape.opacity ?? 1
    if (shape.fill) {
      g.fillStyle = artPaint(g, shape.fill)
      g.fill(path)
    }
    if (shape.stroke) {
      g.strokeStyle = shape.stroke
      g.lineWidth = shape.width ?? 1
      g.stroke(path)
    }
  }
  g.globalAlpha = 1
}

function scatter(g: Ctx) {
  const cones = ['#ff3d8f', '#22c9b8', '#ffd23e', '#ff8a2a', '#9461e0']
  cones.forEach((colour, i) => {
    g.save()
    g.translate(50, 50)
    g.rotate((i * 2 * Math.PI) / 5)
    g.translate(-50, -50)
    fillPath(
      g,
      'M41.5 34L50 3l8.5 31Z',
      lin(g, 41, 0, 59, 0, [
        [0, colour],
        [0.5, '#ffffff'],
        [0.56, colour],
        [1, colour],
      ]),
      '#2a1a12',
      1.4,
    )
    // Paper fringe bands.
    g.strokeStyle = 'rgba(40,20,10,0.35)'
    g.lineWidth = 0.7
    for (const y of [14, 22, 29]) {
      const half = ((y - 3) / 31) * 8.5
      g.beginPath()
      g.moveTo(50 - half, y)
      g.lineTo(50 + half, y)
      g.stroke()
    }
    circle(g, 50, 3.5, 2.2, '#fff4c8', '#2a1a12', 0.8)
    g.restore()
  })
  const ball = new Path2D()
  ball.arc(50, 50, 21, 0, Math.PI * 2)
  fillPath(
    g,
    ball,
    rad(
      g,
      50,
      50,
      21,
      [
        [0, '#fff2a8'],
        [0.55, '#ffd23e'],
        [1, '#d08a10'],
      ],
      43,
      42,
      1,
    ),
  )
  g.save()
  g.clip(ball)
  for (const [y, colour] of [
    [40, '#ff3d8f'],
    [47, '#22c9b8'],
    [54, '#ff3d8f'],
    [61, '#9461e0'],
  ] as const) {
    g.fillStyle = colour
    g.fillRect(28, y, 44, 3.4)
  }
  g.restore()
  g.strokeStyle = '#2a1a12'
  g.lineWidth = 2
  g.stroke(ball)
  ellipse(g, 43, 39, 7, 3, -0.5, 'rgba(255,255,255,0.6)')
  // Tassels.
  g.lineCap = 'round'
  for (const [x0, x1, colour] of [
    [43, 39, '#ff3d8f'],
    [50, 50, '#22c9b8'],
    [57, 61, '#ffd23e'],
  ] as const) {
    g.strokeStyle = colour
    g.lineWidth = 2.6
    g.beginPath()
    g.moveTo(x0, 71)
    g.lineTo(x1, 92)
    g.stroke()
  }
}

const paintSymbol = (g: Ctx, symbol: SymbolId) => (symbol === 'scatter' ? scatter(g) : character(g, SKULL_ART[symbol]))

/** Hot spots for the emissive layer (drawn over the self-lit symbol): lit eyes. */
function glow(g: Ctx, symbol: SymbolId) {
  if (symbol === 'scatter') {
    circle(
      g,
      50,
      50,
      21,
      rad(g, 50, 50, 21, [
        [0, 'rgba(255,230,140,0.6)'],
        [1, 'rgba(255,180,40,0)'],
      ]),
    )
    return
  }
  const art = SKULL_ART[symbol]
  g.globalCompositeOperation = 'lighter'
  g.globalAlpha = symbol === 'wild' ? 0.75 : 0.35
  const r = symbol === 'wild' ? 10 : 6
  for (const [x, y] of art.eyes)
    circle(
      g,
      x,
      y,
      r,
      rad(g, x, y, r, [
        [0, art.glow],
        [0.35, art.glow],
        [1, 'rgba(0,0,0,0)'],
      ]),
    )
  g.globalAlpha = 1
  g.globalCompositeOperation = 'source-over'
}

export async function buildSymbolAtlas(): Promise<SymbolAtlas> {
  const colour = document.createElement('canvas')
  const emissive = document.createElement('canvas')
  colour.width = colour.height = emissive.width = emissive.height = SIZE
  const c = colour.getContext('2d')!
  const e = emissive.getContext('2d')!
  e.fillStyle = '#000'
  e.fillRect(0, 0, SIZE, SIZE)
  const heights = new Float32Array(SIZE * SIZE)
  const fine = new Float32Array(SIZE * SIZE)
  const layer = document.createElement('canvas')
  layer.width = layer.height = CELL
  const l = layer.getContext('2d', { willReadFrequently: true })!
  const scale = CELL / 100

  SYMBOL_IDS.forEach((symbol, index) => {
    const ox = (index % ATLAS_COLUMNS) * CELL
    const oy = Math.floor(index / ATLAS_COLUMNS) * CELL
    // Symbol alone, on a transparent layer (inset a little inside the keyline).
    l.setTransform(1, 0, 0, 1, 0, 0)
    l.clearRect(0, 0, CELL, CELL)
    l.setTransform(scale * FILL, 0, 0, scale * FILL, CELL * INSET, CELL * INSET)
    paintSymbol(l, symbol)
    l.setTransform(1, 0, 0, 1, 0, 0)

    c.drawImage(layer, ox, oy)

    // Emissive: the self-lit symbol, then its hot spots.
    e.save()
    e.globalAlpha = SELF_LIT[symbol]
    e.drawImage(layer, ox, oy)
    e.globalAlpha = 1
    e.setTransform(scale * FILL, 0, 0, scale * FILL, ox + CELL * INSET, oy + CELL * INSET)
    glow(e, symbol)
    e.restore()

    // Height from the symbol's alpha.
    const alpha = l.getImageData(0, 0, CELL, CELL).data
    for (let y = 0; y < CELL; y += 1) {
      for (let x = 0; x < CELL; x += 1) {
        const a = alpha[(y * CELL + x) * 4 + 3]! / 255
        heights[(oy + y) * SIZE + ox + x] = a
        fine[(oy + y) * SIZE + ox + x] = a
      }
    }
  })

  // Pillowy relief: a broad blur for volume plus a tight one for crisp edges.
  blur(heights, SIZE, SIZE, 9)
  blur(fine, SIZE, SIZE, 2)
  const broad = sampler(heights, SIZE, SIZE)
  const sharp = sampler(fine, SIZE, SIZE)
  const normalMap = normalTexture((x, y) => broad(x, y) * 0.8 + sharp(x, y) * 0.35, SIZE, SIZE, 9)
  const map = canvasTexture(colour)
  const emissiveMap = canvasTexture(emissive)
  return { map, emissiveMap, normalMap, columns: ATLAS_COLUMNS, rows: ATLAS_ROWS }
}
