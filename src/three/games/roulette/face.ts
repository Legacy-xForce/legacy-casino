/** Painted enamel face for the roulette rotor: one texture, one draw call. */
import type { Texture } from 'three'
import { canvasTexture, DISPLAY_FONT, paintOnce, SANS_FONT } from '@/three/kit/canvas'
import { pocketColor, pocketKey, SEGMENT_DEG, WHEEL_ORDER } from '@/shared/roulette/config'

const SIZE = 1024
const ENAMEL: Record<string, string> = {
  red: '#8f1a24',
  black: '#0d0e12',
  green: '#0c6b3d',
}

function paint(g: CanvasRenderingContext2D) {
  const c = SIZE / 2
  const r = c * 0.985
  const step = (SEGMENT_DEG * Math.PI) / 180
  const at = (a: number) => a - Math.PI / 2
  g.fillStyle = '#060505'
  g.fillRect(0, 0, SIZE, SIZE)

  for (let i = 0; i < WHEEL_ORDER.length; i += 1) {
    const pocket = WHEEL_ORDER[i]!
    const a0 = at(i * step)
    const a1 = at((i + 1) * step)
    const grad = g.createRadialGradient(c, c, r * 0.28, c, c, r)
    const fill = ENAMEL[pocketColor(pocket)]!
    grad.addColorStop(0, fill)
    grad.addColorStop(0.7, fill)
    grad.addColorStop(1, '#030304')
    g.beginPath()
    g.moveTo(c, c)
    g.arc(c, c, r, a0, a1)
    g.closePath()
    g.fillStyle = grad
    g.fill()
    g.strokeStyle = 'rgba(232,201,141,0.55)'
    g.lineWidth = 2.5
    g.stroke()
  }

  for (let i = 0; i < WHEEL_ORDER.length; i += 1) {
    const mid = (i + 0.5) * step
    g.save()
    g.translate(c, c)
    g.rotate(mid)
    g.fillStyle = '#fff6e6'
    g.font = `600 ${pocketKey(WHEEL_ORDER[i]!).length > 1 ? 50 : 62}px ${SANS_FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(pocketKey(WHEEL_ORDER[i]!), 0, -r * 0.78)
    g.restore()
  }

  // The hub is a separate glossy mesh (see rouletteHub); keep this area dark.
  g.beginPath()
  g.arc(c, c, r * 0.29, 0, Math.PI * 2)
  g.fillStyle = '#070404'
  g.fill()
}

/** Cached, so revisiting the room does not repaint 38 wedges. */
export function rouletteFace(): Texture {
  return canvasTexture(paintOnce('roulette-face', SIZE, SIZE, paint), { srgb: true, anisotropy: 8 })
}

/** Deep red, lacquered centre medallion with the house mark. */
function paintHub(g: CanvasRenderingContext2D, width: number, height: number) {
  const c = width / 2
  const r = c * 0.99
  const grad = g.createRadialGradient(c * 0.7, c * 0.65, r * 0.05, c, c, r)
  grad.addColorStop(0, '#c5343f')
  grad.addColorStop(0.45, '#8d1420')
  grad.addColorStop(1, '#3c050b')
  g.fillStyle = grad
  g.fillRect(0, 0, width, height)
  g.save()
  g.translate(c, c)
  for (let i = 0; i < 16; i += 1) {
    g.rotate(Math.PI / 8)
    g.fillStyle = 'rgba(255,225,190,0.018)'
    g.fillRect(0, -3, r, 6)
  }
  g.restore()
  g.fillStyle = '#f4dcaa'
  g.shadowColor = 'rgba(0,0,0,0.6)'
  g.shadowBlur = 10
  g.font = `600 ${Math.round(width * 0.072)}px ${DISPLAY_FONT}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('LEGACY', c, c - height * 0.04)
  g.font = `600 ${Math.round(width * 0.038)}px ${SANS_FONT}`
  g.fillText('CASINO', c, c + height * 0.08)
}

export function rouletteHub(): Texture {
  return canvasTexture(paintOnce('roulette-hub', 512, 512, paintHub), { srgb: true, anisotropy: 8 })
}
