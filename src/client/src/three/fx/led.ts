/**
 * LED displays and marquee bulbs.
 *
 * LedPanel: a dot-matrix screen that samples any texture (text from
 * look/textures.textTexture, a canvas you draw into, a video) per cell, with
 * optional horizontal scroll and a chase pattern. Dots fade to their average
 * when they get smaller than a few pixels, so distant panels do not moiré.
 *
 * MarqueeBulbs: instanced incandescent bulbs along a path with a smooth chase.
 *
 * Flashing rule: no light toggles faster than 3 Hz. Chase frequencies are clamped.
 */
import {
  AdditiveBlending,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  Object3D,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  Texture,
  type ColorRepresentation,
  type MeshStandardMaterial,
} from 'three'
import { toVector3, type Vec3Like } from '../core/camera'
import { palette } from '../look/palette'
import { led } from '../look/materials'

export const MAX_FLASH_HZ = 3

export interface LedPanelOptions {
  width?: number
  height?: number
  columns?: number
  rows?: number
  source?: Texture | null
  color?: ColorRepresentation
  /** HDR multiplier for lit dots (> ~1.2 blooms). */
  intensity?: number
  /** Colour of unlit dots. */
  offColor?: ColorRepresentation
  /** Horizontal scroll, columns per second (marquee text). */
  scroll?: number
  /**
   * How many columns one repeat of the source spans (it tiles horizontally).
   * 0 = stretch the source over the whole panel. For text, use
   * ledColumnsFor(texture, rows) so glyphs keep their shape.
   */
  sourceColumns?: number
  /** 0..1 how much the chase pattern masks the image. */
  chase?: number
  /** Chase period in cells. */
  chasePeriod?: number
  /** Toggles per second of any single dot (clamped to MAX_FLASH_HZ). */
  chaseHz?: number
}

const ledVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`

const ledFragment = /* glsl */ `
  uniform sampler2D source;
  uniform float hasSource;
  uniform vec2 grid;
  uniform vec3 onColor;
  uniform vec3 offColor;
  uniform float intensity;
  uniform float time;
  uniform float scroll;
  uniform float sourceColumns;
  uniform float chase;
  uniform float chasePeriod;
  uniform float chaseHz;
  varying vec2 vUv;
  void main() {
    vec2 g = vUv * grid;
    vec2 cell = floor(g);
    vec2 local = fract(g) - 0.5;
    float sc = sourceColumns > 0.0 ? sourceColumns : grid.x;
    vec2 suv = vec2(fract((cell.x + 0.5 + time * scroll) / sc), (cell.y + 0.5) / grid.y);
    float on = hasSource > 0.5 ? texture2D(source, suv).r : 1.0;
    float idx = cell.x + cell.y * grid.x;
    float phase = fract((idx / chasePeriod) - time * chaseHz);
    float pulse = smoothstep(0.0, 0.18, phase) * (1.0 - smoothstep(0.45, 0.63, phase));
    on *= mix(1.0, pulse, chase);
    float d = length(local);
    float body = 1.0 - smoothstep(0.34, 0.44, d);
    float core = 1.0 - smoothstep(0.0, 0.3, d);
    // Fade dots to their average coverage when a cell is smaller than ~3 px.
    float px = max(fwidth(g.x), fwidth(g.y));
    float far = smoothstep(0.25, 0.6, px);
    body = mix(body, 0.5, far);
    core = mix(core, 0.22, far);
    vec3 lit = onColor * intensity * (body * 0.75 + core * 0.9);
    vec3 dark = offColor * body;
    gl_FragColor = vec4(mix(dark, lit, clamp(on, 0.0, 1.0)), 1.0);
  }`

export class LedPanel extends Mesh<PlaneGeometry, ShaderMaterial> {
  constructor(options: LedPanelOptions = {}) {
    const {
      width = 2,
      height = 0.5,
      columns = 96,
      rows = 24,
      source = null,
      color = palette.bulb,
      intensity = 3,
      offColor = 0x0c0a08,
      scroll = 0,
      sourceColumns = 0,
      chase = 0,
      chasePeriod = 6,
      chaseHz = 1.2,
    } = options
    const material = new ShaderMaterial({
      name: 'led-panel',
      vertexShader: ledVertex,
      fragmentShader: ledFragment,
      uniforms: {
        source: { value: source },
        hasSource: { value: source ? 1 : 0 },
        grid: { value: { x: columns, y: rows } },
        onColor: { value: new Color(color) },
        offColor: { value: new Color(offColor) },
        intensity: { value: intensity },
        time: { value: 0 },
        scroll: { value: scroll },
        sourceColumns: { value: sourceColumns },
        chase: { value: chase },
        chasePeriod: { value: chasePeriod },
        chaseHz: { value: Math.min(chaseHz, MAX_FLASH_HZ) },
      },
    })
    super(new PlaneGeometry(width, height), material)
    this.name = 'led-panel'
  }

  get uniforms() {
    return this.material.uniforms
  }

  setSource(texture: Texture | null): void {
    this.material.uniforms.source!.value = texture
    this.material.uniforms.hasSource!.value = texture ? 1 : 0
  }

  set intensity(value: number) {
    this.material.uniforms.intensity!.value = value
  }
  get intensity(): number {
    return this.material.uniforms.intensity!.value
  }

  set chaseHz(value: number) {
    this.material.uniforms.chaseHz!.value = Math.min(value, MAX_FLASH_HZ)
  }

  update(elapsed: number): void {
    this.material.uniforms.time!.value = elapsed
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}

/** Columns a texture spans on a panel with `rows` rows when cells are square. */
export function ledColumnsFor(texture: Texture, rows: number): number {
  const image = texture.image as { width: number; height: number }
  return Math.round(image.width * (rows / image.height))
}

export interface MarqueeBulbsOptions {
  points: Vec3Like[]
  radius?: number
  color?: ColorRepresentation
  intensity?: number
  /** Minimum glow of an "off" bulb (filament never fully dark). */
  floor?: number
  chasePeriod?: number
  chaseHz?: number
  /** Add a soft additive halo card behind each bulb. */
  halo?: boolean
}

/** Instanced bulbs with a smooth incandescent chase. One draw call (+1 for halos). */
export class MarqueeBulbs extends Object3D {
  readonly bulbs: InstancedMesh
  readonly halos: InstancedMesh | null
  private readonly uniforms = {
    uTime: { value: 0 },
    uPeriod: { value: 4 },
    uHz: { value: 1 },
    uFloor: { value: 0.12 },
    uChase: { value: 1 },
  }

  constructor(options: MarqueeBulbsOptions) {
    super()
    const { points, radius = 0.03, color = palette.bulb, intensity = 6, floor = 0.12, chasePeriod = 4, chaseHz = 1, halo = true } = options
    this.name = 'marquee-bulbs'
    this.uniforms.uPeriod.value = chasePeriod
    this.uniforms.uHz.value = Math.min(chaseHz, MAX_FLASH_HZ)
    this.uniforms.uFloor.value = floor
    const count = points.length
    const index = new Float32Array(count)
    for (let i = 0; i < count; i += 1) index[i] = i

    const geometry = new SphereGeometry(radius, 16, 10)
    geometry.setAttribute('aIndex', new InstancedBufferAttribute(index, 1))
    const material: MeshStandardMaterial = led({ color, intensity, base: 0x2a2015 })
    const uniforms = this.uniforms
    const chase = /* glsl */ `
      attribute float aIndex;
      uniform float uTime; uniform float uPeriod; uniform float uHz; uniform float uFloor; uniform float uChase;
      varying float vGlow;
      float bulbGlow(float i) {
        float phase = fract(i / uPeriod - uTime * uHz);
        // Incandescent: quick warm-up, slower cool-down.
        float g = smoothstep(0.0, 0.12, phase) * (1.0 - smoothstep(0.3, 0.75, phase));
        return mix(1.0, mix(uFloor, 1.0, g), uChase);
      }`
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${chase}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = bulbGlow(aIndex);')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vGlow;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlow;')
    }
    material.customProgramCacheKey = () => 'marquee-bulb'
    this.bulbs = new InstancedMesh(geometry, material, count)
    const dummy = new Object3D()
    points.forEach((point, i) => {
      toVector3(point, dummy.position)
      dummy.updateMatrix()
      this.bulbs.setMatrixAt(i, dummy.matrix)
    })
    this.bulbs.instanceMatrix.needsUpdate = true
    this.bulbs.computeBoundingSphere()
    this.add(this.bulbs)

    this.halos = null
    if (halo) {
      const haloGeometry = new PlaneGeometry(radius * 9, radius * 9)
      haloGeometry.setAttribute('aIndex', new InstancedBufferAttribute(index, 1))
      const haloMaterial = new ShaderMaterial({
        name: 'bulb-halo',
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { ...uniforms, color: { value: new Color(color) }, strength: { value: intensity * 0.06 } },
        vertexShader: /* glsl */ `
          ${chase}
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vGlow = bulbGlow(aIndex);
            // Billboard: instance position + camera-facing quad.
            vec4 center = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            center.xy += position.xy;
            gl_Position = projectionMatrix * center;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 color; uniform float strength;
          varying vec2 vUv; varying float vGlow;
          void main() {
            float d = length(vUv - 0.5) * 2.0;
            float a = exp(-d * d * 7.0) * (1.0 - smoothstep(0.8, 1.0, d));
            gl_FragColor = vec4(color * strength * a * vGlow, 1.0);
          }`,
      })
      this.halos = new InstancedMesh(haloGeometry, haloMaterial, count)
      this.halos.instanceMatrix = this.bulbs.instanceMatrix
      this.halos.boundingSphere = this.bulbs.boundingSphere
      this.halos.userData.noContactShadow = true
      this.halos.renderOrder = 2
      this.add(this.halos)
    }
  }

  /** 0 = all steady on, 1 = full chase. */
  set chase(value: number) {
    this.uniforms.uChase.value = value
  }
  get chase(): number {
    return this.uniforms.uChase.value
  }
  set chaseHz(value: number) {
    this.uniforms.uHz.value = Math.min(value, MAX_FLASH_HZ)
  }

  update(elapsed: number): void {
    this.uniforms.uTime.value = elapsed
  }

  dispose(): void {
    this.bulbs.geometry.dispose()
    ;(this.bulbs.material as MeshStandardMaterial).dispose()
    this.bulbs.dispose()
    if (this.halos) {
      this.halos.geometry.dispose()
      ;(this.halos.material as ShaderMaterial).dispose()
    }
  }
}
