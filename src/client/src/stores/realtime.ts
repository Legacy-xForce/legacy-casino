import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { createMockSocket } from '@/lib/realtime'
import type { ApiActivityEvent, ApiChatMessage, ApiPresence } from '@/shared/social'
import type { ActivityEvent, ChatMessage } from '@/types'
import { useAccountStore } from './account'
import { useActivityStore } from './activity'
import { useChatStore } from './chat'
import { useCrazyTimeStore } from './crazyTime'
import { useMarketsStore } from './markets'
import { usePresenceStore } from './presence'
import { useRouletteStore } from './roulette'

export const useRealtimeStore = defineStore('realtime', () => {
  const account = useAccountStore()
  const lastEvent = ref('—')
  /** Practice mode: sign-in is off and a local feed stands in for the server. */
  const mock = !account.enabled
  const mockConnected = ref(true)
  const connected = computed(() => (mock ? mockConnected.value : account.link === 'online'))

  return { connected, mock, lastEvent, mockConnected }
})

let registered = false

/** Listens to the server, and without one to the local practice feed. */
export function registerRealtime() {
  if (registered) return
  registered = true

  const account = useAccountStore()
  const realtime = useRealtimeStore()
  const presence = usePresenceStore()
  const chat = useChatStore()
  const activity = useActivityStore()

  if (account.enabled) {
    const heard = (name: string) => (realtime.lastEvent = name)
    const readAll = () => Promise.allSettled([presence.load(), activity.load(), chat.reopen()]).then(() => heard('snapshot'))
    account.watch({
      events: {
        'presence:update': (payload) => (presence.receive(payload as ApiPresence), heard('presence:update')),
        'chat:message': (payload) => (chat.receive(payload as ApiChatMessage), heard('chat:message')),
        'activity:new': (payload) => (activity.receive(payload as ApiActivityEvent), heard('activity:new')),
      },
      // Each connection, the first and every later one, may have missed something.
      connected: () => void readAll(),
    })
    return
  }

  const markets = useMarketsStore()
  const crazy = useCrazyTimeStore()
  const roulette = useRouletteStore()
  const socket = createMockSocket()

  const track = (name: string) => {
    realtime.lastEvent = name
    realtime.mockConnected = socket.connected
  }

  socket.on('presence:update', (payload) => {
    presence.apply(payload)
    track('presence:update')
  })
  socket.on('activity:new', (event: ActivityEvent) => {
    activity.add(event)
    track('activity:new')
  })
  socket.on('chat:message', (message: ChatMessage) => chat.add(message))
  socket.on('market:trade', (payload: Parameters<typeof markets.applyRemoteTrade>[0]) => {
    markets.applyRemoteTrade(payload)
    track('market:trade')
  })
  // Closing times and dispute windows pass without any event.
  markets.advance()
  window.setInterval(() => markets.advance(), 30_000)
  socket.on('crazy:round:start', (payload: Parameters<typeof crazy.startRound>[0]) => {
    if (!crazy.server && !crazy.held) void crazy.startRound(payload)
    track('crazy:round:start')
  })
  socket.on('roulette:round:start', (payload: Parameters<typeof roulette.startRound>[0]) => {
    if (!roulette.server) void roulette.startRound(payload)
    track('roulette:round:start')
  })
}
