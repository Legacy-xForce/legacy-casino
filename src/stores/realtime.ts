import { defineStore } from 'pinia'
import { ref } from 'vue'
import { isMockRealtime, socket } from '@/lib/realtime'
import type { ActivityEvent, ChatMessage } from '@/types'
import { useActivityStore } from './activity'
import { useChatStore } from './chat'
import { useCrazyTimeStore } from './crazyTime'
import { useMarketsStore } from './markets'
import { usePresenceStore } from './presence'
import { useRouletteStore } from './roulette'

export const useRealtimeStore = defineStore('realtime', () => {
  const connected = ref(socket.connected)
  const mock = isMockRealtime
  const lastEvent = ref('—')

  return { connected, mock, lastEvent }
})

let registered = false

/** Subscribes every store to the same event names the backend will emit. */
export function registerRealtime() {
  if (registered) return
  registered = true

  const presence = usePresenceStore()
  const chat = useChatStore()
  const activity = useActivityStore()
  const markets = useMarketsStore()
  const crazy = useCrazyTimeStore()
  const roulette = useRouletteStore()
  const realtime = useRealtimeStore()

  const track = (name: string) => {
    realtime.lastEvent = name
    realtime.connected = socket.connected
  }

  socket.on('presence:update', (payload) => {
    presence.apply(payload)
    track('presence:update')
  })
  socket.on('chat:message', (message: ChatMessage) => {
    chat.add(message)
    track('chat:message')
  })
  socket.on('activity:new', (event: ActivityEvent) => {
    activity.add(event)
    track('activity:new')
  })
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
