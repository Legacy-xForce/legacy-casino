import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { USERS } from '@/mock/data'
import type { UserId } from '@/types'

export const usePresenceStore = defineStore('presence', () => {
  const onlineIds = ref<Set<UserId>>(new Set(USERS.slice(0, 8).map((user) => user.id)))
  const activityByUser = ref<Record<UserId, string>>({
    'u-you': 'Blackjack · Table 2',
    'u-marco': 'Poker · Table 1',
    'u-elia': 'Crazy Time',
  })

  const onlineUsers = computed(() => USERS.filter((user) => onlineIds.value.has(user.id)))
  const isOnline = (id: UserId) => onlineIds.value.has(id)

  function apply(payload: { onlineIds: UserId[]; activity: Record<UserId, string> }) {
    onlineIds.value = new Set(payload.onlineIds)
    activityByUser.value = payload.activity
  }

  return { onlineIds, onlineUsers, activityByUser, isOnline, apply }
})
