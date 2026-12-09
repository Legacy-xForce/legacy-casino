import type { Component } from 'vue'
import { Activity, CircleDot, Coins, Dices, Flame, Gift, LineChart, Spade, Trophy, Users } from '@lucide/vue'
import type { ActivityKind } from '@/types'

/** Icon and token colour class per activity kind, shared by the feed and the Activity page. */
export const ACTIVITY_META: Record<ActivityKind, { icon: Component; tone: string; label: string }> = {
  BIG_WIN: { icon: Flame, tone: 'text-gold', label: 'Big win' },
  CRAZY_WIN: { icon: Flame, tone: 'text-gold', label: 'Wheel win' },
  ROULETTE_WIN: { icon: CircleDot, tone: 'text-gold', label: 'Roulette win' },
  SLOT_WIN: { icon: Dices, tone: 'text-win', label: 'Reels win' },
  BLACKJACK_WIN: { icon: Spade, tone: 'text-win', label: 'Blackjack win' },
  POKER_WIN: { icon: Users, tone: 'text-win', label: 'Poker win' },
  MARKET_CREATED: { icon: LineChart, tone: 'text-info', label: 'New market' },
  MARKET_RESOLVED: { icon: Trophy, tone: 'text-info', label: 'Market resolved' },
  DAILY_CLAIM: { icon: Gift, tone: 'text-accent', label: 'Daily drop' },
  MARKET_TRADE: { icon: Coins, tone: 'text-muted', label: 'Trade' },
}

export function activityMeta(kind: ActivityKind) {
  return ACTIVITY_META[kind] ?? { icon: Activity, tone: 'text-muted', label: 'Activity' }
}

export function timeAgo(at: number) {
  const mins = Math.max(0, Math.round((Date.now() - at) / 60_000))
  return mins < 1 ? 'now' : mins < 60 ? `${mins}m` : `${Math.round(mins / 60)}h`
}
