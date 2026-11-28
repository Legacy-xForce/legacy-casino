import { defineStore } from 'pinia'
import { ref } from 'vue'
import { LOBBY_CHAT, YOU } from '@/mock/data'
import { socket } from '@/lib/realtime'
import type { ChatMessage } from '@/types'

export const useChatStore = defineStore('chat', () => {
  const messages = ref<Record<string, ChatMessage[]>>({
    lobby: LOBBY_CHAT.map((message) => ({ ...message, roomId: 'lobby' })),
  })

  function add(message: ChatMessage) {
    const list = messages.value[message.roomId] ?? []
    list.push(message)
    messages.value[message.roomId] = list.slice(-100)
  }

  function send(roomId: string, body: string) {
    const text = body.trim()
    if (!text) return
    const message: ChatMessage = {
      id: `ch-${Date.now()}-${Math.random()}`,
      roomId,
      userId: YOU.id,
      body: text,
      createdAt: Date.now(),
    }
    // With the mock shim this echoes synchronously; with a backend the server echoes it.
    socket.emit('chat:message', message)
  }

  return { messages, add, send }
})
