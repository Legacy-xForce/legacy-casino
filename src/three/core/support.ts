/** WebGL2 feature check without importing three (safe for any chunk). */
let webgl2: boolean | null = null

/** True when a WebGL2 context can be created. `?nowebgl` forces false (fallback testing). Cached. */
export function supportsWebGL2(): boolean {
  if (webgl2 !== null) return webgl2
  if (typeof document === 'undefined') return (webgl2 = false)
  if (new URLSearchParams(location.search).has('nowebgl')) return (webgl2 = false)
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2')
    webgl2 = !!gl
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    webgl2 = false
  }
  return webgl2
}

/** True when the user prefers reduced motion. */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
}
