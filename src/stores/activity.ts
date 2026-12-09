import { defineStore } from 'pinia'
import { ref } from 'vue'
import { ACTIVITY, registerMembers } from '@/mock/data'
import type { ApiActivityEvent, ApiActivityList } from '@/shared/social'
import type { ActivityEvent, ActivityKind, UserId } from '@/types'
import { useAccountStore } from './account'

const FEED_MAX = 80

/**
 * Group activity. With a server it is the server's: it reads big wins, claims and market
 * news from what settled, so the browser announces nothing itself. Without one (UI work
 * with sign-in off) the stores add their own.
 */
export const useActivityStore = defineStore('activity', () => {
  const account = useAccountStore()
  const events = ref<ActivityEvent[]>(account.enabled ? [] : [...ACTIVITY])
  const lastBigWin = new Map<UserId, number>()

  function add(event: ActivityEvent) {
    if (account.enabled) return
    events.value.unshift(event)
    if (events.value.length > FEED_MAX) events.value.pop()
  }

  function bigWinAllowed(userId: UserId) {
    const last = lastBigWin.get(userId) ?? 0
    if (Date.now() - last < 10 * 60_000) return false
    lastBigWin.set(userId, Date.now())
    return true
  }

  const fromServer = (event: ApiActivityEvent): ActivityEvent => ({
    id: event.id,
    kind: event.kind as ActivityKind,
    userId: event.userId,
    title: event.title,
    detail: event.detail,
    multiplier: event.multiplier,
    createdAt: event.createdAt,
  })

  /** One event the server announced. */
  function receive(event: ApiActivityEvent) {
    registerMembers([event.member])
    if (events.value.some((known) => known.id === event.id)) return
    events.value = [fromServer(event), ...events.value].slice(0, FEED_MAX)
  }

  /** Replaces the feed with the server's latest. */
  async function load() {
    const page = await account.read<ApiActivityList>('/api/v1/activity')
    registerMembers(page.events.map((event) => event.member))
    events.value = page.events.map(fromServer)
  }

  return { events, add, bigWinAllowed, receive, load }
})
