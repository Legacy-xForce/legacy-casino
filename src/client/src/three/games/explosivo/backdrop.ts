/**
 * Original Día de Muertos night backdrop for the slot cabinet (see ASSETS.md):
 * painted in code, no third-party artwork. A violet sky, a lit town, papel picado
 * and marigold garlands — the warm counterpoint to the lobby's neon hall.
 */
import { Mesh, MeshBasicMaterial, PlaneGeometry } from 'three'
import type { DisposeBag } from '@/three/core'
import { canvasTexture, paintOnce, type Ctx } from '@/three/kit/canvas'
import { createSeededRng } from '@/shared/rng'

const W = 1024
const H = 512

function sunOdd(rng: () => number, min: number, max: number) {
  return min + rng() * (max - min)
}

function paint(g: Ctx) {
  const seeded = createSeededRng('explosivo-backdrop')
  const rng = () => seeded.next()

  const sky = g.createLinearGradient(0, 0, 0, H)
  sky.addColorStop(0, '#0d031c')
  sky.addColorStop(0.34, '#2a0a4d')
  sky.addColorStop(0.68, '#6f1c72')
  sky.addColorStop(0.86, '#c3447e')
  sky.addColorStop(1, '#f08a5b')
  g.fillStyle = sky
  g.fillRect(0, 0, W, H)

  // Stars, denser towards the top.
  for (let i = 0; i < 240; i += 1) {
    const x = rng() * W
    const y = rng() * H * 0.6
    const r = rng() * 1.5 + 0.35
    g.globalAlpha = 0.25 + rng() * 0.65
    g.fillStyle = rng() > 0.82 ? '#ffd98a' : '#fff3e6'
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }
  g.globalAlpha = 1

  // Distant hills.
  g.fillStyle = '#2b0d38'
  g.beginPath()
  g.moveTo(0, H)
  g.lineTo(0, 360)
  for (let x = 0; x <= W; x += 32) g.lineTo(x, 348 + Math.sin(x / 90) * 26 + Math.sin(x / 37) * 9)
  g.lineTo(W, H)
  g.closePath()
  g.fill()

  // The town: warm windows in dark adobe blocks, with a small church tower.
  for (let i = 0; i < 34; i += 1) {
    const x = i * 32 + sunOdd(rng, -6, 6)
    const w = sunOdd(rng, 20, 34)
    const h = sunOdd(rng, 42, 104)
    const y = H - 30 - h
    g.fillStyle = rng() > 0.5 ? '#1b0a24' : '#240c2e'
    g.fillRect(x, y, w, h)
    g.fillStyle = 'rgba(255,196,96,0.85)'
    for (let wy = y + 10; wy < H - 38; wy += 16) {
      for (let wx = x + 5; wx < x + w - 6; wx += 12) {
        if (rng() > 0.42) g.fillRect(wx, wy, 5, 7)
      }
    }
  }
  g.fillStyle = '#1b0a24'
  g.fillRect(412, 300, 62, 182)
  g.fillRect(430, 250, 26, 54)
  g.beginPath()
  g.moveTo(425, 252)
  g.lineTo(443, 226)
  g.lineTo(461, 252)
  g.closePath()
  g.fill()
  g.fillStyle = '#ffd98a'
  g.fillRect(437, 268, 12, 16)

  // Papel picado strung across the sky.
  const colours = ['#ff4fa0', '#ffb03a', '#8a4dff', '#43e0c0', '#ff6f8b']
  const cord = 150
  g.strokeStyle = 'rgba(255,224,180,0.45)'
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(0, cord)
  g.quadraticCurveTo(W / 2, cord + 46, W, cord)
  g.stroke()
  for (let i = 0; i < 18; i += 1) {
    const t = i / 17
    const x = t * W
    const y = cord + 46 * 4 * t * (1 - t)
    const w = 38
    const h = 44
    g.fillStyle = colours[i % colours.length]!
    g.fillRect(x - w / 2, y, w, h)
    // Cut-out diamonds and a scalloped hem.
    g.fillStyle = 'rgba(13,3,28,0.65)'
    g.beginPath()
    g.moveTo(x, y + 8)
    g.lineTo(x + 7, y + 18)
    g.lineTo(x, y + 28)
    g.lineTo(x - 7, y + 18)
    g.closePath()
    g.fill()
    for (let k = 0; k < 4; k += 1) {
      g.beginPath()
      g.arc(x - 14 + k * 9, y + h, 4.5, 0, Math.PI)
      g.fill()
    }
  }

  // Marigold garland along the foot of the scene.
  for (let x = 8; x < W; x += 17) {
    const y = H - 22 + Math.sin(x / 40) * 5
    g.fillStyle = x % 2 ? '#ff9d2e' : '#ffcf4a'
    g.beginPath()
    g.arc(x, y, 9, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#ff7a18'
    g.beginPath()
    g.arc(x, y, 4, 0, Math.PI * 2)
    g.fill()
  }
}

/** A single unlit plane: it is scenery, not something the room lights should change. */
export function buildBackdrop(bag: DisposeBag): Mesh {
  const texture = bag.track(canvasTexture(paintOnce('explosivo-backdrop', W, H, paint), { srgb: true, anisotropy: 4 }))
  const material = bag.track(new MeshBasicMaterial({ map: texture, toneMapped: false, fog: false }))
  const mesh = new Mesh(bag.track(new PlaneGeometry(20, 10)), material)
  mesh.position.set(0, 3.2, -4.55)
  return mesh
}
