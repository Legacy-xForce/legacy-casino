import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSeededRng } from '@/shared/rng'
import { evenMoneyKey, MAX_BET, TIMING, WHEEL_ORDER } from '@/shared/roulette/config'
import { createRoundPayload, type RouletteRoundPayload } from '@/shared/roulette/resolve'
import { restingBallAngle, segmentAtAngle } from '@/shared/roulette/wheel'
import { useRouletteStore } from './roulette'
import { useSessionStore } from './session'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })

/** A resolver-made round landing on a chosen pocket. */
function roundOn(pocket: number | '00', id = `r-${pocket}`): RouletteRoundPayload {
  const rng = createSeededRng(id)
  let first = true
  const payload = createRoundPayload(
    {
      next: rng.next,
      int: (max) => {
        if (!first) return rng.int(max)
        first = false
        return WHEEL_ORDER.indexOf(pocket)
      },
    },
    { roundId: id, startedAt: Date.now() },
  )
  return payload
}

describe('roulette store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  it('keeps one stake per player per bet and debits the wallet', () => {
    const store = useRouletteStore()
    const session = useSessionStore()
    const key = evenMoneyKey('Red')
    const before = store.spotBets.get(key)?.total ?? 0
    const balance = session.balance
    expect(store.placeBet(key, 100)).toBe(true)
    expect(store.placeBet(key, 50)).toBe(true)
    expect(store.spotBets.get(key)).toMatchObject({ yours: 150, total: before + 150 })
    expect(store.bets.filter((bet) => bet.key === key && bet.userId === 'u-you')).toEqual([{ key, userId: 'u-you', amount: 150 }])
    expect(session.balance).toBe(balance - 150)
    expect(store.placeBet(key, 0)).toBe(false)
    expect(store.placeBet(key, 5)).toBe(false)
    expect(store.placeBet(key, balance)).toBe(false)
    expect(store.placeBet('BOGUS:1', 100)).toBe(false)
  })

  it('applies the table limit to the whole spot, not to each tap', () => {
    const store = useRouletteStore()
    const session = useSessionStore()
    const key = evenMoneyKey('Black')
    expect(store.placeBet(key, MAX_BET - 10)).toBe(true)
    const balance = session.balance
    expect(store.placeBet(key, 20)).toBe(false)
    expect(session.balance).toBe(balance)
    expect(store.placeBet(key, 10)).toBe(true)
    expect(store.spotBets.get(key)?.yours).toBe(MAX_BET)
  })

  it('pays only the bets covering the winning pocket, regardless of other players', async () => {
    const store = useRouletteStore()
    const session = useSessionStore()
    const key = `STRAIGHT:${WHEEL_ORDER[5]}`
    store.placeBet(key, 100)
    const balance = session.balance
    expect(await store.startRound(roundOn(WHEEL_ORDER[5], 'straight'))).toBe(true)
    expect(store.lastResult).toMatchObject({ stake: 100, won: 3600, multiplier: 36 })
    expect(session.balance).toBe(balance + 3600)
    expect(segmentAtAngle(store.angle - restingBallAngle(store.lastResult!.roundId))).toBe(store.lastResult!.winningSegment)
    expect(store.history[0]).toBe(WHEEL_ORDER[5])
    expect(store.bets).toEqual([])
    expect(store.phase).toBe('betting')
    expect(store.countdown).toBe(TIMING.bettingSeconds)
  })

  it('settles even-money bets as losses on either zero', async () => {
    const store = useRouletteStore()
    const session = useSessionStore()
    store.placeBet(evenMoneyKey('Red'), 100)
    const balance = session.balance
    await store.startRound(roundOn(0, 'zero'))
    expect(store.lastResult).toMatchObject({ winningPocket: 0, stake: 0, won: 0 })
    expect(session.balance).toBe(balance)
  })

  it('reveals a held win only after the payout has been presented', async () => {
    const store = useRouletteStore()
    const session = useSessionStore()
    let release: (() => void) | undefined
    store.channel.attach((event) => (event.type === 'payout' ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve()))
    store.placeBet(`STRAIGHT:${WHEEL_ORDER[7]}`, 100)
    const done = store.startRound(roundOn(WHEEL_ORDER[7], 'held'))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(0)
    const balance = session.balance
    expect(session.visibleBalance).toBeLessThan(balance)
    release?.()
    await done
    expect(session.visibleBalance).toBe(balance)
  })

  it('never settles a round twice', async () => {
    const store = useRouletteStore()
    const payload = roundOn(17, 'once')
    expect(await store.startRound(payload)).toBe(true)
    expect(await store.startRound(payload)).toBe(false)
  })

  it('places new bets only while betting is open', () => {
    const store = useRouletteStore()
    store.channel.attach(() => new Promise<void>(() => {}))
    void store.startRound(roundOn(17, 'closed'))
    expect(store.placeBet('STRAIGHT:17', 10)).toBe(false)
    store.skip()
  })
})
