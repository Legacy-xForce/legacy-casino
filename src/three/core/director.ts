/**
 * The director connects a store's StageChannel to a GameScene.
 *
 * - Attaches as the channel's presenter: events are played in order with
 *   startOffsetMs and the abort signal passed through, keeping the frame loop
 *   awake while anything plays.
 * - Calls scene.sync(snapshot) when there is nothing to animate: on attach
 *   (mount, rebuild after context loss), whenever a snapshot arrives while
 *   idle (reconnect, state without an event), once the queue drains after
 *   events, and after returning to a tab that was hidden for a while.
 * - With reduced motion it does not call play(): it cross-fades to sync(), unless
 *   the scene says it handles that itself (`ownsReducedMotion`).
 *
 * Contract for stores: update the snapshot and call channel.play(event) in the
 * same tick, so the director sees the channel busy before the new snapshot.
 * Contract for scenes: the end state of play(event) must equal
 * sync(snapshot-after-event); the director syncs after the queue drains.
 */
import type { PlayOptions, StageChannel } from '@/shared/stage'
import type { GameScene } from './types'

export interface DirectorOptions<S, E> {
  channel: StageChannel<E> | null | undefined
  scene: GameScene<S, E>
  /** Latest snapshot from the store (plain object). */
  getSnapshot: () => S | undefined
  keepAwake: () => () => void
  reducedMotion: () => boolean
  /** Reduced motion cross-fade: hide, then run `swap`, then show. */
  crossFade?: (swap: () => void) => Promise<void>
  /** Hidden for longer than this (ms) → skip the running event and sync on return. */
  hiddenResyncMs?: number
}

export interface Director {
  /** Tell the director a new snapshot is available. */
  snapshotChanged(): void
  /** Force a sync now (e.g. after a rebuild). */
  sync(): void
  readonly playing: boolean
  dispose(): void
}

export function createDirector<S, E>(options: DirectorOptions<S, E>): Director {
  const { channel, scene, getSnapshot, keepAwake, reducedMotion, crossFade, hiddenResyncMs = 1500 } = options
  let playing = 0
  let disposed = false
  let hiddenAt = 0

  const sync = () => {
    if (disposed) return
    const snapshot = getSnapshot()
    if (snapshot === undefined) return
    try {
      scene.sync(snapshot)
    } catch (error) {
      console.error('[director] sync failed', error)
    }
  }

  const presenter = async (event: E, play: PlayOptions) => {
    if (disposed) return
    playing += 1
    const release = keepAwake()
    try {
      if (reducedMotion() && !scene.ownsReducedMotion) {
        // Static camera, no spin or flight: a short cross-fade to the result.
        if (crossFade) await crossFade(sync)
        else sync()
        return
      }
      await scene.play(event, play)
    } catch (error) {
      console.error('[director] play failed', error)
    } finally {
      release()
      playing -= 1
      // Sync once everything queued has finished (or was skipped/aborted).
      // A macrotask lets the channel settle its own bookkeeping first; if
      // another event is queued, its presenter is running by then.
      setTimeout(() => {
        if (disposed || playing > 0 || channel?.busy) return
        sync()
      }, 0)
    }
  }

  const detach = channel?.attach(presenter as (event: E, options: PlayOptions) => Promise<void>)

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = performance.now()
      return
    }
    const away = hiddenAt ? performance.now() - hiddenAt : 0
    hiddenAt = 0
    if (away < hiddenResyncMs) return
    if (channel?.busy) channel.skip()
    sync()
  }
  const hasDocument = typeof document !== 'undefined'
  if (hasDocument) document.addEventListener('visibilitychange', onVisibility)

  // Initial state.
  sync()

  return {
    snapshotChanged() {
      if (disposed) return
      // While events play, the post-queue sync picks the snapshot up.
      if (playing > 0 || channel?.busy) return
      sync()
    },
    sync,
    get playing() {
      return playing > 0
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (hasDocument) document.removeEventListener('visibilitychange', onVisibility)
      detach?.()
    },
  }
}
