/** Pure data (no three) so the view can share the screens' ids and content with the scene. */
export const MONITOR_IDS = ['markets', 'club'] as const

export type MonitorId = (typeof MONITOR_IDS)[number]

/** What the two monitors show. */
export interface ScreenData {
  /** The busiest open markets, each with its leading outcome. */
  markets: { question: string; label: string; color: string; percent: number }[]
  /** The top of the leaderboard, plus you when you are further down. */
  board: { rank: number; name: string; worth: number; you: boolean }[]
}
