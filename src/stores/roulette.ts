import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef } from 'vue'
import { YOU } from '@/mock/data'
import { createCryptoRng, type Rng } from '@/shared/rng'
import {
  betByKey,
  betExists,
  dozenKey,
  evenMoneyKey,
  MAX_BET,
  MIN_BET,
  pocketKey,
  straightKey,
  TIMING,
  type Pocket,
  type RouletteBet,
} from '@/shared/roulette/config'
import type { RouletteEvent, RoulettePhase, RouletteResult, RouletteSnapshot } from '@/shared/roulette/events'
import {
  createRoundPayload,
  isValidPayload,
  resolveRound,
  settleRound,
  spinOf,
  winTier,
  yourReturn,
  type RouletteRound,
  type RouletteRoundPayload,
} from '@/shared/roulette/resolve'
import { createStageChannel } from '@/shared/stage'
import { useActivityStore } from './activity'
import { useSessionStore } from './session'

export interface BetStakes {
  total: number
  yours: number
  /** Players with chips on this bet and what each has there. */
  stakes: { userId: string; amount: number }[]
}

const HOLD = 'roulette-spin'

/** Friends already on the felt when the mockup opens. */
function openingBets(): RouletteBet[] {
  const rows: [string, string, number][] = [
    [evenMoneyKey('Red'), 'u-marco', 200],
    [evenMoneyKey('Red'), 'u-nora', 150],
    [evenMoneyKey('Black'), 'u-giulia', 220],
    [evenMoneyKey('Even'), 'u-sofia', 100],
    [evenMoneyKey('Odd'), 'u-luca', 180],
    [dozenKey(1), 'u-elia', 300],
    [straightKey(17), 'u-anna', 100],
    [straightKey(0), 'u-paolo', 160],
    ['SPLIT:0·00', 'u-sara', 100],
    [straightKey(23), 'u-davide', 140],
  ]
  return rows.map(([key, userId, amount]) => ({ key, userId, amount }))
}

export const useRouletteStore = defineStore('roulette', () => {
  const channel = markRaw(createStageChannel<RouletteEvent>())
  let rng: Rng = createCryptoRng()
  let demoRounds = 0
  const settled = new Set<string>()

  const bets = ref<RouletteBet[]>(openingBets())
  const selectedBet = ref<string>(evenMoneyKey('Red'))
  const betAmount = ref(100)

  const phase = ref<RoulettePhase>('betting')
  const countdown = ref<number>(TIMING.bettingSeconds)
  const roundId = ref('RU-1042')
  /** Resting wheel angle; target angle once a spin is decided. */
  const angle = ref(0)
  const round = shallowRef<RouletteRound | null>(null)
  const lastResult = shallowRef<RouletteResult | null>(null)
  const history = ref<Pocket[]>([17, '00', 8, 21, 3, 29])

  const spinning = computed(() => phase.value !== 'betting')
  const totalBets = computed(() => bets.value.reduce((sum, bet) => sum + bet.amount, 0))
  const yourTotalBet = computed(() => bets.value.reduce((sum, bet) => sum + (bet.userId === YOU.id ? bet.amount : 0), 0))
  const spotBets = computed(() => {
    const result = new Map<string, BetStakes>()
    for (const bet of bets.value) {
      const entry = result.get(bet.key) ?? { total: 0, yours: 0, stakes: [] }
      entry.total += bet.amount
      if (bet.userId === YOU.id) entry.yours += bet.amount
      entry.stakes.push({ userId: bet.userId, amount: bet.amount })
      result.set(bet.key, entry)
    }
    return result
  })

  const roundView = computed(() => {
    const current = round.value
    if (!current) return null
    return {
      roundId: current.roundId,
      startedAt: current.startedAt,
      durationMs: current.durationMs,
      winningSegment: current.winningSegment,
      winningPocket: current.winningPocket,
      spin: spinOf(current),
    }
  })

  const snapshot = computed<RouletteSnapshot>(() => ({
    phase: phase.value,
    roundId: roundId.value,
    countdown: countdown.value,
    angle: angle.value,
    round: roundView.value,
    bets: bets.value.map((bet) => ({ ...bet })),
    history: [...history.value],
    lastResult: lastResult.value,
  }))

  function placeBet(key: string = selectedBet.value, amount: number = betAmount.value): boolean {
    const session = useSessionStore()
    if (phase.value !== 'betting' || !betExists(key) || !Number.isInteger(amount)) return false
    if (amount < MIN_BET || amount > session.balance) return false
    const existing = bets.value.find((bet) => bet.key === key && bet.userId === YOU.id)
    // The limit is per spot, so repeat taps count towards it.
    if ((existing?.amount ?? 0) + amount > MAX_BET) return false
    if (existing) existing.amount += amount
    else bets.value.push({ key, userId: YOU.id, amount })
    selectedBet.value = key
    session.applyDelta(-amount, `Roulette bet · ${betByKey(key)!.label}`)
    return true
  }

  /** Jump past the running animation. */
  function skip() {
    channel.skip()
  }

  /** Run one round from a published payload; resolves after the payout has been presented. */
  async function startRound(payload: RouletteRoundPayload): Promise<boolean> {
    if (phase.value !== 'betting' || !isValidPayload(payload) || settled.has(payload.roundId)) return false
    const current = resolveRound(payload, angle.value)
    settled.add(current.roundId)
    const stakes = bets.value.map((bet) => ({ ...bet }))
    const winners = settleRound(current, stakes)
    const yourStake = stakes
      .filter((bet) => bet.userId === YOU.id && winners.some((row) => row.key === bet.key))
      .reduce((sum, bet) => sum + bet.amount, 0)
    const won = yourReturn(winners, YOU.id)
    const multiplier = winners.filter((row) => row.userId === YOU.id).reduce((best, row) => Math.max(best, row.multiplier), 0)

    // Outcome first: the ledger moves now, the wallet shows it after the payout.
    const session = useSessionStore()
    if (won > 0) session.applyDelta(won, `Roulette win · ${pocketKey(current.winningPocket)}`, { defer: HOLD })

    phase.value = 'spinning'
    round.value = current
    roundId.value = current.roundId
    angle.value = current.targetAngle
    lastResult.value = null
    countdown.value = 0

    await channel.play(
      {
        type: 'spin',
        roundId: current.roundId,
        startedAt: current.startedAt,
        spin: spinOf(current),
        winningSegment: current.winningSegment,
        winningPocket: current.winningPocket,
        bets: stakes,
      },
      { startOffsetMs: Math.max(0, Date.now() - current.startedAt) },
    )

    phase.value = 'payout'
    await channel.play({
      type: 'payout',
      roundId: current.roundId,
      winningSegment: current.winningSegment,
      winningPocket: current.winningPocket,
      winners,
      bets: stakes,
      won,
      stake: yourStake,
      tier: won > 0 ? winTier(multiplier) : 'none',
    })

    session.revealPending(HOLD)
    if (won > 0) {
      const activity = useActivityStore()
      activity.add({
        id: `act-${current.roundId}`,
        kind: won >= 10_000 && activity.bigWinAllowed(YOU.id) ? 'BIG_WIN' : 'ROULETTE_WIN',
        userId: YOU.id,
        title: `You won ${won.toLocaleString('en-US')} chips on roulette`,
        detail: `Pocket ${pocketKey(current.winningPocket)} · ${multiplier}×`,
        multiplier,
        createdAt: Date.now(),
      })
    }
    history.value = [current.winningPocket, ...history.value].slice(0, 12)
    lastResult.value = {
      roundId: current.roundId,
      winningSegment: current.winningSegment,
      winningPocket: current.winningPocket,
      won,
      stake: yourStake,
      multiplier,
      winners,
    }
    bets.value = []
    countdown.value = TIMING.bettingSeconds
    phase.value = 'betting'
    return true
  }

  /** Demo round, built by the same resolver as the feed. */
  function spinNow(): Promise<boolean> {
    if (phase.value !== 'betting') return Promise.resolve(false)
    demoRounds += 1
    const startedAt = Date.now()
    return startRound(createRoundPayload(rng, { roundId: `RU-D${demoRounds}-${startedAt.toString(36)}`, startedAt }))
  }

  /** Called once a second by the app shell. */
  function tick() {
    if (phase.value !== 'betting') return
    countdown.value -= 1
    if (countdown.value <= 0) void spinNow()
  }

  /** Replace the outcome randomness (tests, look lab). */
  function setRng(next: Rng) {
    rng = next
  }

  return {
    channel,
    snapshot,
    bets,
    selectedBet,
    betAmount,
    phase,
    spinning,
    countdown,
    roundId,
    angle,
    round: roundView,
    lastResult,
    history,
    totalBets,
    yourTotalBet,
    spotBets,
    placeBet,
    skip,
    startRound,
    spinNow,
    tick,
    setRng,
  }
})
