import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api/client'
import { createLiveClient, type LiveSocket } from './client'

type Answer = (message: { seq: number; epoch: string }) => unknown

function fakeServer(answer: Answer = (message) => ({ ok: true, seq: message.seq, result: 'done' })) {
  const state = { answer, refuse: false, lastSeq: 0, sent: [] as unknown[], tickets: [] as string[], sockets: [] as { up: boolean }[] }
  let issued = 0
  const client = createLiveClient({
    url: 'https://api.test',
    clientId: 'client-one',
    ticket: async () => `t${++issued}`,
    open: async (_url, auth) => {
      state.tickets.push(auth.ticket)
      const link = { up: true }
      state.sockets.push(link)
      const socket: LiveSocket = {
        get connected() {
          return link.up
        },
        once(event, handler: (payload: unknown) => void) {
          if (event === 'hello' && !state.refuse) queueMicrotask(() => handler({ epoch: 'e1', seq: state.lastSeq }))
          if (event === 'connect_error' && state.refuse) queueMicrotask(() => handler(new Error('unauthorized')))
        },
        emitWithAck: async (_event, payload) => {
          state.sent.push(payload)
          return state.answer(payload as never)
        },
        disconnect: () => void (link.up = false),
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
})
