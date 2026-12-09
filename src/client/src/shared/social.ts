/**
 * Chat, group activity and who is online, as the casino server sends them. Members are
 * named by account id (`ApiMember.id`), and each message carries the member, so a
 * browser need not know everyone beforehand.
 */
import type { ApiMember } from './api'

export interface ApiChatMessage {
  id: string
  /** `lobby`, or the room of a game. */
  roomId: string
  userId: string
  member: ApiMember
  body: string
  createdAt: number
}

export interface ApiChatPage {
  roomId: string
  /** Oldest first. */
  messages: ApiChatMessage[]
}

export interface ApiActivityEvent {
  id: string
  kind: string
  userId: string
  member: ApiMember
  title: string
  detail: string
  multiplier?: number
  createdAt: number
}

export interface ApiActivityList {
  /** Newest first. */
  events: ApiActivityEvent[]
}

/** Everyone with a connection open, and where each says they are. Sent whole on every change. */
export interface ApiPresence {
  online: ApiMember[]
  where: Record<string, string>
}

/** `CHAT_SEND`: says something to a room. The server echoes it as `chat:message`. */
export interface ChatSendData {
  room: string
  body: string
}

/** `PRESENCE_SET`: where this member is now, for others to see. Empty clears it. */
export interface PresenceSetData {
  place: string
}

export const CHAT_BODY_MAX = 200
/** Room ids a client may speak in: `lobby` and the game rooms. */
export const CHAT_ROOM = /^[a-z0-9-]{1,32}$/
