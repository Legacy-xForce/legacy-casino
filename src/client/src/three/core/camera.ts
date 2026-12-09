/**
 * Camera rig: a base pose (position + target + fov) with smooth gsap moves,
 * plus a subtle idle parallax from the pointer and a slow breathing sway on top.
 *
 *   const rig = new CameraRig(camera, context)
 *   rig.set({ position: [0, 1.6, 4], target: [0, 1, 0], fov: 32 })
 *   await rig.moveTo({ position: [0, 1.4, 3], target: [0, 1.1, 0] }, { duration: 1.2, signal })
 *   update(dt, t) { rig.update(dt, t) }
 *
 * With reduced motion, moves jump and parallax/sway are off.
 */
import gsap from 'gsap'
import { MathUtils, Vector3, type PerspectiveCamera } from 'three'
import type { StageContext } from './types'

export type Vec3Like = Vector3 | readonly [number, number, number] | { x: number; y: number; z: number }

export interface CameraPose {
  position: Vec3Like
  target: Vec3Like
  fov?: number
}

export interface MoveOptions {
  duration?: number
  ease?: string
  signal?: AbortSignal
}

export function toVector3(value: Vec3Like, out = new Vector3()): Vector3 {
  if (Array.isArray(value)) return out.set(value[0]!, value[1]!, value[2]!)
  const v = value as { x: number; y: number; z: number }
  return out.set(v.x, v.y, v.z)
}

const right = new Vector3()
const up = new Vector3()
const offset = new Vector3()
const WORLD_UP = new Vector3(0, 1, 0)

export class CameraRig {
  readonly position = new Vector3(0, 1.5, 5)
  readonly target = new Vector3(0, 1, 0)
  fov: number
  /** Parallax strength as a fraction of the target distance. */
  parallax = 0.035
  /** Breathing sway amplitude as a fraction of the target distance. */
  sway = 0.006
  private pointer = { x: 0, y: 0 }
  private tween: gsap.core.Timeline | null = null

  constructor(
    readonly camera: PerspectiveCamera,
    private readonly context?: Pick<StageContext, 'pointer' | 'reducedMotion' | 'keepAwake'>,
  ) {
    this.fov = camera.fov
  }

  get still(): boolean {
    return !!this.context?.reducedMotion
  }

  /** Jump to a pose (no animation). */
  set(pose: CameraPose): void {
    this.tween?.kill()
    this.tween = null
    toVector3(pose.position, this.position)
    toVector3(pose.target, this.target)
    if (pose.fov !== undefined) this.fov = pose.fov
    this.apply(0)
  }

  /** Ease to a pose. Resolves on completion or abort (stays where it got to). */
  moveTo(pose: CameraPose, options: MoveOptions = {}): Promise<void> {
    const { duration = 1.2, ease = 'power2.inOut', signal } = options
    if (this.still || duration <= 0) {
      this.set(pose)
      return Promise.resolve()
    }
    this.tween?.kill()
    const to = toVector3(pose.position)
    const target = toVector3(pose.target)
    const release = this.context?.keepAwake()
    return new Promise((resolve) => {
      const done = () => {
        release?.()
        signal?.removeEventListener('abort', abort)
        resolve()
      }
      const abort = () => {
        this.tween?.kill()
        done()
      }
      if (signal?.aborted) return abort()
      signal?.addEventListener('abort', abort, { once: true })
      const tl = gsap.timeline({ onComplete: done })
      tl.to(this.position, { x: to.x, y: to.y, z: to.z, duration, ease }, 0)
      tl.to(this.target, { x: target.x, y: target.y, z: target.z, duration, ease }, 0)
      if (pose.fov !== undefined) tl.to(this, { fov: pose.fov, duration, ease }, 0)
      this.tween = tl
    })
  }

  /** Call every frame from the scene's update. */
  update(dt: number, elapsed: number): void {
    const p = this.context?.pointer ?? { x: 0, y: 0 }
    const k = dt > 0 ? 1 - Math.exp(-dt * 3) : 1
    this.pointer.x += (p.x - this.pointer.x) * k
    this.pointer.y += (p.y - this.pointer.y) * k
    this.apply(elapsed)
  }

  private apply(elapsed: number): void {
    const camera = this.camera
    camera.position.copy(this.position)
    if (!this.still) {
      offset.subVectors(this.position, this.target)
      const distance = offset.length()
      right.crossVectors(WORLD_UP, offset).normalize()
      up.crossVectors(offset, right).normalize()
      const px = this.pointer.x * this.parallax + Math.sin(elapsed * 0.31) * this.sway
      const py = this.pointer.y * this.parallax * 0.6 + Math.sin(elapsed * 0.23 + 1.3) * this.sway * 0.7
      camera.position.addScaledVector(right, px * distance).addScaledVector(up, py * distance)
    }
    camera.lookAt(this.target)
    if (Math.abs(camera.fov - this.fov) > 1e-4) {
      camera.fov = this.fov
      camera.updateProjectionMatrix()
    }
  }

  dispose(): void {
    this.tween?.kill()
    this.tween = null
  }
}

/**
 * Distance at which a width × height rectangle fills the view with a margin
 * (0.1 = 10% padding). Use in layout() to frame for portrait and landscape.
 */
export function fitDistance(width: number, height: number, fovDeg: number, aspect: number, margin = 0.08): number {
  const vFov = MathUtils.degToRad(fovDeg)
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect)
  const byHeight = (height * (1 + margin)) / 2 / Math.tan(vFov / 2)
  const byWidth = (width * (1 + margin)) / 2 / Math.tan(hFov / 2)
  return Math.max(byHeight, byWidth)
}
