import { describe, expect, it } from 'vitest'
import { canBailout, currentStreak, dailyClaim, previousDay, romeDay } from './economy'

describe('Rome days', () => {
  it('turns over at Rome midnight, summer and winter', () => {
    expect(romeDay(Date.parse('2026-12-04T22:59:59Z'))).toBe('2026-12-04')
    expect(romeDay(Date.parse('2026-12-04T23:00:00Z'))).toBe('2026-12-05')
    expect(romeDay(Date.parse('2026-07-01T22:00:00Z'))).toBe('2026-07-02')
  })

  it('steps back across months and years', () => {
    expect(previousDay('2027-01-01')).toBe('2026-12-31')
    expect(previousDay('2026-03-01')).toBe('2026-02-28')
  })
})

describe('daily claim', () => {
  it('starts at 1,000 and adds 100 per consecutive day, up to 500', () => {
    let state: { lastClaim: string | null; streak: number } = { lastClaim: null, streak: 0 }
    const amounts: number[] = []
    for (let day = 1; day <= 8; day += 1) {
      const today = `2026-12-0${day}`
      const claim = dailyClaim(state, today)!
      amounts.push(claim.amount)
      state = { lastClaim: today, streak: claim.streak }
    }
    expect(amounts).toEqual([1000, 1100, 1200, 1300, 1400, 1500, 1500, 1500])
  })

  it('pays once per day', () => {
    expect(dailyClaim({ lastClaim: '2026-12-04', streak: 3 }, '2026-12-04')).toBeNull()
  })

  it('resets after a missed day', () => {
    const state = { lastClaim: '2026-12-02', streak: 6 }
    expect(currentStreak(state, '2026-12-03')).toBe(6)
    expect(currentStreak(state, '2026-12-04')).toBe(0)
    expect(dailyClaim(state, '2026-12-04')).toEqual({ amount: 1000, streak: 1 })
  })
})

describe('bailout', () => {
  it('needs an empty balance and a fresh day', () => {
    expect(canBailout(0, null, '2026-12-04')).toBe(true)
    expect(canBailout(1, null, '2026-12-04')).toBe(false)
    expect(canBailout(0, '2026-12-04', '2026-12-04')).toBe(false)
    expect(canBailout(0, '2026-12-03', '2026-12-04')).toBe(true)
  })
})
