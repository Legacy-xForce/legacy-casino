import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { isHidden } from '@/shared/cards'

// The session store reads localStorage on creation; node has none.
const memory = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
})
vi.stubGlobal('document', { documentElement: { dataset: {} } })

const { useBlackjackStore } = await import('./blackjack')
const { usePokerStore } = await import('./poker')
const { useSessionStore } = await import('./session')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

/** Has rank/suit anywhere for a card id that should be hidden? */
function leaksHidden(value: unknown, hiddenIds: Set<string>): boolean {
  let leak = false
  JSON.stringify(value, (_key, v) => {
    if (v && typeof v === 'object' && 'id' in v && hiddenIds.has(v.id) && ('rank' in v || 'suit' in v)) leak = true
    return v
  })
  return leak
}

describe('blackjack store', () => {
  it('plays full rounds; double never changes the next base bet; balance reconciles', async () => {
    const table = useBlackjackStore()
    const session = useSessionStore()
    const seen: string[] = []
    table.channel.attach(async (event) => void seen.push(event.type))
    table.bet = 100
    for (let roundNo = 0; roundNo < 30; roundNo += 1) {
      const before = session.balance
      table.start()
      let staked = 0
      let paid = 0
      const detach = table.channel.attach(async (event) => {
        if (event.type === 'round-end') {
          const mine = event.results.find((r) => r.seat === table.yourSeat!.seat)!
          staked = mine.staked
          paid = mine.paid
        }
        if (event.type === 'card-dealt' && event.to === 'dealer' && event.hole) expect(isHidden(event.card)).toBe(true)
      })
      for (let step = 0; step < 200 && table.snapshot.phase !== 'WAITING_FOR_BETS'; step += 1) {
        await vi.advanceTimersByTimeAsync(500)
        if (table.insuranceOffer) table.insure(false)
        if (table.canAct) {
          if (table.legal.includes('double')) table.double()
          else table.stand()
        }
        if (table.snapshot.phase === 'PAYOUT') await vi.advanceTimersByTimeAsync(4000)
      }
      detach()
      expect(table.snapshot.phase).toBe('WAITING_FOR_BETS')
      expect(table.bet).toBe(100)
      expect(session.balance).toBe(before - staked + paid)
    }
  })

  it('auto-stands your hand on timeout via tick()', async () => {
    const table = useBlackjackStore()
    table.start()
    for (let i = 0; i < 40 && !table.canAct && !table.insuranceOffer && table.snapshot.phase !== 'PAYOUT'; i += 1)
      await vi.advanceTimersByTimeAsync(500)
    if (!table.canAct && !table.insuranceOffer) return // round ended on naturals; nothing to time out
    const turnSeat = table.snapshot.turn!.seat
    for (let i = 0; i < 16; i += 1) table.tick()
    await vi.advanceTimersByTimeAsync(0)
    expect(table.snapshot.turn?.seat === turnSeat && table.canAct && table.countdown <= 0).toBe(false)
  })
})

describe('poker store', () => {
  it('opens on a valid hand in progress: flop out, your hole cards, opponents hidden', () => {
    const game = usePokerStore()
    const snap = game.snapshot
    expect(snap.phase).toBe('FLOP')
    expect(snap.board.length).toBe(3)
    expect(snap.potTotal).toBe(95)
    const you = snap.seats.find((s) => s.isYou)!
    expect(you.cards.length).toBe(2)
    expect(you.cards.every((c) => !isHidden(c))).toBe(true)
    const others = snap.seats.filter((s) => !s.isYou && s.inHand && !s.folded)
    expect(others.length).toBeGreaterThan(0)
    for (const seat of others) expect(seat.cards.every((c) => isHidden(c) && Object.keys(c).length === 2)).toBe(true)
    expect(snap.seats.filter((s) => s.folded).every((s) => s.cards.length === 0)).toBe(true)
  })

  it('runs many hands with bots and you; chips conserved; nothing hidden leaks', async () => {
    const game = usePokerStore()
    const total = () => game.snapshot.seats.reduce((s, seat) => s + seat.stack, 0) + game.snapshot.potTotal
    const hiddenIds = new Set<string>()
    let leaked = false
    game.channel.attach(async (event) => {
      if (event.type === 'hole-dealt' && isHidden(event.card)) hiddenIds.add(event.card.id)
      if (event.type === 'showdown') event.hands.forEach((h) => h.cards.forEach((c) => hiddenIds.delete(c.id)))
      if (leaksHidden(event, hiddenIds)) leaked = true
    })
    for (const seat of game.snapshot.seats) for (const c of seat.cards) if (isHidden(c)) hiddenIds.add(c.id)
    game.resume()
    let handTotal = total()
    let hands = 0
    let last = game.snapshot.handId
    for (let i = 0; i < 3000 && hands < 25; i += 1) {
      await vi.advanceTimersByTimeAsync(700)
      if (game.yourTurn) {
        const l = game.legal!
        game.act(l.check ? 'check' : Math.random() < 0.5 ? 'call' : 'fold')
      }
      if (leaksHidden(game.snapshot, hiddenIds)) leaked = true
      if (game.snapshot.handId !== last) {
        // Between hands busted mock players rebuy, so conservation is checked per hand.
        hands += 1
        last = game.snapshot.handId
        handTotal = total()
      } else {
        expect(total()).toBe(handTotal)
      }
    }
    expect(hands).toBeGreaterThanOrEqual(10)
    expect(leaked).toBe(false)
  }, 30_000)

  it('switching tables skips the presenter and drops stale timers', async () => {
    const game = usePokerStore()
    game.resume()
    game.selectTable('p2')
    expect(game.snapshot.tableId).toBe('p2')
    game.selectTable('p1')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(game.snapshot.tableId).toBe('p1')
  })
})

describe('poker seats', () => {
  it('buys in between 40 and 200 big blinds, never more than the balance', async () => {
    const game = usePokerStore()
    const session = useSessionStore()
    game.createTable()
    game.buyIn = 50
    expect(game.buyInAmount).toBe(400)
    game.buyIn = 99_999
    expect(game.buyInAmount).toBe(2000)
    session.applyDelta(500 - session.balance, 'test')
    expect(game.buyInAmount).toBe(500)
    game.join(game.activeTableId)
    expect(session.balance).toBe(0)
    expect(game.yourSeat?.stack).toBe(500)
    expect(game.canBuyIn).toBe(false)
  })

  it('sits you out after three hands run out of time, and deals you in again on return', async () => {
    const game = usePokerStore()
    game.channel.attach(async () => {})
    game.createTable()
    game.join(game.activeTableId)
    for (let i = 0; i < 2000 && !game.yourSeat?.sittingOut; i += 1) await vi.advanceTimersByTimeAsync(500)
    expect(game.yourSeat?.sittingOut).toBe(true)
    const stack = game.yourSeat!.stack
    expect(stack).toBeGreaterThan(0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(game.yourSeat!.stack).toBe(stack)
    expect(game.snapshot.seats.find((s) => s.isYou)!.inHand).toBe(false)
    game.comeBack()
    for (let i = 0; i < 200 && !game.snapshot.seats.find((s) => s.isYou)!.inHand; i += 1) await vi.advanceTimersByTimeAsync(500)
    expect(game.snapshot.seats.find((s) => s.isYou)!.inHand).toBe(true)
  }, 30_000)
})
