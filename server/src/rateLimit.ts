/** Token bucket per key, in memory: v1 runs one server process (PLAN.md §6). */
export interface Limit {
  /** Actions allowed at once. */
  burst: number
  perSecond: number
}

export const WRITE_LIMIT: Limit = { burst: 20, perSecond: 5 }
/** Intents over live connections: per member, and per connection. */
export const INTENT_LIMIT: Limit = { burst: 20, perSecond: 5 }

/** Market trades, new markets and comments, per member. */
export const TRADE_LIMIT: Limit = { burst: 10, perSecond: 0.5 }

export function createRateLimiter({ burst, perSecond }: Limit, now: () => number = Date.now) {
  const buckets = new Map<string, { tokens: number; at: number }>()
  return {
    forget: (key: string) => void buckets.delete(key),
    /** False when `key` has used up its allowance; nothing is counted then. */
    take(key: string): boolean {
      const time = now()
      const bucket = buckets.get(key)
      const tokens = bucket ? Math.min(burst, bucket.tokens + ((time - bucket.at) / 1000) * perSecond) : burst
      if (tokens < 1) return false
      buckets.set(key, { tokens: tokens - 1, at: time })
      return true
    },
  }
}

export type RateLimiter = ReturnType<typeof createRateLimiter>
