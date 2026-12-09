import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { displayName } from '@/mock/data'
import type { Watch } from '@/lib/live/client'
import type { ApiActivityEvent, ApiChatMessage, ApiPresence } from '@/shared/social'
import { useActivityStore } from './activity'
import { useChatStore } from './chat'
import { usePresenceStore } from './presence'
import { registerRealtime } from './realtime'

vi.mock('@/lib/api/config', () => ({ apiUrl: 'https://api.test', serverAccounts: true }))

const live = vi.hoisted(() => ({ intent: vi.fn(), watches: [] as unknown[] }))
vi.mock('@/lib/live/client', () => ({
  createLiveClient: () => ({
    intent: live.intent,
    watch(watch: Watch) {
      live.watches.push(watch)
      queueMicrotask(() => watch.connected())
      return () => {}
    },
    close: () => {},
  }),
}))

const ada = { id: 'sub-ada', username: 'ada', displayName: 'Ada', avatarUrl: null }
const ruth = { id: 'sub-ruth', username: 'ruth', displayName: 'Ruth', avatarUrl: null }
const message = (id: string, body: string, roomId = 'lobby'): ApiChatMessage => ({
  id,
  roomId,
  userId: ruth.id,
  member: ruth,
  body,
  createdAt: Date.now(),
})
const win: ApiActivityEvent = {
  id: 'a1',
  kind: 'SLOT_WIN',
  userId: ruth.id,
  member: ruth,
  title: 'Ruth won 4,000 chips',
  detail: 'Esqueleto Explosivo · +3,900 chips',
  multiplier: 40,
  createdAt: Date.now(),
}
const present: ApiPresence = { online: [ada, ruth], where: { [ruth.id]: 'Poker · Table 1' } }

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
  setActivePinia(createPinia())
  live.intent.mockReset()
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/api/v1/chat/lobby')) return Response.json({ roomId: 'lobby', messages: [message('c1', 'hello')] })
    if (url.endsWith('/api/v1/activity')) return Response.json({ events: [win] })
    if (url.endsWith('/api/v1/presence')) return Response.json(present)
    return Response.json({})
  })
})
afterEach(() => vi.unstubAllGlobals())

async function signedIn() {
  const auth = (await import('./auth')).useAuthStore()
  auth.getAccessToken = async () => 'token'
}

describe('with a server', () => {
  it('starts empty and reads the server’s chat, activity and presence', async () => {
    await signedIn()
    const chat = useChatStore()
    const activity = useActivityStore()
    const presence = usePresenceStore()
    expect([chat.messages, activity.events, presence.onlineUsers]).toEqual([{}, [], []])

    await Promise.all([chat.open('lobby'), activity.load(), presence.load()])

    expect(chat.messages.lobby!.map((m) => m.body)).toEqual(['hello'])
    expect(displayName(ruth.id)).toBe('Ruth')
    expect(activity.events[0]).toMatchObject({ kind: 'SLOT_WIN', multiplier: 40, userId: ruth.id })
    expect(presence.onlineUsers.map((user) => user.displayName)).toEqual(['Ada', 'Ruth'])
    expect(presence.activityByUser).toEqual({ [ruth.id]: 'Poker · Table 1' })
  })

  it('sends chat as an intent and shows it only when the server echoes it', async () => {
    await signedIn()
    live.intent.mockResolvedValue({ id: 'c2' })
    const chat = useChatStore()
    await chat.open('lobby')
    await chat.send('lobby', '  hi there ')
    expect(live.intent).toHaveBeenCalledWith('CHAT_SEND', { room: 'lobby', body: 'hi there' }, undefined)
    expect(chat.messages.lobby!.map((m) => m.body)).toEqual(['hello'])

    chat.receive(message('c2', 'hi there'))
    chat.receive(message('c2', 'hi there'))
    chat.receive(message('c3', 'elsewhere', 'poker'))
    expect(chat.messages.lobby!.map((m) => m.body)).toEqual(['hello', 'hi there'])
    expect(chat.messages.poker).toBeUndefined()
  })

  it('says why a message was refused', async () => {
    await signedIn()
    live.intent.mockRejectedValue(new Error('You are talking too fast; wait a moment'))
    const chat = useChatStore()
    await chat.send('lobby', 'again')
    expect(chat.error).toBe('You are talking too fast; wait a moment')
  })

  it('never announces anything itself', () => {
    const activity = useActivityStore()
    activity.add({ id: 'x', kind: 'BIG_WIN', userId: 'u-you', title: 'You won', detail: '', createdAt: Date.now() })
    expect(activity.events).toEqual([])
    activity.receive(win)
    activity.receive(win)
    expect(activity.events).toHaveLength(1)
  })

  it('listens to the live connection, and reads again whenever it opens', async () => {
    await signedIn()
    registerRealtime()
    const [watch] = live.watches as Watch[]
    await vi.waitFor(() => expect(usePresenceStore().onlineUsers).toHaveLength(2))

    watch!.events['presence:update']!({ online: [ada], where: {} } satisfies ApiPresence)
    expect(usePresenceStore().onlineUsers.map((user) => user.displayName)).toEqual(['Ada'])
    watch!.events['activity:new']!({ ...win, id: 'a2' })
    expect(useActivityStore().events.map((event) => event.id)).toEqual(['a2', 'a1'])
  })
})
