/** Chip faucets (PLAN.md §5.2). Days are calendar days in Europe/Rome. */

export const FAUCETS = {
  daily: 1000,
  /** Added per consecutive day after the first. */
  streakStep: 100,
  maxStreakBonus: 500,
  bailout: 100,
} as const

const romeDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' })

/** The Europe/Rome calendar day of an instant, as YYYY-MM-DD. */
export function romeDay(at: number): string {
  return romeDate.format(at)
}

export function previousDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
}

export interface DailyState {
  /** Rome day of the last claim, or null before the first. */
  lastClaim: string | null
  /** Consecutive days claimed, up to and including `lastClaim`. */
  streak: number
}

/** The streak as it stands on `today`: a missed day has reset it. */
export function currentStreak({ lastClaim, streak }: DailyState, today: string): number {
  return lastClaim === today || lastClaim === previousDay(today) ? streak : 0
}

/** What a claim on `today` would pay, or null when today's is already collected. */
export function dailyClaim(state: DailyState, today: string): { amount: number; streak: number } | null {
  if (state.lastClaim !== null && state.lastClaim >= today) return null
  const streak = currentStreak(state, today) + 1
  return { amount: FAUCETS.daily + Math.min(FAUCETS.maxStreakBonus, (streak - 1) * FAUCETS.streakStep), streak }
}

/** Once per Rome day, and only with no liquid chips at all. */
export function canBailout(balance: number, lastBailout: string | null, today: string): boolean {
  return balance === 0 && (lastBailout === null || lastBailout < today)
}
