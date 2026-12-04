/**
 * One market's order-free book: the maker's quantities plus the append-only trade
 * list. `buy` and `sell` are the only writers; callers move the chips.
 */
import { only, prices, saleProceeds, sharesForChips, shifted } from './lmsr'
import { holdings, type MarketTrade } from './rules'

export interface BookOption {
  id: string
  /** Shares outstanding (`q`). */
  shares: number
  /** Marginal price, kept in step with `shares`. */
  price: number
}

export interface Book {
  options: BookOption[]
  trades: MarketTrade[]
  /** Chips traded in either direction. */
  volume: number
  priceHistory: Record<string, number[]>
}

const HISTORY_POINTS = 48

const quantities = (book: Book) => book.options.map((option) => option.shares)

const indexOf = (book: Book, optionId: string) => book.options.findIndex((option) => option.id === optionId)

export interface BuyQuote {
  shares: number
  /** Chips received if this outcome wins. */
  pays: number
  priceBefore: number
  priceAfter: number
}

export function quoteBuy(book: Book, optionId: string, chips: number): BuyQuote | null {
  const i = indexOf(book, optionId)
  if (i < 0 || !(chips > 0)) return null
  const q = quantities(book)
  const shares = sharesForChips(q, i, chips)
  return {
    shares,
    pays: Math.floor(shares),
    priceBefore: prices(q)[i]!,
    priceAfter: prices(shifted(q, only(i, shares, q.length)))[i]!,
  }
}

export interface SellQuote {
  shares: number
  chips: number
  priceBefore: number
  priceAfter: number
}

/** Selling `fraction` (0–1] of the user's holding in one outcome. */
export function quoteSell(book: Book, userId: string, optionId: string, fraction = 1): SellQuote | null {
  const i = indexOf(book, optionId)
  const held = holdings(book.trades, userId)[optionId] ?? 0
  if (i < 0 || held <= 0 || !(fraction > 0)) return null
  const shares = fraction >= 1 ? held : Math.floor(held * fraction * 1e6) / 1e6
  const q = quantities(book)
  const sold = only(i, shares, q.length)
  return {
    shares,
    chips: saleProceeds(q, sold),
    priceBefore: prices(q)[i]!,
    priceAfter: prices(
      shifted(
        q,
        sold.map((n) => -n),
      ),
    )[i]!,
  }
}

function record(book: Book, trade: MarketTrade, delta: number): MarketTrade {
  book.options[indexOf(book, trade.optionId)]!.shares += delta
  book.trades.push(trade)
  book.volume += trade.chips
  const next = prices(quantities(book))
  book.options.forEach((option, k) => {
    option.price = next[k]!
    const history = (book.priceHistory[option.id] ??= [])
    history.push(option.price)
    if (history.length > HISTORY_POINTS) history.shift()
  })
  return trade
}

export function buy(book: Book, userId: string, optionId: string, chips: number, at: number): MarketTrade | null {
  const quote = quoteBuy(book, optionId, chips)
  if (!quote) return null
  return record(book, { userId, optionId, side: 'BUY', chips, shares: quote.shares, at }, quote.shares)
}

export function sell(book: Book, userId: string, optionId: string, fraction: number, at: number): MarketTrade | null {
  const quote = quoteSell(book, userId, optionId, fraction)
  if (!quote) return null
  return record(book, { userId, optionId, side: 'SELL', chips: quote.chips, shares: quote.shares, at }, -quote.shares)
}

/** Chips the user would receive by selling every share held now (net worth, PLAN.md §5.2). */
export function sellValue(book: Book, userId: string): number {
  const held = holdings(book.trades, userId)
  return saleProceeds(
    quantities(book),
    book.options.map((option) => held[option.id] ?? 0),
  )
}

/** Shares held in one outcome and the chips still invested in them (average cost). */
export function position(trades: MarketTrade[], userId: string, optionId: string): { shares: number; cost: number } {
  let shares = 0
  let cost = 0
  for (const trade of trades) {
    if (trade.userId !== userId || trade.optionId !== optionId) continue
    if (trade.side === 'BUY') {
      shares += trade.shares
      cost += trade.chips
    } else if (shares > 0) {
      cost *= Math.max(0, shares - trade.shares) / shares
      shares -= trade.shares
    }
  }
  return shares < 1e-6 ? { shares: 0, cost: 0 } : { shares, cost }
}

/** A new book at equal prices. */
export function emptyBook(optionIds: string[]): Book {
  const price = 1 / optionIds.length
  return {
    options: optionIds.map((id) => ({ id, shares: 0, price })),
    trades: [],
    volume: 0,
    priceHistory: Object.fromEntries(optionIds.map((id) => [id, [price]])),
  }
}
