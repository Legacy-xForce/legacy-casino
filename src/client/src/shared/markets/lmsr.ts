/**
 * LMSR market maker (PLAN.md §7.5). Pure maths over `q`, the shares outstanding
 * per outcome. Nothing here rounds except where named: rounding always goes
 * against the trader.
 */

/** Liquidity: how far a bet moves the price, and the maker's worst-case loss. */
export const LIQUIDITY = 700

const SHARE_UNIT = 1e6

/** ln(Σ eˣ) without overflow. */
function logSumExp(values: number[]): number {
  const max = Math.max(...values)
  return max + Math.log(values.reduce((sum, value) => sum + Math.exp(value - max), 0))
}

/** C(q) = b · ln Σ e^(qᵢ/b). */
export function cost(q: number[], b = LIQUIDITY): number {
  return b * logSumExp(q.map((value) => value / b))
}

/** Marginal price of each outcome; they sum to 1. */
export function prices(q: number[], b = LIQUIDITY): number[] {
  const total = logSumExp(q.map((value) => value / b))
  return q.map((value) => Math.exp(value / b - total))
}

/** Prices are clamped for display only; trading uses full precision. */
export function displayPercent(price: number): number {
  return Math.min(99, Math.max(1, Math.round(price * 100)))
}

/** `q` with `delta[i]` added to each outcome. */
export function shifted(q: number[], delta: number[]): number[] {
  return q.map((value, i) => value + (delta[i] ?? 0))
}

/** `n` shares of outcome `i`, as a vector over `length` outcomes. */
export function only(i: number, n: number, length: number): number[] {
  return Array.from({ length }, (_, k) => (k === i ? n : 0))
}

/** Shares bought with `chips` on outcome `i`, rounded down to 6 decimals. */
export function sharesForChips(q: number[], i: number, chips: number, b = LIQUIDITY): number {
  if (chips <= 0) return 0
  const scaled = q.map((value) => value / b)
  const logPrice = scaled[i]! - logSumExp(scaled)
  // n = b · ln((e^(c/b) − 1 + p) / p)
  const shares = b * (Math.log(Math.expm1(chips / b) + Math.exp(logPrice)) - logPrice)
  return Math.floor(shares * SHARE_UNIT) / SHARE_UNIT
}

/** Whole chips paid out for selling the `held` shares (one entry per outcome) at once. */
export function saleProceeds(q: number[], held: number[], b = LIQUIDITY): number {
  const value =
    cost(q, b) -
    cost(
      shifted(
        q,
        held.map((n) => -n),
      ),
      b,
    )
  return Math.max(0, Math.floor(value))
}

/** Outstanding shares that give these starting prices, with `base` shares on the cheapest outcome. */
export function quantitiesForPrices(target: number[], base = 0, b = LIQUIDITY): number[] {
  const min = Math.min(...target)
  return target.map((price) => base + b * Math.log(price / min))
}

/** The most the maker can lose on a market that opened at equal prices. */
export function maxMakerLoss(outcomes: number, b = LIQUIDITY): number {
  return b * Math.log(outcomes)
}
