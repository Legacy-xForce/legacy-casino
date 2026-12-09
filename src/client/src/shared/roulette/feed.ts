/** Round publisher used by the mock realtime socket (same event name as the backend). */
import type { Rng } from '../rng'
import { createRoundPayload, type RouletteRoundPayload } from './resolve'

export function createRouletteFeed(rng: Rng): (now: number) => RouletteRoundPayload {
  let rounds = 0
  return (now) => {
    rounds += 1
    return createRoundPayload(rng, { roundId: `RU-L${rounds}-${now.toString(36)}`, startedAt: now })
  }
}
