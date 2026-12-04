/**
 * The top slot above the wheel: a chrome-and-lacquer box with two reels behind
 * glass, the bet spot on the left and the multiplier on the right, framed in bulbs.
 *
 *   const slot = buildTopSlot(bag, { envMap })
 *   slot.setReels(spotAngle, multiplierAngle)   // radians, see angleFor()
 *   slot.setLit(0..1)                           // celebration glow
 *
 * Reel faces are painted strips (cached canvases). Face k is at the front when the
 * reel angle is angleFor(k, faces) (mod 2π); a reel rolls by increasing its angle.
 */
import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  PlaneGeometry,
  Shape,
  type BufferGeometry,
  type Texture,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { DisposeBag } from '@/three/core'
import { MarqueeBulbs } from '@/three/fx'
import { materials, palette } from '@/three/look'
import { canvasTexture, paintOnce, SANS_FONT, type Ctx } from '@/three/kit/canvas'

export interface ReelFace {
  label: string
  color: string
}

export const SLOT_W = 2.2
export const SLOT_H = 0.66
const REEL_R = 0.25
const WINDOW_H = 0.34
const SPOT_W = 1.12
const MULT_W = 0.58
const GAP = 0.12
const FRONT_Z = 0.2

export interface TopSlot {
  group: Group
  setReels(spot: number, multiplier: number): void
  /** 0 = idle, 1 = full celebration. */
  setLit(value: number): void
  /** 1 = normal, 0.35 = the top slot missed. */
  setDim(value: number): void
  bulbs: MarqueeBulbs
  /** World-space height of the box. */
  readonly top: number
  readonly bottom: number
}

/** Reel angle that brings face k of `faces` to the front. */
export function angleFor(k: number, faces: number): number {
  return -((k + 0.5) / faces) * Math.PI * 2
}

function paintStrip(g: Ctx, w: number, h: number, faces: readonly ReelFace[]) {
  const cell = h / faces.length
  faces.forEach((face, k) => {
    const y = k * cell
    const grad = g.createLinearGradient(0, y, 0, y + cell)
    grad.addColorStop(0, '#0d0618')
    grad.addColorStop(0.5, '#1d0d33')
    grad.addColorStop(1, '#0d0618')
    g.fillStyle = grad
    g.fillRect(0, y, w, cell)
    // A coloured enamel bar behind the label.
    g.fillStyle = face.color
    g.globalAlpha = 0.9
    const inset = cell * 0.08
    g.beginPath()
    g.roundRect(w * 0.03, y + inset, w * 0.94, cell - inset * 2, cell * 0.16)
    g.fill()
    g.globalAlpha = 1
    g.strokeStyle = 'rgba(255,255,255,0.35)'
    g.lineWidth = 3
    g.stroke()
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const short = face.label.length <= 3
    g.font = `700 ${short ? cell * 0.78 : cell * 0.58}px ${SANS_FONT}`
    if ('letterSpacing' in g) (g as unknown as { letterSpacing: string }).letterSpacing = short ? '2px' : '8px'
    g.lineWidth = cell * 0.06
    g.lineJoin = 'round'
    g.strokeStyle = 'rgba(18,6,31,0.85)'
    g.strokeText(face.label.toUpperCase(), w / 2, y + cell * 0.54)
    g.fillStyle = '#ffffff'
    g.fillText(face.label.toUpperCase(), w / 2, y + cell * 0.54)
    g.fillStyle = 'rgba(0,0,0,0.5)'
    g.fillRect(0, y, w, 2)
  })
}

function reelGeometry(width: number): BufferGeometry {
  const geometry = new CylinderGeometry(REEL_R, REEL_R, width, 96, 1, true)
  // Canvas x along the axis, canvas y around the reel (flipY off).
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i += 1) {
    const u = uv.getX(i)
    const v = uv.getY(i)
    uv.setXY(i, v, u)
  }
  geometry.rotateZ(-Math.PI / 2)
  return geometry
}

export function buildTopSlot(
  bag: DisposeBag,
  options: { envMap: Texture; y: number; spots: readonly ReelFace[]; multipliers: readonly ReelFace[] },
): TopSlot {
  const { envMap, y } = options
  const track = <T extends { dispose(): void }>(x: T) => bag.track(x)
  const env = <T extends MeshPhysicalMaterial>(m: T, k = 1): T => {
    m.envMap = envMap
    m.envMapIntensity = k
    return m
  }
  const group = new Group()
  group.name = 'top-slot'
  group.position.set(0, y, 0)

  const chrome = env(track(materials.chrome({ roughness: 0.08 })), 1.2)
  const black = env(track(materials.lacquer({ color: 0x08040e, clearcoatRoughness: 0.05, smudge: 0.4 })), 1)

  // Body and the front plate with two windows.
  const body = new Mesh(track(new RoundedBoxGeometry(SLOT_W, SLOT_H, 0.42, 4, 0.05)), black)
  body.position.z = -0.02
  body.castShadow = true
  group.add(body)

  const spotX = -SLOT_W / 2 + 0.14 + SPOT_W / 2
  const multX = spotX + SPOT_W / 2 + GAP + MULT_W / 2
  const plate = new Shape()
  const pw = SLOT_W - 0.04
  const ph = SLOT_H - 0.04
  plate.moveTo(-pw / 2, -ph / 2)
  plate.lineTo(pw / 2, -ph / 2)
  plate.lineTo(pw / 2, ph / 2)
  plate.lineTo(-pw / 2, ph / 2)
  plate.closePath()
  for (const [cx, w] of [
    [spotX, SPOT_W],
    [multX, MULT_W],
  ] as const) {
    const hole = new Shape()
    const r = 0.04
    const x0 = cx - w / 2
    const x1 = cx + w / 2
    const y0 = -WINDOW_H / 2
    const y1 = WINDOW_H / 2
    hole.moveTo(x0 + r, y0)
    hole.lineTo(x1 - r, y0)
    hole.quadraticCurveTo(x1, y0, x1, y0 + r)
    hole.lineTo(x1, y1 - r)
    hole.quadraticCurveTo(x1, y1, x1 - r, y1)
    hole.lineTo(x0 + r, y1)
    hole.quadraticCurveTo(x0, y1, x0, y1 - r)
    hole.lineTo(x0, y0 + r)
    hole.quadraticCurveTo(x0, y0, x0 + r, y0)
    plate.holes.push(hole)
  }
  const plateMesh = new Mesh(
    track(
      new ExtrudeGeometry(plate, {
        depth: 0.02,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 3,
        curveSegments: 6,
      }),
    ),
    chrome,
  )
  plateMesh.position.z = FRONT_Z
  group.add(plateMesh)

  // Window wells: dark backing so the reels read as sunk into the box.
  const well = new Mesh(track(new BoxGeometry(SLOT_W - 0.2, WINDOW_H + 0.1, 0.02)), track(materials.matte({ color: 0x020104 })))
  well.position.z = FRONT_Z - REEL_R * 2 - 0.05
  group.add(well)

  // Reels.
  const spotMap = track(
    canvasTexture(
      paintOnce(`ct:reel-spots:v3:${options.spots.map((f) => f.label).join('|')}`, 1024, 1536, (g, w, h) =>
        paintStrip(g, w, h, options.spots),
      ),
    ),
  )
  const multMap = track(
    canvasTexture(
      paintOnce(`ct:reel-mult:v3:${options.multipliers.map((f) => f.label).join('|')}`, 512, 1600, (g, w, h) =>
        paintStrip(g, w, h, options.multipliers),
      ),
    ),
  )
  for (const map of [spotMap, multMap]) map.flipY = false
  const reelMaterial = (map: Texture) =>
    env(
      track(
        new MeshPhysicalMaterial({
          name: 'reel',
          map,
          emissiveMap: map,
          emissive: 0xffffff,
          emissiveIntensity: 0.5,
          roughness: 0.35,
          clearcoat: 0.6,
          clearcoatRoughness: 0.2,
        }),
      ),
      0.6,
    )
  const spotMat = reelMaterial(spotMap)
  const multMat = reelMaterial(multMap)
  const spotReel = new Mesh(track(reelGeometry(SPOT_W - 0.03)), spotMat)
  const multReel = new Mesh(track(reelGeometry(MULT_W - 0.03)), multMat)
  spotReel.position.set(spotX, 0, FRONT_Z - REEL_R + 0.005)
  multReel.position.set(multX, 0, FRONT_Z - REEL_R + 0.005)
  group.add(spotReel, multReel)

  // Glass over the windows (one pane), a faint reflection.
  const glass = new Mesh(
    track(new PlaneGeometry(SLOT_W - 0.1, WINDOW_H + 0.04)),
    env(
      track(
        new MeshPhysicalMaterial({
          name: 'top-slot-glass',
          color: 0x000000,
          roughness: 0.02,
          metalness: 0,
          transparent: true,
          opacity: 0.18,
          clearcoat: 1,
          depthWrite: false,
        }),
      ),
      1.4,
    ),
  )
  glass.position.z = FRONT_Z + 0.012
  glass.userData.noContactShadow = true
  group.add(glass)

  // Payline: two small cyan chevrons at the window edges.
  const marker = env(track(new MeshPhysicalMaterial({ color: 0x000000, emissive: new Color(palette.studioCyan), emissiveIntensity: 3 })), 0)
  for (const x of [-SLOT_W / 2 + 0.07, SLOT_W / 2 - 0.07]) {
    const m = new Mesh(track(new BoxGeometry(0.05, 0.012, 0.01)), marker)
    m.position.set(x, 0, FRONT_Z + 0.03)
    group.add(m)
  }

  // Bulbs round the plate.
  const points: [number, number, number][] = []
  const perW = 22
  const perH = 6
  const bx = pw / 2 - 0.035
  const by = ph / 2 - 0.035
  for (let i = 0; i < perW; i += 1) points.push([-bx + (2 * bx * i) / (perW - 1), by, FRONT_Z + 0.035])
  for (let i = 1; i < perH; i += 1) points.push([bx, by - (2 * by * i) / perH, FRONT_Z + 0.035])
  for (let i = 0; i < perW; i += 1) points.push([bx - (2 * bx * i) / (perW - 1), -by, FRONT_Z + 0.035])
  for (let i = 1; i < perH; i += 1) points.push([-bx, -by + (2 * by * i) / perH, FRONT_Z + 0.035])
  const bulbs = track(
    new MarqueeBulbs({ points, radius: 0.014, color: palette.bulb, intensity: 3.4, chasePeriod: 6, chaseHz: 1, floor: 0.3 }),
  )
  group.add(bulbs)

  const baseEmissive = 0.75
  let lit = 0
  let dim = 1
  const apply = () => {
    spotMat.emissiveIntensity = (baseEmissive + lit * 1.1) * dim
    multMat.emissiveIntensity = (baseEmissive + lit * 1.6) * dim
  }

  return {
    group,
    bulbs,
    top: y + SLOT_H / 2,
    bottom: y - SLOT_H / 2,
    setReels(spot, multiplier) {
      spotReel.rotation.x = spot
      multReel.rotation.x = multiplier
    },
    setLit(value) {
      lit = value
      apply()
    },
    setDim(value) {
      dim = value
      apply()
    },
  }
}
