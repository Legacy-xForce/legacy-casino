/**
 * Time-based animation on gsap that honours the stage channel's PlayOptions.
 *
 *   async play(event, options) {
 *     const tl = createTimeline()
 *     tl.to(reel.rotation, { x: target, duration: 2.4, ease: 'power3.out' })
 *     tl.call(() => sfx.play('slot-reel-stop'))          // callbacks: sound and cues only
 *     await playTimeline(tl, options)                     // seeks to startOffsetMs, stops on abort
 *   }
 *
 * Rules:
 * - Put STATE in tweens (they render correctly when seeking). Put sounds and
 *   cues in `call()`: callbacks before the seek point are skipped, so a late
 *   joiner does not hear every reel stop at once.
 * - On abort the timeline is killed where it is. The director then calls
 *   `sync(snapshot)`, which must put the scene in its final state.
 */
import gsap from 'gsap'
import type { PlayOptions } from '@/shared/stage'

export type Timeline = gsap.core.Timeline

/** A paused timeline. Build it, then hand it to playTimeline. */
export function createTimeline(vars: gsap.TimelineVars = {}): Timeline {
  return gsap.timeline({ ...vars, paused: true })
}

/**
 * Seek to options.startOffsetMs, play, and resolve when complete or aborted.
 * Never rejects. If the offset is past the end, jumps to the end and resolves.
 */
export function playTimeline(timeline: Timeline, options: Partial<PlayOptions> = {}): Promise<void> {
  const { signal, startOffsetMs = 0 } = options
  return new Promise<void>((resolve) => {
    if (signal?.aborted) {
      timeline.kill()
      resolve()
      return
    }
    let done = false
    const finish = () => {
      if (done) return
      done = true
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }
    const onAbort = () => {
      timeline.kill()
      finish()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    timeline.eventCallback('onComplete', finish)
    const offset = Math.max(0, startOffsetMs) / 1000
    const duration = timeline.duration()
    if (offset >= duration) {
      timeline.progress(1, true)
      finish()
      return
    }
    if (offset > 0) timeline.seek(offset, true)
    timeline.play()
  })
}

/** Play a single tween as a promise (same abort and seek rules). */
export function tween(target: gsap.TweenTarget, vars: gsap.TweenVars, options: Partial<PlayOptions> = {}): Promise<void> {
  const timeline = createTimeline()
  timeline.to(target, vars)
  return playTimeline(timeline, options)
}

/** Resolve after ms, or immediately on abort. */
export function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted || ms <= 0) return resolve()
    const id = setTimeout(done, ms)
    function done() {
      clearTimeout(id)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    signal?.addEventListener('abort', done, { once: true })
  })
}

/** Remaining PlayOptions after `ms` of the event have been spent elsewhere. */
export function advance(options: PlayOptions, ms: number): PlayOptions {
  return { signal: options.signal, startOffsetMs: Math.max(0, options.startOffsetMs - ms) }
}
