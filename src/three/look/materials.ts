/**
 * The material library. Every function returns a NEW material the caller owns
 * (dispose it, or let disposeObject do it). Textures come from look/textures
 * and are shared, which is safe.
 *
 *   const body = materials.lacquer()
 *   const trim = materials.brass({ brushed: 'linear', repeat: 2 })
 *   const top  = materials.felt({ color: palette.felt, repeat: 6 })
 */
import {
  AdditiveBlending,
  Color,
  CustomBlending,
  DoubleSide,
  FrontSide,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Vector2,
  type ColorRepresentation,
} from 'three'
import { palette } from './palette'
import * as tex from './textures'

interface Base {
  color?: ColorRepresentation
  /** Texture repeat for tiling maps. */
  repeat?: number
}

/**
 * Black piano lacquer (or any glossy enamel when given a colour): a rough-ish
 * dark base under a mirror clearcoat with faint fingerprints and smudges.
 */
export function lacquer(options: Base & { clearcoatRoughness?: number; smudge?: number } = {}): MeshPhysicalMaterial {
  const { color = palette.lacquer, repeat = 1, clearcoatRoughness = 0.06, smudge = 1 } = options
  const material = new MeshPhysicalMaterial({
    name: 'lacquer',
    color,
    roughness: 0.45,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: clearcoatRoughness,
    // The pigment layer is nearly matte black; the clearcoat does the reflecting.
    specularIntensity: 0.15,
    envMapIntensity: 1,
  })
  if (smudge > 0) {
    material.clearcoatRoughnessMap = tex.tiled(tex.smudges(), repeat)
    // Map is ~0.25 on clean areas: scale so clean areas hit the requested value.
    material.clearcoatRoughness = Math.min(1, (clearcoatRoughness / 0.25) * smudge)
  }
  return material
}

/**
 * Brushed brass (metalness 1, anisotropic). `brushed: 'linear'` streaks along
 * U; `'radial'` brushes in circles for disc faces whose UVs span the unit square.
 */
export function brass(
  options: Base & { brushed?: 'linear' | 'radial' | 'none'; roughness?: number; anisotropy?: number; rotation?: number } = {},
): MeshPhysicalMaterial {
  const { color = palette.brass, repeat = 1, brushed = 'linear', roughness = 0.38, anisotropy = 0.75, rotation = 0 } = options
  const material = new MeshPhysicalMaterial({
    name: 'brass',
    color,
    metalness: 1,
    roughness,
    envMapIntensity: 1,
  })
  if (brushed === 'linear') {
    material.anisotropy = anisotropy
    material.anisotropyRotation = rotation
    material.roughnessMap = tex.tiled(tex.brushedRoughness(), repeat)
  } else if (brushed === 'radial') {
    material.anisotropy = anisotropy
    material.anisotropyMap = tex.radialBrushDirection()
    material.roughnessMap = tex.radialBrushRoughness()
  }
  return material
}

/** Polished brass/gold for small shiny parts (coins, pegs, studs). */
export function polishedBrass(options: Base & { roughness?: number } = {}): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    name: 'polished-brass',
    color: options.color ?? palette.brassPale,
    metalness: 1,
    roughness: options.roughness ?? 0.16,
    clearcoat: 0.4,
    clearcoatRoughness: 0.08,
  })
}

/** Chrome: near-perfect mirror. */
export function chrome(options: Base & { roughness?: number } = {}): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    name: 'chrome',
    color: options.color ?? palette.chrome,
    metalness: 1,
    roughness: options.roughness ?? 0.04,
  })
}

/** Casino felt: matte, fibre normal map, sheen at grazing angles. */
export function felt(options: Base & { sheen?: number } = {}): MeshPhysicalMaterial {
  const { color = palette.felt, repeat = 4, sheen = 0.6 } = options
  const base = new Color(color)
  const material = new MeshPhysicalMaterial({
    name: 'felt',
    color: base,
    map: tex.tiled(tex.feltMottle(), Math.max(1, repeat / 4)),
    roughness: 0.92,
    metalness: 0,
    sheen,
    sheenRoughness: 0.7,
    sheenColor: base.clone().multiplyScalar(1.6).lerp(new Color(0xffffff), 0.06),
    normalMap: tex.tiled(tex.feltNormal(), repeat),
    normalScale: new Vector2(0.45, 0.45),
    specularIntensity: 0.25,
    envMapIntensity: 0.7,
  })
  return material
}

/** Oxblood leather rail: pebble grain, soft sheen, a little clearcoat wear. */
export function leather(options: Base = {}): MeshPhysicalMaterial {
  const { color = palette.leather, repeat = 3 } = options
  return new MeshPhysicalMaterial({
    name: 'leather',
    color,
    roughness: 1,
    roughnessMap: tex.tiled(tex.leatherRoughness(), repeat),
    normalMap: tex.tiled(tex.leatherNormal(), repeat),
    normalScale: new Vector2(0.6, 0.6),
    clearcoat: 0.15,
    clearcoatRoughness: 0.4,
    sheen: 0.25,
    sheenRoughness: 0.6,
    sheenColor: new Color(color).lerp(new Color(0xffffff), 0.12),
    specularIntensity: 0.35,
  })
}

/**
 * Smoked glass WITHOUT transmission: tinted see-through body with full-strength
 * reflections (premultiplied output, so reflections are not faded by opacity).
 */
export function smokedGlass(options: Base & { opacity?: number; tint?: ColorRepresentation } = {}): MeshPhysicalMaterial {
  const { color = palette.smoke, opacity = 0.35, repeat = 1 } = options
  const material = new MeshPhysicalMaterial({
    name: 'smoked-glass',
    color,
    metalness: 0,
    roughness: 0.6,
    roughnessMap: tex.tiled(tex.smudges(), repeat),
    ior: 1.5,
    specularIntensity: 1,
    transparent: true,
    opacity,
    depthWrite: false,
    side: FrontSide,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  })
  material.onBeforeCompile = (shader) => {
    // Premultiply only the diffuse body; keep reflections at full strength.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `gl_FragColor = vec4( totalDiffuse * diffuseColor.a + ( outgoingLight - totalDiffuse ), diffuseColor.a );`,
    )
  }
  material.customProgramCacheKey = () => 'smoked-glass'
  return material
}

/** Emissive LED / bulb: bright enough to cross the bloom threshold. */
export function led(options: { color?: ColorRepresentation; intensity?: number; base?: ColorRepresentation } = {}): MeshStandardMaterial {
  const { color = palette.ledWhite, intensity = 4, base = 0x111111 } = options
  return new MeshStandardMaterial({
    name: 'led',
    color: base,
    roughness: 0.3,
    metalness: 0,
    emissive: color,
    emissiveIntensity: intensity,
  })
}

/** Unlit additive glow (halos, flares, cheap light cards). */
export function glow(options: { color?: ColorRepresentation; intensity?: number; opacity?: number } = {}): MeshBasicMaterial {
  const { color = palette.bulb, intensity = 2, opacity = 1 } = options
  return new MeshBasicMaterial({
    name: 'glow',
    color: new Color(color).multiplyScalar(intensity),
    transparent: true,
    opacity,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  })
}

/** Painted wall / matte backdrop. */
export function matte(options: Base & { roughness?: number } = {}): MeshStandardMaterial {
  return new MeshStandardMaterial({
    name: 'matte',
    color: options.color ?? palette.wall,
    roughness: options.roughness ?? 0.85,
    metalness: 0,
  })
}

export const materials = { lacquer, brass, polishedBrass, chrome, felt, leather, smokedGlass, led, glow, matte }
