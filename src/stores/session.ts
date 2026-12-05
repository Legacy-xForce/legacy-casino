import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { YOU } from '@/mock/data'
import { canBailout, currentStreak, dailyClaim, FAUCETS, previousDay, romeDay } from '@/shared/economy'
import type { WalletEntry } from '@/types'
import { useAccountStore } from './account'
import { useActivityStore } from './activity'

export type Theme = 'synthwave' | 'midnight' | 'vaporwave'

/** Saved choices from before the retrowave restyle. */
const FORMER: Record<string, Theme> = { dark: 'synthwave', oled: 'midnight', catppuccin: 'vaporwave' }

function savedTheme(): Theme {
  const saved = localStorage.getItem('lc-theme') ?? ''
  if (saved === 'synthwave' || saved === 'midnight' || saved === 'vaporwave') return saved
  return FORMER[saved] ?? 'synthwave'
}

const LEDGER_LABELS: Record<string, string> = {
  DAILY_CLAIM: 'Daily drop',
  BAILOUT_CLAIM: 'Bailout',
  BET_PLACED: 'Bet',
  GAME_PAYOUT: 'Win',
  BET_REFUND: 'Refund',
  MARKET_BUY: 'Market bet',
  MARKET_SELL: 'Market sale',
  MARKET_SETTLEMENT: 'Market payout',
  MARKET_CANCEL_REFUND: 'Market cancelled',
  POKER_BUY_IN: 'Poker buy-in',
  POKER_CASH_OUT: 'Poker cash-out',
}

export const useSessionStore = defineStore('session', () => {
  const user = YOU
  const account = useAccountStore()
  const server = account.enabled
  /**
   * On mock data, the whole balance. With a server, only what practice play has
   * added on top of its figure: games are still decided in the browser, so their
   * chips are never saved and a reload drops them.
   */
  const own = ref(server ? 0 : 12480)
  const balance = computed({
    get: () => Math.max(0, (account.me?.balance ?? 0) + own.value),
    set: (value: number) => (own.value = value - (account.me?.balance ?? 0)),
  })
  const practice = computed(() => (server ? own.value : 0))
  /** What a bet in a game the server runs may use: saved chips only, never practice ones. */
  const spendable = computed(() => (server ? (account.me?.balance ?? 0) : balance.value))
  /** Sell-now value of open positions: the server's, or else what the markets store writes. */
  const mockMarketValue = ref(0)
  const marketValue = computed({
    get: () => (server ? (account.me ? account.me.netWorth - account.me.balance - account.me.tableChips : 0) : mockMarketValue.value),
    set: (value: number) => (mockMarketValue.value = value),
  })
  /** Rome day, advanced by `tick`; the mock member has collected today's drop. */
  const today = ref(romeDay(Date.now()))
  const daily = ref({ lastClaim: today.value as string | null, streak: 6 })
  const lastBailout = ref<string | null>(null)
  /** Also true while the server has not answered: there is nothing to offer yet. */
  const dailyClaimed = computed(() => (server ? account.me?.dailyAvailable == null : dailyClaim(daily.value, today.value) === null))
  const loginStreak = computed(() => (server ? (account.me?.streak ?? 0) : currentStreak(daily.value, today.value)))
  /** Today's drop if open, else what tomorrow's will pay. */
  const dailyAmount = computed(() => {
    const open = server ? account.me?.dailyAvailable : dailyClaim(daily.value, today.value)?.amount
    if (open != null) return open
    const tomorrow = romeDay(Date.parse(`${today.value}T12:00:00Z`) + 86_400_000)
    return dailyClaim({ lastClaim: previousDay(tomorrow), streak: loginStreak.value }, tomorrow)!.amount
  })
  const theme = ref<Theme>(savedTheme())
  const mockHistory: WalletEntry[] = [
    { id: 'w1', label: 'Crazy Time win', amount: 11000, at: Date.now() - 190 * 60_000 },
    { id: 'w2', label: 'Market position', amount: -280, at: Date.now() - 320 * 60_000 },
    { id: 'w3', label: 'Daily drop', amount: 1000, at: Date.now() - 22 * 3_600_000 },
  ]
  const moves = ref<WalletEntry[]>(server ? [] : mockHistory)
  /** Newest first: this page's moves, with the server's ledger when there is one. */
  const history = computed(() => {
    if (!server) return moves.value
    // A win the server has paid stays off the list until it has been shown.
    const held = new Set(Object.values(pending.value).map((hold) => hold.round))
    const shown = account.entries.filter((entry) => entry.type !== 'GAME_PAYOUT' || !held.has(entry.referenceId ?? ''))
    const saved = shown.map((entry) => ({
      id: entry.id,
      label: LEDGER_LABELS[entry.type] ?? 'Chips',
      amount: entry.amount,
      at: Date.parse(entry.createdAt),
    }))
    return [...moves.value, ...saved].sort((a, b) => b.at - a.at).slice(0, 40)
  })

  /** Chips on a server's poker tables; the mockup's are not counted. */
  const tableChips = computed(() => (server ? (account.me?.tableChips ?? 0) : 0))

  const netWorth = computed(() => balance.value + marketValue.value + tableChips.value)

  /**
   * Outcome first (PLAN.md §11.2 rule 2): `balance` is the ledger truth and moves at
   * once; `visibleBalance` is what the HUD shows. A delta applied with `{ defer: key }`
   * stays out of `visibleBalance` (and its wallet line out of `history`) until
   * `revealPending(key)` — called by the game store once its presentation resolved.
   * Without `defer` both follow `balance` immediately, so existing callers are unchanged.
   */
  const pending = ref<Record<string, { amount: number; entries: WalletEntry[]; round?: string }>>({})
  const pendingTotal = computed(() => Object.values(pending.value).reduce((sum, hold) => sum + hold.amount, 0))
  const visibleBalance = computed(() => Math.max(0, balance.value - pendingTotal.value))

  function setTheme(next: Theme) {
    theme.value = next
    document.documentElement.dataset.theme = next
    localStorage.setItem('lc-theme', next)
  }

  function pushHistory(entry: WalletEntry) {
    moves.value.unshift(entry)
    if (moves.value.length > 40) moves.value.pop()
  }

  function applyDelta(amount: number, label: string, options?: { defer?: string }) {
    const before = balance.value
    own.value += Math.max(0, before + amount) - before
    const applied = balance.value - before
    const entry: WalletEntry = { id: `w-${Date.now()}-${Math.random()}`, label, amount, at: Date.now() }
    const key = options?.defer
    if (!key) return pushHistory(entry)
    const hold = pending.value[key] ?? { amount: 0, entries: [] }
    hold.amount += applied
    hold.entries.push(entry)
    pending.value[key] = hold
  }

  /** Like a deferred delta, for a win the server has already paid in `roundId`. */
  function holdWin(key: string, roundId: string, amount: number) {
    pending.value[key] = { amount, entries: [], round: roundId }
  }

  /** Show deferred deltas: one key, or every key when omitted. Safe to call twice. */
  function revealPending(key?: string) {
    const keys = key === undefined ? Object.keys(pending.value) : [key]
    for (const name of keys) {
      const hold = pending.value[name]
      if (!hold) continue
      delete pending.value[name]
      for (const entry of hold.entries) pushHistory(entry)
      if (hold.round) void account.refresh()
    }
  }

  /** Called once a second by the app shell. */
  function tick() {
    const next = romeDay(Date.now())
    if (next === today.value) return
    today.value = next
    void account.load()
  }

  function announceDaily(amount: number, streak: number) {
    useActivityStore().add({
      id: `act-${Date.now()}`,
      kind: 'DAILY_CLAIM',
      userId: user.id,
      title: 'You claimed the daily drop',
      detail: `${amount.toLocaleString('en-US')} chips · ${streak} day streak`,
      createdAt: Date.now(),
    })
  }

  async function claimDaily() {
    tick()
    if (server) {
      const paid = await account.claim('daily')
      if (paid) announceDaily(paid.amount, paid.streak)
      return
    }
    const claim = dailyClaim(daily.value, today.value)
    if (!claim) return
    daily.value = { lastClaim: today.value, streak: claim.streak }
    applyDelta(claim.amount, 'Daily drop')
    announceDaily(claim.amount, claim.streak)
  }

  const bailoutAvailable = computed(() =>
    server ? (account.me?.bailoutAvailable ?? false) : canBailout(balance.value, lastBailout.value, today.value),
  )

  async function claimBailout() {
    tick()
    if (!bailoutAvailable.value) return
    if (server) return void (await account.claim('bailout'))
    lastBailout.value = today.value
    applyDelta(FAUCETS.bailout, 'Bailout')
  }

  return {
    user,
    balance,
    spendable,
    visibleBalance,
    practice,
    marketValue,
    tableChips,
    netWorth,
    dailyClaimed,
    loginStreak,
    theme,
    history,
    setTheme,
    applyDelta,
    revealPending,
    holdWin,
    claimDaily,
    dailyAmount,
    bailoutAvailable,
    claimBailout,
    tick,
  }
})
