/**
 * Esqueleto Explosivo symbol atlas, painted in code (original art, see ASSETS.md).
 *
 * Every symbol is drawn with Canvas2D into a 3×3 atlas (one cell per SymbolId,
 * in SYMBOL_IDS order) as three layers:
 *   map          the painted tile face: jewel-tone ground, brass keyline, the symbol
 *   emissiveMap  what glows: a fraction of the symbol (self-lit) plus hot spots
 *   normalMap    an embossed relief from the blurred symbol silhouette
 *
 * Each symbol has its own silhouette AND its own ground colour so a 5×5 grid
 * reads at phone size. Object colours (like the 2D SVG art), not UI theme.
 */
import type { CanvasTexture, DataTexture } from 'three'
import { SYMBOL_IDS, type SymbolId } from '@/shared/explosivo'
import { blur, canvasTexture, normalTexture, sampler } from './paint'

export const ATLAS_COLUMNS = 3
export const ATLAS_ROWS = 3
const CELL = 400
const SIZE = CELL * ATLAS_COLUMNS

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

/**
 * Ground colours per symbol: centre, edge, and the neon keyline. Each symbol owns a
 * hue, so a cluster reads by colour before its shape is even parsed.
 */
const GROUND: Record<SymbolId, [string, string, string]> = {
  calavera: ['#7b1fa2', '#1c0726', '#ff8fd8'],
  guitar: ['#b3133d', '#260509', '#ff6f8b'],
  trumpet: ['#a85c0b', '#1f0f03', '#ffc061'],
  tequila: ['#0d7a4f', '#031a10', '#6cffb0'],
  marigold: ['#c45a06', '#241002', '#ffb03a'],
  candle: ['#a87412', '#1c1003', '#ffd36b'],
  wild: ['#b02a06', '#1c0502', '#ff8a3a'],
  scatter: ['#c0187e', '#2a0420', '#ff7fd8'],
}

/** How much of the symbol glows by itself (keeps it vivid in a dark room; under 1, so bloom leaves it crisp). */
const SELF_LIT: Record<SymbolId, number> = {
  calavera: 0.38,
  guitar: 0.36,
  trumpet: 0.4,
  tequila: 0.4,
  marigold: 0.4,
  candle: 0.32,
  wild: 0.48,
  scatter: 0.4,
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

function star(points: number, outer: number, inner: number, cx = 50, cy = 50, turn = -Math.PI / 2): Path2D {
  const path = new Path2D()
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 ? inner : outer
    const a = turn + (i * Math.PI) / points
    const x = cx + Math.cos(a) * r
    const y = cy + Math.sin(a) * r
    if (i === 0) path.moveTo(x, y)
    else path.lineTo(x, y)
  }
  path.closePath()
  return path
}

const BRASS: Stops = [
  [0, '#fff4c4'],
  [0.35, '#f0c35c'],
  [0.7, '#c08530'],
  [1, '#6e4512'],
]

// ---------------------------------------------------------------------------
// Symbols, painted in a 100×100 space

function calavera(g: Ctx) {
  const skull = 'M50 8C25 8 12 26 12 45c0 12 6 21 15 25v9c0 6 4 10 10 10h26c6 0 10-4 10-10v-9c9-4 15-13 15-25C88 26 75 8 50 8Z'
  fillPath(
    g,
    skull,
    rad(g, 50, 46, 50, [
      [0, '#fffdf7'],
      [0.5, '#f4ead4'],
      [0.82, '#dcc8a2'],
      [1, '#a98f63'],
    ], 42, 30, 2),
    '#24150d',
    2.4,
  )
  // Jaw line and cheek shading.
  g.globalAlpha = 0.5
  fillPath(g, 'M27 70c7 4 15 5 23 5s16-1 23-5', 'transparent', '#5a4330', 1.4)
  g.globalAlpha = 1
  // Eye rings: marigold and turquoise petals.
  for (const cx of [34, 66]) {
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2
      const x = cx + Math.cos(a) * 12.6
      const y = 45 + Math.sin(a) * 12.6
      ellipse(g, x, y, 4.4, 3.4, a, i % 2 ? rad(g, x, y, 4.4, [[0, '#7ff0e0'], [1, '#128f84']]) : rad(g, x, y, 4.4, [[0, '#ffd27a'], [1, '#e0640c']]))
    }
    circle(g, cx, 45, 9.6, rad(g, cx, 45, 9.6, [[0, '#000'], [0.75, '#120806'], [1, '#3b2216']]))
    circle(g, cx - 3.4, 41.6, 2.4, 'rgba(255,255,255,0.9)')
    circle(g, cx + 2.6, 48.6, 1, 'rgba(255,255,255,0.5)')
  }
  // Nose: an inverted heart.
  fillPath(g, 'M50 56c-3.5 0-6.5 4.5-6.5 7.5 0 2.4 2.6 3.5 6.5 3.5s6.5-1.1 6.5-3.5c0-3-3-7.5-6.5-7.5Z', '#1d0f0a')
  // Stitched mouth.
  g.strokeStyle = '#24150d'
  g.lineCap = 'round'
  g.lineWidth = 2.4
  g.beginPath()
  g.moveTo(33, 77)
  g.quadraticCurveTo(50, 81, 67, 77)
  g.stroke()
  g.lineWidth = 1.8
  for (let x = 37; x <= 63; x += 5.2) {
    const y = 77 + Math.sin(((x - 33) / 34) * Math.PI) * 2.2
    g.beginPath()
    g.moveTo(x, y - 4.2)
    g.lineTo(x, y + 4.2)
    g.stroke()
  }
  // Forehead flower and cheek dots.
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2
    ellipse(g, 50 + Math.cos(a) * 5.2, 23 + Math.sin(a) * 5.2, 3.8, 2.8, a, rad(g, 50, 23, 9, [[0, '#ff8cc0'], [1, '#c4135e']]))
  }
  circle(g, 50, 23, 2.8, '#ffd23e', '#8a5a0c', 0.6)
  for (const [x, y, r] of [
    [22, 57, 2.4],
    [26.5, 61.5, 1.6],
    [78, 57, 2.4],
    [73.5, 61.5, 1.6],
  ] as const)
    circle(g, x, y, r, '#e2337a')
  // Turquoise brow swirls.
  g.strokeStyle = '#18a99c'
  g.lineWidth = 1.8
  for (const s of [-1, 1]) {
    g.beginPath()
    g.moveTo(50 + s * 9, 30)
    g.quadraticCurveTo(50 + s * 18, 26, 50 + s * 25, 31)
    g.stroke()
  }
  // Top highlight.
  ellipse(g, 38, 20, 14, 5.5, -0.35, 'rgba(255,255,255,0.55)')
}

function guitar(g: Ctx) {
  g.save()
  g.translate(50, 50)
  g.rotate((-38 * Math.PI) / 180)
  g.translate(-50, -50)
  // Neck, frets, headstock.
  fillPath(g, 'M46 6h8v44h-8Z', lin(g, 46, 0, 54, 0, [[0, '#3a1e0b'], [0.5, '#7a4520'], [1, '#2a1406']]), '#1e0f05', 1.2)
  g.strokeStyle = '#e8c574'
  g.lineWidth = 0.7
  for (let y = 12; y < 48; y += 5) {
    g.beginPath()
    g.moveTo(46, y)
    g.lineTo(54, y)
    g.stroke()
  }
  fillPath(g, 'M42 -2h16l-1.5 12h-13Z', lin(g, 42, 0, 58, 0, [[0, '#1c0d04'], [0.5, '#4a260e'], [1, '#1c0d04']]), '#0e0602', 1)
  for (const [x, y] of [
    [40, 1],
    [40, 6.5],
    [60, 1],
    [60, 6.5],
  ] as const)
    circle(g, x, y, 2, rad(g, x - 0.6, y - 0.6, 2.2, [[0, '#fff2c2'], [1, '#b88a2e']]))
  // Body.
  const body = 'M50 38c-11 0-16.5 6.5-16.5 14 0 5 3 8.5 3 10.5-4.5 3.2-7.5 8.5-7.5 14.5 0 10.5 8.6 18.5 21 18.5s21-8 21-18.5c0-6-3-11.3-7.5-14.5 0-2 3-5.5 3-10.5 0-7.5-5.5-14-16.5-14Z'
  fillPath(g, body, lin(g, 30, 40, 72, 96, [[0, '#ffc57a'], [0.35, '#ec923e'], [0.75, '#b55a1c'], [1, '#6e300c']]), '#2e1405', 2.2)
  g.save()
  g.translate(50, 66)
  g.scale(0.9, 0.92)
  g.translate(-50, -66)
  fillPath(g, body, 'transparent', 'rgba(255,230,170,0.75)', 0.9)
  g.restore()
  ellipse(g, 42, 52, 3.5, 8, 0.2, 'rgba(255,255,255,0.32)')
  ellipse(g, 40, 79, 4.5, 8.5, 0.15, 'rgba(255,255,255,0.22)')
  // Sound hole with rosette.
  circle(g, 50, 65, 9.4, 'transparent', 'rgba(232,197,116,0.7)', 1)
  circle(g, 50, 65, 7.4, rad(g, 50, 65, 7.4, [[0, '#000'], [1, '#1d0d04']]), '#f2cf7a', 2.2)
  // Bridge and strings.
  fillPath(g, 'M40 82h20v5H40Z', '#26120a', '#0e0602', 0.8)
  for (let i = 0; i < 4; i += 1) circle(g, 44 + i * 4, 84.5, 0.8, '#f2cf7a')
  g.strokeStyle = 'rgba(255,246,220,0.95)'
  g.lineWidth = 0.55
  for (let i = 0; i < 4; i += 1) {
    g.beginPath()
    g.moveTo(47.6 + i * 1.6, 2)
    g.lineTo(47.6 + i * 1.6, 84)
    g.stroke()
  }
  g.restore()
}

function trumpet(g: Ctx) {
  g.save()
  g.translate(50, 50)
  g.rotate((-14 * Math.PI) / 180)
  g.translate(-50, -50)
  const tube = lin(g, 0, 46, 0, 58, [[0, '#fff6cf'], [0.3, '#f2c55e'], [0.7, '#b87c28'], [1, '#5a3a0c']])
  g.lineCap = 'round'
  // Loop under the valves.
  g.strokeStyle = '#4a2e08'
  g.lineWidth = 7.5
  g.beginPath()
  g.moveTo(24, 53)
  g.bezierCurveTo(24, 67, 56, 67, 56, 53)
  g.stroke()
  g.strokeStyle = lin(g, 0, 58, 0, 66, [[0, '#f6cd6a'], [1, '#8a5a1c']])
  g.lineWidth = 5
  g.stroke()
  // Lead pipe.
  g.strokeStyle = '#4a2e08'
  g.lineWidth = 8
  g.beginPath()
  g.moveTo(9, 52)
  g.lineTo(60, 52)
  g.stroke()
  g.strokeStyle = tube
  g.lineWidth = 5.6
  g.stroke()
  // Bell.
  fillPath(g, 'M57 46C70 44 80 37 89 26L89 78C80 67 70 60 57 58Z', lin(g, 0, 26, 0, 78, [[0, '#fff3c8'], [0.3, '#f6c95e'], [0.65, '#c8892c'], [1, '#6a420e']]), '#4a2e08', 2)
  g.beginPath()
  g.ellipse(89, 52, 5.5, 27, 0, 0, Math.PI * 2)
  g.fillStyle = rad(g, 89, 52, 26, [[0, '#120902'], [0.7, '#4a2c08'], [1, '#a8732a']])
  g.fill()
  g.strokeStyle = '#ffe9a6'
  g.lineWidth = 2.6
  g.stroke()
  // Valves.
  for (const x of [31, 39.5, 48]) {
    fillPath(g, `M${x} 33h6v17h-6Z`, lin(g, x, 0, x + 6, 0, [[0, '#8a5a1c'], [0.45, '#fff0b8'], [1, '#7a4e16']]), '#4a2e08', 1)
    ellipse(g, x + 3, 32, 4, 2.2, 0, rad(g, x + 2, 31, 4, [[0, '#fffbe6'], [1, '#c9952e']]))
  }
  // Mouthpiece.
  fillPath(g, 'M3 48.5h8v7H3Z', lin(g, 0, 48, 0, 56, BRASS), '#4a2e08', 1)
  // Specular streaks.
  g.strokeStyle = 'rgba(255,255,255,0.85)'
  g.lineWidth = 1.2
  g.beginPath()
  g.moveTo(13, 50)
  g.lineTo(55, 50)
  g.stroke()
  g.lineWidth = 1.6
  g.beginPath()
  g.moveTo(62, 46)
  g.quadraticCurveTo(76, 41, 85, 31)
  g.stroke()
  g.restore()
}

function tequila(g: Ctx) {
  const bottle = new Path2D('M43.5 15h13v13c0 4.5 13 8.5 13 21v36c0 5.5-4.5 9-10 9H40c-5.5 0-10-3.5-10-9V49c0-12.5 13-16.5 13-21Z')
  fillPath(g, bottle, lin(g, 30, 0, 70, 0, [[0, '#123a26'], [0.25, '#3f8d5e'], [0.45, '#9fe0b0'], [0.6, '#3a8656'], [1, '#0e2c1c']]))
  // Reposado inside the glass.
  g.save()
  g.clip(bottle)
  g.fillStyle = lin(g, 30, 0, 70, 0, [[0, '#9a5410'], [0.4, '#ffd36a'], [0.6, '#f0a83a'], [1, '#7a3e0a']])
  g.globalAlpha = 0.9
  g.fillRect(28, 46, 44, 50)
  g.globalAlpha = 0.55
  ellipse(g, 50, 46, 21, 2.2, 0, '#ffe7a0')
  g.restore()
  g.globalAlpha = 1
  g.strokeStyle = '#0c2216'
  g.lineWidth = 2
  g.stroke(bottle)
  // Label with an agave.
  fillPath(g, 'M34 55h32v22H34Z', lin(g, 34, 0, 66, 0, [[0, '#d9ccb0'], [0.5, '#fbf4e2'], [1, '#d2c3a4']]), '#9a1f2b', 1.6)
  g.strokeStyle = '#c99a3a'
  g.lineWidth = 0.8
  g.strokeRect(36, 57, 28, 18)
  for (const [a, h] of [
    [0, 13],
    [-0.42, 11],
    [0.42, 11],
    [-0.85, 8],
    [0.85, 8],
  ] as const) {
    g.save()
    g.translate(50, 72.5)
    g.rotate(a)
    fillPath(g, `M0 0C-2.2 -${h * 0.5} -1.4 -${h * 0.8} 0 -${h}C1.4 -${h * 0.8} 2.2 -${h * 0.5} 0 0Z`, '#1f7a4e')
    g.restore()
  }
  // Neck band and cork.
  fillPath(g, 'M43 15h14v4H43Z', lin(g, 43, 0, 57, 0, BRASS), '#5a3a0c', 0.8)
  fillPath(g, 'M44 3.5h12a1.8 1.8 0 0 1 1.8 1.8V15H42.2V5.3A1.8 1.8 0 0 1 44 3.5Z', lin(g, 42, 0, 58, 0, [[0, '#6a3e18'], [0.45, '#d29452'], [1, '#5a3010']]), '#2e1a08', 1.2)
  // Glass highlights.
  g.strokeStyle = 'rgba(255,255,255,0.7)'
  g.lineWidth = 2.2
  g.lineCap = 'round'
  g.beginPath()
  g.moveTo(37, 50)
  g.lineTo(37, 86)
  g.stroke()
  g.lineWidth = 1.2
  g.beginPath()
  g.moveTo(46, 20)
  g.lineTo(46, 30)
  g.stroke()
}

function marigold(g: Ctx) {
  // Two leaves peeking out below.
  for (const s of [-1, 1]) {
    g.save()
    g.translate(50 + s * 18, 78)
    g.rotate(s * 0.9)
    fillPath(g, 'M0 0C-7 -6 -7 -16 0 -24C7 -16 7 -6 0 0Z', lin(g, -6, 0, 6, 0, [[0, '#14502f'], [0.5, '#3fa36a'], [1, '#12462a']]), '#0a2a18', 1)
    g.restore()
  }
  const rings = [
    { r: 30, n: 16, size: 10.5, light: '#ff9a3c', dark: '#b8430a', turn: 0 },
    { r: 21.5, n: 14, size: 9.5, light: '#ffb54a', dark: '#d65e0c', turn: 0.5 },
    { r: 13.5, n: 11, size: 8.5, light: '#ffcf5e', dark: '#ec7d12', turn: 0.25 },
    { r: 6, n: 7, size: 6.5, light: '#ffe594', dark: '#f5a11e', turn: 0.1 },
  ]
  for (const ring of rings) {
    for (let i = 0; i < ring.n; i += 1) {
      const a = ((i + ring.turn) / ring.n) * Math.PI * 2
      const x = 50 + Math.cos(a) * ring.r
      const y = 48 + Math.sin(a) * ring.r
      g.save()
      g.translate(x, y)
      g.rotate(a)
      // Ruffled petal: a lobed fan.
      const s = ring.size
      g.beginPath()
      g.moveTo(-s * 0.6, -s * 0.55)
      g.quadraticCurveTo(s * 0.1, -s * 1.05, s * 0.75, -s * 0.5)
      g.quadraticCurveTo(s * 1.1, -s * 0.2, s * 0.85, 0)
      g.quadraticCurveTo(s * 1.1, s * 0.25, s * 0.75, s * 0.5)
      g.quadraticCurveTo(s * 0.1, s * 1.05, -s * 0.6, s * 0.55)
      g.closePath()
      g.fillStyle = rad(g, s * 0.25, 0, s, [[0, ring.light], [1, ring.dark]], -s * 0.2, 0, 0)
      g.fill()
      g.strokeStyle = 'rgba(110,40,4,0.55)'
      g.lineWidth = 0.7
      g.stroke()
      g.restore()
    }
  }
  circle(g, 50, 48, 4.4, rad(g, 50, 48, 4.4, [[0, '#a8560c'], [1, '#4a1e04']]))
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2
    circle(g, 50 + Math.cos(a) * 2.4, 48 + Math.sin(a) * 2.4, 0.7, '#ffd56a')
  }
  ellipse(g, 41, 34, 9, 3.6, -0.5, 'rgba(255,255,255,0.28)')
}

function candle(g: Ctx) {
  circle(g, 50, 24, 26, rad(g, 50, 24, 26, [[0, 'rgba(255,214,120,0.55)'], [0.5, 'rgba(255,150,40,0.18)'], [1, 'rgba(255,120,20,0)']]))
  // Pillar with melted top.
  fillPath(g, 'M33 40h34v44H33Z', lin(g, 33, 0, 67, 0, [[0, '#c9b28a'], [0.35, '#fff8e8'], [0.6, '#f2e6cc'], [1, '#b29a70']]), '#6a4e2e', 1.6)
  fillPath(
    g,
    'M33 40h34v6c-2.6 0-3 10-6 10s-3-8-6-8-3 15-6.5 15-3-15-6-15-3 6-5 6-3.5-7-4.5-7Z',
    lin(g, 33, 0, 67, 0, [[0, '#e8dcc0'], [0.4, '#fffdf4'], [1, '#d8c8a6']]),
  )
  ellipse(g, 50, 40.5, 17, 2.6, 0, '#fffaf0')
  // Wick and flame.
  g.strokeStyle = '#1a0e06'
  g.lineWidth = 1.8
  g.beginPath()
  g.moveTo(50, 33)
  g.lineTo(50, 40)
  g.stroke()
  fillPath(g, 'M50 6c7.5 9.5 9.5 15 9.5 19a9.5 9.5 0 0 1-19 0c0-4 2-9.5 9.5-19Z', rad(g, 50, 27, 14, [[0, '#fffbe0'], [0.35, '#ffd36a'], [0.75, '#ff8a1c'], [1, '#d8401a']], 50, 30, 0))
  fillPath(g, 'M50 15c3.4 5 4.4 8 4.4 10.4a4.4 4.4 0 0 1-8.8 0c0-2.4 1-5.4 4.4-10.4Z', '#fffdf0')
  // Brass holder.
  ellipse(g, 50, 87, 27, 6, 0, lin(g, 0, 81, 0, 93, BRASS))
  fillPath(g, 'M28 86h44v4c0 2.5-10 4.5-22 4.5S28 92.5 28 90Z', lin(g, 28, 0, 72, 0, [[0, '#6e4512'], [0.4, '#f6d27a'], [1, '#6e4512']]), '#4a2e08', 1)
  ellipse(g, 39, 60, 2.6, 14, 0, 'rgba(255,255,255,0.45)')
}

function wild(g: Ctx) {
  fillPath(g, star(14, 49, 34), rad(g, 50, 50, 49, [[0, '#fff3b8'], [0.45, '#ffb030'], [0.78, '#ff5a12'], [1, '#a81c05']]))
  fillPath(g, star(14, 42, 31, 50, 50, -Math.PI / 2 + Math.PI / 14), lin(g, 0, 8, 0, 92, BRASS), '#5a3a0c', 1.4)
  circle(g, 50, 50, 25.5, rad(g, 50, 50, 25.5, [[0, '#3a1a0a'], [0.8, '#140804'], [1, '#2a1006']], 44, 42, 1), '#ffe39a', 2.6)
  circle(g, 50, 50, 22, 'transparent', 'rgba(255,200,110,0.45)', 0.8)
  g.font = '700 17.5px "Bodoni Moda Variable", "Bodoni Moda", Didot, Georgia, serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineWidth = 2.4
  g.strokeStyle = '#2a1204'
  g.strokeText('WILD', 50, 51.5)
  g.fillStyle = lin(g, 0, 42, 0, 60, [[0, '#fff7d2'], [0.5, '#ffd36a'], [1, '#d48a24']])
  g.fillText('WILD', 50, 51.5)
  // Fuse spark at the top.
  g.strokeStyle = '#fff4c8'
  g.lineWidth = 1.3
  g.lineCap = 'round'
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2
    g.beginPath()
    g.moveTo(50 + Math.cos(a) * 2.5, 30 + Math.sin(a) * 2.5)
    g.lineTo(50 + Math.cos(a) * (i % 2 ? 5 : 7.5), 30 + Math.sin(a) * (i % 2 ? 5 : 7.5))
    g.stroke()
  }
  circle(g, 50, 30, 2.4, '#fffbe8')
}

function scatter(g: Ctx) {
  const cones = ['#ff3d8f', '#22c9b8', '#ffd23e', '#ff8a2a', '#9461e0']
  cones.forEach((colour, i) => {
    g.save()
    g.translate(50, 50)
    g.rotate((i * 2 * Math.PI) / 5)
    g.translate(-50, -50)
    fillPath(g, 'M41.5 34L50 3l8.5 31Z', lin(g, 41, 0, 59, 0, [[0, colour], [0.5, '#ffffff'], [0.56, colour], [1, colour]]), '#2a1a12', 1.4)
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
  fillPath(g, ball, rad(g, 50, 50, 21, [[0, '#fff2a8'], [0.55, '#ffd23e'], [1, '#d08a10']], 43, 42, 1))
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

const PAINTERS: Record<SymbolId, (g: Ctx) => void> = { calavera, guitar, trumpet, tequila, marigold, candle, wild, scatter }

/** Hot spots for the emissive layer (drawn over the self-lit symbol). */
function glow(g: Ctx, symbol: SymbolId) {
  if (symbol === 'candle') {
    circle(g, 50, 24, 24, rad(g, 50, 24, 24, [[0, 'rgba(255,220,140,1)'], [0.4, 'rgba(255,150,40,0.45)'], [1, 'rgba(255,110,20,0)']]))
    fillPath(g, 'M50 6c7.5 9.5 9.5 15 9.5 19a9.5 9.5 0 0 1-19 0c0-4 2-9.5 9.5-19Z', '#ffe2a0')
  } else if (symbol === 'wild') {
    g.globalAlpha = 0.85
    fillPath(g, star(14, 49, 34), rad(g, 50, 50, 49, [[0, 'rgba(0,0,0,0)'], [0.5, '#ff9a2a'], [1, '#ff4a0a']]))
    g.globalAlpha = 1
    circle(g, 50, 30, 6, rad(g, 50, 30, 6, [[0, '#ffffff'], [1, 'rgba(255,200,120,0)']]))
  } else if (symbol === 'scatter') {
    circle(g, 50, 50, 21, rad(g, 50, 50, 21, [[0, 'rgba(255,230,140,0.6)'], [1, 'rgba(255,180,40,0)']]))
  } else if (symbol === 'calavera') {
    for (const cx of [34, 66]) circle(g, cx, 45, 15, rad(g, cx, 45, 15, [[0.55, 'rgba(255,140,40,0)'], [0.75, 'rgba(255,150,50,0.5)'], [1, 'rgba(255,140,40,0)']]))
  }
}

function roundRect(g: Ctx, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath()
  g.roundRect(x, y, w, h, r)
}

function ground(g: Ctx, symbol: SymbolId) {
  const [centre, edge] = GROUND[symbol]
  roundRect(g, 0, 0, 100, 100, 9)
  g.fillStyle = rad(g, 50, 46, 70, [[0, centre], [0.7, edge], [1, '#000']], 50, 40, 0)
  g.fill()
  // Faint sunburst in the ground.
  g.save()
  g.clip()
  g.globalAlpha = 0.07
  g.fillStyle = '#fff'
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2
    g.beginPath()
    g.moveTo(50, 48)
    g.lineTo(50 + Math.cos(a - 0.05) * 80, 48 + Math.sin(a - 0.05) * 80)
    g.lineTo(50 + Math.cos(a + 0.05) * 80, 48 + Math.sin(a + 0.05) * 80)
    g.closePath()
    g.fill()
  }
  g.globalAlpha = 1
  // Top sheen.
  g.fillStyle = lin(g, 0, 0, 0, 50, [[0, 'rgba(255,255,255,0.12)'], [1, 'rgba(255,255,255,0)']])
  g.fillRect(0, 0, 100, 50)
  g.restore()
  // Neon keyline in the symbol's hue.
  roundRect(g, 4.2, 4.2, 91.6, 91.6, 6.5)
  g.strokeStyle = GROUND[symbol][2]
  g.lineWidth = 1.6
  g.stroke()
}

/** The tile's own light: a soft wash of its hue and the keyline, for the emissive layer. */
function groundGlow(g: Ctx, symbol: SymbolId) {
  const [centre, , line] = GROUND[symbol]
  roundRect(g, 0, 0, 100, 100, 9)
  g.globalAlpha = 0.22
  g.fillStyle = rad(g, 50, 46, 60, [[0, centre], [1, 'rgba(0,0,0,0)']])
  g.fill()
  g.globalAlpha = 0.85
  roundRect(g, 4.2, 4.2, 91.6, 91.6, 6.5)
  g.strokeStyle = line
  g.lineWidth = 1.6
  g.stroke()
  g.globalAlpha = 1
}

async function loadFonts() {
  if (typeof document === 'undefined' || !document.fonts) return
  try {
    await Promise.race([
      Promise.all([document.fonts.load('700 40px "Bodoni Moda Variable"'), document.fonts.load('700 40px "Jost Variable"')]),
      new Promise((resolve) => setTimeout(resolve, 800)),
    ])
  } catch {
    // Fallback serif is fine.
  }
}

export async function buildSymbolAtlas(): Promise<SymbolAtlas> {
  await loadFonts()
  const colour = document.createElement('canvas')
  const emissive = document.createElement('canvas')
  colour.width = colour.height = emissive.width = emissive.height = SIZE
  const c = colour.getContext('2d')!
  const e = emissive.getContext('2d')!
  e.fillStyle = '#000'
  e.fillRect(0, 0, SIZE, SIZE)
  c.fillStyle = '#000'
  c.fillRect(0, 0, SIZE, SIZE)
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
    l.setTransform(scale * 0.86, 0, 0, scale * 0.86, CELL * 0.07, CELL * 0.07)
    PAINTERS[symbol](l)
    l.setTransform(1, 0, 0, 1, 0, 0)

    // Colour: ground, then the symbol with a soft drop shadow.
    c.save()
    c.translate(ox, oy)
    c.scale(scale, scale)
    ground(c, symbol)
    c.restore()
    c.save()
    c.shadowColor = 'rgba(0,0,0,0.65)'
    c.shadowBlur = 14
    c.shadowOffsetY = 7
    c.drawImage(layer, ox, oy)
    c.restore()

    // Emissive: the tile's own wash and keyline, the self-lit symbol, hot spots.
    e.save()
    e.translate(ox, oy)
    e.scale(scale, scale)
    groundGlow(e, symbol)
    e.restore()
    e.save()
    e.globalAlpha = SELF_LIT[symbol]
    e.drawImage(layer, ox, oy)
    e.globalAlpha = 1
    e.setTransform(scale * 0.86, 0, 0, scale * 0.86, ox + CELL * 0.07, oy + CELL * 0.07)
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
