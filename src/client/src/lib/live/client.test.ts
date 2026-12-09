import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api/client'
import { createLiveClient, type LiveSocket } from './client'

type Answer = (message: { seq: number; epoch: string }) => unknown

interface FakeLink {
  up: boolean
  handlers: Map<string, ((payload: unknown) => void)[]>
}

const say = (link: FakeLink, event: string, payload?: unknown) => link.handlers.get(event)?.forEach((handler) => handler(payload))

function drop(link: FakeLink) {
  if (!link.up) return
  link.up = false
  say(link, 'disconnect')
}

function fakeServer(answer: Answer = (message) => ({ ok: true, seq: message.seq, result: 'done' })) {
  const state = { answer, refuse: false, lastSeq: 0, sent: [] as unknown[], tickets: [] as string[], sockets: [] as FakeLink[] }
  let issued = 0
  const client = createLiveClient({
    url: 'https://api.test',
    clientId: 'client-one',
    ticket: async () => `t${++issued}`,
    open: async (_url, auth) => {
      state.tickets.push(auth.ticket)
      const link: FakeLink = { up: true, handlers: new Map() }
      state.sockets.push(link)
      const socket: LiveSocket = {
        get connected() {
          return link.up
        },
        on(event, handler: (payload: unknown) => void) {
          link.handlers.set(event, [...(link.handlers.get(event) ?? []), handler])
        },
        once(event, handler: (payload: unknown) => void) {
          if (event === 'hello' && !state.refuse) queueMicrotask(() => handler({ epoch: 'e1', seq: state.lastSeq }))
          if (event === 'connect_error' && state.refuse) queueMicrotask(() => handler(new Error('unauthorized')))
        },
        emitWithAck: async (_event, payload) => {
          state.sent.push(payload)
          return state.answer(payload as never)
        },
        disconnect: () => void drop(link),
      }
      return socket
    },
  })
  return { state, client }
}

describe('live client', () => {
  it('connects once and counts upward from where the server is', async () => {
    const { state, client } = fakeServer()
    state.lastSeq = 4
    await expect(Promise.all([client.intent('SPIN', { bet: 100 }), client.intent('SPIN', {})])).resolves.toEqual(['done', 'done'])
    expect(state.tickets).toEqual(['t1'])
    expect(state.sent).toMatchObject([{ type: 'SPIN', epoch: 'e1', seq: 5, data: { bet: 100 } }, { seq: 6 }])
  })

  it('opens a new connection, with a new ticket, after the server closes one', async () => {
    const { state, client } = fakeServer()
    await client.intent('SPIN', {})
    state.sockets[0]!.up = false
    await client.intent('SPIN', {})
    expect(state.tickets).toEqual(['t1', 't2'])
  })

  it('reports an unreachable server as nothing bet', async () => {
    const client = createLiveClient({ url: 'https://api.test', ticket: () => Promise.reject(new ApiError(0, 'no answer')) })
    await expect(client.intent('SPIN', {})).rejects.toThrow('Nothing was bet')
  })

  it('stays connected while watched, and says when it is back', async () => {
    vi.useFakeTimers()
    const { state, client } = fakeServer()
    const heard: unknown[] = []
    let connected = 0
    const stop = client.watch({ events: { news: (payload) => heard.push(payload) }, connected: () => (connected += 1) })
    await vi.advanceTimersByTimeAsync(0)
    say(state.sockets[0]!, 'news', 'first')
    drop(state.sockets[0]!)
    await vi.advanceTimersByTimeAsync(1000)
    say(state.sockets[1]!, 'news', 'second')
    expect([heard, connected, state.tickets]).toEqual([['first', 'second'], 2, ['t1', 't2']])

    stop()
    say(state.sockets[1]!, 'news', 'third')
    drop(state.sockets[1]!)
    await vi.advanceTimersByTimeAsync(60_000)
    expect([heard.length, state.sockets.length]).toEqual([2, 2])
    vi.useRealTimers()
  })

  it('stops watching when the server says the session is over', async () => {
    vi.useFakeTimers()
    const { state, client } = fakeServer()
    client.watch({ events: {}, connected: () => {} })
    await vi.advanceTimersByTimeAsync(0)
    say(state.sockets[0]!, 'bye', { reason: 'signed_out' })
    drop(state.sockets[0]!)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(state.sockets).toHaveLength(1)
    vi.useRealTimers()
  })

  it('says why an intent was refused', async () => {
    const { client } = fakeServer(() => ({ ok: false, seq: 1, error: 'insufficient_funds', message: 'Not enough chips' }))
    await expect(client.intent('SPIN', {})).rejects.toThrow('Not enough chips')
  })

  it('never sends an unanswered intent again', async () => {
    const lost = vi.fn(() => {
      throw new Error('timeout')
    })
    const { state, client } = fakeServer(lost)
    await expect(client.intent('SPIN', {})).rejects.toThrow('didn’t confirm')
    expect(lost).toHaveBeenCalledOnce()
    expect(state.sockets[0]!.up).toBe(false)
  })

  it('reports a connection that is refused, having sent nothing', async () => {
    const { state, client } = fakeServer()
    state.refuse = true
    await expect(client.intent('SPIN', {})).rejects.toThrow('Nothing was bet')
    expect(state.sent).toEqual([])
    state.refuse = false
    await expect(client.intent('SPIN', {})).resolves.toBe('done')
  })

  it('reports offline while watched and down, online once back, and idle when nobody watches', async () => {
    vi.useFakeTimers()
    const seen: string[] = []
    const state = { sockets: [] as FakeLink[] }
    const again = createLiveClient({
      url: 'https://api.test',
      ticket: async () => 't',
      onStatus: (status) => seen.push(status),
      open: async () => {
        const link: FakeLink = { up: true, handlers: new Map() }
        state.sockets.push(link)
        return {
          get connected() {
            return link.up
          },
          on: (event, handler) =>
            void link.handlers.set(event, [...(link.handlers.get(event) ?? []), handler as (payload: unknown) => void]),
          once: (event, handler) =>
            event === 'hello' && queueMicrotask(() => (handler as (payload: unknown) => void)({ epoch: 'e1', seq: 0 })),
          emitWithAck: async () => ({ ok: true, seq: 1, result: 'done' }),
          disconnect: () => drop(link),
        } satisfies LiveSocket
      },
    })
    const stop = again.watch({ events: {}, connected() {} })
    await vi.advanceTimersByTimeAsync(0)
    drop(state.sockets[0]!)
    await vi.advanceTimersByTimeAsync(1000)
    stop()
    expect(seen).toEqual(['online', 'offline', 'online', 'idle'])
    vi.useRealTimers()
  })
})
