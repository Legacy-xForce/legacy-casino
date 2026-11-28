/**
 * Explosion sparks and flashes for the tile grid: GPU-instanced camera-facing
 * streaks with analytic motion (one draw call). Unlike the engine's ParticleBurst,
 * every particle has its own origin, so one burst covers a whole cluster.
 *
 * Seekable: the shader reads `time` (seconds since the burst set started), which
 * the scene drives from its timeline. `load(bursts, seed)` lays out a new set.
 */
import {
  AdditiveBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three'
import { createRng } from '@/three/core'
import { color, palette } from '@/three/look'

export interface SparkBurst {
  origin: Vector3 | [number, number, number]
  /** Seconds after the set starts. */
  delay: number
  count: number
  speed?: [number, number]
  /** 'spark' streaks fly; 'flash' is one soft disc that blooms and fades. */
  kind?: 'spark' | 'flash' | 'ember'
  size?: number
  /** 0 = cyan-white, 1 = magenta, 2 = sunset amber. */
  tint?: number
}

const KIND = { spark: 0, flash: 1, ember: 2 } as const

export class Sparks extends Mesh<InstancedBufferGeometry, ShaderMaterial> {
  readonly capacity: number
  private readonly aOrigin: InstancedBufferAttribute
  private readonly aVel: InstancedBufferAttribute
  private readonly aMisc: InstancedBufferAttribute

  constructor(capacity = 900) {
    const geometry = new InstancedBufferGeometry()
    const quad = new PlaneGeometry(1, 1)
    geometry.index = quad.index
    geometry.setAttribute('position', quad.getAttribute('position'))
    geometry.setAttribute('uv', quad.getAttribute('uv'))
    const aOrigin = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    const aVel = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3)
    const aMisc = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
    geometry.setAttribute('aOrigin', aOrigin)
    geometry.setAttribute('aVel', aVel)
    geometry.setAttribute('aMisc', aMisc)
    geometry.instanceCount = 0
    const material = new ShaderMaterial({
      name: 'explosivo-sparks',
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uTime: { value: -1 },
        uGravity: { value: 2.6 },
        uTint0: { value: color(palette.studioCyan, 1).lerp(color(0xffffff, 1), 0.45) },
        uTint1: { value: color(palette.studioMagenta, 1) },
        uTint2: { value: color(palette.studioAmber, 1) },
        uStrength: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aOrigin; attribute vec3 aVel; attribute vec4 aMisc; // delay, size, life, kind + tint*4
        uniform float uTime; uniform float uGravity;
        varying vec2 vUv; varying float vAge; varying float vKind; varying float vTint;
        void main() {
          float kind = mod(aMisc.w, 4.0);
          vKind = kind;
          vTint = floor(aMisc.w / 4.0);
          float t = uTime - aMisc.x;
          float age = t / aMisc.z;
          vAge = age;
          vUv = uv;
          if (t < 0.0 || age > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float drag = kind < 0.5 ? 2.2 : 3.5;
          float e = exp(-drag * t);
          vec3 p = aOrigin + aVel * (1.0 - e) / drag;
          p.y -= (uGravity / drag) * (t - (1.0 - e) / drag) * (kind > 0.5 && kind < 1.5 ? 0.0 : 1.0);
          vec3 v = aVel * e - vec3(0.0, uGravity * (1.0 - e) / drag, 0.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vec3 vv = (modelViewMatrix * vec4(v, 0.0)).xyz;
          vec2 dir = length(vv.xy) > 1e-4 ? normalize(vv.xy) : vec2(1.0, 0.0);
          vec2 side = vec2(-dir.y, dir.x);
          float size = aMisc.y;
          vec2 offset;
          if (kind < 0.5) {
            float len = size * (1.0 + length(vv.xy) * 3.0) * (1.0 - age * 0.6);
            offset = dir * position.x * len + side * position.y * size * 0.35;
          } else if (kind < 1.5) {
            float grow = size * (0.4 + 1.2 * sqrt(age));
            offset = position.xy * grow;
          } else {
            offset = position.xy * size * (1.0 - age * 0.5);
          }
          mv.xy += offset;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTint0; uniform vec3 uTint1; uniform vec3 uTint2; uniform float uStrength;
        varying vec2 vUv; varying float vAge; varying float vKind; varying float vTint;
        void main() {
          vec2 q = vUv - 0.5;
          float d = length(q * 2.0);
          float soft = exp(-d * d * 4.0);
          vec3 tint = vTint < 0.5 ? uTint0 : vTint < 1.5 ? uTint1 : uTint2;
          vec3 c;
          if (vKind < 0.5) {
            // Hot white core cooling to the tint.
            c = mix(vec3(1.0, 0.95, 0.8), tint, smoothstep(0.0, 0.5, vAge)) * 6.0 * (1.0 - vAge);
          } else if (vKind < 1.5) {
            c = mix(vec3(1.0, 0.9, 0.62), tint, vAge) * 1.7 * pow(1.0 - vAge, 2.0);
          } else {
            c = tint * 2.2 * (1.0 - vAge) * (0.6 + 0.4 * sin(vAge * 18.0));
          }
          gl_FragColor = vec4(c * soft * uStrength, 1.0);
        }`,
    })
    super(geometry, material)
    quad.dispose()
    this.capacity = capacity
    this.aOrigin = aOrigin
    this.aVel = aVel
    this.aMisc = aMisc
    this.frustumCulled = false
    this.renderOrder = 10
    this.name = 'sparks'
    this.userData.noContactShadow = true
  }

  /** Seconds since the set started (drive from a timeline). Negative hides everything. */
  get time(): number {
    return this.material.uniforms.uTime!.value
  }
  set time(value: number) {
    this.material.uniforms.uTime!.value = value
  }

  /** Lay out a new set of bursts. Cosmetic randomness comes from `seed`. */
  load(bursts: SparkBurst[], seed: string, scale = 1): void {
    const rng = createRng(seed)
    let n = 0
    const origin = this.aOrigin.array as Float32Array
    const vel = this.aVel.array as Float32Array
    const misc = this.aMisc.array as Float32Array
    for (const burst of bursts) {
      const kind = burst.kind ?? 'spark'
      const count = kind === 'flash' ? 1 : Math.max(1, Math.round(burst.count * scale))
      const [ox, oy, oz] = Array.isArray(burst.origin) ? burst.origin : [burst.origin.x, burst.origin.y, burst.origin.z]
      const [s0, s1] = burst.speed ?? [0.6, 1.6]
      for (let i = 0; i < count && n < this.capacity; i += 1, n += 1) {
        origin[n * 3] = ox + rng.range(-0.03, 0.03)
        origin[n * 3 + 1] = oy + rng.range(-0.03, 0.03)
        origin[n * 3 + 2] = oz
        const a = rng.range(0, Math.PI * 2)
        const up = rng.range(-0.3, 1)
        const speed = kind === 'flash' ? 0 : rng.range(s0, s1)
        vel[n * 3] = Math.cos(a) * speed
        vel[n * 3 + 1] = Math.sin(a) * speed + up * speed * 0.5
        vel[n * 3 + 2] = rng.range(0.2, 1) * speed * 0.6
        misc[n * 4] = burst.delay + (kind === 'flash' ? 0 : rng.range(0, 0.06))
        misc[n * 4 + 1] = (burst.size ?? (kind === 'flash' ? 0.3 : kind === 'ember' ? 0.022 : 0.014)) * (kind === 'flash' ? 1 : rng.range(0.6, 1.3))
        misc[n * 4 + 2] = kind === 'flash' ? 0.42 : kind === 'ember' ? rng.range(0.9, 1.6) : rng.range(0.45, 0.9)
        misc[n * 4 + 3] = KIND[kind] + (burst.tint ?? 0) * 4
      }
    }
    this.geometry.instanceCount = n
    this.aOrigin.needsUpdate = true
    this.aVel.needsUpdate = true
    this.aMisc.needsUpdate = true
    this.time = -1
  }

  reset(): void {
    this.geometry.instanceCount = 0
    this.time = -1
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}
