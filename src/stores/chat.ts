import { defineStore } from 'pinia'
import { ref } from 'vue'
import { LOBBY_CHAT, YOU, registerMembers } from '@/mock/data'
import type { ApiChatMessage, ApiChatPage } from '@/shared/social'
import type { ChatMessage } from '@/types'
import { useAccountStore } from './account'

const ROOM_MAX = 100

/**
 * Room chat. With a server every message goes there and comes back to everyone,
 * the sender too, so what you see is what was kept. Without one it only echoes.
 */
export const useChatStore = defineStore('chat', () => {
  const account = useAccountStore()
  const messages = ref<Record<string, ChatMessage[]>>(
    account.enabled ? {} : { lobby: LOBBY_CHAT.map((message) => ({ ...message, roomId: 'lobby' })) },
  )
  const opened = new Set<string>()
  /** Why the last send failed; null once one goes through. */
  const error = ref<string | null>(null)

  function add(message: ChatMessage) {
    const list = messages.value[message.roomId] ?? []
    if (list.some((known) => known.id === message.id)) return
    list.push(message)
    messages.value[message.roomId] = list.slice(-ROOM_MAX)
  }

  const fromServer = ({ member: _member, ...message }: ApiChatMessage): ChatMessage => message

  /** One message the server passed on. A room nobody has opened is read when it is. */
  function receive(message: ApiChatMessage) {
    registerMembers([message.member])
    if (opened.has(message.roomId)) add(fromServer(message))
  }

  /** Reads a room's latest messages; every room a member opened is read again after a gap. */
  async function open(roomId: string) {
    if (!account.enabled) return
    opened.add(roomId)
    const page = await account.read<ApiChatPage>(`/api/v1/chat/${encodeURIComponent(roomId)}`)
    registerMembers(page.messages.map((message) => message.member))
    const kept = (messages.value[roomId] ?? []).filter((message) => !page.messages.some((read) => read.id === message.id))
    messages.value[roomId] = [...page.messages.map(fromServer), ...kept].slice(-ROOM_MAX)
  }

  const reopen = () => Promise.allSettled([...opened].map(open))

  async function send(roomId: string, body: string) {
    const text = body.trim()
    if (!text) return
    if (account.enabled) {
      try {
        await account.intent('CHAT_SEND', { room: roomId, body: text })
        error.value = null
      } catch (failure) {
        error.value = failure instanceof Error ? failure.message : 'The message was not sent.'
      }
      return
    }
    const message: ChatMessage = {
      id: `ch-${Date.now()}-${Math.random()}`,
      roomId,
      userId: YOU.id,
      body: text,
      createdAt: Date.now(),
    }
    // Practice mode: nothing is kept.
    add(message)
  }

  return { messages, error, add, receive, open, reopen, send }
})
