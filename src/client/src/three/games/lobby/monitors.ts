/**
 * The two monitors at the back of the hall, hung on ceiling poles in front of the
 * LED wall: odds on the left, the leaderboard on the right. Their pictures are
 * painted on the screens; the view lays a link over each one, using the corners
 * reported here.
 *
 * Each is placed from a rectangle in a reference overview shot, then set at its
 * depth and turned toward the room.
 *
 * Draw calls: one for all the black hardware (which also carries the lamp cables,
 * thin and dark so they barely cross the pictures), one per screen.
 */
import {
  BoxGeometry,
  BufferAttribute,
  CylinderGeometry,
  Euler,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Texture,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { DisposeBag } from '@/three/core'
import { canvasTexture } from '@/three/kit/canvas'
import { WALL_Z } from '@/three/kit/retroHall'
import { color } from '@/three/look'
import { MONITOR_IDS, type MonitorId, type ScreenData } from './monitorIds'
import { LED_STRIP, paintMonitor, PICTURE } from './monitorScreen'

export const REFERENCE_VIEW = { width: 1844, height: 1080 } as const

/** Just in front of the wall's columns. */
const WALL_MOUNT_Z = WALL_Z + 0.62

/**
 * Where each monitor's picture falls in the reference shot (pixels), how far back
 * it hangs (z) and how far it turns to the room (yaw). Odds hang high behind the
 * slot cabinet, turned well toward the room; the leaderboard is on the wall right of the wheel.
 */
const FRAMES: Record<MonitorId, { x: number; y: number; width: number; z: number; yaw: number }> = {
  markets: { x: 164, y: 24, width: 350, z: -3.9, yaw: 0.8 },
  club: { x: 1138, y: 76, width: 332, z: WALL_MOUNT_Z, yaw: -0.2 },
}

/** Wall mounts lean the top of a screen out into the room. */
const TILT = 0.07
const BEZEL = 0.04
const CHIN = 0.085
const THICKNESS = 0.08
const CEILING = 6.2
/** Reference pixels a clipped lamp cable runs up onto the black chin. */
const CABLE_TUCK = 5
/** Screen brightness at rest and under the pointer: below the bloom threshold at rest. */
const GLOW = { rest: 0.86, hot: 1.18 }

/** The overview shot the monitors are placed against. */
export interface ReferenceShot {
  position: Vector3
  target: Vector3
  fov: number
}

export interface MonitorView {
  centre: Vector3
  /** Unit vector out of the screen. */
  normal: Vector3
  width: number
  height: number
}

export interface Monitors {
  group: Group
  /** Screen corners (top-left, top-right, bottom-right, bottom-left) for the links. */
  anchors: { id: string; position: Vector3 }[]
  views: Record<MonitorId, MonitorView>
  /** Repaint whichever screen changed. */
  show(data: ScreenData): void
  /** 0 = at rest, 1 = pointed at. */
  setHeat(id: MonitorId, heat: number): void
}

/** A part of the black hardware, coloured per vertex so it all draws at once. */
function tinted(source: BufferGeometry, hex: number): BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source
  if (geometry !== source) source.dispose()
  const tint = color(hex)
  const count = geometry.getAttribute('position').count
  const colours = new Float32Array(count * 3)
  for (let i = 0; i < count; i += 1) tint.toArray(colours, i * 3)
  geometry.setAttribute('color', new BufferAttribute(colours, 3))
  geometry.clearGroups()
  return geometry
}

export function buildMonitors(
  bag: DisposeBag,
  options: { envMap: Texture; reference: ReferenceShot; cables: readonly (readonly [Vector3, Vector3])[] },
): Monitors {
  const { position, target, fov } = options.reference
  const lens = new PerspectiveCamera(fov, REFERENCE_VIEW.width / REFERENCE_VIEW.height, 0.1, 60)
  lens.position.copy(position)
  lens.lookAt(target)
  lens.updateMatrixWorld(true)
  const forward = lens.getWorldDirection(new Vector3())

  const group = new Group()
  const hardware: BufferGeometry[] = []
  const anchors: { id: string; position: Vector3 }[] = []
  const views = {} as Record<MonitorId, MonitorView>
  const screens = {} as Record<MonitorId, { canvas: HTMLCanvasElement; map: Texture; material: MeshStandardMaterial; key: string }>

  /** A point as pixels in the reference shot. */
  const pixel = (point: Vector3) => {
    const p = point.clone().project(lens)
    return { x: ((p.x + 1) / 2) * REFERENCE_VIEW.width, y: ((1 - p.y) / 2) * REFERENCE_VIEW.height }
  }
  /** Bottom-left and bottom-right of each case, in reference pixels. */
  const chins: [{ x: number; y: number }, { x: number; y: number }][] = []

  for (const id of MONITOR_IDS) {
    const frame = FRAMES[id]
    const pixelHeight = (frame.width * PICTURE.height) / PICTURE.width
    const ray = new Vector3(
      ((frame.x + frame.width / 2) / REFERENCE_VIEW.width) * 2 - 1,
      1 - ((frame.y + pixelHeight / 2) / REFERENCE_VIEW.height) * 2,
      0.5,
    )
      .unproject(lens)
      .sub(position)
      .normalize()
    const centre = position.clone().addScaledVector(ray, (frame.z - position.z) / ray.z)
    const depth = centre.clone().sub(position).dot(forward)
    const width = (frame.width * 2 * depth * Math.tan((fov * Math.PI) / 360)) / REFERENCE_VIEW.height
    const height = (width * PICTURE.height) / PICTURE.width

    const turn = new Quaternion().setFromEuler(new Euler(TILT, frame.yaw, 0, 'YXZ'))
    const local = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(turn).add(centre)
    const place = (geometry: BufferGeometry) => geometry.applyQuaternion(turn).translate(centre.x, centre.y, centre.z)
    views[id] = { centre, normal: new Vector3(0, 0, 1).applyQuaternion(turn), width, height }
    const corner = (side: number) => pixel(local(side * (width / 2 + BEZEL), -height / 2 - CHIN, 0))
    chins.push([corner(-1), corner(1)])

    // Case: a thin bezel with a deeper chin, a metal lip along the bottom, a back housing.
    const caseW = width + BEZEL * 2
    const caseH = height + BEZEL + CHIN
    const caseY = (BEZEL - CHIN) / 2
    const bottom = -height / 2 - CHIN
    hardware.push(
      place(tinted(new RoundedBoxGeometry(caseW, caseH, THICKNESS, 3, 0.022).translate(0, caseY, -THICKNESS / 2 - 0.004), 0x14121c)),
      place(tinted(new BoxGeometry(caseW - 0.08, 0.014, 0.012).translate(0, bottom + 0.012, -0.004), 0x9d9ab0)),
      place(tinted(new RoundedBoxGeometry(width * 0.55, height * 0.55, 0.1, 2, 0.03).translate(0, 0, -THICKNESS - 0.05), 0x0c0b12)),
    )
    // Pole to the ceiling, upright behind the screen, with a collar where they join.
    const hang = local(0, 0, -THICKNESS - 0.14)
    hardware.push(
      tinted(new CylinderGeometry(0.032, 0.032, CEILING - hang.y, 12).translate(hang.x, (CEILING + hang.y) / 2, hang.z), 0x25222f),
      tinted(new CylinderGeometry(0.07, 0.07, 0.12, 16).translate(hang.x, hang.y + height / 2 + 0.12, hang.z), 0x3a3648),
    )

    const picture = new PlaneGeometry(width, height)
    const uv = picture.getAttribute('uv')
    const floor = LED_STRIP / (PICTURE.height + LED_STRIP)
    for (let i = 0; i < uv.count; i += 1) uv.setY(i, floor + uv.getY(i) * (1 - floor))
    // The power light: a speck of the screen's draw call, sampling the solid strip.
    const light = new PlaneGeometry(0.022, 0.012).translate(width / 2 - 0.07, -height / 2 - CHIN / 2 + 0.006, 0)
    const lightUv = light.getAttribute('uv')
    for (let i = 0; i < lightUv.count; i += 1) lightUv.setXY(i, 0.5, floor / 2)
    const face = bag.track(mergeGeometries([picture, light])!)
    picture.dispose()
    light.dispose()
    place(face.translate(0, 0, 0.002))

    const canvas = document.createElement('canvas')
    canvas.width = PICTURE.width
    canvas.height = PICTURE.height + LED_STRIP
    const map = bag.track(canvasTexture(canvas, { anisotropy: 12 }))
    // Lit from within, with a glossy face that still catches the room.
    const material = bag.track(
      new MeshStandardMaterial({
        name: `monitor-screen-${id}`,
        color: 0x000000,
        emissive: 0xffffff,
        emissiveMap: map,
        emissiveIntensity: GLOW.rest,
        roughness: 0.16,
        metalness: 0,
        fog: false,
      }),
    )
    material.envMap = options.envMap
    material.envMapIntensity = 0.35
    group.add(new Mesh(face, material))
    screens[id] = { canvas, map, material, key: '' }

    const corners = [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ] as const
    corners.forEach(([x, y], k) => anchors.push({ id: `monitor:${id}:${k}`, position: local((x * width) / 2, (y * height) / 2, 0) }))
  }

  /** Where a cable would cross a monitor, end it at the chin, as if it ran behind. */
  const stopAtMonitors = (from: Vector3, to: Vector3) => {
    const hidden = (t: number) => {
      const at = pixel(from.clone().lerp(to, t))
      return chins.some(([left, right]) => {
        if (at.x < left.x || at.x > right.x) return false
        const edge = left.y + ((right.y - left.y) * (at.x - left.x)) / (right.x - left.x)
        return at.y < edge - CABLE_TUCK
      })
    }
    if (!hidden(1)) return to
    let low = 0
    let high = 1
    for (let i = 0; i < 24; i += 1) {
      const mid = (low + high) / 2
      if (hidden(mid)) high = mid
      else low = mid
    }
    return from.clone().lerp(to, low)
  }

  const up = new Vector3(0, 1, 0)
  for (const [from, top] of options.cables) {
    const to = stopAtMonitors(from, top)
    const along = to.clone().sub(from)
    const cable = new CylinderGeometry(0.004, 0.004, along.length(), 5)
    cable.applyQuaternion(new Quaternion().setFromUnitVectors(up, along.clone().normalize()))
    const middle = from.clone().addScaledVector(along, 0.5)
    hardware.push(tinted(cable.translate(middle.x, middle.y, middle.z), 0x08070c))
  }

  const merged = bag.track(mergeGeometries(hardware)!)
  hardware.forEach((part) => part.dispose())
  const satin = bag.track(new MeshStandardMaterial({ name: 'monitor-hardware', vertexColors: true, metalness: 0.6, roughness: 0.3 }))
  satin.envMap = options.envMap
  satin.envMapIntensity = 1.1
  group.add(new Mesh(merged, satin))
  group.traverse((object) => (object.userData.noContactShadow = true))

  return {
    group,
    anchors,
    views,
    show(data) {
      for (const id of MONITOR_IDS) {
        const screen = screens[id]
        const key = JSON.stringify(id === 'markets' ? data.markets : data.board)
        if (key === screen.key) continue
        screen.key = key
        paintMonitor(screen.canvas, id, data)
        screen.map.needsUpdate = true
      }
    },
    setHeat(id, heat) {
      screens[id].material.emissiveIntensity = GLOW.rest + (GLOW.hot - GLOW.rest) * heat
    },
  }
}
