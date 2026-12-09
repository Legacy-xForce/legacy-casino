import { describe, expect, it } from 'vitest'
import { createTimeline, playTimeline, wait } from './timeline'

describe('playTimeline', () => {
  it('jumps to the end when the offset is past the duration', async () => {
    const target = { x: 0 }
    const calls: string[] = []
    const tl = createTimeline()
    tl.to(target, { x: 10, duration: 1 })
    tl.call(() => calls.push('end'))
    await playTimeline(tl, { startOffsetMs: 5000, signal: new AbortController().signal })
    expect(target.x).toBe(10)
    expect(calls).toEqual([])
  })

  it('seeks into the middle and skips earlier callbacks', async () => {
    const target = { x: 0 }
    const calls: string[] = []
    const tl = createTimeline()
    tl.call(() => calls.push('start'))
    tl.to(target, { x: 10, duration: 0.2, ease: 'none' })
    tl.call(() => calls.push('end'))
    const done = playTimeline(tl, { startOffsetMs: 100, signal: new AbortController().signal })
    expect(target.x).toBeCloseTo(5, 0)
    await done
    expect(target.x).toBe(10)
    expect(calls).toEqual(['end'])
  })

  it('resolves promptly on abort and stops the timeline', async () => {
    const target = { x: 0 }
    const tl = createTimeline()
    tl.to(target, { x: 10, duration: 10 })
    const controller = new AbortController()
    const done = playTimeline(tl, { startOffsetMs: 0, signal: controller.signal })
    await wait(30)
    controller.abort()
    await done
    const frozen = target.x
    await wait(50)
    expect(target.x).toBe(frozen)
    expect(frozen).toBeLessThan(10)
  })

  it('resolves immediately for an already aborted signal', async () => {
    const controller = new AbortController()
    controller.abort()
    const tl = createTimeline()
    tl.to({ x: 0 }, { x: 1, duration: 5 })
    await playTimeline(tl, { startOffsetMs: 0, signal: controller.signal })
  })
})
