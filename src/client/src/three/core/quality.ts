/**
 * Quality tiers: budgets per tier, startup detection, persisted user override
 * and automatic resolution scaling.
 *
 * Tier precedence: `?tier=` query param > user override (localStorage) > detected.
 */
import type { WebGLRenderer } from 'three'
import type { QualitySettings, QualityTier } from './types'

export const QUALITY_TIERS: readonly QualityTier[] = ['low', 'medium', 'high']

export const QUALITY: Record<QualityTier, QualitySettings> = {
  high: {
    tier: 'high',
    maxPixelRatio: 2,
    ao: 'full',
    depthOfField: true,
    bloomLevels: 8,
    reflectionSize: 1024,
    shadowMapSize: 2048,
    contactShadowSize: 512,
    smaa: true,
    particleScale: 1,
    targetFrameMs: 1000 / 58,
  },
  medium: {
    tier: 'medium',
    maxPixelRatio: 1.5,
    ao: 'half',
    depthOfField: false,
    bloomLevels: 7,
    reflectionSize: 512,
    shadowMapSize: 1024,
    contactShadowSize: 256,
    smaa: true,
    particleScale: 0.6,
    targetFrameMs: 1000 / 45,
  },
  low: {
    tier: 'low',
    maxPixelRatio: 1.15,
    ao: 'off',
    depthOfField: false,
    bloomLevels: 5,
    reflectionSize: 0,
    shadowMapSize: 0,
    contactShadowSize: 128,
    smaa: false,
    particleScale: 0.35,
    targetFrameMs: 1000 / 30,
  },
}

const OVERRIDE_KEY = 'legacy.three.tier'
const DETECTED_KEY = 'legacy.three.tier.detected.v1'
const EVENT = 'legacy:quality-override'

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function isTier(value: unknown): value is QualityTier {
  return value === 'high' || value === 'medium' || value === 'low'
}

/** The user's persisted choice, or null for automatic. */
export function getQualityOverride(): QualityTier | null {
  const value = storage()?.getItem(OVERRIDE_KEY)
  return isTier(value) ? value : null
}

/** Persist a tier choice (null = automatic). Live stages switch immediately. */
export function setQualityOverride(tier: QualityTier | null): void {
  const store = storage()
  if (tier) store?.setItem(OVERRIDE_KEY, tier)
  else store?.removeItem(OVERRIDE_KEY)
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENT, { detail: tier }))
}

export function onQualityOverride(listener: (tier: QualityTier | null) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<QualityTier | null>).detail)
  window.addEventListener(EVENT, handler)
  return () => window.removeEventListener(EVENT, handler)
}

export function queryTier(): QualityTier | null {
  if (typeof location === 'undefined') return null
  const value = new URLSearchParams(location.search).get('tier')
  return isTier(value) ? value : null
}

/** Guess from the GPU name and device class. */
export function heuristicTier(gpu: string, info: { mobile: boolean; cores: number; memory?: number }): QualityTier {
  const name = gpu.toLowerCase()
  if (/swiftshader|llvmpipe|software|basic render/.test(name)) return 'low'
  if (info.mobile) {
    if (/apple gpu|adreno \(tm\) (7[3-9]\d|8\d\d)|mali-g(7[1-9]|[89]\d)|immortalis/.test(name)) return 'medium'
    return 'low'
  }
  if (/nvidia|geforce|rtx|gtx|quadro|radeon (rx|pro)|amd radeon rx|apple m\d|apple gpu/.test(name)) return 'high'
  if (/intel.*(arc|iris xe)|radeon/.test(name)) return 'medium'
  if (/intel|mali|adreno/.test(name)) return info.cores >= 8 ? 'medium' : 'low'
  return (info.memory ?? 4) >= 8 ? 'medium' : 'low'
}

export function gpuName(renderer: WebGLRenderer): string {
  const gl = renderer.getContext()
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
}

/**
 * A ~30 ms fill-rate probe: a heavy fragment shader over a 512² target,
 * timed with a blocking readPixels. Returns ms per pass (lower is faster).
 */
function fillRateProbe(gl: WebGL2RenderingContext): number {
  const vs = `#version 300 es
  in vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`
  const fs = `#version 300 es
  precision highp float; out vec4 o; uniform float k;
  void main(){ vec2 uv = gl_FragCoord.xy/512.; float a = k;
    for(int i=0;i<96;i++){ a = fract(sin(dot(uv+a, vec2(12.9898,78.233)))*43758.5453); uv += a*0.001; }
    o = vec4(a); }`
  const compile = (type: number, src: string) => {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    return shader
  }
  const program = gl.createProgram()!
  const v = compile(gl.VERTEX_SHADER, vs)
  const f = compile(gl.FRAGMENT_SHADER, fs)
  gl.attachShader(program, v)
  gl.attachShader(program, f)
  gl.linkProgram(program)
  const texture = gl.createTexture()
  const framebuffer = gl.createFramebuffer()
  const buffer = gl.createBuffer()
  const vao = gl.createVertexArray()
  const prevFramebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING)
  const prevViewport = gl.getParameter(gl.VIEWPORT) as Int32Array
  try {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return 8
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 512, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(program, 'p')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    gl.useProgram(program)
    gl.viewport(0, 0, 512, 512)
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    const pixel = new Uint8Array(4)
    const run = (passes: number) => {
      for (let i = 0; i < passes; i += 1) {
        gl.uniform1f(gl.getUniformLocation(program, 'k'), i * 0.37)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    }
    run(2) // warm-up and compile
    const start = performance.now()
    run(6)
    return (performance.now() - start) / 6
  } finally {
    gl.bindVertexArray(null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFramebuffer)
    gl.viewport(prevViewport[0]!, prevViewport[1]!, prevViewport[2]!, prevViewport[3]!)
    gl.deleteVertexArray(vao)
    gl.deleteBuffer(buffer)
    gl.deleteFramebuffer(framebuffer)
    gl.deleteTexture(texture)
    gl.deleteProgram(program)
    gl.deleteShader(v)
    gl.deleteShader(f)
  }
}

export interface Detection {
  tier: QualityTier
  gpu: string
  probeMs: number
}

/** Heuristic + probe, cached per GPU name in localStorage. Call once at startup. */
export function detectTier(renderer: WebGLRenderer): Detection {
  const gpu = gpuName(renderer)
  const store = storage()
  try {
    const cached = JSON.parse(store?.getItem(DETECTED_KEY) ?? 'null') as Detection | null
    if (cached && cached.gpu === gpu && isTier(cached.tier)) return cached
  } catch {
    /* ignore */
  }
  const mobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  const guess = heuristicTier(gpu, {
    mobile,
    cores: navigator.hardwareConcurrency ?? 4,
    memory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
  })
  let probeMs = 0
  try {
    renderer.resetState()
    probeMs = fillRateProbe(renderer.getContext() as WebGL2RenderingContext)
    renderer.resetState()
  } catch {
    probeMs = 8
  }
  // The probe can only lower the guess: a discrete GPU runs it in well under 1 ms.
  let tier = guess
  if (probeMs > 6) tier = 'low'
  else if (probeMs > 2.5 && tier === 'high') tier = 'medium'
  const detection = { tier, gpu, probeMs: Math.round(probeMs * 100) / 100 }
  store?.setItem(DETECTED_KEY, JSON.stringify(detection))
  return detection
}

/** query > override > detected. */
export function resolveTier(detected: QualityTier): QualityTier {
  return queryTier() ?? getQualityOverride() ?? detected
}

/**
 * Lowers the render scale when frames run long and raises it again when there
 * is headroom. Feed it frame intervals measured while the loop runs at full rate.
 */
export class ResolutionScaler {
  scale = 1
  readonly min: number
  private average = 0
  private samples = 0
  private cooldown = 0
  private ceiling = 1
  private ceilingAge = 0

  constructor(
    private targetMs: number,
    options: { min?: number } = {},
  ) {
    this.min = options.min ?? 0.6
  }

  reset(targetMs = this.targetMs): void {
    this.targetMs = targetMs
    this.average = 0
    this.samples = 0
    this.cooldown = 0
    this.ceiling = 1
    this.ceilingAge = 0
  }

  /** Returns true when the scale changed. */
  sample(frameMs: number): boolean {
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 250) return false
    this.samples += 1
    this.average = this.samples === 1 ? frameMs : this.average * 0.95 + frameMs * 0.05
    if (this.cooldown > 0) {
      this.cooldown -= 1
      return false
    }
    if (this.samples < 45) return false
    if (this.ceilingAge > 0) this.ceilingAge -= 1
    else this.ceiling = 1
    if (this.average > this.targetMs * 1.2 && this.scale > this.min) {
      // A rAF interval cannot show headroom on a vsync-capped display, so
      // remember the scale that was too slow and stay below it for a while.
      this.ceiling = this.scale
      this.ceilingAge = 900
      this.scale = Math.max(this.min, Math.round((this.scale - 0.1) * 100) / 100)
      this.cooldown = 60
      return true
    }
    const next = Math.min(1, Math.round((this.scale + 0.05) * 100) / 100)
    if (this.average < this.targetMs * 1.05 && this.scale < 1 && next < this.ceiling) {
      this.scale = next
      this.cooldown = 240
      return true
    }
    return false
  }
}
