/**
 * GPU instanced bursts: coins and confetti. One draw call per burst; all
 * motion is computed in the vertex shader from per-instance launch data, so a
 * burst costs nothing on the CPU after emit() and is fully seekable/deterministic.
 *
 *   const coins = new ParticleBurst({ kind: 'coins', count: 120 * context.settings.particleScale })
 *   scene.add(coins)
 *   coins.emit({ origin: [0, 1, 0], seed: round.id, time: elapsed })
 *   update(dt, elapsed) { coins.update(elapsed) }
 *
 * Shading is the real material library (brass coins reflect the room; foil
 * confetti catches the light), with the vertex chunks patched.
 */
import {
  CylinderGeometry,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  Color,
  type BufferGeometry,
  type Material,
  type MeshPhysicalMaterial,
} from 'three'
import { createRng } from '../core/rng'
import { toVector3, type Vec3Like } from '../core/camera'
import { celebration } from '../look/palette'
import { polishedBrass } from '../look/materials'

export type BurstKind = 'coins' | 'confetti'

export interface ParticleBurstOptions {
  kind: BurstKind
  /** Instance capacity. Multiply by context.settings.particleScale. */
  count?: number
  /** Optional replacement material (MeshStandard/Physical); it gets patched. */
  material?: MeshStandardMaterial | MeshPhysicalMaterial
}

export interface EmitOptions {
  origin: Vec3Like
  /** Launch direction (default straight up). */
  direction?: Vec3Like
  /** Cone half-angle in radians. */
  spread?: number
  /** Launch speed range, world units per second. */
  speed?: [number, number]
  /** Particle size range, world units. */
  size?: [number, number]
  /** Seconds each particle lives (fades/shrinks out at the end). */
  life?: number
  /** Emission spread over time, seconds (0 = all at once). */
  stagger?: number
  gravity?: number
  /** Air drag (higher = floatier; confetti ~2, coins ~0.2). */
  drag?: number
  /** Use only this many instances (default: all). */
  count?: number
  /** Cosmetic seed: same seed, same burst on every client. */
  seed?: string | number
  /** Scene time (seconds) at which the burst starts: pass `elapsed`. */
  time: number
}

const DEFAULTS: Record<BurstKind, Omit<EmitOptions, 'origin' | 'time'>> = {
  coins: { spread: 0.55, speed: [3.2, 6.2], size: [0.07, 0.1], life: 2.8, stagger: 0.25, gravity: 7, drag: 0.25 },
  confetti: { spread: 0.8, speed: [3.5, 7.5], size: [0.035, 0.06], life: 4.2, stagger: 0.15, gravity: 4.5, drag: 1.8 },
}

const vertexCommon = /* glsl */ `
  attribute vec3 aVel;
  attribute vec4 aSpin;   // xyz axis, w angular speed
  attribute vec4 aMisc;   // x delay, y size, z drag, w phase
  uniform float uTime;
  uniform float uLife;
  uniform float uGravity;
  uniform vec3 uOrigin;
  uniform float uFlutter;
  vec3 burstRotate(vec3 v, vec3 axis, float angle) {
    float c = cos(angle); float s = sin(angle);
    return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
  }
  float burstT() { return uTime - aMisc.x; }
  float burstAngle() { return aSpin.w * max(burstT(), 0.0) + aMisc.w; }
`

function patch(material: Material, uniforms: Record<string, { value: unknown }>, flutter: boolean): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vertexCommon}`)
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        objectNormal = burstRotate(objectNormal, aSpin.xyz, burstAngle());`,
      )
      .replace(
        '#include <begin_vertex>',
        `float bt = max(burstT(), 0.0);
        float k = aMisc.z;
        float e = exp(-k * bt);
        vec3 disp = aVel * (1.0 - e) / k;
        disp.y -= (uGravity / k) * (bt - (1.0 - e) / k);
        ${flutter ? 'disp.x += sin(bt * 4.0 + aMisc.w * 6.0) * uFlutter * min(bt, 1.0); disp.z += cos(bt * 3.3 + aMisc.w * 4.0) * uFlutter * min(bt, 1.0);' : ''}
        float lifeK = bt / uLife;
        float born = step(0.0, burstT());
        float s = aMisc.y * born * smoothstep(0.0, 0.06, bt) * (1.0 - smoothstep(0.7, 1.0, lifeK));
        vec3 transformed = burstRotate(position * s, aSpin.xyz, burstAngle()) + uOrigin + disp;`,
      )
  }
  material.customProgramCacheKey = () => `particle-burst-${flutter ? 'f' : 'c'}`
}

export class ParticleBurst extends Mesh<InstancedBufferGeometry, Material> {
  readonly kind: BurstKind
  readonly capacity: number
  private readonly uniforms = {
    uTime: { value: -1 },
    uLife: { value: 3 },
    uGravity: { value: 6 },
    uOrigin: { value: new Vector3() },
    uFlutter: { value: 0.35 },
  }
  private start = -Infinity
  private duration = 0
  private readonly ownsMaterial: boolean

  constructor(options: ParticleBurstOptions) {
    const kind = options.kind
    const capacity = Math.max(1, Math.round(options.count ?? (kind === 'coins' ? 120 : 360)))
    const base: BufferGeometry =
      kind === 'coins' ? new CylinderGeometry(0.5, 0.5, 0.09, 24, 1).rotateX(Math.PI / 2) : new PlaneGeometry(1, 0.6)
    const geometry = new InstancedBufferGeometry()
    geometry.index = base.index
    for (const [name, attribute] of Object.entries(base.attributes)) geometry.setAttribute(name, attribute)
    geometry.setAttribute('aVel', new InstancedBufferAttribute(new Float32Array(capacity * 3), 3))
    geometry.setAttribute('aSpin', new InstancedBufferAttribute(new Float32Array(capacity * 4), 4))
    geometry.setAttribute('aMisc', new InstancedBufferAttribute(new Float32Array(capacity * 4), 4))
    if (kind === 'confetti') geometry.setAttribute('color', new InstancedBufferAttribute(new Float32Array(capacity * 3), 3))
    geometry.instanceCount = 0
    base.dispose = () => {} // attributes now belong to the instanced geometry

    const material =
      options.material ??
      (kind === 'coins'
        ? polishedBrass({ roughness: 0.22 })
        : new MeshStandardMaterial({ name: 'confetti-foil', vertexColors: true, metalness: 0.55, roughness: 0.32, side: DoubleSide }))
    super(geometry, material)
    this.ownsMaterial = !options.material
    this.kind = kind
    this.capacity = capacity
    this.name = `burst-${kind}`
    this.frustumCulled = false
    this.castShadow = false
    this.receiveShadow = false
    this.userData.noContactShadow = true
    this.visible = false
    patch(material, this.uniforms, kind === 'confetti')
  }

  /** True while particles are in flight. */
  get active(): boolean {
    return this.visible
  }

  emit(options: EmitOptions): void {
    const o = { ...DEFAULTS[this.kind], ...options }
    const count = Math.min(this.capacity, Math.max(0, Math.round(o.count ?? this.capacity)))
    const rng = createRng(o.seed ?? `${this.kind}:${o.time}`)
    const direction = toVector3(o.direction ?? [0, 1, 0]).normalize()
    const tangent = new Vector3(1, 0, 0)
    if (Math.abs(direction.x) > 0.9) tangent.set(0, 0, 1)
    const bitangent = new Vector3().crossVectors(direction, tangent).normalize()
    tangent.crossVectors(bitangent, direction).normalize()
    const vel = this.geometry.getAttribute('aVel') as InstancedBufferAttribute
    const spin = this.geometry.getAttribute('aSpin') as InstancedBufferAttribute
    const misc = this.geometry.getAttribute('aMisc') as InstancedBufferAttribute
    const colors = this.geometry.getAttribute('color') as InstancedBufferAttribute | undefined
    const v = new Vector3()
    const axis = new Vector3()
    const tint = new Color()
    const [s0, s1] = o.speed!
    const [z0, z1] = o.size!
    for (let i = 0; i < count; i += 1) {
      // Uniform direction within the cone.
      const cosTheta = 1 - rng.next() * (1 - Math.cos(o.spread!))
      const sinTheta = Math.sqrt(1 - cosTheta * cosTheta)
      const phi = rng.range(0, Math.PI * 2)
      v.copy(direction)
        .multiplyScalar(cosTheta)
        .addScaledVector(tangent, sinTheta * Math.cos(phi))
        .addScaledVector(bitangent, sinTheta * Math.sin(phi))
        .multiplyScalar(rng.range(s0, s1))
      vel.setXYZ(i, v.x, v.y, v.z)
      axis.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize()
      spin.setXYZW(i, axis.x, axis.y, axis.z, rng.range(4, 14) * rng.sign())
      misc.setXYZW(
        i,
        rng.range(0, o.stagger!),
        rng.range(z0, z1),
        Math.max(0.05, o.drag! * rng.range(0.8, 1.25)),
        rng.range(0, Math.PI * 2),
      )
      if (colors) {
        tint.set(rng.pick(celebration))
        colors.setXYZ(i, tint.r, tint.g, tint.b)
      }
    }
    vel.needsUpdate = true
    spin.needsUpdate = true
    misc.needsUpdate = true
    if (colors) colors.needsUpdate = true
    this.geometry.instanceCount = count
    toVector3(o.origin, this.uniforms.uOrigin.value)
    this.uniforms.uLife.value = o.life!
    this.uniforms.uGravity.value = o.gravity!
    this.start = o.time
    this.duration = o.life! + o.stagger!
    this.update(o.time)
  }

  /** Call every frame with the scene's elapsed time. */
  update(elapsed: number): void {
    const t = elapsed - this.start
    this.uniforms.uTime.value = t
    this.visible = t >= 0 && t <= this.duration && this.geometry.instanceCount > 0
  }

  /** Stop and hide immediately (e.g. on sync). */
  stop(): void {
    this.start = -Infinity
    this.visible = false
  }

  dispose(): void {
    this.geometry.dispose()
    if (this.ownsMaterial) this.material.dispose()
  }
}
