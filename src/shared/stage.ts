/**
 * The only link between game stores (truth) and whatever draws them.
 * No three.js and no Vue in here.
 *
 * Store side:
 *   outcome is decided -> state/snapshot updated -> `await channel.play(event)`
 *   -> reveal result text and apply the visible balance.
 *
 * Presenter side (3D director or 2D view):
 *   `channel.attach(presenter)`; resolve the promise when the animation is done.
 *
 * With nobody attached (tests) `play` resolves immediately.
 */
export interface PlayOptions {
  /** Milliseconds already elapsed for a late joiner. Presenters seek to here. */
  startOffsetMs: number
  /** Aborted when the presentation must stop (route change, newer snapshot). */
  signal: AbortSignal
}

export type Presenter<E> = (event: E, options: PlayOptions) => Promise<void>

export interface StageChannel<E> {
  /** Resolves when presented, skipped or aborted. Never rejects. Events run in order. */
  play(event: E, options?: { startOffsetMs?: number }): Promise<void>
  /** Returns a detach function. Only one presenter at a time; the latest wins. */
  attach(presenter: Presenter<E>): () => void
  /** Resolves once a presenter is attached, or after `withinMs`: for a late joiner whose stage is still loading. */
  ready(withinMs: number): Promise<void>
  /** Abort the running event and resolve everything queued. */
  skip(): void
  readonly busy: boolean
}

export function createStageChannel<E>(): StageChannel<E> {
  let presenter: Presenter<E> | null = null
  let controller = new AbortController()
  let tail: Promise<void> = Promise.resolve()
  let pending = 0
  const arrivals = new Set<() => void>()

  function skip() {
    controller.abort()
    controller = new AbortController()
    tail = Promise.resolve()
  }

  return {
    play(event, options) {
      const { signal } = controller
      pending += 1
      const run = async () => {
        if (signal.aborted || !presenter) return
        const aborted = new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }))
        try {
          await Promise.race([presenter(event, { startOffsetMs: options?.startOffsetMs ?? 0, signal }), aborted])
        } catch (error) {
          console.error('[stage] presenter failed', error)
        }
      }
      const next = tail.then(run).finally(() => (pending -= 1))
      tail = next
      return next
    },
    attach(next) {
      skip()
      presenter = next
      for (const arrived of arrivals) arrived()
      return () => {
        if (presenter !== next) return
        presenter = null
        skip()
      }
    },
    ready(withinMs) {
      if (presenter) return Promise.resolve()
      return new Promise((resolve) => {
        const arrived = () => {
          clearTimeout(timer)
          arrivals.delete(arrived)
          resolve()
        }
        const timer = setTimeout(arrived, withinMs)
        arrivals.add(arrived)
      })
    },
    skip,
    get busy() {
      return pending > 0
    },
  }
}
