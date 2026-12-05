/**
 * Intents over the casino server's live connection (`src/shared/live.ts`). Opened
 * when first needed, with a fresh ticket each time. An intent is sent once: if its
 * answer is lost, nothing is repeated and the server's figures say what happened.
 */
import { ApiError } from '@/lib/api/client'
import type { LiveAck, LiveHello, LiveIntent } from '@/shared/live'

const TIMEOUT_MS = 8000
const UNREACHED = 'The casino server isn’t answering. Nothing was bet.'
const UNCONFIRMED = 'The casino server didn’t confirm that. Your chips show what happened.'

/** The part of a Socket.IO client used here. */
export interface LiveSocket {
  readonly connected: boolean
  once(event: string, handler: (payload: unknown) => void): unknown
  emitWithAck(event: string, payload: unknown, timeoutMs: number): Promise<unknown>
  disconnect(): void
}

export type OpenSocket = (url: string, auth: { ticket: string; clientId: string }) => Promise<LiveSocket>

const openSocket: OpenSocket = async (url, auth) => {
  const { io } = await import('socket.io-client')
  const socket = io(url, { transports: ['websocket'], reconnection: false, forceNew: true, auth })
  return {
    get connected() {
      return socket.connected
    },
    once: (event, handler) => socket.once(event, handler),
    emitWithAck: (event, payload, timeoutMs) => socket.timeout(timeoutMs).emitWithAck(event, payload),
    disconnect: () => void socket.disconnect(),
  }
}

export interface LiveClientOptions {
  url: string
  ticket: () => Promise<string>
  /** Stable across reconnects, so the server can tell a repeat from a new intent. */
  clientId?: string
  open?: OpenSocket
}

interface Connection {
  socket: LiveSocket
  epoch: string
  seq: number
}

export function createLiveClient({ url, ticket, clientId = crypto.randomUUID(), open = openSocket }: LiveClientOptions) {
  let current: Connection | null = null
  let connecting: Promise<Connection> | null = null

  async function dial(): Promise<Connection> {
    const admission = await ticket().catch((failure: unknown) => {
      // An unreachable server: whatever the intent was, it never left.
      throw failure instanceof ApiError && failure.status !== 0 ? failure : new ApiError(0, UNREACHED)
    })
    const socket = await open(url, { ticket: admission, clientId })
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const hello = await new Promise<LiveHello>((resolve, reject) => {
        timer = setTimeout(() => reject(new ApiError(0, UNREACHED)), TIMEOUT_MS)
        socket.once('hello', (payload) => resolve(payload as LiveHello))
        socket.once('connect_error', () => reject(new ApiError(0, UNREACHED)))
      })
      return { socket, epoch: hello.epoch, seq: hello.seq }
    } catch (failure) {
      socket.disconnect()
      throw failure
    } finally {
      clearTimeout(timer)
    }
  }

  function connection(): Promise<Connection> {
    // The server closes it on logout and token expiry; the next intent opens another.
    if (current?.socket.connected) return Promise.resolve(current)
    connecting ??= dial()
      .then((next) => (current = next))
      .finally(() => (connecting = null))
    return connecting
  }

  function drop() {
    current?.socket.disconnect()
    current = null
  }

  return {
    async intent<T>(type: string, data: unknown): Promise<T> {
      const link = await connection()
      const message: LiveIntent = { type, data, epoch: link.epoch, seq: ++link.seq }
      let ack: LiveAck
      try {
        ack = (await link.socket.emitWithAck('intent', message, TIMEOUT_MS)) as LiveAck
      } catch {
        drop()
        throw new ApiError(0, UNCONFIRMED)
      }
      if (ack.ok) return ack.result as T
      // Our count or epoch is off: start over with the server's.
      if (ack.error === 'stale_intent' || ack.error === 'duplicate_intent') drop()
      throw new ApiError(409, ack.message)
    },
    close: drop,
  }
}
