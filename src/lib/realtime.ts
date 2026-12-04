import { ACTIVITY, USERS } from '@/mock/data'
import { createCrazyFeed } from '@/shared/crazytime/feed'
import { createRouletteFeed } from '@/shared/roulette/feed'
import { createCryptoRng } from '@/shared/rng'
import type { ActivityEvent } from '@/types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (payload: any) => void

export interface RealtimeSocket {
  connected: boolean
  on(event: string, handler: Handler): void
  off(event: string, handler: Handler): void
  emit(event: string, payload?: unknown): void
}

class MockSocket implements RealtimeSocket {
  connected = true
  private handlers = new Map<string, Set<Handler>>()
  private timers: number[] = []

  constructor() {
    // A stand-in for the backend: same event names, same payload shapes.
    this.timers.push(
      window.setInterval(() => {
        const online = USERS.filter(() => Math.random() > 0.25).map((user) => user.id)
        this.dispatch('presence:update', {
          onlineIds: online,
          activity: {
            'u-you': 'Blackjack · Table 2',
            'u-marco': 'Poker · Table 1',
            'u-elia': 'Crazy Time',
            'u-sofia': 'Roulette',
            'u-giulia': 'Lobby',
          },
        })
      }, 9000),
    )

    // Other members betting now and then; the store applies the same limits as for you.
    this.timers.push(
      window.setInterval(() => {
        const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!
        const marketId = pick(['m1', 'm2', 'm3'])
        this.dispatch('market:trade', {
          marketId,
          optionId: `${marketId}${pick(marketId === 'm1' ? ['a', 'b', 'c'] : ['a', 'b'])}`,
          userId: pick(USERS.filter((user) => !user.isYou)).id,
          chips: 10 + 10 * Math.floor(Math.random() * 6),
        })
      }, 17000),
    )

    // Rounds come from the same resolver as the demo spin, so they always agree.
    const nextRound = createCrazyFeed(createCryptoRng())
    this.timers.push(
      window.setInterval(() => {
        this.dispatch('crazy:round:start', nextRound(Date.now()))
      }, 32000),
    )
    const nextRouletteRound = createRouletteFeed(createCryptoRng())
    this.timers.push(
      window.setInterval(() => {
        this.dispatch('roulette:round:start', nextRouletteRound(Date.now()))
      }, 45000),
    )

    this.timers.push(
      window.setInterval(() => {
        const base = ACTIVITY[Math.floor(Math.random() * ACTIVITY.length)]!
        const event: ActivityEvent = { ...base, id: `live-${Date.now()}` }
        this.dispatch('activity:new', event)
      }, 48000),
    )
  }

  private dispatch(event: string, payload: unknown) {
    this.handlers.get(event)?.forEach((handler) => handler(payload))
  }

  on(event: string, handler: Handler) {
    const set = this.handlers.get(event) ?? new Set<Handler>()
    set.add(handler)
    this.handlers.set(event, set)
  }

  off(event: string, handler: Handler) {
    this.handlers.get(event)?.delete(handler)
  }

  emit(event: string, payload?: unknown) {
    this.dispatch(event, payload)
  }

  disconnect() {
    this.connected = false
    this.timers.forEach((timer) => window.clearInterval(timer))
    this.timers = []
  }
}

/**
 * The real client, fetched only when a backend is configured so the mock build does
 * not carry it. Calls made before it arrives are applied in order.
 */
class LazySocket implements RealtimeSocket {
  private client: RealtimeSocket | null = null
  private queue: ((client: RealtimeSocket) => void)[] = []

  constructor(url: string) {
    void import('socket.io-client').then(({ io }) => {
      const client = io(url, { transports: ['websocket'], autoConnect: true }) as RealtimeSocket
      this.client = client
      this.queue.splice(0).forEach((run) => run(client))
    })
  }

  get connected() {
    return this.client?.connected ?? false
  }

  private run(call: (client: RealtimeSocket) => void) {
    if (this.client) call(this.client)
    else this.queue.push(call)
  }

  on(event: string, handler: Handler) {
    this.run((client) => client.on(event, handler))
  }

  off(event: string, handler: Handler) {
    this.run((client) => client.off(event, handler))
  }

  emit(event: string, payload?: unknown) {
    this.run((client) => client.emit(event, payload))
  }
}

const url = (import.meta.env.VITE_REALTIME_URL as string | undefined)?.trim()

export const isMockRealtime = !url
export const socket: RealtimeSocket = url ? new LazySocket(url) : new MockSocket()
