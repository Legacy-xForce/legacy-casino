/** Round publisher used by the mock realtime socket. */
import type { Rng } from '../rng'
import { createRoundPayload, type CrazyRoundPayload } from './resolve'

export function createCrazyFeed(rng: Rng): (now: number) => CrazyRoundPayload {
  let rounds = 0
  return (now) => {
    rounds += 1
    return createRoundPayload(rng, { roundId: `CT-L${rounds}-${now.toString(36)}`, startedAt: now })
  }
}
