/**
 * Volumetric-looking light beam: an open additive cone, brightest along its
 * axis and near the source, with slowly drifting dust. No real volumetrics.
 *
 *   const beam = new LightBeam({ length: 4, radius: 0.9, color: palette.keyWarm })
 *   beam.aim([0, 4, 0], [0, 0, 0])
 *   scene.add(beam)
 *   update(dt, t) { beam.update(t) }
 */
import { CylinderGeometry, Color, DoubleSide, AdditiveBlending, Mesh, ShaderMaterial, Vector3, type ColorRepresentation } from 'three'
import { toVector3, type Vec3Like } from '../core/camera'
import { noise } from '../look/textures'
import { palette } from '../look/palette'

export interface LightBeamOptions {
  length?: number
  /** Radius at the far end. */
  radius?: number
  /** Radius at the source. */
  sourceRadius?: number
  color?: ColorRepresentation
  intensity?: number
  /** 0..1 amount of drifting dust breakup. */
  dust?: number
}

export class LightBeam extends Mesh<CylinderGeometry, ShaderMaterial> {
  readonly length: number

  constructor(options: LightBeamOptions = {}) {
    const { length = 4, radius = 0.8, sourceRadius = 0.06, color = palette.keyWarm, intensity = 0.35, dust = 0.5 } = options
    // Apex at the origin, pointing down -Y.
    const geometry = new CylinderGeometry(sourceRadius, radius, length, 64, 24, true).translate(0, -length / 2, 0)
    const material = new ShaderMaterial({
      name: 'light-beam',
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: {
        color: { value: new Color(color) },
        intensity: { value: intensity },
        length: { value: length },
        time: { value: 0 },
        dust: { value: dust },
        noiseMap: { value: noise() },
      },
      vertexShader: /* glsl */ `
        uniform float length;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        varying float vAlong;
        varying vec2 vUv;
        void main() {
          vAlong = clamp(-position.y / length, 0.0, 1.0);
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = mv.xyz;
          vNormalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        uniform float intensity;
        uniform float time;
        uniform float dust;
        uniform sampler2D noiseMap;
        varying vec3 vNormalView;
        varying vec3 vViewPos;
        varying float vAlong;
        varying vec2 vUv;
        void main() {
          vec3 n = normalize(vNormalView);
          vec3 v = normalize(-vViewPos);
          // Facing the viewer = looking through the core; grazing = thin edge.
          float facing = abs(dot(n, v));
          float core = pow(facing, 2.2);
          float along = pow(1.0 - vAlong, 1.4) * smoothstep(0.0, 0.08, vAlong) * (1.0 - smoothstep(0.82, 1.0, vAlong));
          float d1 = texture2D(noiseMap, vec2(vUv.x * 2.0 + time * 0.01, vAlong * 1.5 - time * 0.03)).r;
          float d2 = texture2D(noiseMap, vec2(vUv.x * 5.0 - time * 0.02, vAlong * 3.0 - time * 0.05)).r;
          float breakup = mix(1.0, 0.55 + 0.9 * d1 * d2, dust);
          gl_FragColor = vec4(color * intensity * core * along * breakup, 1.0);
        }`,
    })
    super(geometry, material)
    this.length = length
    this.name = 'light-beam'
    this.renderOrder = 3
    this.frustumCulled = false
    this.userData.noContactShadow = true
  }

  /** Place the apex at `from`, pointing at `to`. */
  aim(from: Vec3Like, to: Vec3Like): this {
    const a = toVector3(from)
    const b = toVector3(to)
    this.position.copy(a)
    const dir = b.sub(a).normalize()
    this.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), dir)
    return this
  }

  set intensity(value: number) {
    this.material.uniforms.intensity!.value = value
  }
  get intensity(): number {
    return this.material.uniforms.intensity!.value
  }

  update(elapsed: number): void {
    this.material.uniforms.time!.value = elapsed
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}
