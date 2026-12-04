/**
 * Light rig helpers. The recipe per room: one shadow-casting warm key from
 * above, a cool rim from behind, RectAreaLight accents; the environment does
 * the rest.
 *
 *   const key = keyLight(context.settings, { position: [1, 5, 2], target: [0, 0.8, 0] })
 *   scene.add(key, key.target)
 *   setQuality() { applyShadowQuality(key, context.settings) }
 */
import { Color, RectAreaLight, SpotLight, type ColorRepresentation } from 'three'
import { toVector3, type Vec3Like } from '../core/camera'
import type { QualitySettings } from '../core/types'
import { palette } from './palette'

export interface KeyLightOptions {
  position: Vec3Like
  target: Vec3Like
  color?: ColorRepresentation
  intensity?: number
  /** Cone half-angle, radians. */
  angle?: number
  penumbra?: number
  /** Shadow camera near/far around the subject. */
  near?: number
  far?: number
}

/** A soft spot key whose shadow map follows the tier (none on low). */
export function keyLight(settings: QualitySettings, options: KeyLightOptions): SpotLight {
  const { color = palette.keyWarm, intensity = 60, angle = 0.55, penumbra = 0.85, near = 0.5, far = 20 } = options
  const light = new SpotLight(new Color(color), intensity, 0, angle, penumbra, 2)
  light.name = 'key'
  toVector3(options.position, light.position)
  toVector3(options.target, light.target.position)
  light.shadow.camera.near = near
  light.shadow.camera.far = far
  light.shadow.bias = -0.0002
  light.shadow.normalBias = 0.02
  applyShadowQuality(light, settings)
  return light
}

export function applyShadowQuality(light: SpotLight, settings: QualitySettings): void {
  const size = settings.shadowMapSize
  light.castShadow = size > 0
  if (size > 0 && light.shadow.mapSize.x !== size) {
    light.shadow.mapSize.set(size, size)
    light.shadow.map?.dispose()
    light.shadow.map = null
  }
  light.shadow.radius = size >= 2048 ? 6 : 4
  light.shadow.blurSamples = size >= 2048 ? 16 : 8
}

/** A rectangular area accent (rim strip, softbox). Faces its target. */
export function areaLight(options: {
  position: Vec3Like
  target: Vec3Like
  width: number
  height: number
  color?: ColorRepresentation
  intensity?: number
}): RectAreaLight {
  const light = new RectAreaLight(new Color(options.color ?? palette.rimCool), options.intensity ?? 4, options.width, options.height)
  toVector3(options.position, light.position)
  light.lookAt(toVector3(options.target))
  return light
}
