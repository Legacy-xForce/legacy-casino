/**
 * The retrowave hall: the Legacy club after dark, shared by the lobby and the
 * Esqueleto Explosivo game so walking in from the lobby feels like one room. The
 * back wall is one huge LED screen showing a sunset (a striped sun, wireframe
 * mountains, an endless grid running toward us); black columns carry neon tubes;
 * a neon grid is set into the mirror-black floor. Original art only.
 *
 * Draw calls: screen 1, columns 1, floor grid 1 (+ the shared NeonSet the scene builds
 * from `strokes`).
 */
import {
  AdditiveBlending,
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  ShaderMaterial,
  Vector3,
  type Texture,
} from 'three'
import type { DisposeBag } from '@/three/core'
import { color, materials, palette } from '@/three/look'
import { canvasTexture, paintOnce, paintRng } from './canvas'
import type { NeonStroke } from './neon'

export const WALL_Z = -5.4
const WALL_W = 26
const WALL_H = 5.4
/** The sun sits behind the wheel's hub. */
export const SUN = { x: 0.15, y: 2.05, radius: 2.45 }
const HORIZON = 0.86

/** Neon group of the room's own tubes (scenes use 1..7 for theirs). */
export const NEON_ROOM = 0

export interface Hall {
  group: Group
  strokes: NeonStroke[]
  /** The LED wall; `gain` brightens it, `time` drives the grid. */
  screen: ShaderMaterial
  update(elapsed: number): void
}

/** Soft radial falloff (white centre to transparent), for glow cards and floor pools. */
export function radialTexture(bag: DisposeBag): Texture {
  const canvas = paintOnce('lobby:radial', 256, 256, (g) => {
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.35, 'rgba(255,255,255,0.45)')
    grad.addColorStop(0.7, 'rgba(255,255,255,0.1)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 256, 256)
  })
  return bag.track(canvasTexture(canvas, { srgb: false }))
}

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`

/** The sunset on the LED wall (static layers; the grid is animated in the shader). */
function screenCanvas() {
  const W = 4096
  const H = Math.round((W * WALL_H) / WALL_W)
  return paintOnce('lobby:screen', W, H, (g) => {
    const px = (x: number) => ((x + WALL_W / 2) / WALL_W) * W
    const py = (y: number) => H - (y / WALL_H) * H
    const m = W / WALL_W // pixels per metre
    const rng = paintRng(7)

    // Sky: near-black violet at the top, magenta heat at the horizon.
    const sky = g.createLinearGradient(0, py(WALL_H), 0, py(HORIZON))
    sky.addColorStop(0, '#020006')
    sky.addColorStop(0.35, '#0c0322')
    sky.addColorStop(0.7, '#2a0848')
    sky.addColorStop(0.92, '#7a1065')
    sky.addColorStop(1, '#ff3d8b')
    g.fillStyle = sky
    g.fillRect(0, 0, W, py(HORIZON))
    // Below the horizon: the grid's ground (the shader draws the lines).
    const ground = g.createLinearGradient(0, py(HORIZON), 0, H)
    ground.addColorStop(0, '#1c0324')
    ground.addColorStop(0.18, '#09010f')
    ground.addColorStop(1, '#040008')
    g.fillStyle = ground
    g.fillRect(0, py(HORIZON), W, H - py(HORIZON))

    // Stars.
    for (let i = 0; i < 420; i += 1) {
      const x = rng() * W
      const y = py(2.4 + rng() * (WALL_H - 2.4))
      const a = 0.25 + 0.75 * rng() ** 3
      g.fillStyle = `rgba(255,${200 + Math.round(rng() * 55)},255,${a})`
      const r = rng() < 0.08 ? 2.6 : 1.4
      g.fillRect(x, y, r, r)
    }

    // The sun: gold at the crown to hot pink at the horizon, cut by bands that thicken as it sinks.
    const cx = px(SUN.x)
    const cy = py(SUN.y)
    const R = SUN.radius * m
    g.save()
    g.beginPath()
    g.rect(0, 0, W, py(HORIZON))
    g.clip()
    const halo = g.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.6)
    halo.addColorStop(0, 'rgba(255,80,150,0.45)')
    halo.addColorStop(1, 'rgba(255,80,150,0)')
    g.fillStyle = halo
    g.fillRect(cx - R * 1.7, cy - R * 1.7, R * 3.4, R * 3.4)
    const sun = g.createLinearGradient(0, cy - R, 0, cy + R)
    sun.addColorStop(0, '#fff27a')
    sun.addColorStop(0.35, '#ffb43a')
    sun.addColorStop(0.62, '#ff5a6e')
    sun.addColorStop(1, '#ff1f9a')
    g.beginPath()
    g.arc(cx, cy, R, 0, Math.PI * 2)
    g.fillStyle = sun
    g.fill()
    g.globalCompositeOperation = 'destination-out'
    const bands = 9
    for (let i = 0; i < bands; i += 1) {
      const t = i / (bands - 1)
      const y = cy + R * (0.02 + 0.98 * t)
      const h = R * (0.012 + 0.07 * t)
      g.fillRect(cx - R, y - h / 2, 2 * R, h)
    }
    g.restore()
    // Re-paint the sky's glow into the cut bands (destination-out left them transparent).
    g.save()
    g.globalCompositeOperation = 'destination-over'
    g.fillStyle = sky
    g.fillRect(0, 0, W, py(HORIZON))
    g.restore()

    // Mountains either side of the sun: dark masses with a neon ridge and wire contours.
    const range = (from: number, to: number, peak: number, seed: number) => {
      const r = paintRng(100 + seed)
      const pts: [number, number][] = [[from, HORIZON]]
      const steps = 9
      for (let i = 1; i < steps; i += 1) {
        const x = from + ((to - from) * i) / steps
        const edge = Math.sin((Math.PI * i) / steps)
        pts.push([x + (r() - 0.5) * 0.4, HORIZON + (0.15 + r() * 0.85) * peak * edge])
      }
      pts.push([to, HORIZON])
      g.beginPath()
      pts.forEach(([x, y], i) => (i ? g.lineTo(px(x), py(y)) : g.moveTo(px(x), py(y))))
      g.closePath()
      const fill = g.createLinearGradient(0, py(HORIZON + peak), 0, py(HORIZON))
      fill.addColorStop(0, '#1a0733')
      fill.addColorStop(1, '#07010f')
      g.fillStyle = fill
      g.fill()
      // Contours: shrink the ridge toward the base.
      g.lineJoin = 'round'
      for (let k = 1; k <= 3; k += 1) {
        const s = 1 - k * 0.24
        g.beginPath()
        pts.forEach(([x, y], i) => {
          const yy = HORIZON + (y - HORIZON) * s
          if (i) g.lineTo(px(x), py(yy))
          else g.moveTo(px(x), py(yy))
        })
        g.strokeStyle = `rgba(25,211,255,${0.35 - k * 0.07})`
        g.lineWidth = 2
        g.stroke()
      }
      g.beginPath()
      pts.forEach(([x, y], i) => (i ? g.lineTo(px(x), py(y)) : g.moveTo(px(x), py(y))))
      g.strokeStyle = hex(palette.studioMagenta)
      g.lineWidth = 4
      g.stroke()
    }
    range(-13, -2.2, 1.7, 1)
    range(2.5, 13, 1.9, 2)
    range(-9, -5, 1.1, 3)
    range(5.5, 10.5, 1.0, 4)

    // The horizon line.
    g.fillStyle = '#ff7ac0'
    g.fillRect(0, py(HORIZON) - 2, W, 4)
  })
}

/** Luminance falloff (white centre, black edge) for alphaMap use: alphaMap reads green, not alpha. */
function fadeCanvas() {
  return paintOnce('lobby:fade', 256, 256, (g) => {
    g.fillStyle = '#000'
    g.fillRect(0, 0, 256, 256)
    const grad = g.createRadialGradient(128, 150, 0, 128, 150, 140)
    grad.addColorStop(0, '#fff')
    grad.addColorStop(0.55, '#8a8a8a')
    grad.addColorStop(1, '#000')
    g.fillStyle = grad
    g.fillRect(0, 0, 256, 256)
  })
}

/** Floor grid tile: one bright line on two edges, so repeats make a lattice. */
function gridCanvas() {
  return paintOnce('lobby:floor-grid', 256, 256, (g) => {
    g.clearRect(0, 0, 256, 256)
    g.fillStyle = '#fff'
    g.fillRect(0, 0, 256, 5)
    g.fillRect(0, 0, 5, 256)
    g.fillStyle = 'rgba(255,255,255,0.18)'
    g.fillRect(0, 0, 256, 14)
    g.fillRect(0, 0, 14, 256)
  })
}

export function buildHall(bag: DisposeBag, options: { envMap: Texture }): Hall {
  const { envMap } = options
  const track = <T extends { dispose(): void }>(x: T) => bag.track(x)
  const group = new Group()
  group.name = 'hall'
  const strokes: NeonStroke[] = []

  // --- The LED wall.
  const screenMap = track(canvasTexture(screenCanvas(), { anisotropy: 8 }))
  const screen = track(
    new ShaderMaterial({
      name: 'led-wall',
      toneMapped: false,
      uniforms: {
        map: { value: screenMap },
        time: { value: 0 },
        gain: { value: 0.3 },
        size: { value: [WALL_W, WALL_H] },
        horizon: { value: HORIZON },
        sunX: { value: SUN.x },
        gridColour: { value: color(palette.studioMagenta, 0.9) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform float time;
        uniform float gain;
        uniform vec2 size;
        uniform float horizon;
        uniform float sunX;
        uniform vec3 gridColour;
        varying vec2 vUv;

        float gridLine(float v, float width) {
          float w = fwidth(v);
          float d = abs(fract(v - 0.5) - 0.5);
          return 1.0 - smoothstep(width, width + w * 1.5, d);
        }

        void main() {
          vec2 w = vUv * size;
          vec3 col = texture2D(map, vUv).rgb;

          // The endless grid below the horizon, rolling toward the room.
          if (w.y < horizon) {
            float d = (horizon - w.y) / horizon;
            float z = 1.0 / max(d, 0.02);
            float gx = (w.x - sunX) * z * 0.55;
            float gz = z * 0.9 + time * 0.55;
            float fade = smoothstep(0.04, 0.6, d) * 0.85;
            float lines = max(gridLine(gx, 0.02), gridLine(gz, 0.025)) * fade;
            col += gridColour * lines;
          }

          // LED pixels: round emitters on a 4.5 cm pitch, fading out where they would shimmer.
          vec2 cellUv = w / 0.045;
          vec2 f = fract(cellUv) - 0.5;
          float dotMask = smoothstep(0.5, 0.28, length(f));
          float resolve = clamp(1.0 - fwidth(cellUv.x) * 1.4, 0.0, 1.0);
          float mask = mix(0.72, 0.25 + dotMask * 1.05, resolve);
          // A slow refresh band rolling down the panel.
          float band = 0.96 + 0.04 * sin(w.y * 3.0 + time * 1.3);
          gl_FragColor = vec4(col * mask * band * gain, 1.0);
        }`,
    }),
  )
  const wall = new Mesh(track(new PlaneGeometry(WALL_W, WALL_H)), screen)
  wall.position.set(0, WALL_H / 2, WALL_Z)
  wall.name = 'led-wall'
  wall.userData.noContactShadow = true
  group.add(wall)

  // --- Columns standing in front of the screen: gloss black, a neon tube on each front edge.
  const columnX = [-9.4, -6.8, -4.2, 4.2, 6.8, 9.4]
  const shaftH = WALL_H
  const lacquer = track(materials.lacquer({ color: 0x050308, clearcoatRoughness: 0.08, smudge: 0.3 }))
  lacquer.envMap = envMap
  lacquer.envMapIntensity = 0.8
  const shafts = new InstancedMesh(track(new BoxGeometry(0.46, shaftH, 0.3)), lacquer, columnX.length)
  const m = new Matrix4()
  const q = new Quaternion()
  const one = new Vector3(1, 1, 1)
  const p = new Vector3()
  columnX.forEach((x, i) => {
    shafts.setMatrixAt(i, m.compose(p.set(x, shaftH / 2, WALL_Z + 0.2), q, one))
    const near = Math.abs(x) < 5
    const tint = (i + (x < 0 ? 0 : 1)) % 2 === 0 ? palette.studioMagenta : palette.studioCyan
    for (const side of [-1, 1]) {
      strokes.push({
        points: [
          [x + side * 0.2, 0.05, WALL_Z + 0.36],
          [x + side * 0.2, shaftH - 0.05, WALL_Z + 0.36],
        ],
        radius: 0.014,
        color: tint,
        intensity: near ? 5 : 3.6,
        group: NEON_ROOM,
      })
    }
  })
  shafts.receiveShadow = true
  group.add(shafts)

  // --- Neon along the top of the screen and along its foot.
  strokes.push({
    points: [
      [-13, WALL_H - 0.02, WALL_Z + 0.08],
      [13, WALL_H - 0.02, WALL_Z + 0.08],
    ],
    radius: 0.018,
    color: palette.studioMagenta,
    intensity: 4,
    group: NEON_ROOM,
  })
  strokes.push({
    points: [
      [-13, 0.035, WALL_Z + 0.12],
      [13, 0.035, WALL_Z + 0.12],
    ],
    radius: 0.016,
    color: palette.studioCyan,
    intensity: 4.5,
    group: NEON_ROOM,
  })

  // --- The neon grid set into the floor, fading out toward the edges of the room.
  const gridMap = track(canvasTexture(gridCanvas(), { srgb: false, anisotropy: 12 }))
  gridMap.wrapS = gridMap.wrapT = RepeatWrapping
  const floorW = 30
  const floorD = 17
  const cell = 1.15
  gridMap.repeat.set(floorW / cell, floorD / cell)
  const gridMat = track(
    new MeshBasicMaterial({
      name: 'floor-grid',
      map: gridMap,
      alphaMap: track(canvasTexture(fadeCanvas(), { srgb: false })),
      color: color(palette.studioViolet, 0.12).lerp(color(palette.studioMagenta, 0.12), 0.35),
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  const floorGrid = new Mesh(track(new PlaneGeometry(floorW, floorD)), gridMat)
  floorGrid.rotation.x = -Math.PI / 2
  floorGrid.position.set(0, 0.0015, WALL_Z + floorD / 2 - 0.6)
  floorGrid.renderOrder = 1
  floorGrid.userData.noContactShadow = true
  floorGrid.name = 'floor-grid'
  group.add(floorGrid)

  return {
    group,
    strokes,
    screen,
    update(elapsed) {
      screen.uniforms.time!.value = elapsed
    },
  }
}
