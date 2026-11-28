/**
 * Per-room image-based lighting, baked from small scenes of emissive softboxes
 * and strips with PMREMGenerator. Deliberate light shapes are what make
 * lacquer, brass and glass read as expensive; a busy HDRI would not.
 *
 * Scenes use it through the stage context:
 *   scene.environment = context.environment('slots')
 *   scene.environmentIntensity = 1
 */
import {
  BackSide,
  BoxGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three'
import type { EnvironmentPreset } from '../core/types'
import { disposeObject } from '../core/dispose'
import { palette } from './palette'

type Panel = {
  shape?: 'rect' | 'disc' | 'ring'
  size: [number, number]
  position: [number, number, number]
  /** Point the panel's face at this position (default: origin). */
  lookAt?: [number, number, number]
  color: number
  intensity: number
}

interface RoomSpec {
  /** Dark gradient of the room shell: [floor, horizon, ceiling] linear values. */
  shell: [number, number, number]
  shellTint: number
  panels: Panel[]
}

const ROOMS: Record<EnvironmentPreset, RoomSpec> = {
  // Close, jewel-like, high contrast: a broad warm key, crisp vertical strips
  // that draw long highlights down cabinet edges, a cool rim, a row of bulbs.
  slots: {
    shell: [0.004, 0.012, 0.006],
    shellTint: palette.keyWarm,
    panels: [
      { size: [6, 3.2], position: [0, 7, 2.5], color: palette.keyWarm, intensity: 7 },
      { size: [0.5, 6], position: [-6, 2.5, 4], color: palette.keyNeutral, intensity: 6 },
      { size: [0.5, 6], position: [6, 2.5, 4], color: palette.keyNeutral, intensity: 5 },
      { size: [9, 0.35], position: [0, 4.5, -7], color: palette.rimCool, intensity: 5 },
      { size: [0.3, 4], position: [-4, 2, -6], color: palette.rimCool, intensity: 3 },
      { size: [0.3, 4], position: [4, 2, -6], color: palette.rimCool, intensity: 3 },
      { shape: 'disc', size: [0.45, 0.45], position: [-2.5, 3.5, 6], color: palette.bulb, intensity: 22 },
      { shape: 'disc', size: [0.45, 0.45], position: [0, 3.8, 6.5], color: palette.bulb, intensity: 22 },
      { shape: 'disc', size: [0.45, 0.45], position: [2.5, 3.5, 6], color: palette.bulb, intensity: 22 },
      // A long low strip behind: draws a crisp horizon line across glossy tops.
      { size: [16, 0.22], position: [0, 1.6, -8], color: palette.keyNeutral, intensity: 3.5 },
      // A broad, dim front fill so camera-facing metal reads as metal, not black.
      { size: [9, 3.5], position: [0, 2.2, 9], color: palette.keyWarm, intensity: 0.7 },
      { size: [14, 6], position: [0, -2.5, 0], lookAt: [0, 4, 0], color: palette.keyWarm, intensity: 0.08 },
    ],
  },
  // Quiet and tactile: one pool of light over the felt, everything else falls off.
  table: {
    shell: [0.003, 0.008, 0.004],
    shellTint: palette.keyWarm,
    panels: [
      { shape: 'disc', size: [3.2, 3.2], position: [0, 7, 0], color: palette.keyWarm, intensity: 9 },
      { shape: 'ring', size: [3.4, 3.8], position: [0, 6.98, 0], color: palette.keyWarm, intensity: 3 },
      { size: [8, 0.25], position: [0, 3.5, -8], color: palette.rimCool, intensity: 2.5 },
      { size: [0.4, 3], position: [-7, 2.5, 3], color: palette.keyNeutral, intensity: 2 },
      { size: [0.4, 3], position: [7, 2.5, 3], color: palette.keyNeutral, intensity: 1.5 },
      { size: [5, 1.4], position: [0, 3.2, 8], color: palette.keyNeutral, intensity: 1.2 },
    ],
  },
  // The loud room: coloured LED walls, a bright lighting truss ring, glossy bounce.
  studio: {
    shell: [0.008, 0.02, 0.012],
    shellTint: palette.studioViolet,
    panels: [
      { shape: 'ring', size: [4.2, 5], position: [0, 7.5, 0], color: palette.ledWhite, intensity: 7 },
      { size: [10, 3], position: [0, 3, -9], color: palette.studioViolet, intensity: 3.5 },
      { size: [0.6, 7], position: [-8, 3, -3], color: palette.studioMagenta, intensity: 5 },
      { size: [0.6, 7], position: [8, 3, -3], color: palette.studioCyan, intensity: 5 },
      { size: [0.6, 7], position: [-8, 3, 4], color: palette.studioAmber, intensity: 4 },
      { size: [0.6, 7], position: [8, 3, 4], color: palette.studioMagenta, intensity: 4 },
      { size: [12, 0.3], position: [0, 6, -8.5], color: palette.ledWhite, intensity: 8 },
      { size: [7, 2.5], position: [0, 4, 9], color: palette.keyNeutral, intensity: 2.5 },
      { size: [16, 8], position: [0, -2.5, 0], lookAt: [0, 4, 0], color: palette.studioViolet, intensity: 0.15 },
    ],
  },
}

function shellMaterial(spec: RoomSpec): ShaderMaterial {
  const tint = new Color(spec.shellTint)
  return new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      floor: { value: tint.clone().multiplyScalar(spec.shell[0]) },
      horizon: { value: tint.clone().multiplyScalar(spec.shell[1]) },
      ceiling: { value: tint.clone().multiplyScalar(spec.shell[2]) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 floor; uniform vec3 horizon; uniform vec3 ceiling;
      varying vec3 vDir;
      void main() {
        float y = normalize(vDir).y;
        vec3 c = y < 0.0 ? mix(horizon, floor, smoothstep(0.0, -0.6, y)) : mix(horizon, ceiling, smoothstep(0.0, 0.8, y));
        gl_FragColor = vec4(c, 1.0);
      }`,
  })
}

/** The emissive scene for a preset (exported for the lab to inspect). */
export function buildEnvironmentScene(preset: EnvironmentPreset): Scene {
  const spec = ROOMS[preset]
  const scene = new Scene()
  scene.add(new Mesh(new SphereGeometry(20, 32, 16), shellMaterial(spec)))
  const rect = new PlaneGeometry(1, 1)
  const disc = new CircleGeometry(0.5, 32)
  for (const panel of spec.panels) {
    const material = new MeshBasicMaterial({ color: new Color(panel.color).multiplyScalar(panel.intensity), side: DoubleSide })
    const geometry =
      panel.shape === 'disc'
        ? disc
        : panel.shape === 'ring'
          ? new RingGeometry(panel.size[0] / 2, panel.size[1] / 2, 64)
          : rect
    const mesh = new Mesh(geometry, material)
    if (panel.shape !== 'ring') mesh.scale.set(panel.size[0], panel.size[1], 1)
    mesh.position.set(...panel.position)
    const [lx, ly, lz] = panel.lookAt ?? [0, panel.position[1] > 5 ? 0 : panel.position[1], 0]
    mesh.lookAt(lx, ly, lz)
    scene.add(mesh)
  }
  // A soft black floor plate so the lower hemisphere is not a flat colour.
  const floor = new Mesh(new BoxGeometry(30, 0.1, 30), new MeshBasicMaterial({ color: new Color(0x000000) }))
  floor.position.y = -3
  scene.add(floor)
  return scene
}

const cache = new Map<EnvironmentPreset, WebGLRenderTarget>()
let cachedSize = 0

/** PMREM texture for a room preset, built once per renderer/context and cached. */
export function getEnvironment(renderer: WebGLRenderer, preset: EnvironmentPreset, size = 256): Texture {
  if (cachedSize && cachedSize !== size) clearEnvironmentCache()
  cachedSize = size
  let target = cache.get(preset)
  if (!target) {
    const generator = new PMREMGenerator(renderer)
    const scene = buildEnvironmentScene(preset)
    target = generator.fromScene(scene, 0, 0.1, 50, { size })
    disposeObject(scene)
    generator.dispose()
    cache.set(preset, target)
  }
  return target.texture
}

/** Free all baked environments (context loss, tier change). */
export function clearEnvironmentCache(): void {
  cache.forEach((target) => target.dispose())
  cache.clear()
}
