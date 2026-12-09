import { afterEach, describe, expect, it, vi } from 'vitest'
import { createStageChannel } from './stage'

describe('stage channel readiness', () => {
  afterEach(() => vi.useRealTimers())

  it('resolves when a presenter attaches, or after the wait when none comes', async () => {
    vi.useFakeTimers()
    const channel = createStageChannel<{ type: string }>()
    let attached = false
    void channel.ready(5000).then(() => (attached = true))
    channel.attach(() => Promise.resolve())
    await vi.advanceTimersByTimeAsync(0)
    expect(attached).toBe(true)

    const empty = createStageChannel<{ type: string }>()
    let gaveUp = false
    void empty.ready(5000).then(() => (gaveUp = true))
    await vi.advanceTimersByTimeAsync(4999)
    expect(gaveUp).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(gaveUp).toBe(true)
  })
})
