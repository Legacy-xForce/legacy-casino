import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSeededRng } from '@/shared/rng'
import { TIMING, WHEEL_ORDER, type CrazySpot } from '@/shared/crazytime/config'
import type { CrazyEvent } from '@/shared/crazytime/events'
import {
  createRoundPayload,
  defaultPick,
  finalMultiplier,
  payoutFor,
  resolveRound,
  type CrazyRoundPayload,
} from '@/shared/crazytime/resolve'
import { segmentAtAngle } from '@/shared/crazytime/wheel'
import { useCrazyTimeStore } from './crazyTime'
import { useSessionStore } from './session'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })

/** A resolver-made round that lands on the first segment of `spot`. */
function roundOn(spot: CrazySpot, id = `r-${spot}`, top: CrazyRoundPayload['topSlot'] = { spot: 'ONE', multiplier: 2 }): CrazyRoundPayload {
  const rng = createSeededRng(id)
  let first = true
  const payload = createRoundPayload(
    {
      next: rng.next,
      int: (max) => {
        if (!first) return rng.int(max)
        first = false
        return WHEEL_ORDER.indexOf(spot)
      },
    },
    { roundId: id, startedAt: Date.now() },
  )
  return { ...payload, topSlot: top }
}

describe('crazy time store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  it('keeps one stake per player per spot', () => {
    const store = useCrazyTimeStore()
    const session = useSessionStore()
    const before = store.spotBets.TEN.total
    const balance = session.balance
    expect(store.placeBet('TEN', 100)).toBe(true)
    expect(store.placeBet('TEN', 50)).toBe(true)
    expect(store.spotBets.TEN).toMatchObject({ yours: 150, total: before + 150 })
    expect(store.bets.filter((bet) => bet.spot === 'TEN' && bet.userId === 'u-you')).toEqual([
      { spot: 'TEN', userId: 'u-you', amount: 150 },
    ])
    expect(session.balance).toBe(balance - 150)
    expect(store.placeBet('TEN', balance)).toBe(false)
    expect(store.placeBet('TEN', 0)).toBe(false)
  })

  it('pays only your stake, however much others put on the spot', async () => {
    const store = useCrazyTimeStore()
    const session = useSessionStore()
    store.placeBet('TEN', 100)
    const balance = session.balance
    expect(await store.startRound(roundOn('TEN', 'ten', { spot: 'TEN', multiplier: 3 }))).toBe(true)
    expect(store.lastResult).toMatchObject({ winningSpot: 'TEN', stake: 100, multiplier: 30, won: 3100 })
    expect(session.balance).toBe(balance + 3100)
    expect(segmentAtAngle(store.angle)).toBe(store.lastResult!.winningSegment)
    expect(store.history[0]).toBe('TEN')
    expect(store.bets).toEqual([])
    expect(store.phase).toBe('betting')
    expect(store.countdown).toBe(TIMING.bettingSeconds)
  })

  it('pays nothing without a stake on the winner', async () => {
    const store = useCrazyTimeStore()
    const session = useSessionStore()
    store.placeBet('ONE', 100)
    const balance = session.balance
    await store.startRound(roundOn('TEN'))
    expect(store.lastResult).toMatchObject({ stake: 0, won: 0 })
    expect(session.balance).toBe(balance)
  })

  it('never settles a round twice and takes no bets or rounds while one is running', async () => {
    const store = useCrazyTimeStore()
    const session = useSessionStore()
    let release: () => void = () => {}
    const events: CrazyEvent[] = []
    store.channel.attach((event) => {
      events.push(event)
      return new Promise<void>((resolve) => (release = resolve))
    })
    store.placeBet('TEN', 100)
    const balance = session.balance
    const payload = roundOn('TEN')
    const done = store.startRound(payload)
    await vi.advanceTimersByTimeAsync(0)
    expect(store.spinning).toBe(true)
    expect(store.placeBet('TEN', 100)).toBe(false)
    expect(await store.startRound(roundOn('ONE'))).toBe(false)
    expect(await store.spinNow()).toBe(false)
    expect(store.lastResult).toBeNull()
    expect(session.balance).toBe(balance)
    while (store.spinning) {
      release()
      await vi.advanceTimersByTimeAsync(0)
    }
    await done
    expect(events.map((event) => event.type)).toEqual(['spin', 'top-slot', 'payout'])
    expect(await store.startRound(payload)).toBe(false)
    expect(session.balance).toBe(balance + 1100)
  })

  it('pays once when the presenter goes away mid-round', async () => {
    const store = useCrazyTimeStore()
    const session = useSessionStore()
    const detach = store.channel.attach(() => new Promise<void>(() => {}))
    store.placeBet('TEN', 100)
    const balance = session.balance
    const done = store.startRound(roundOn('TEN'))
    await vi.advanceTimersByTimeAsync(0)
    detach()
    await done
    expect(session.balance).toBe(balance + 1100)
  })

  it('passes the elapsed time to a late joiner', async () => {
    const store = useCrazyTimeStore()
    const offsets: number[] = []
    store.channel.attach(async (_, options) => {
      offsets.push(options.startOffsetMs)
    })
    const payload = { ...roundOn('TEN'), startedAt: Date.now() - 2500 }
    await store.startRound(payload)
    expect(offsets).toEqual([2500, 0, 0])
  })

  it('ignores inconsistent payloads', async () => {
    const store = useCrazyTimeStore()
    expect(await store.startRound({ ...roundOn('TEN'), winningSegment: WHEEL_ORDER.indexOf('CASH_HUNT') })).toBe(false)
    expect(store.phase).toBe('betting')
  })

  it('holds a pick window open, hides the board until it closes, and pays the chosen tile', async () => {
    const store = useCrazyTimeStore()
    const session = useSessionStore()
    const events: CrazyEvent[] = []
    store.channel.attach(async (event) => {
      events.push(event)
    })
    store.placeBet('CASH_HUNT', 10)
    const balance = session.balance
    const payload = roundOn('CASH_HUNT')
    const done = store.startRound(payload)
    await vi.advanceTimersByTimeAsync(0)
    expect(store.phase).toBe('bonus-pick')
    expect(store.pick).toMatchObject({ kind: 'CASH_HUNT', canPick: true, open: true, selection: null })
    expect(store.snapshot.bonus).toBeNull()
    expect(store.round).not.toHaveProperty('bonus')
    expect(store.choosePick('green')).toBe(false)
    expect(store.choosePick(3)).toBe(true)
    expect(store.choosePick(40)).toBe(true)
    await vi.advanceTimersByTimeAsync(TIMING.pickWindowMs - 1)
    expect(store.phase).toBe('bonus-pick')
    await vi.advanceTimersByTimeAsync(1)
    await done
    const tiles = payload.bonus!.kind === 'CASH_HUNT' ? payload.bonus!.tiles : []
    expect(store.lastResult).toMatchObject({ pick: 40, pickedByDefault: false, won: payoutFor(10, tiles[40]!) })
    expect(session.balance).toBe(balance + payoutFor(10, tiles[40]!))
    expect(events.map((event) => event.type)).toEqual(['spin', 'top-slot', 'bonus-intro', 'bonus-pick', 'cash-hunt-reveal', 'payout'])
    expect(store.choosePick(5)).toBe(false)
  })

  it('draws a pick for you when the window times out, even with nobody watching', async () => {
    const store = useCrazyTimeStore()
    store.placeBet('CRAZY_TIME', 20)
    const payload = roundOn('CRAZY_TIME')
    const done = store.startRound(payload)
    await vi.advanceTimersByTimeAsync(TIMING.pickWindowMs)
    await done
    const round = resolveRound(payload)
    const choice = defaultPick(round, 'u-you')
    expect(store.lastResult).toMatchObject({
      pick: choice,
      pickedByDefault: true,
      won: payoutFor(20, finalMultiplier(round, choice).multiplier),
    })
  })

  it('skip() closes the window at once', async () => {
    const store = useCrazyTimeStore()
    store.placeBet('CRAZY_TIME', 20)
    const done = store.startRound(roundOn('CRAZY_TIME'))
    await vi.advanceTimersByTimeAsync(0)
    store.choosePick('yellow')
    store.skip()
    await done
    expect(store.lastResult?.pick).toBe('yellow')
  })

  it('does not wait for a pick you cannot make', async () => {
    const store = useCrazyTimeStore()
    expect(await store.startRound(roundOn('CASH_HUNT'))).toBe(true)
    expect(store.lastResult).toMatchObject({ multiplier: null, won: 0 })
  })

  it('presents every bonus, one event per pachinko drop and flapper spin', async () => {
    for (const spot of ['COIN_FLIP', 'PACHINKO', 'CRAZY_TIME'] as const) {
      setActivePinia(createPinia())
      const store = useCrazyTimeStore()
      const events: CrazyEvent[] = []
      store.channel.attach(async (event) => {
        events.push(event)
      })
      const payload = roundOn(spot)
      await store.startRound(payload)
      const bonus = payload.bonus!
      const steps = bonus.kind === 'PACHINKO' ? bonus.drops.length : bonus.kind === 'CRAZY_TIME' ? bonus.spins.length : 1
      const reveal = { COIN_FLIP: 'coin-flip', PACHINKO: 'pachinko-drop', CRAZY_TIME: 'crazy-spin' }[spot]
      expect(events.filter((event) => event.type === reveal)).toHaveLength(steps)
      expect(events.at(-1)!.type).toBe('payout')
      expect(store.snapshot.bonusStep).toBe(steps)
    }
  })

  it('demo rounds from tick() agree between wheel and result', async () => {
    const store = useCrazyTimeStore()
    store.setRng(createSeededRng('demo'))
    for (let i = 0; i < 25; i += 1) {
      store.countdown = 1
      store.tick()
      await vi.advanceTimersByTimeAsync(TIMING.pickWindowMs)
      expect(store.phase).toBe('betting')
      expect(WHEEL_ORDER[segmentAtAngle(store.angle)]).toBe(store.lastResult!.winningSpot)
      expect(store.history[0]).toBe(store.lastResult!.winningSpot)
    }
  })
})
