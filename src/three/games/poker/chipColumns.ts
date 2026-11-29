/** How an amount is shown as chips. Pure; colours come from the chip kit by value. */

export interface ChipColumn {
  value: number
  count: number
}

const VALUES = [1000, 500, 100, 25, 5, 1]

/** A bet or a pot: the amount in as few chips as possible, one column per value. */
export function bettingColumns(amount: number, max = 3): ChipColumn[] {
  const out: ChipColumn[] = []
  let rest = Math.max(0, Math.round(amount))
  for (const value of VALUES) {
    if (out.length >= max) break
    const count = Math.floor(rest / value)
    if (!count) continue
    out.push({ value, count: Math.min(10, count) })
    rest -= count * value
  }
  return out
}

/** A player's chips behind: changed into smaller values, so the stack has some height. */
export function stackColumns(amount: number): ChipColumn[] {
  let rest = Math.max(0, Math.round(amount))
  if (!rest) return []
  const out: ChipColumn[] = []
  for (const [value, share] of [
    [500, rest >= 1500 ? 0.45 : 0],
    [100, 0.65],
    [25, 0.7],
    [5, 1],
  ] as const) {
    const count = Math.min(12, Math.floor((rest * share) / value))
    if (!count) continue
    out.push({ value, count })
    rest -= count * value
  }
  return out.length ? out.slice(-3) : [{ value: 1, count: Math.min(4, rest) }]
}
