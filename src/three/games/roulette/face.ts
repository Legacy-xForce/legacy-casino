/** Painted enamel face for the roulette rotor: one texture, one draw call. */
import type { Texture } from 'three'
import { canvasTexture, DISPLAY_FONT, paintOnce, SANS_FONT } from '@/three/kit/canvas'
import { pocketColor, pocketKey, SEGMENT_DEG, WHEEL_ORDER } from '@/shared/roulette/config'

const SIZE = 1024
const ENAMEL: Record<string, string> = {
  red: '#c2124f',
  black: '#0c0a18',
  green: '#07895f',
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
    g.strokeStyle = 'rgba(190,226,255,0.6)'
    g.lineWidth = 2.5
    g.stroke()
  }

  for (let i = 0; i < WHEEL_ORDER.length; i += 1) {
    const mid = (i + 0.5) * step
    g.save()
    g.translate(c, c)
    g.rotate(mid)
    g.fillStyle = '#f6eeff'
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

/** The centre medallion: the house sunset on violet lacquer. */
function paintHub(g: CanvasRenderingContext2D, width: number, height: number) {
  const c = width / 2
  const grad = g.createRadialGradient(c * 0.75, c * 0.6, c * 0.05, c, c, c)
  grad.addColorStop(0, '#3a1670')
  grad.addColorStop(0.55, '#1c0a3e')
  grad.addColorStop(1, '#070214')
  g.fillStyle = grad
  g.fillRect(0, 0, width, height)

  // A half sun cut by widening gaps over a horizon line.
  const sunR = width * 0.27
  const horizon = c + height * 0.03
  const sun = g.createLinearGradient(0, horizon - sunR, 0, horizon)
  sun.addColorStop(0, '#ffe9a8')
  sun.addColorStop(0.45, '#ffb347')
  sun.addColorStop(1, '#ff2a8a')
  g.beginPath()
  g.arc(c, horizon, sunR, Math.PI, Math.PI * 2)
  g.fillStyle = sun
  g.fill()
  g.fillStyle = '#1c0a3e'
  for (let i = 0; i < 4; i += 1) {
    g.fillRect(c - sunR, horizon - sunR * (0.5 - i * 0.135), sunR * 2, 3 + i * 2.4)
  }
  g.fillStyle = '#19d3ff'
  g.fillRect(c - sunR * 1.25, horizon + 5, sunR * 2.5, 6)

  g.fillStyle = '#f6eeff'
  g.font = `italic 700 ${Math.round(width * 0.1)}px ${DISPLAY_FONT}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('LEGACY', c, horizon + height * 0.13)
}

export function rouletteHub(): Texture {
  return canvasTexture(paintOnce('roulette-hub', 512, 512, paintHub), { srgb: true, anisotropy: 8 })
}
