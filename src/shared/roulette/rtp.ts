/**
 * Exact return-to-player for every roulette bet. With 38 equally likely pockets,
 * a bet covering n pockets and returning `r` chips per chip staked has
 * RTP = n * r / 38. Every standard bet is 36/38 = 94.74% (house edge 5.26%);
 * the American first five is 35/38 = 92.11% (edge 7.89%).
 */
import { ROULETTE_BETS, SEGMENT_COUNT, type BetDefinition } from './config'

export const STANDARD_RTP = 36 / SEGMENT_COUNT
export const FIRST_FIVE_RTP = 35 / SEGMENT_COUNT

export function expectedReturn(bet: BetDefinition): number {
  return (bet.covers.length * bet.totalReturn) / SEGMENT_COUNT
}

export interface BetReturn {
  key: string
  kind: BetDefinition['kind']
  covers: number
  totalReturn: number
  rtp: number
  houseEdge: number
}

export function betReturns(): BetReturn[] {
  return ROULETTE_BETS.map((bet) => {
    const rtp = expectedReturn(bet)
    return {
      key: bet.key,
      kind: bet.kind,
      covers: bet.covers.length,
      totalReturn: bet.totalReturn,
      rtp,
      houseEdge: 1 - rtp,
    }
  })
}
