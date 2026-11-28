import { defineStore } from 'pinia'
import { ref } from 'vue'
import { ACTIVITY } from '@/mock/data'
import type { ActivityEvent, UserId } from '@/types'

export const useActivityStore = defineStore('activity', () => {
  const events = ref<ActivityEvent[]>([...ACTIVITY])
  const lastBigWin = new Map<UserId, number>()

  function add(event: ActivityEvent) {
    events.value.unshift(event)
    if (events.value.length > 80) events.value.pop()
  }

  function bigWinAllowed(userId: UserId) {
    const last = lastBigWin.get(userId) ?? 0
    if (Date.now() - last < 10 * 60_000) return false
    lastBigWin.set(userId, Date.now())
    return true
  }

  return { events, add, bigWinAllowed }
})
