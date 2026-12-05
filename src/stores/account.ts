/**
 * The member's chips, claims and the standings as the casino server holds them.
 * Idle, and never called, unless `serverAccounts`. Nothing here is computed in the
 * browser: every figure is the server's last answer.
 */
import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import { createApiClient } from '@/lib/api/client'
import { apiUrl, serverAccounts } from '@/lib/api/config'
import type { ApiClaim, ApiLeaderboard, ApiLedgerEntry, ApiLedgerPage, ApiMe, ApiStanding } from '@/shared/api'
import { useAuthStore } from './auth'

export const useAccountStore = defineStore('account', () => {
  const me = shallowRef<ApiMe | null>(null)
  const entries = shallowRef<ApiLedgerEntry[]>([])
  const standings = shallowRef<ApiStanding[]>([])
  /** Why the last exchange failed; null once one succeeds. */
  const error = ref<string | null>(null)
  const claiming = ref(false)
  let loading: Promise<void> | null = null

  const request = createApiClient({
    base: apiUrl,
    token: () => useAuthStore().getAccessToken(),
    renew: () => useAuthStore().refresh(),
  })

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

  /** Returns what the server paid, or null when it paid nothing. */
  async function claim(kind: 'daily' | 'bailout'): Promise<ApiClaim | null> {
    if (!serverAccounts || claiming.value) return null
    claiming.value = true
    try {
      const result = await request<ApiClaim>(`/api/v1/claims/${kind}`, 'POST')
      // A read already under way may predate the claim.
      await loading
      await load()
      return result.claimed ? result : null
    } catch (failure) {
      failed(failure)
      return null
    } finally {
      claiming.value = false
    }
  }

  return { enabled: serverAccounts, me, entries, standings, error, claiming, load, claim }
})
