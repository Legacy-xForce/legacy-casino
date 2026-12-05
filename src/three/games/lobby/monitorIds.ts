/** Pure data (no three) so the view can share the screens' ids and content with the scene. */
export const MONITOR_IDS = ['markets', 'club'] as const

export type MonitorId = (typeof MONITOR_IDS)[number]

/** What the two monitors show. */
export interface ScreenData {
  /** The busiest open markets, each with its leading outcome. */
  markets: { question: string; label: string; color: string; percent: number }[]
  /** The top of the leaderboard, plus you when you are further down. */
  board: { rank: number; name: string; worth: number; you: boolean; color: string; avatarUrl?: string }[]
}

/**
 * The leaderboard's rows on the screen's 640 × 360 grid. Shared: the scene paints
 * initials there and the view lays each profile picture over them, so animated
 * pictures play.
 */
export const BOARD = { grid: { width: 640, height: 360 }, baseline: 120, step: 60, avatar: { x: 92, size: 46, lift: 14 } } as const

export const avatarBox = (row: number) => ({
  x: BOARD.avatar.x,
  y: BOARD.baseline + row * BOARD.step - BOARD.avatar.lift - BOARD.avatar.size / 2,
  size: BOARD.avatar.size,
})
