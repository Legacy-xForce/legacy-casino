/**
 * Post-processing, one chain for every scene, driven by scene.post each frame:
 *
 *   render (HDR, half float) → N8AO → [depth of field] → bloom (threshold:
 *   only emissives) → exposure → tone mapping → grade (saturation/contrast,
 *   vignette, grain) → SMAA → sRGB
 *
 * Tier decides what exists: low has no AO, no DoF and no SMAA.
 *
 * Tone mapping: AgX is the default. Compared in /lab against ACES Filmic: ACES
 * gives more contrast out of the box but skews saturated emissives (amber
 * bulbs go yellow-white, red goes orange, blue goes violet) and clips the
 * brass highlights. AgX keeps the brass hue all the way into the highlight and
 * rolls bulbs off to warm white, which is what a real lamp looks like; the
 * contrast it lacks is put back with the grade's contrast. Neutral is kept for
 * comparison.
 */
import { HalfFloatType, Uniform, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three'
import {
  BlendFunction,
  BloomEffect,
  DepthOfFieldEffect,
  EdgeDetectionMode,
  Effect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing'
import { N8AOPostPass } from 'n8ao'
import type { PostSettings, QualitySettings, ToneMappingName } from '../core/types'

export const DEFAULT_POST: Required<Omit<PostSettings, 'focusDistance' | 'toneMapping'>> = {
  exposure: 1,
  bloomIntensity: 0.85,
  bloomThreshold: 1.1,
  bloomRadius: 0.72,
  aoRadius: 0.6,
  aoIntensity: 2.2,
  vignette: 0.45,
  focusRange: 1.5,
  bokehScale: 1.5,
  grain: 0.035,
  saturation: 1.04,
  contrast: 1.08,
}

export const DEFAULT_TONE_MAPPING: ToneMappingName = 'agx'

const TONE: Record<ToneMappingName, ToneMappingMode> = {
  agx: ToneMappingMode.AGX,
  aces: ToneMappingMode.ACES_FILMIC,
  neutral: ToneMappingMode.NEUTRAL,
}

class ExposureEffect extends Effect {
  constructor() {
    super(
      'ExposureEffect',
      /* glsl */ `
      uniform float exposure;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        outputColor = vec4(inputColor.rgb * exposure, inputColor.a);
      }`,
      { blendFunction: BlendFunction.SET, uniforms: new Map([['exposure', new Uniform(1)]]) },
    )
  }
}

/** Display-referred finishing: saturation, contrast, vignette, grain. */
class FinishEffect extends Effect {
  constructor() {
    super(
      'FinishEffect',
      /* glsl */ `
      uniform float saturation;
      uniform float contrast;
      uniform float vignette;
      uniform float grain;
      uniform float seed;
      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = max(inputColor.rgb, 0.0);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, saturation);
        // Contrast around mid grey in a perceptual-ish space.
        vec3 p = pow(c, vec3(1.0 / 2.2));
        p = clamp((p - 0.5) * contrast + 0.5, 0.0, 1.0);
        c = pow(p, vec3(2.2));
        // Elliptical vignette, aspect-aware.
        vec2 d = (uv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
        float v = smoothstep(0.35, 1.05, length(d) * 1.05);
        c *= 1.0 - vignette * v;
        // Grain: luminance-weighted, strongest in the mid tones, never on black.
        float n = hash12(gl_FragCoord.xy + seed * 97.0) - 0.5;
        float w = smoothstep(0.0, 0.08, l) * (1.0 - smoothstep(0.6, 1.0, l));
        c += n * grain * w;
        outputColor = vec4(max(c, 0.0), inputColor.a);
      }`,
      {
        blendFunction: BlendFunction.SET,
        uniforms: new Map<string, Uniform>([
          ['saturation', new Uniform(1)],
          ['contrast', new Uniform(1)],
          ['vignette', new Uniform(0.4)],
          ['grain', new Uniform(0.03)],
          ['seed', new Uniform(0)],
        ]),
      },
    )
  }
}

export class PostPipeline {
  readonly composer: EffectComposer
  toneMapping: ToneMappingName = DEFAULT_TONE_MAPPING
  /** Freeze grain (deterministic screenshots). */
  frozen = false
  private renderPass: RenderPass
  private ao: N8AOPostPass | null = null
  private dof: DepthOfFieldEffect | null = null
  private dofPass: EffectPass | null = null
  private bloom!: BloomEffect
  private exposure!: ExposureEffect
  private tone!: ToneMappingEffect
  private finish!: FinishEffect
  private smaa: SMAAEffect | null = null
  private passes: EffectPass[] = []
  private width = 1
  private height = 1
  private frame = 0

  constructor(
    renderer: WebGLRenderer,
    private settings: QualitySettings,
    private scene: Scene,
    private camera: PerspectiveCamera,
  ) {
    this.composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: 0, stencilBuffer: false })
    this.renderPass = new RenderPass(scene, camera)
    this.build()
  }

  private build(): void {
    const { settings, scene, camera } = this
    this.composer.removeAllPasses()
    this.passes.forEach((pass) => pass.dispose())
    this.passes = []
    this.ao?.dispose()
    this.ao = null
    this.dof = null
    this.dofPass = null
    this.smaa = null

    this.composer.addPass(this.renderPass)

    if (settings.ao !== 'off') {
      const ao = new N8AOPostPass(scene, camera, this.width, this.height)
      ao.autoDetectTransparency = false
      ao.configuration.transparencyAware = false
      ao.setQualityMode(settings.ao === 'full' ? 'Medium' : 'Low')
      ao.configuration.halfRes = settings.ao === 'half'
      ao.configuration.gammaCorrection = false
      ao.configuration.screenSpaceRadius = false
      ao.configuration.distanceFalloff = 1
      this.ao = ao
      this.composer.addPass(ao)
    }

    if (settings.depthOfField) {
      this.dof = new DepthOfFieldEffect(camera, { focusDistance: 5, focusRange: 1.5, bokehScale: 1.5, resolutionScale: 0.5 })
      this.dofPass = new EffectPass(camera, this.dof)
      this.dofPass.enabled = false
      this.passes.push(this.dofPass)
      this.composer.addPass(this.dofPass)
    }

    this.bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: DEFAULT_POST.bloomThreshold,
      luminanceSmoothing: 0.3,
      intensity: DEFAULT_POST.bloomIntensity,
      radius: DEFAULT_POST.bloomRadius,
      levels: settings.bloomLevels,
    })
    this.tone = new ToneMappingEffect({ mode: TONE[this.toneMapping] })
    // EffectPass.dispose() disposes its effects, so every build makes fresh ones.
    this.exposure = new ExposureEffect()
    this.finish = new FinishEffect()

    if (settings.smaa) {
      this.smaa = new SMAAEffect({ preset: SMAAPreset.HIGH, edgeDetectionMode: EdgeDetectionMode.COLOR })
      const main = new EffectPass(camera, this.bloom, this.exposure, this.tone)
      const final = new EffectPass(camera, this.smaa, this.finish)
      this.passes.push(main, final)
      this.composer.addPass(main)
      this.composer.addPass(final)
    } else {
      const main = new EffectPass(camera, this.bloom, this.exposure, this.tone, this.finish)
      this.passes.push(main)
      this.composer.addPass(main)
    }
    this.composer.setSize(this.width, this.height, false)
  }

  /** Swap the scene and camera being rendered. */
  setScene(scene: Scene, camera: PerspectiveCamera): void {
    if (scene === this.scene && camera === this.camera) return
    this.scene = scene
    this.camera = camera
    this.renderPass.mainScene = scene
    this.renderPass.mainCamera = camera
    this.build()
  }

  setSettings(settings: QualitySettings): void {
    this.settings = settings
    this.build()
  }

  /** CSS pixels; the renderer's pixel ratio must already be set. */
  setSize(width: number, height: number): void {
    this.width = width
    this.height = height
    this.composer.setSize(width, height, false)
  }

  /** Push the scene's post settings into the effects. Cheap; call every frame. */
  apply(post: PostSettings): void {
    const p = { ...DEFAULT_POST, ...stripUndefined(post) }
    const wanted = post.toneMapping ?? this.toneMapping
    if (TONE[wanted] !== this.tone.mode) this.tone.mode = TONE[wanted]
    this.bloom.intensity = p.bloomIntensity
    this.bloom.luminanceMaterial.threshold = p.bloomThreshold
    this.bloom.mipmapBlurPass.radius = p.bloomRadius
    this.exposure.uniforms.get('exposure')!.value = p.exposure
    const u = this.finish.uniforms
    u.get('saturation')!.value = p.saturation
    u.get('contrast')!.value = p.contrast
    u.get('vignette')!.value = p.vignette
    u.get('grain')!.value = p.grain
    if (this.ao) {
      this.ao.configuration.aoRadius = p.aoRadius
      this.ao.configuration.intensity = p.aoIntensity
    }
    if (this.dof && this.dofPass) {
      const on = post.focusDistance !== undefined
      this.dofPass.enabled = on
      if (on) {
        this.dof.cocMaterial.focusDistance = post.focusDistance!
        this.dof.cocMaterial.focusRange = p.focusRange
        this.dof.bokehScale = p.bokehScale
      }
    }
  }

  render(dt: number): void {
    if (!this.frozen) this.frame = (this.frame + 1) % 4096
    this.finish.uniforms.get('seed')!.value = this.frozen ? 0 : this.frame
    this.composer.render(dt)
  }

  dispose(): void {
    this.composer.dispose()
  }

  /** Debug info for the lab. */
  get description(): string {
    return [
      'render',
      this.ao ? `n8ao(${this.settings.ao})` : null,
      this.dof ? 'dof' : null,
      'bloom+exposure+tonemap',
      this.smaa ? 'smaa+finish' : 'finish',
    ]
      .filter(Boolean)
      .join(' → ')
  }
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  const out: Partial<T> = {}
  for (const key of Object.keys(value) as (keyof T)[]) if (value[key] !== undefined) out[key] = value[key]
  return out
}
