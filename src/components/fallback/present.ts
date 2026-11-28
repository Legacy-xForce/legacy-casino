/** Timing helpers for the CSS presenters of the 2D fallback boards. */

/** Resolves after `ms`, or at once when the presentation is aborted. */
export function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done)
  })
}

/** Call `frame(elapsedMs)` every animation frame until `durationMs` or abort. */
export function animate(durationMs: number, startAtMs: number, signal: AbortSignal, frame: (elapsedMs: number) => void): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const began = performance.now()
    let handle = 0
    const stop = () => {
      cancelAnimationFrame(handle)
      signal.removeEventListener('abort', stop)
      resolve()
    }
    const step = () => {
      const elapsed = startAtMs + performance.now() - began
      frame(Math.min(elapsed, durationMs))
      if (elapsed >= durationMs) stop()
      else handle = requestAnimationFrame(step)
    }
    signal.addEventListener('abort', stop)
    step()
  })
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}
