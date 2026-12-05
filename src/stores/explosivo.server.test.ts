import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiMe } from '@/shared/api'
import { createSeededRng, spin, type RoundOutcome, type SpinEvent } from '@/shared/explosivo'
import { useAccountStore } from './account'
import { useExplosivoStore } from './explosivo'
import { useSessionStore } from './session'

vi.mock('@/lib/api/config', () => ({ apiUrl: 'https://api.test', serverAccounts: true }))

const live = vi.hoisted(() => ({ intent: vi.fn() }))
vi.mock('@/lib/live/client', () => ({ createLiveClient: () => ({ intent: live.intent, close: () => {} }) }))

/** A round from the real rules that wins something, as the server would send it. */
function winningRound(): RoundOutcome {
  for (let n = 0; ; n += 1) {
    const round = spin(createSeededRng(`server-${n}`), { bet: 100, roundId: 'r-1' })
    if (round.win > 0) return round
  }
}

const me: ApiMe = {
  id: 'sub-ada',
  username: 'ada',
  displayName: 'Ada',
  avatarUrl: null,
  isAdmin: false,
  balance: 500,
  netWorth: 500,
  tableChips: 0,
  streak: 1,
  dailyAvailable: null,
  bailoutAvailable: false,
}

describe('slots with a casino server', () => {
  let saved: ApiMe

  beforeEach(async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    setActivePinia(createPinia())
    saved = me
    live.intent.mockReset()
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/api/v1/me')) return Response.json(saved)
      if (url.includes('/ledger')) {
        const entry = (id: string, type: string, amount: number) => {
          const ref = { referenceType: 'GAME_ROUND', referenceId: 'r-1' }
          return { id, type, amount, balanceAfter: 0, ...ref, createdAt: '2026-12-05T10:00:00.000Z' }
        }
        const played = saved === me ? [] : [entry('w', 'GAME_PAYOUT', 40), entry('b', 'BET_PLACED', -100)]
        return Response.json({ entries: played, next: null })
      }
      return Response.json({ standings: [] })
    })
    const auth = (await import('./auth')).useAuthStore()
    auth.getAccessToken = async () => 'token'
    await useAccountStore().load()
  })
  afterEach(() => vi.unstubAllGlobals())

  /** The server settles `round`: its later answers show the new balance. */
  function serverPlays(round: RoundOutcome) {
    live.intent.mockImplementation(async () => {
      const balance = saved.balance - round.cost + round.win
      saved = { ...saved, balance, netWorth: balance }
      return { outcome: round, seedHash: 'h', balance }
    })
  }

  it('asks the server, and shows its win only after the reels', async () => {
    const [game, session] = [useExplosivoStore(), useSessionStore()]
    const round = winningRound()
    serverPlays(round)
    let finish = () => {}
    const reels = new Promise<void>((resolve) => (finish = resolve))
    const detach = game.channel.attach((event: SpinEvent) => (event.type === 'RESULT' ? reels : Promise.resolve()))

    const playing = game.spin()
    expect(game.sending).toBe(true)
    expect(await game.spin()).toBeNull()
    await vi.waitFor(() => expect(game.presenting).toBe(true))
    expect(live.intent).toHaveBeenCalledExactlyOnceWith('SPIN', { bet: 100, mode: 'base' }, undefined)
    expect(session.balance).toBe(400 + round.win)
    expect(session.visibleBalance).toBe(400)
    await useAccountStore().refresh()
    expect(session.history.map((entry) => entry.label)).toEqual(['Bet'])
    expect(session.visibleBalance).toBe(400)

    finish()
    await playing
    expect(game.outcome).toEqual(round)
    expect(session.visibleBalance).toBe(400 + round.win)
    expect(session.history.map((entry) => entry.label)).toEqual(['Win', 'Bet'])
    expect(session.practice).toBe(0)
    detach()
  })

  it('names the mode', async () => {
    const game = useExplosivoStore()
    serverPlays(winningRound())
    game.setAnte(true)
    await game.spin()
    expect(live.intent).toHaveBeenLastCalledWith('SPIN', { bet: 100, mode: 'ante' }, undefined)
  })

  it('bets only saved chips, never practice ones', () => {
    const [game, session] = [useExplosivoStore(), useSessionStore()]
    session.applyDelta(100_000, 'Practice win')
    expect(session.spendable).toBe(500)
    expect(game.canSpin).toBe(true)
    expect(game.canBuyBonus).toBe(false)
  })

  it('says why a spin did not happen, and moves nothing', async () => {
    const [game, session] = [useExplosivoStore(), useSessionStore()]
    live.intent.mockRejectedValue(new Error('Not enough chips'))
    expect(await game.spin()).toBeNull()
    expect(game.problem).toBe('Not enough chips')
    expect(game.busy).toBe(false)
    expect(game.outcome).toBeNull()
    expect(session.visibleBalance).toBe(500)
    serverPlays(winningRound())
    await game.spin()
    expect(game.problem).toBeNull()
  })
})
