import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createSeededRng, engineFor } from '@/shared/explosivo'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
vi.stubGlobal('document', { documentElement: { dataset: {} } })

const { useExplosivoStore } = await import('./explosivo')
const { useSessionStore } = await import('./session')

describe('explosivo store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('opens on a grid without a win', () => {
    const game = useExplosivoStore()
    expect(engineFor().findClusters(game.snapshot.grid)).toEqual([])
  })

  it('settles at once and plays through with no presenter attached', async () => {
    const game = useExplosivoStore()
    const session = useSessionStore()
    game.setRng(createSeededRng('store-plain'))
    const before = session.balance
    const round = (await game.spin())!
    expect(session.balance).toBe(before - round.cost + round.win)
    expect(session.visibleBalance).toBe(session.balance)
    expect(game.presenting).toBe(false)
    expect(game.announcement).not.toBe('')
  })

  it('keeps the win out of the visible balance until the presentation resolves', async () => {
    const game = useExplosivoStore()
    const session = useSessionStore()
    // First seed with a win.
    let seed = 0
    for (;;) {
      game.setRng(createSeededRng(`store-win-${seed}`))
      const probe = createSeededRng(`store-win-${seed}`)
      const { spin } = await import('@/shared/explosivo')
      if (spin(probe, { bet: game.bet }).win > 0) break
      seed += 1
    }
    let release: () => void = () => {}
    const seen: string[] = []
    game.channel.attach((event) => {
      seen.push(event.type)
      if (event.type !== 'RESULT') return Promise.resolve()
      return new Promise<void>((resolve) => (release = resolve))
    })
    const before = session.balance
    const pending = game.spin()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const round = game.outcome!
    expect(game.presenting).toBe(true)
    expect(session.balance).toBe(before - round.cost + round.win)
    expect(session.visibleBalance).toBe(before - round.cost)
    expect(game.announcement).toBe('')
    expect(game.snapshot.grid).toEqual(round.spins.at(-1)!.final)
    release()
    await pending
    expect(session.visibleBalance).toBe(session.balance)
    expect(seen[0]).toBe('SPIN_START')
    expect(seen.at(-1)).toBe('RESULT')
  })

  it('reveals everything when the presentation is skipped mid-cascade (route change)', async () => {
    const game = useExplosivoStore()
    const session = useSessionStore()
    game.setRng(createSeededRng('store-skip'))
    const detach = game.channel.attach(() => new Promise<void>(() => {}))
    const pending = game.spin()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(game.presenting).toBe(true)
    detach() // the view unmounting
    const round = (await pending)!
    expect(game.presenting).toBe(false)
    expect(session.visibleBalance).toBe(session.balance)
    expect(game.shown.roundWin).toBe(round.win)
  })

  it('refuses a spin it cannot pay for and never goes negative', async () => {
    const game = useExplosivoStore()
    const session = useSessionStore()
    session.balance = 50
    game.setBet(100)
    expect(await game.spin()).toBeNull()
    expect(session.balance).toBe(50)
  })

  it('buys a scatter spin that grants the feature and settles it like any other round', async () => {
    const game = useExplosivoStore()
    const session = useSessionStore()
    game.setRng(createSeededRng('store-buy'))
    expect(game.bonusCost).toBe(9360)
    const before = session.balance
    const round = (await game.buyFeature())!
    expect(round.bonusBuy).toBe(true)
    expect(round.cost).toBe(9360)
    expect(session.balance).toBe(before - 9360 + round.win)
    expect(session.visibleBalance).toBe(session.balance)
    expect(game.presenting).toBe(false)
    expect(round.spins[0]!.free).toBe(false)
    expect(round.spins[0]!.scatters).toHaveLength(3)
    expect(round.spins.slice(1).every((s) => s.free)).toBe(true)
  })

  it('refuses a feature buy it cannot pay for', async () => {
    const game = useExplosivoStore()
    const session = useSessionStore()
    session.balance = 9000
    expect(game.canBuyBonus).toBe(false)
    expect(await game.buyFeature()).toBeNull()
    expect(session.balance).toBe(9000)
  })
})
