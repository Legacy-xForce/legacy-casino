/**
 * One WebGLRenderer for the whole app. GameStage moves its canvas between
 * routes so WebGL contexts never pile up.
 */
import { NoToneMapping, PCFShadowMap, SRGBColorSpace, WebGLRenderer } from 'three'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import { detectTier, type Detection } from './quality'
export { supportsWebGL2 } from './support'

let shared: WebGLRenderer | null = null
let detection: Detection | null = null

/** The shared renderer, created on first use. Throws if WebGL2 is unavailable. */
export function getSharedRenderer(): WebGLRenderer {
  if (shared) return shared
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.setAttribute('tabindex', '-1')
  canvas.style.display = 'block'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.touchAction = 'manipulation'
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false, // SMAA in post; MSAA would cost a resolve per pass
    alpha: false,
    stencil: false,
    depth: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  })
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = NoToneMapping // tone mapping happens once, in post
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  renderer.shadowMap.autoUpdate = true
  RectAreaLightUniformsLib.init()
  shared = renderer
  return renderer
}

/** Tier detection for the shared renderer (heuristic + fill-rate probe, cached). */
export function getDetection(): Detection {
  if (!detection) detection = detectTier(getSharedRenderer())
  return detection
}

/** Dev/test helper: simulate a lost context and restore it after `ms`. */
export function simulateContextLoss(ms = 600): boolean {
  const ext = shared?.getContext().getExtension('WEBGL_lose_context')
  if (!ext) return false
  ext.loseContext()
  setTimeout(() => ext.restoreContext(), ms)
  return true
}
