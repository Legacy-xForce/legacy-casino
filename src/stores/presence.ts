import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { USERS, getUser, registerMembers } from '@/mock/data'
import type { ApiPresence } from '@/shared/social'
import type { User, UserId } from '@/types'
import { useAccountStore } from './account'

/** Who is at the club and where. With a server, the members with a connection open. */
export const usePresenceStore = defineStore('presence', () => {
  const account = useAccountStore()
  const mock = !account.enabled
  const onlineIds = ref<Set<UserId>>(new Set(mock ? USERS.slice(0, 8).map((user) => user.id) : []))
  const activityByUser = ref<Record<UserId, string>>(
    mock ? { 'u-you': 'Blackjack · Table 2', 'u-marco': 'Poker · Table 1', 'u-elia': 'Crazy Time' } : {},
  )

  const onlineUsers = computed(() => [...onlineIds.value].map((id) => getUser(id)).filter((user): user is User => !!user))
  const isOnline = (id: UserId) => onlineIds.value.has(id)

  function apply(payload: { onlineIds: UserId[]; activity: Record<UserId, string> }) {
    onlineIds.value = new Set(payload.onlineIds)
    activityByUser.value = payload.activity
  }

  /** The server's whole picture, sent on every change. */
  function receive(payload: ApiPresence) {
    registerMembers(payload.online)
    apply({ onlineIds: payload.online.map((member) => member.id), activity: payload.where })
  }

  async function load() {
    receive(await account.read<ApiPresence>('/api/v1/presence'))
  }

  return { onlineIds, onlineUsers, activityByUser, isOnline, apply, receive, load }
})
