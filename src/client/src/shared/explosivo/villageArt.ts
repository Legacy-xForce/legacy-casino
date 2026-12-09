/**
 * The night village behind the reels and the band: original art painted with
 * Canvas2D (see ASSETS.md), shared by the 3D cabinet and the 2D board. Painted
 * soft and dim so the skulls in front stay the sharpest thing on screen.
 */
import { createSeededRng } from '@/shared/rng'

/** Width over height of the machine's window. */
export const VILLAGE_ASPECT = 1.05 / 1.645

export function paintVillage(g: CanvasRenderingContext2D, W: number, H: number): void {
  const seeded = createSeededRng('explosivo-village')
  const rng = () => seeded.next()
  const u = W / 640
  const ground = H * 0.8

  const sky = g.createLinearGradient(0, 0, 0, ground)
  sky.addColorStop(0, '#2a2478')
  sky.addColorStop(0.45, '#5b3a9e')
  sky.addColorStop(0.75, '#8d4a9c')
  sky.addColorStop(1, '#b45c86')
  g.fillStyle = sky
  g.fillRect(0, 0, W, H)

  const halo = (x: number, y: number, r: number, colour: string) => {
    const light = g.createRadialGradient(x, y, 0, x, y, r)
    light.addColorStop(0, colour)
    light.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = light
    g.fillRect(x - r, y - r, r * 2, r * 2)
  }

  // Everything far away is painted out of focus.
  g.save()
  g.filter = `blur(${3.5 * u}px)`

  for (let i = 0; i < 90; i += 1) {
    g.globalAlpha = 0.25 + rng() * 0.5
    g.fillStyle = '#ffe9c8'
    g.beginPath()
    g.arc(rng() * W, rng() * H * 0.4, (1 + rng() * 1.6) * u, 0, Math.PI * 2)
    g.fill()
  }
  g.globalAlpha = 1

  // The bell tower, floodlit from below.
  const cx = W * 0.52
  const tower = (w: number, top: number, bottom: number, colour: string) => {
    g.fillStyle = colour
    g.fillRect(cx - w / 2, top, w, bottom - top)
    g.fillStyle = 'rgba(255,214,190,0.35)'
    g.fillRect(cx - w / 2 - 6 * u, top, w + 12 * u, 8 * u)
  }
  halo(cx, H * 0.36, 230 * u, 'rgba(255,110,130,0.45)')
  tower(150 * u, H * 0.46, ground, '#7a3566')
  tower(112 * u, H * 0.3, H * 0.46, '#93406c')
  tower(78 * u, H * 0.18, H * 0.3, '#a64a70')
  g.fillStyle = '#6c2c62'
  g.beginPath()
  g.ellipse(cx, H * 0.18, 42 * u, 46 * u, 0, Math.PI, 0)
  g.fill()
  g.fillRect(cx - 3 * u, H * 0.08, 6 * u, 34 * u)
  g.fillStyle = '#ffd08a'
  for (const [y, w, h] of [
    [0.215, 22, 40],
    [0.345, 30, 54],
    [0.53, 44, 74],
  ] as const) {
    g.beginPath()
    g.roundRect(cx - (w * u) / 2, H * y, w * u, h * u, [w * u, w * u, 0, 0])
    g.fill()
  }

  // Houses closing in from both sides, taller towards the edges.
  const walls = ['#4a2a78', '#7c2f66', '#35407e', '#8a3c52', '#5a2c70']
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i += 1) {
      const w = (92 + rng() * 34) * u
      const x = side < 0 ? i * 62 * u - 24 * u : W - i * 62 * u + 24 * u - w
      const top = H * (0.34 + i * 0.1 + rng() * 0.05)
      g.fillStyle = walls[Math.floor(rng() * walls.length)]!
      g.fillRect(x, top, w, ground - top)
      g.fillStyle = 'rgba(20,6,40,0.55)'
      g.fillRect(x - 5 * u, top - 10 * u, w + 10 * u, 14 * u)
      for (let wy = top + 24 * u; wy < ground - 52 * u; wy += 74 * u) {
        for (const wx of [0.2, 0.6]) {
          const lit = rng() > 0.3
          g.fillStyle = lit ? '#ffb45a' : '#2a1244'
          g.beginPath()
          g.roundRect(x + w * wx, wy, 22 * u, 36 * u, [11 * u, 11 * u, 2 * u, 2 * u])
          g.fill()
        }
      }
    }
  }

  // Cobbled square.
  const floor = g.createLinearGradient(0, ground, 0, H)
  floor.addColorStop(0, '#5c2f6c')
  floor.addColorStop(1, '#1c0a30')
  g.fillStyle = floor
  g.fillRect(0, ground, W, H - ground)
  for (let i = 0; i < 160; i += 1) {
    const y = ground + rng() * (H - ground)
    g.fillStyle = rng() > 0.5 ? 'rgba(255,190,220,0.09)' : 'rgba(10,0,24,0.28)'
    g.beginPath()
    g.ellipse(rng() * W, y, (14 + rng() * 14) * u, 6 * u, 0, 0, Math.PI * 2)
    g.fill()
  }

  // Marigold beds and candles along the edges.
  for (let i = 0; i < 170; i += 1) {
    const left = i % 2 === 0
    const spread = rng() ** 1.6 * W * 0.3
    const x = left ? spread : W - spread
    const y = ground - 6 * u + rng() * 46 * u + (W * 0.3 - spread) * 0.04
    g.fillStyle = ['#ff8a14', '#ffb420', '#e8306a', '#ff6a10'][Math.floor(rng() * 4)]!
    g.beginPath()
    g.arc(x, y, (4 + rng() * 6) * u, 0, Math.PI * 2)
    g.fill()
  }
  g.restore()

  // Candle flames and street lamps stay bright through the haze.
  for (let i = 0; i < 18; i += 1) {
    const x = i % 2 ? rng() * W * 0.28 : W - rng() * W * 0.28
    const y = ground + rng() * 34 * u
    halo(x, y, (12 + rng() * 10) * u, 'rgba(255,200,110,0.85)')
  }

  // Strings of cut paper across the sky.
  const colours = ['#ff4fa0', '#ffb03a', '#7ad84a', '#43d8d0', '#a86aff']
  g.save()
  g.filter = `blur(${1.2 * u}px)`
  for (const [y, sag, shift] of [
    [0.07, 0.05, 0],
    [0.5, 0.045, 2],
  ] as const) {
    const flags = 17
    for (let i = 0; i < flags; i += 1) {
      const t = (i + 0.5) / flags
      const x = t * W
      const top = H * y + H * sag * 4 * t * (1 - t)
      const w = 30 * u
      const h = 34 * u
      g.globalAlpha = 0.7
      g.fillStyle = colours[(i + shift) % colours.length]!
      g.beginPath()
      g.moveTo(x - w / 2, top)
      g.lineTo(x + w / 2, top)
      g.lineTo(x + w / 2, top + h)
      g.lineTo(x + w / 4, top + h * 0.8)
      g.lineTo(x, top + h)
      g.lineTo(x - w / 4, top + h * 0.8)
      g.lineTo(x - w / 2, top + h)
      g.closePath()
      g.fill()
      g.globalAlpha = 1
    }
  }
  g.restore()

  // Settle the whole picture back behind the skulls.
  g.fillStyle = 'rgba(16,4,44,0.28)'
  g.fillRect(0, 0, W, H)
}
