/**
 * Glow tube: an emissive tube along a curve with a draw-on head and an
 * energy pulse travelling along it. Bloom does the glow. Paylines, win
 * outlines, neon trims.
 *
 *   const line = new GlowTube({ points: [[-1, 0, 0], [0, 0.3, 0], [1, 0, 0]], color: palette.gold })
 *   gsap.to(line, { progress: 1, duration: 0.6 })   // draw on
 *   update(dt, t) { line.update(t) }
 */
import {
  AdditiveBlending,
  CatmullRomCurve3,
  Color,
  Mesh,
  ShaderMaterial,
  TubeGeometry,
  type ColorRepresentation,
  type Curve,
  type Vector3,
} from 'three'
import { toVector3, type Vec3Like } from '../core/camera'
import { palette } from '../look/palette'

export interface GlowTubeOptions {
  points?: Vec3Like[]
  curve?: Curve<Vector3>
  radius?: number
  color?: ColorRepresentation
  intensity?: number
  segments?: number
  closed?: boolean
  /** Initial draw-on progress 0..1 (default 1 = fully drawn). */
  progress?: number
  /** Additive blending (soft, see-through) instead of opaque. */
  additive?: boolean
}

export class GlowTube extends Mesh<TubeGeometry, ShaderMaterial> {
  private options: Required<Pick<GlowTubeOptions, 'radius' | 'segments' | 'closed'>>

  constructor(options: GlowTubeOptions = {}) {
    const { radius = 0.015, color = palette.gold, intensity = 4, segments = 128, closed = false, progress = 1, additive = true } = options
    const curve =
      options.curve ??
      curveFrom(
        options.points ?? [
          [0, 0, 0],
          [1, 0, 0],
        ],
        closed,
      )
    const material = new ShaderMaterial({
      name: 'glow-tube',
      transparent: additive,
      depthWrite: !additive,
      blending: additive ? AdditiveBlending : undefined,
      uniforms: {
        color: { value: new Color(color) },
        intensity: { value: intensity },
        progress: { value: progress },
        pulse: { value: 0 },
        pulseWidth: { value: 0.12 },
        time: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = mv.xyz;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        uniform float intensity;
        uniform float progress;
        uniform float pulse;
        uniform float pulseWidth;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        void main() {
          if (vUv.x > progress) discard;
          float facing = abs(dot(normalize(vNormalView), normalize(-vViewPos)));
          float core = 0.35 + 0.65 * pow(facing, 1.5);
          float head = smoothstep(progress - 0.06, progress, vUv.x) * step(progress, 0.999);
          float p = 1.0 - smoothstep(0.0, pulseWidth, abs(vUv.x - pulse));
          float energy = 1.0 + head * 2.0 + p * 1.5;
          vec3 c = mix(color, vec3(1.0), 0.25 * core * core) * intensity * core * energy;
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
    super(new TubeGeometry(curve, segments, radius, 10, closed), material)
    this.options = { radius, segments, closed }
    this.name = 'glow-tube'
    this.userData.noContactShadow = true
  }

  /** 0..1 draw-on amount. Animate with gsap. */
  get progress(): number {
    return this.material.uniforms.progress!.value
  }
  set progress(value: number) {
    this.material.uniforms.progress!.value = value
  }

  /** 0..1 position of the travelling energy pulse (set < 0 to hide). */
  get pulse(): number {
    return this.material.uniforms.pulse!.value
  }
  set pulse(value: number) {
    this.material.uniforms.pulse!.value = value
  }

  get intensity(): number {
    return this.material.uniforms.intensity!.value
  }
  set intensity(value: number) {
    this.material.uniforms.intensity!.value = value
  }

  setPoints(points: Vec3Like[]): void {
    this.geometry.dispose()
    this.geometry = new TubeGeometry(
      curveFrom(points, this.options.closed),
      this.options.segments,
      this.options.radius,
      10,
      this.options.closed,
    )
  }

  update(elapsed: number): void {
    this.material.uniforms.time!.value = elapsed
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}

function curveFrom(points: Vec3Like[], closed: boolean): CatmullRomCurve3 {
  return new CatmullRomCurve3(
    points.map((p) => toVector3(p)),
    closed,
    'centripetal',
  )
}
