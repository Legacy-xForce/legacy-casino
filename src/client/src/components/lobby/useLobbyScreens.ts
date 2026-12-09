/** What the lobby's two monitors show, derived from the stores. */
import { computed } from 'vue'
import { displayPercent } from '@/shared/markets/lmsr'
import { useMarketsStore } from '@/stores/markets'
import { useStandings } from '@/stores/useStandings'
import type { ScreenData } from '@/three/games/lobby/monitorIds'

export function useLobbyScreens() {
  const markets = useMarketsStore()
  const standings = useStandings()

  return computed<ScreenData>(() => {
    const busiest = markets.markets
      .filter((market) => market.status === 'OPEN')
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 2)
    const top = standings.value.slice(0, 3)
    const you = standings.value.find((entry) => entry.user.isYou)
    const board = you && you.rank > 3 ? [...top, you] : standings.value.slice(0, 4)
    return {
      markets: busiest.map((market) => {
        const leader = [...market.options].sort((a, b) => b.price - a.price)[0]!
        return { question: market.question, label: leader.label, color: leader.color, percent: displayPercent(leader.price) }
      }),
      board: board.map((entry) => ({
        rank: entry.rank,
        name: entry.user.displayName,
        worth: Math.round(entry.worth),
        you: !!entry.user.isYou,
        color: entry.user.color,
        avatarUrl: entry.user.avatarUrl,
      })),
    }
  })
}
