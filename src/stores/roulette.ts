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
  WHEEL_ORDER,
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
  type RouletteSettlement,
} from '@/shared/roulette/resolve'
import type { RouletteBetResult, RouletteOutcomeMessage, RouletteSpinMessage, RouletteStateMessage } from '@/shared/roulette/live'
import { createStageChannel } from '@/shared/stage'
import { useAccountStore } from './account'
import { useActivityStore } from './activity'
import { useSessionStore } from './session'
import { createWheelLink } from './wheelLink'

export interface BetStakes {
  total: number
  yours: number
  /** Players with chips on this bet and what each has there. */
  stakes: { userId: string; amount: number }[]
}

const HOLD = 'roulette'
/** How long a spin found on arrival waits for the page's stage to load. */
const STAGE_WAIT_MS = 5000

/** The parts of a round the casino server keeps: the stakes and how it ends. */
interface ServerRound {
  bets: RouletteBet[]
  /** Null when the round never ends (voided, or lost). */
  outcome: Promise<{ winners: RouletteSettlement[] } | null>
}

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

/**
 * With a casino server the wheel is the server's: rounds, pockets and payouts arrive
 * over the live connection (`wheelLink.ts`) and only the presentation is here.
 */
export const useRouletteStore = defineStore('roulette', () => {
  const server = useAccountStore().enabled
  const channel = markRaw(createStageChannel<RouletteEvent>())
  let rng: Rng = createCryptoRng()
  let demoRounds = 0
  const settled = new Set<string>()

  const bets = ref<RouletteBet[]>(server ? [] : openingBets())
  const selectedBet = ref<string>(evenMoneyKey('Red'))
  const betAmount = ref(100)

  const phase = ref<RoulettePhase>('betting')
  const countdown = ref<number>(server ? 0 : TIMING.bettingSeconds)
  const roundId = ref(server ? '' : 'RU-1042')
  /** Resting wheel angle; target angle once a spin is decided. */
  const angle = ref(0)
  const round = shallowRef<RouletteRound | null>(null)
  const lastResult = shallowRef<RouletteResult | null>(null)
  const history = ref<Pocket[]>(server ? [] : [17, '00', 8, 21, 3, 29])

  const link = createWheelLink<RouletteBet, RouletteSpinMessage, RouletteOutcomeMessage, RouletteStateMessage>({
    name: 'roulette',
    path: '/api/v1/games/roulette',
    idle: () => phase.value === 'betting',
    opened(id) {
      roundId.value = id
      bets.value = []
    },
    felt: (next) => (bets.value = next),
    localOutcome: (outcome, local) => ({
      ...outcome,
      winners: outcome.winners.map((winner) => ({ ...winner, userId: local(winner.userId) })),
    }),
    localSpin: (spin) => spin,
    winnings: (outcome) => yourReturn(outcome.winners, YOU.id),
    restore(state, shown) {
      // The spin on screen joins the history when the ball lands.
      const seen = state.spin && state.spin.roundId === shown ? [WHEEL_ORDER[state.spin.payload.winningSegment]!] : []
      history.value = [...seen, ...state.history].slice(0, 12)
    },
    running: (spin, now) => now < spin.payload.startedAt + spin.payload.durationMs,
    ready: () => channel.ready(STAGE_WAIT_MS),
    present: (spin, shift, outcome) =>
      startRound({ ...spin.payload, startedAt: spin.payload.startedAt + shift }, { bets: spin.bets, outcome }),
    skip,
  })
  /** Chips may go on the felt now. */
  const bettingOpen = computed(() => phase.value === 'betting' && (!server || link.taking.value))
  /** The round's name as shown; server ids are long. */
  const roundLabel = computed(() => (!server ? roundId.value : roundId.value ? `RU-${roundId.value.slice(0, 4).toUpperCase()}` : '…'))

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

  async function sendBet(key: string, amount: number) {
    const result = await link.send<RouletteBetResult>('ROULETTE_BET', { key, amount })
    if (result) useAccountStore().settle(result.balance)
  }

  /** True when the bet was taken here, or sent to the server, which may still refuse it. */
  function placeBet(key: string = selectedBet.value, amount: number = betAmount.value): boolean {
    const session = useSessionStore()
    if (!bettingOpen.value || !betExists(key) || !Number.isInteger(amount)) return false
    if (amount < MIN_BET || amount > session.spendable) return false
    const existing = bets.value.find((bet) => bet.key === key && bet.userId === YOU.id)
    // The limit is per spot, so repeat taps count towards it.
    if ((existing?.amount ?? 0) + amount > MAX_BET) return false
    selectedBet.value = key
    if (server) {
      void sendBet(key, amount)
      return true
    }
    if (existing) existing.amount += amount
    else bets.value.push({ key, userId: YOU.id, amount })
    session.applyDelta(-amount, `Roulette bet · ${betByKey(key)!.label}`)
    return true
  }

  /** Jump past the running animation. */
  function skip() {
    channel.skip()
  }

  /** Run one round from a published payload; resolves after the payout has been presented. */
  async function startRound(payload: RouletteRoundPayload, remote?: ServerRound): Promise<boolean> {
    if (phase.value !== 'betting' || !isValidPayload(payload) || settled.has(payload.roundId)) return false
    const current = resolveRound(payload, angle.value)
    settled.add(current.roundId)
    const stakes = (remote?.bets ?? bets.value).map((bet) => ({ ...bet }))
    if (remote) bets.value = stakes.map((bet) => ({ ...bet }))
    // Betting closes before the server's outcome is read.
    phase.value = 'spinning'
    countdown.value = 0
    let winners: RouletteSettlement[]
    if (remote) {
      const outcome = await remote.outcome
      if (!outcome) return abandon()
      winners = outcome.winners
    } else winners = settleRound(current, stakes)
    const yourStake = stakes
      .filter((bet) => bet.userId === YOU.id && winners.some((row) => row.key === bet.key))
      .reduce((sum, bet) => sum + bet.amount, 0)
    const won = yourReturn(winners, YOU.id)
    const multiplier = winners.filter((row) => row.userId === YOU.id).reduce((best, row) => Math.max(best, row.multiplier), 0)

    // Outcome first: the ledger moves now, the wallet shows it after the payout.
    const session = useSessionStore()
    if (won > 0 && !remote) session.applyDelta(won, `Roulette win · ${pocketKey(current.winningPocket)}`, { defer: HOLD })

    round.value = current
    roundId.value = current.roundId
    angle.value = current.targetAngle
    lastResult.value = null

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
    countdown.value = server ? 0 : TIMING.bettingSeconds
    phase.value = 'betting'
    return true
  }

  /** A round that ends without an outcome: back to the felt, with nothing shown or paid here. */
  function abandon() {
    round.value = null
    bets.value = []
    phase.value = 'betting'
    return false
  }

  /** Demo round, built by the same resolver as the feed. */
  function spinNow(): Promise<boolean> {
    if (server || phase.value !== 'betting') return Promise.resolve(false)
    demoRounds += 1
    const startedAt = Date.now()
    return startRound(createRoundPayload(rng, { roundId: `RU-D${demoRounds}-${startedAt.toString(36)}`, startedAt }))
  }

  /** Called once a second by the app shell. */
  function tick() {
    if (server) {
      link.tick()
      if (phase.value === 'betting') countdown.value = link.remaining()
      return
    }
    if (phase.value !== 'betting') return
    countdown.value -= 1
    if (countdown.value <= 0) void spinNow()
  }

  /** Replace the outcome randomness (tests, look lab). */
  function setRng(next: Rng) {
    rng = next
  }

  return {
    server,
    bettingOpen,
    roundLabel,
    problem: link.problem,
    connect: link.connect,
    disconnect: link.disconnect,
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
