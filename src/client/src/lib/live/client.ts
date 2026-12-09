/**
 * The casino server's live connection (`src/shared/live.ts`). Opened when first
 * needed, with a fresh ticket each time, and kept open while something watches. An
 * intent is sent once: if its answer is lost, nothing is repeated and the server's
 * figures say what happened.
 */
import { ApiError } from '@/lib/api/client'
import type { LiveAck, LiveBye, LiveHello, LiveIntent } from '@/shared/live'

const TIMEOUT_MS = 8000
/** Reconnecting waits this long, doubling up to the second. */
const RETRY_MS = [1000, 30_000] as const
const UNREACHED = 'The casino server isn’t answering. Nothing was bet.'
const UNCONFIRMED = 'The casino server didn’t confirm that. Your chips show what happened.'

/** The part of a Socket.IO client used here. */
export interface LiveSocket {
  readonly connected: boolean
  once(event: string, handler: (payload: unknown) => void): unknown
  on(event: string, handler: (payload: unknown) => void): unknown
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
    on: (event, handler) => socket.on(event, handler),
    emitWithAck: (event, payload, timeoutMs) => socket.timeout(timeoutMs).emitWithAck(event, payload),
    disconnect: () => void socket.disconnect(),
  }
}

/** `online`: a connection is open. `offline`: something is watching and none is. */
export type LiveStatus = 'idle' | 'online' | 'offline'

export interface LiveClientOptions {
  url: string
  ticket: () => Promise<string>
  /** Stable across reconnects, so the server can tell a repeat from a new intent. */
  clientId?: string
  open?: OpenSocket
  /** Called whenever the connection comes up or is lost while something watches. */
  onStatus?: (status: LiveStatus) => void
}

export interface Watch {
  /** Server messages by event name. */
  events: Record<string, (payload: unknown) => void>
  /** A connection has opened, the first or a later one: whatever was missed needs reading. */
  connected(): void
}

interface Connection {
  socket: LiveSocket
  epoch: string
  seq: number
}

export function createLiveClient({ url, ticket, clientId = crypto.randomUUID(), open = openSocket, onStatus }: LiveClientOptions) {
  let current: Connection | null = null
  let connecting: Promise<Connection> | null = null
  const watches = new Set<Watch>()
  let retry: ReturnType<typeof setTimeout> | undefined
  let delay: number = RETRY_MS[0]
  let status: LiveStatus = 'idle'

  function report(next: LiveStatus) {
    if (next === status) return
    status = next
    onStatus?.(next)
  }

  /** Opens a connection for those watching, trying again until one holds. */
  function keep() {
    clearTimeout(retry)
    if (!watches.size) return
    connection().catch(later)
  }

  function later() {
    clearTimeout(retry)
    if (!watches.size) return
    report('offline')
    retry = setTimeout(keep, delay)
    delay = Math.min(delay * 2, RETRY_MS[1])
  }

  function listen(socket: LiveSocket, watch: Watch) {
    for (const [event, handler] of Object.entries(watch.events)) socket.on(event, (payload) => watches.has(watch) && handler(payload))
  }

  async function dial(): Promise<Connection> {
    const admission = await ticket().catch((failure: unknown) => {
      // An unreachable server: whatever the intent was, it never left.
      throw failure instanceof ApiError && failure.status !== 0 ? failure : new ApiError(0, UNREACHED)
    })
    const socket = await open(url, { ticket: admission, clientId })
    // Before `hello`, so nothing said right after it is missed.
    for (const watch of watches) listen(socket, watch)
    socket.on('bye', (payload) => (payload as LiveBye).reason === 'signed_out' && watches.clear())
    socket.on('disconnect', () => {
      if (current?.socket === socket) current = null
      later()
    })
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
      .then((next) => {
        current = next
        delay = RETRY_MS[0]
        report('online')
        queueMicrotask(() => watches.forEach((watch) => watch.connected()))
        return next
      })
      .finally(() => (connecting = null))
    return connecting
  }

  function drop() {
    current?.socket.disconnect()
    current = null
  }

  return {
    /** Stays connected and passes on what the server says, until the returned function is called. */
    watch(watch: Watch) {
      watches.add(watch)
      if (current?.socket.connected) {
        listen(current.socket, watch)
        queueMicrotask(() => watch.connected())
      } else keep()
      return () => {
        watches.delete(watch)
        if (!watches.size) {
          clearTimeout(retry)
          report('idle')
        }
      }
    },
    async intent<T>(type: string, data: unknown, roundId?: string): Promise<T> {
      const link = await connection()
      const message: LiveIntent = { type, data, roundId, epoch: link.epoch, seq: ++link.seq }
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
    close() {
      watches.clear()
      clearTimeout(retry)
      drop()
      report('idle')
    },
  }
}
