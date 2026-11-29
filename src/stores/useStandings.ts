import { computed } from 'vue'
import { USERS } from '@/mock/data'
import { MOCK_STANDINGS } from '@/mock/standings'
import { useSessionStore } from './session'

/** Members ranked by net worth (PLAN.md §5.2), shared by the leaderboard and the lobby screen. */
export function useStandings() {
  const session = useSessionStore()
  return computed(() =>
    USERS.map((user) => ({
      user,
      ...(user.isYou
        ? { worth: session.netWorth, multiplier: 22, winRate: 54 }
        : (MOCK_STANDINGS[user.id] ?? { worth: 0, multiplier: 0, winRate: 0 })),
    }))
      .sort((a, b) => b.worth - a.worth)
      .map((entry, index) => ({ ...entry, rank: index + 1 })),
  )
}
