/**
 * The frame loop. Idles at 30 fps, runs at display rate while anything holds
 * keepAwake() or for a moment after wake(), and stops entirely while the tab
 * is hidden or the stage is offscreen.
 */
export type FrameCallback = (dt: number, elapsed: number, info: { awake: boolean; intervalMs: number }) => void

export interface FrameLoopOptions {
  idleFps?: number
  /** Freeze the clock at this many seconds (deterministic screenshots). */
  frozenTime?: number | null
}

export class FrameLoop {
  readonly idleFps: number
  frozenTime: number | null
  elapsed = 0
  private raf = 0
  private last = 0
  private lastRendered = 0
  private holds = 0
  private wakeUntil = 0
  private inView = true
  private pageVisible = typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  private running = false
  private forced = false
  private readonly onVisibility = () => {
    this.pageVisible = document.visibilityState !== 'hidden'
    this.schedule()
  }

  constructor(
    private readonly onFrame: FrameCallback,
    options: FrameLoopOptions = {},
  ) {
    this.idleFps = options.idleFps ?? 30
    this.frozenTime = options.frozenTime ?? null
    if (this.frozenTime !== null) this.elapsed = this.frozenTime
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility)
  }

  get awake(): boolean {
    return this.holds > 0 || performance.now() < this.wakeUntil
  }

  get active(): boolean {
    return this.running && this.inView && this.pageVisible
  }

  start(): void {
    this.running = true
    this.schedule()
  }

  stop(): void {
    this.running = false
    cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  /** Full frame rate until the returned release is called. */
  keepAwake(): () => void {
    this.holds += 1
    let released = false
    return () => {
      if (released) return
      released = true
      this.holds = Math.max(0, this.holds - 1)
    }
  }

  /** Full frame rate for the next `ms` milliseconds. */
  wake(ms = 1200): void {
    this.wakeUntil = Math.max(this.wakeUntil, performance.now() + ms)
  }

  /** Render the next frame even when idle throttling would skip it. */
  invalidate(): void {
    this.forced = true
  }

  setInView(inView: boolean): void {
    this.inView = inView
    this.schedule()
  }

  dispose(): void {
    this.stop()
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility)
  }

  private schedule(): void {
    if (!this.active) {
      cancelAnimationFrame(this.raf)
      this.raf = 0
      return
    }
    if (!this.raf) {
      this.last = 0
      this.raf = requestAnimationFrame(this.tick)
    }
  }

  private readonly tick = (now: number) => {
    this.raf = 0
    if (!this.active) return
    this.raf = requestAnimationFrame(this.tick)
    const awake = this.awake
    const minInterval = 1000 / this.idleFps - 2
    if (!awake && !this.forced && this.lastRendered && now - this.lastRendered < minInterval) return
    this.forced = false
    const intervalMs = this.lastRendered ? now - this.lastRendered : 16.7
    // A long gap (tab switch, breakpoint) must not jump simulations forward.
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.1) : 1 / 60
    this.last = now
    this.lastRendered = now
    if (this.frozenTime !== null) {
      this.elapsed = this.frozenTime
      this.onFrame(0, this.elapsed, { awake, intervalMs })
      return
    }
    this.elapsed += dt
    this.onFrame(dt, this.elapsed, { awake, intervalMs })
  }
}
