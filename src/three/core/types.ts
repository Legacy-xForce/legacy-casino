/**
 * Contract between the 3D engine (src/three/core, src/three/look) and the game
 * scenes (src/three/games/*). The engine owner may ADD to these types; changing
 * or removing a member breaks other code.
 */
import type { PerspectiveCamera, Scene, Vector3, WebGLRenderer, Texture } from 'three'
import type { PlayOptions } from '@/shared/stage'

export type QualityTier = 'high' | 'medium' | 'low'

export interface Viewport {
  width: number
  height: number
  pixelRatio: number
  portrait: boolean
}

/** A named 3D point projected to screen space so HTML can be pinned to it. */
export interface Anchor {
  id: string
  /** CSS pixels relative to the stage. */
  x: number
  y: number
  visible: boolean
}

export interface StageContext {
  renderer: WebGLRenderer
  quality: QualityTier
  reducedMotion: boolean
  viewport: Viewport
  /** PMREM-filtered environment for a named room preset (see look/environment). */
  environment(preset: EnvironmentPreset): Texture
  /** Report world positions that the DOM overlay should follow. Call from update(). */
  setAnchors(anchors: { id: string; position: Vector3 }[]): void
  /** Send a one-off cue to the DOM overlay, e.g. { type: 'big-win' }. */
  emit(cue: { type: string; [key: string]: unknown }): void
  /** Ask for a full-rate frame loop while something is moving. Returns a release function. */
  keepAwake(): () => void
  // ---- Added by the engine (M1) ----
  /** Budgets for the current tier (pixel ratio, AO, reflection size, shadow map size...). */
  readonly settings: QualitySettings
  /** Smoothed pointer over the stage, -1..1 on both axes (y up). 0,0 when idle or reduced motion. */
  readonly pointer: { readonly x: number; readonly y: number }
  /** Seconds when the clock is frozen (lab ?t=), otherwise null. Scenes should be elapsed-driven then. */
  readonly frozenTime: number | null
  /** Render one frame soon even while idle (e.g. after changing a material). */
  invalidate(): void
}

/** Per-tier budgets. See src/three/core/quality.ts for the values. */
export interface QualitySettings {
  tier: QualityTier
  maxPixelRatio: number
  /** Screen-space ambient occlusion: off, half or full resolution. */
  ao: 'off' | 'half' | 'full'
  depthOfField: boolean
  /** Mip levels of the bloom blur (fewer = cheaper, tighter glow). */
  bloomLevels: number
  /** Planar reflection target size in px. 0 = no realtime reflection (environment only). */
  reflectionSize: number
  /** Shadow map size of the key light. 0 = contact shadows only. */
  shadowMapSize: number
  /** Contact shadow render target size in px. */
  contactShadowSize: number
  smaa: boolean
  /** Multiply particle counts by this. */
  particleScale: number
  /** Target frame time in ms the resolution scaler tries to hold while animating. */
  targetFrameMs: number
}

export type ToneMappingName = 'agx' | 'aces' | 'neutral'

export type EnvironmentPreset = 'slots' | 'table' | 'studio'

export interface PostSettings {
  exposure?: number
  bloomIntensity?: number
  bloomThreshold?: number
  /** World units. Omit to disable depth of field for this scene. */
  focusDistance?: number
  aoRadius?: number
  aoIntensity?: number
  vignette?: number
  // ---- Added by the engine (M1) ----
  /** World units around focusDistance that stay sharp. Default 1.5. */
  focusRange?: number
  /** Bokeh size multiplier. Default 1.5. */
  bokehScale?: number
  /** Bloom spread 0..1. Default 0.7. */
  bloomRadius?: number
  /** Film grain opacity 0..1. Default 0.035. */
  grain?: number
  /** Saturation multiplier after tone mapping, 1 = unchanged. */
  saturation?: number
  /** Contrast multiplier after tone mapping, 1 = unchanged. */
  contrast?: number
  /** Override the engine's tone mapping (lab comparisons). */
  toneMapping?: ToneMappingName
}

export interface GameScene<Snapshot = unknown, Event = unknown> {
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  /** Read every frame, so a scene may animate these (e.g. a bloom pulse on a win). */
  readonly post: PostSettings
  /** Build meshes and load textures. Report 0..1 progress. */
  load(onProgress: (fraction: number) => void): Promise<void>
  /** Jump to this state with no animation. */
  sync(snapshot: Snapshot): void
  /** Animate one event. Must honour options.signal and options.startOffsetMs. */
  play(event: Event, options: PlayOptions): Promise<void>
  /** Called each rendered frame. dt and elapsed are seconds. */
  update(dt: number, elapsed: number): void
  /** Choose and frame the camera for this viewport. */
  layout(viewport: Viewport): void
  setQuality(tier: QualityTier): void
  /**
   * Set when `play` itself honours reduced motion (jumps to the result and holds briefly).
   * The director then calls it instead of cross-fading to `sync` on every event.
   */
  readonly ownsReducedMotion?: boolean
  /** A pickable object was tapped; scenes set object.userData.pickId. Optional. */
  onPick?(pickId: string): void
  dispose(): void
}

export type GameSceneFactory<Snapshot = unknown, Event = unknown> = (context: StageContext) => GameScene<Snapshot, Event>
