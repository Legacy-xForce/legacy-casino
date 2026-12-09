/**
 * Main and side pots. Pure, integer chips, no rounding leakage.
 *
 * Every chip a player put in this hand is a contribution. Pot levels are the
 * distinct totals of players still in the hand: the main pot is capped by the
 * shortest of them, each side pot by the next. Folded money is dead and fills
 * the levels it reaches. Uncalled chips must be returned before this is called
 * (the engine does), otherwise a pot with one eligible player is formed.
 */

export interface Contribution {
  seat: number
  amount: number
  folded: boolean
}

export interface Pot {
  amount: number
  /** Seats that can win this pot, ascending. */
  eligible: number[]
}

export function buildPots(contributions: readonly Contribution[]): Pot[] {
  const live = contributions.filter((c) => !c.folded && c.amount > 0)
  const levels = [...new Set(live.map((c) => c.amount))].sort((a, b) => a - b)
  const pots: Pot[] = []
  let previous = 0
  for (const level of levels) {
    let amount = 0
    for (const c of contributions) amount += Math.max(0, Math.min(c.amount, level) - previous)
    const eligible = live
      .filter((c) => c.amount >= level)
      .map((c) => c.seat)
      .sort((a, b) => a - b)
    const last = pots[pots.length - 1]
    if (last && last.eligible.length === eligible.length && last.eligible.every((s, i) => s === eligible[i])) last.amount += amount
    else if (amount > 0) pots.push({ amount, eligible })
    previous = level
  }
  // Dead money above the highest live level (cannot happen after uncalled refunds,
  // but never lose chips): it joins the last pot.
  let above = 0
  for (const c of contributions) above += Math.max(0, c.amount - previous)
  if (above > 0) {
    if (pots.length) pots[pots.length - 1]!.amount += above
    else pots.push({ amount: above, eligible: [] })
  }
  return pots
}

export interface PotAward {
  potIndex: number
  amount: number
  eligible: number[]
  winners: { seat: number; amount: number }[]
}

/**
 * Split each pot between the best eligible hands.
 * @param scores higher wins; seats missing from the map cannot win.
 * @param order  seats in odd-chip order: first seat left of the button first.
 */
export function awardPots(pots: readonly Pot[], scores: ReadonlyMap<number, number>, order: readonly number[]): PotAward[] {
  return pots.map((pot, potIndex) => {
    const contenders = pot.eligible.filter((seat) => scores.has(seat))
    if (!contenders.length) return { potIndex, amount: pot.amount, eligible: pot.eligible, winners: [] }
    const top = Math.max(...contenders.map((seat) => scores.get(seat)!))
    const winners = contenders.filter((seat) => scores.get(seat) === top).sort((a, b) => rank(order, a) - rank(order, b))
    const share = Math.floor(pot.amount / winners.length)
    let odd = pot.amount - share * winners.length
    return {
      potIndex,
      amount: pot.amount,
      eligible: pot.eligible,
      winners: winners.map((seat) => {
        const extra = odd > 0 ? 1 : 0
        odd -= extra
        return { seat, amount: share + extra }
      }),
    }
  })
}

function rank(order: readonly number[], seat: number): number {
  const index = order.indexOf(seat)
  return index < 0 ? Number.MAX_SAFE_INTEGER : index
}

/** Seats in table order starting with the first seat left of the button. */
export function leftOfButton(button: number, tableSize: number): number[] {
  return Array.from({ length: tableSize }, (_, i) => (button + 1 + i) % tableSize)
}
