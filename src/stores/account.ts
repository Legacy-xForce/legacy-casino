/**
 * The member's chips, claims and the standings as the casino server holds them, and
 * the live connection to it.
 * Idle, and never called, unless `serverAccounts`. Nothing here is computed in the
 * browser: every figure is the server's last answer.
 */
import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import { createApiClient } from '@/lib/api/client'
import { apiUrl, serverAccounts } from '@/lib/api/config'
import { createLiveClient, type LiveStatus, type Watch } from '@/lib/live/client'
import type { ApiClaim, ApiLeaderboard, ApiLedgerEntry, ApiLedgerPage, ApiMe, ApiStanding, ApiStreamTicket } from '@/shared/api'
import { applyIdentity } from '@/mock/data'
import { useAuthStore } from './auth'

export const useAccountStore = defineStore('account', () => {
  const me = shallowRef<ApiMe | null>(null)
  const entries = shallowRef<ApiLedgerEntry[]>([])
  const standings = shallowRef<ApiStanding[]>([])
  /** Why the last exchange failed; null once one succeeds. */
  const error = ref<string | null>(null)
  const claiming = ref(false)
  /** The live connection: `offline` while something watches and it is down. */
  const link = ref<LiveStatus>('idle')
  let loading: Promise<void> | null = null

  const request = createApiClient({
    base: apiUrl,
    token: () => useAuthStore().getAccessToken(),
    renew: () => useAuthStore().refresh(),
  })

  let live: ReturnType<typeof createLiveClient> | null = null

  const failed = (failure: unknown) => {
    error.value = failure instanceof Error ? failure.message : 'The casino server isn’t answering.'
  }

  async function fetchAll() {
    // `me` first: it creates the member's row, which the standings should include.
    const next = await request<ApiMe>('/api/v1/me')
    const [ledger, board] = await Promise.all([
      request<ApiLedgerPage>('/api/v1/me/ledger?limit=40'),
      request<ApiLeaderboard>('/api/v1/leaderboard'),
    ])
    me.value = next
    // The tables name members by account id, and so does the server: one id for you everywhere.
    applyIdentity({ id: next.id })
    entries.value = ledger.entries
    standings.value = board.standings
    error.value = null
  }

  /** Replaces everything with the server's current answer. Concurrent calls share one. */
  function load(): Promise<void> {
    if (!serverAccounts) return Promise.resolve()
    loading ??= fetchAll()
      .catch(failed)
      .finally(() => (loading = null))
    return loading
  }

  /** Reads again, once a read already under way (which may predate a change) is done. */
  async function refresh() {
    await loading
    await load()
  }

  const connection = () =>
    (live ??= createLiveClient({
      url: apiUrl,
      onStatus: (status) => (link.value = status),
      ticket: async () => (await request<ApiStreamTicket>('/api/v1/streams/ticket', 'POST')).ticket,
    }))

  /** Asks the server to act, inside `roundId` when the intent belongs to a round. Rejects with its reason. */
  function intent<T>(type: string, data: unknown, roundId?: string): Promise<T> {
    return connection().intent<T>(type, data, roundId)
  }

  /** Hears what the server says until the returned function is called. */
  function watch(next: Watch) {
    return connection().watch(next)
  }

  function read<T>(path: string) {
    return request<T>(path)
  }

  /** The chips the server says are left after acting, before the next full read. */
  function settle(balance: number) {
    if (!me.value) return
    me.value = { ...me.value, balance, netWorth: me.value.netWorth + balance - me.value.balance }
    if (loading) void refresh()
  }

  /** Returns what the server paid, or null when it paid nothing. */
  async function claim(kind: 'daily' | 'bailout'): Promise<ApiClaim | null> {
    if (!serverAccounts || claiming.value) return null
    claiming.value = true
    try {
      const result = await request<ApiClaim>(`/api/v1/claims/${kind}`, 'POST')
      await refresh()
      return result.claimed ? result : null
    } catch (failure) {
      failed(failure)
      return null
    } finally {
      claiming.value = false
    }
  }

  return { enabled: serverAccounts, me, entries, standings, error, claiming, link, load, refresh, claim, intent, watch, read, settle }
})
