import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useActivityStore } from './activity'

describe('big win announcements', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers({ now: 1_000_000_000 })
  })
  afterEach(() => vi.useRealTimers())

  it('allows one per member per ten minutes', () => {
    const activity = useActivityStore()
    expect(activity.bigWinAllowed('u-you')).toBe(true)
    expect(activity.bigWinAllowed('u-you')).toBe(false)
    expect(activity.bigWinAllowed('u-marco')).toBe(true)
    vi.advanceTimersByTime(10 * 60_000 - 1)
    expect(activity.bigWinAllowed('u-you')).toBe(false)
    vi.advanceTimersByTime(1)
    expect(activity.bigWinAllowed('u-you')).toBe(true)
  })
})
