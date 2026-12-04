import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from './session'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })

describe('session faucets', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-04T12:00:00Z'))
    setActivePinia(createPinia())
  })
  afterEach(() => vi.useRealTimers())

  it('opens a new daily drop at Rome midnight and keeps the streak', () => {
    const session = useSessionStore()
    expect(session.dailyClaimed).toBe(true)
    vi.setSystemTime(new Date('2026-12-04T23:00:00Z'))
    session.tick()
    expect(session.dailyClaimed).toBe(false)
    expect(session.dailyAmount).toBe(1500)
    const balance = session.balance
    session.claimDaily()
    session.claimDaily()
    expect(session.balance).toBe(balance + 1500)
    expect(session.loginStreak).toBe(7)
  })

  it('shows a lost streak', () => {
    const session = useSessionStore()
    vi.setSystemTime(new Date('2026-12-07T12:00:00Z'))
    session.tick()
    expect(session.loginStreak).toBe(0)
    expect(session.dailyAmount).toBe(1000)
  })

  it('bails out an empty wallet once a day', () => {
    const session = useSessionStore()
    expect(session.bailoutAvailable).toBe(false)
    session.applyDelta(-session.balance, 'Lost it all')
    expect(session.bailoutAvailable).toBe(true)
    session.claimBailout()
    expect(session.balance).toBe(100)
    session.applyDelta(-100, 'Lost it again')
    expect(session.bailoutAvailable).toBe(false)
    session.claimBailout()
    expect(session.balance).toBe(0)
  })
})
