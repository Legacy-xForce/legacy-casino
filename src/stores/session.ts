import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { YOU } from '@/mock/data'
import { canBailout, currentStreak, dailyClaim, FAUCETS, previousDay, romeDay } from '@/shared/economy'
import type { WalletEntry } from '@/types'
import { useActivityStore } from './activity'

export type Theme = 'synthwave' | 'midnight' | 'vaporwave'

/** Saved choices from before the retrowave restyle. */
const FORMER: Record<string, Theme> = { dark: 'synthwave', oled: 'midnight', catppuccin: 'vaporwave' }

function savedTheme(): Theme {
  const saved = localStorage.getItem('lc-theme') ?? ''
  if (saved === 'synthwave' || saved === 'midnight' || saved === 'vaporwave') return saved
  return FORMER[saved] ?? 'synthwave'
}

export const useSessionStore = defineStore('session', () => {
  const user = YOU
  const balance = ref(12480)
  /** Sell-now value of open positions, kept by the markets store. */
  const marketValue = ref(0)
  /** Rome day, advanced by `tick`; the mock member has collected today's drop. */
  const today = ref(romeDay(Date.now()))
  const daily = ref({ lastClaim: today.value as string | null, streak: 6 })
  const lastBailout = ref<string | null>(null)
  const dailyClaimed = computed(() => dailyClaim(daily.value, today.value) === null)
  const loginStreak = computed(() => currentStreak(daily.value, today.value))
  /** Today's drop if open, else what tomorrow's will pay. */
  const dailyAmount = computed(() => {
    const open = dailyClaim(daily.value, today.value)
    if (open) return open.amount
    const tomorrow = romeDay(Date.parse(`${today.value}T12:00:00Z`) + 86_400_000)
    return dailyClaim({ lastClaim: previousDay(tomorrow), streak: daily.value.streak }, tomorrow)!.amount
  })
  const theme = ref<Theme>(savedTheme())
  const history = ref<WalletEntry[]>([
    { id: 'w1', label: 'Crazy Time win', amount: 11000, at: Date.now() - 190 * 60_000 },
    { id: 'w2', label: 'Market position', amount: -280, at: Date.now() - 320 * 60_000 },
    { id: 'w3', label: 'Daily drop', amount: 1000, at: Date.now() - 22 * 3_600_000 },
  ])

  const netWorth = computed(() => balance.value + marketValue.value)

  /**
   * Outcome first (PLAN.md §11.2 rule 2): `balance` is the ledger truth and moves at
   * once; `visibleBalance` is what the HUD shows. A delta applied with `{ defer: key }`
   * stays out of `visibleBalance` (and its wallet line out of `history`) until
   * `revealPending(key)` — called by the game store once its presentation resolved.
   * Without `defer` both follow `balance` immediately, so existing callers are unchanged.
   */
  const pending = ref<Record<string, { amount: number; entries: WalletEntry[] }>>({})
  const pendingTotal = computed(() => Object.values(pending.value).reduce((sum, hold) => sum + hold.amount, 0))
  const visibleBalance = computed(() => Math.max(0, balance.value - pendingTotal.value))

  function setTheme(next: Theme) {
    theme.value = next
    document.documentElement.dataset.theme = next
    localStorage.setItem('lc-theme', next)
  }

  function pushHistory(entry: WalletEntry) {
    history.value.unshift(entry)
    if (history.value.length > 40) history.value.pop()
  }

  function applyDelta(amount: number, label: string, options?: { defer?: string }) {
    const before = balance.value
    balance.value = Math.max(0, before + amount)
    const applied = balance.value - before
    const entry: WalletEntry = { id: `w-${Date.now()}-${Math.random()}`, label, amount, at: Date.now() }
    const key = options?.defer
    if (!key) return pushHistory(entry)
    const hold = pending.value[key] ?? { amount: 0, entries: [] }
    hold.amount += applied
    hold.entries.push(entry)
    pending.value[key] = hold
  }

  /** Show deferred deltas: one key, or every key when omitted. Safe to call twice. */
  function revealPending(key?: string) {
    const keys = key === undefined ? Object.keys(pending.value) : [key]
    for (const name of keys) {
      const hold = pending.value[name]
      if (!hold) continue
      delete pending.value[name]
      for (const entry of hold.entries) pushHistory(entry)
    }
  }

  /** Called once a second by the app shell. */
  function tick() {
    const next = romeDay(Date.now())
    if (next !== today.value) today.value = next
  }

  function claimDaily() {
    tick()
    const claim = dailyClaim(daily.value, today.value)
    if (!claim) return
    daily.value = { lastClaim: today.value, streak: claim.streak }
    applyDelta(claim.amount, 'Daily drop')
    useActivityStore().add({
      id: `act-${Date.now()}`,
      kind: 'DAILY_CLAIM',
      userId: user.id,
      title: 'You claimed the daily drop',
      detail: `${claim.amount.toLocaleString('en-US')} chips · ${claim.streak} day streak`,
      createdAt: Date.now(),
    })
  }

  const bailoutAvailable = computed(() => canBailout(balance.value, lastBailout.value, today.value))

  function claimBailout() {
    tick()
    if (!bailoutAvailable.value) return
    lastBailout.value = today.value
    applyDelta(FAUCETS.bailout, 'Bailout')
  }

  return {
    user,
    balance,
    visibleBalance,
    marketValue,
    netWorth,
    dailyClaimed,
    loginStreak,
    theme,
    history,
    setTheme,
    applyDelta,
    revealPending,
    claimDaily,
    dailyAmount,
    bailoutAvailable,
    claimBailout,
    tick,
  }
})
