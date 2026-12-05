import { computed } from 'vue'
import { USERS } from '@/mock/data'
import { MOCK_STANDINGS } from '@/mock/standings'
import tokens from '@/shared/tokens.json'
import type { User } from '@/types'
import { useAccountStore } from './account'
import { useSessionStore } from './session'

export interface Standing {
  rank: number
  user: User
  worth: number
  /** Absent from the server, which keeps no game records yet. */
  multiplier?: number
  winRate?: number
}

/**
 * Members ranked by net worth (PLAN.md §5.2), shared by the leaderboard and the lobby
 * screen. With a server these are its standings, empty until it answers.
 */
export function useStandings() {
  const session = useSessionStore()
  const account = useAccountStore()
  return computed<Standing[]>(() => {
    if (account.enabled) {
      return account.standings.map((row) => ({
        rank: row.rank,
        worth: row.netWorth,
        user:
          row.id === account.me?.id
            ? session.user
            : {
                id: row.id,
                username: row.username,
                displayName: row.displayName,
                avatarUrl: row.avatarUrl ?? undefined,
                color: tokens.data.avatarFallback,
              },
      }))
    }
    return USERS.map((user) => ({
      user,
      ...(user.isYou
        ? { worth: session.netWorth, multiplier: 22, winRate: 54 }
        : (MOCK_STANDINGS[user.id] ?? { worth: 0, multiplier: 0, winRate: 0 })),
    }))
      .sort((a, b) => b.worth - a.worth)
      .map((entry, index) => ({ ...entry, rank: index + 1 }))
  })
}
