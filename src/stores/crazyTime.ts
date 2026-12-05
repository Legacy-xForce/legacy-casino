import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef } from 'vue'
import { YOU } from '@/mock/data'
import { createCryptoRng, type Rng } from '@/shared/rng'
import type { BonusOutcome } from '@/shared/crazytime/bonus'
import type { CrazyBetResult, CrazyOutcomeMessage, CrazySpinMessage, CrazyStateMessage } from '@/shared/crazytime/live'
import { isValidPick, type BonusPick } from '@/shared/crazytime/bonus'
import { CRAZY_SPOTS, isBonusSpot, spotConfig, TIMING, WHEEL_ORDER, type CrazyBet, type CrazySpot } from '@/shared/crazytime/config'
import type { CrazyEvent, CrazyPhase, CrazyPickState, CrazyResult, CrazyRoundView, CrazySnapshot } from '@/shared/crazytime/events'
import {
  applyTopSlot,
  createRoundPayload,
  finalMultiplier,
  isValidPayload,
  needsPick,
  resolveRound,
  settleRound,
  spinOf,
  winTier,
  type CrazyRound,
  type CrazyRoundPayload,
  type Settlement,
} from '@/shared/crazytime/resolve'
import { createStageChannel } from '@/shared/stage'
import { useAccountStore } from './account'
import { useActivityStore } from './activity'
import { useSessionStore } from './session'
import { createWheelLink } from './wheelLink'

/** How long a spin found on arrival waits for the page's stage to load. */
const STAGE_WAIT_MS = 5000

/** The parts of a round the casino server keeps: the stakes, the pick window, how it ends. */
interface ServerRound {
  bets: CrazyBet[]
  /** Local clock; null when nobody can pick. */
  pickDeadline: number | null
  /** Null when the round never ends (voided, or lost). */
  outcome: Promise<{ bonus: BonusOutcome | null; winners: Settlement[] } | null>
}

export interface SpotBets {
  total: number
  yours: number
  /** Players with chips on this spot and what each has there. */
  stakes: { userId: string; amount: number }[]
}

/** Friends already on the felt when the mockup opens. */
function openingBets(): CrazyBet[] {
  const rows: [CrazySpot, string, number][] = [
    ['ONE', 'u-marco', 200],
    ['ONE', 'u-nora', 150],
    ['ONE', 'u-tom', 100],
    ['TWO', 'u-giulia', 220],
    ['TWO', 'u-sofia', 100],
    ['FIVE', 'u-luca', 180],
    ['TEN', 'u-elia', 300],
    ['TEN', 'u-davide', 240],
    ['TEN', 'u-anna', 100],
    ['COIN_FLIP', 'u-paolo', 160],
    ['COIN_FLIP', 'u-sara', 100],
    ['CASH_HUNT', 'u-anna', 140],
    ['PACHINKO', 'u-marco', 150],
    ['PACHINKO', 'u-giulia', 140],
    ['PACHINKO', 'u-elia', 100],
    ['CRAZY_TIME', 'u-luca', 250],
    ['CRAZY_TIME', 'u-nora', 160],
    ['CRAZY_TIME', 'u-sofia', 100],
  ]
  return rows.map(([spot, userId, amount]) => ({ spot, userId, amount }))
}

/**
 * With a casino server the wheel is the server's: rounds, outcomes and payouts
 * arrive over the live connection (`wheelLink.ts`) and only the presentation is here.
 */
export const useCrazyTimeStore = defineStore('crazyTime', () => {
  const server = useAccountStore().enabled
  const channel = markRaw(createStageChannel<CrazyEvent>())
  let rng: Rng = createCryptoRng()
  let demoRounds = 0
  const settled = new Set<string>()
  let closeWindow: (() => void) | null = null

  const spots = CRAZY_SPOTS
  const bets = ref<CrazyBet[]>(server ? [] : openingBets())
  const selectedSpot = ref<CrazySpot>('TEN')
  const betAmount = ref(100)

  const phase = ref<CrazyPhase>('betting')
  const countdown = ref<number>(server ? 0 : 18)
  /** Stops the countdown and the feed from starting rounds (debug panel). */
  const held = ref(false)
  const roundId = ref(server ? '' : 'CT-1042')
  /** Resting angle of the wheel; the target angle once a spin is decided. */
  const angle = ref(0)
  /** The current or last round (truth, includes the bonus outcome). */
  const round = shallowRef<CrazyRound | null>(null)
  const bonusRevealed = ref(false)
  const bonusStep = ref(0)
  const pick = ref<CrazyPickState | null>(null)
  /** Set once a round has been presented and paid. */
  const lastResult = shallowRef<CrazyResult | null>(null)
  const history = ref<CrazySpot[]>(server ? [] : ['TWO', 'FIVE', 'ONE', 'PACHINKO', 'TEN', 'COIN_FLIP'])

  const link = createWheelLink<CrazyBet, CrazySpinMessage, CrazyOutcomeMessage, CrazyStateMessage>({
    name: 'crazy',
    path: '/api/v1/games/crazy-time',
    idle: () => phase.value === 'betting',
    opened(id) {
      roundId.value = id
      bets.value = []
      pick.value = null
    },
    felt: (next) => (bets.value = next),
    localOutcome: (outcome, local) => ({
      ...outcome,
      winners: outcome.winners.map((winner) => ({ ...winner, userId: local(winner.userId) })),
    }),
    localSpin: (spin) => spin,
    winnings: (outcome) => outcome.winners.find((winner) => winner.userId === YOU.id)?.amount ?? 0,
    restore(state, shown) {
      // The spin on screen joins the history when the wheel lands.
      const seen = state.spin && state.spin.roundId === shown ? [WHEEL_ORDER[state.spin.payload.winningSegment]!] : []
      history.value = [...seen, ...state.history].slice(0, 12)
    },
    running: (spin, now) => now < Math.max(spin.payload.startedAt + spin.payload.durationMs, spin.pickDeadline ?? 0),
    ready: () => channel.ready(STAGE_WAIT_MS),
    present: (spin, shift, outcome) =>
      startRound(
        { ...spin.payload, startedAt: spin.payload.startedAt + shift },
        { bets: spin.bets, pickDeadline: spin.pickDeadline === null ? null : spin.pickDeadline + shift, outcome },
      ),
    skip,
  })
  /** Chips may go on the felt now. */
  const bettingOpen = computed(() => phase.value === 'betting' && (!server || link.taking.value))
  /** The round's name as shown; server ids are long. */
  const roundLabel = computed(() => (!server ? roundId.value : roundId.value ? `CT-${roundId.value.slice(0, 4).toUpperCase()}` : '…'))

  /** True from the moment a round starts until it has been paid. */
  const spinning = computed(() => phase.value !== 'betting')
  const totalBets = computed(() => bets.value.reduce((sum, bet) => sum + bet.amount, 0))
  const yourTotalBet = computed(() => bets.value.reduce((sum, bet) => sum + (bet.userId === YOU.id ? bet.amount : 0), 0))
  const spotBets = computed(() => {
    const result = Object.fromEntries(CRAZY_SPOTS.map(({ spot }) => [spot, { total: 0, yours: 0, stakes: [] }])) as unknown as Record<
      CrazySpot,
      SpotBets
    >
    for (const bet of bets.value) {
      const entry = result[bet.spot]
      entry.total += bet.amount
      if (bet.userId === YOU.id) entry.yours += bet.amount
      entry.stakes.push({ userId: bet.userId, amount: bet.amount })
    }
    return result
  })

  const roundView = computed<CrazyRoundView | null>(() => {
    const current = round.value
    if (!current) return null
    return {
      roundId: current.roundId,
      startedAt: current.startedAt,
      durationMs: current.durationMs,
      winningSegment: current.winningSegment,
      winningSpot: current.winningSpot,
      topSlot: current.topSlot,
      topSlotApplies: current.topSlotApplies,
      topMultiplier: current.topMultiplier,
      spin: spinOf(current),
    }
  })

  const snapshot = computed<CrazySnapshot>(() => ({
    phase: phase.value,
    roundId: roundId.value,
    countdown: countdown.value,
    angle: angle.value,
    round: roundView.value,
    bonus: bonusRevealed.value ? (round.value?.bonus ?? null) : null,
    bonusStep: bonusStep.value,
    pick: pick.value ? { ...pick.value } : null,
    bets: bets.value.map((bet) => ({ ...bet })),
    history: [...history.value],
    lastResult: lastResult.value,
  }))

  async function sendBet(spot: CrazySpot, amount: number) {
    const result = await link.send<CrazyBetResult>('CRAZY_BET', { spot, amount })
    if (result) useAccountStore().settle(result.balance)
  }

  /** True when the bet was taken here, or sent to the server, which may still refuse it. */
  function placeBet(spot: CrazySpot = selectedSpot.value, amount: number = betAmount.value): boolean {
    const session = useSessionStore()
    if (!bettingOpen.value || !Number.isInteger(amount) || amount <= 0 || amount > session.spendable) return false
    if (server) {
      void sendBet(spot, amount)
      return true
    }
    const existing = bets.value.find((bet) => bet.spot === spot && bet.userId === YOU.id)
    if (existing) existing.amount += amount
    else bets.value.push({ spot, userId: YOU.id, amount })
    session.applyDelta(-amount, `Crazy Time bet · ${spotConfig(spot).label}`)
    return true
  }

  /** Choose your tile or flapper while the window is open. May be changed until it closes. */
  function choosePick(choice: BonusPick): boolean {
    const state = pick.value
    if (!state?.open || !state.canPick || !isValidPick(state.kind, choice)) return false
    pick.value = { ...state, selection: choice }
    if (server) void link.send('CRAZY_PICK', { pick: choice })
    return true
  }

  /** End the pick window now instead of at the deadline. */
  function lockPick() {
    closeWindow?.()
  }

  function waitForPick(ms: number) {
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer)
        closeWindow = null
        resolve()
      }
      const timer = setTimeout(done, ms)
      closeWindow = done
    })
  }

  /** Jump past the running animation (and an open pick window). */
  function skip() {
    lockPick()
    channel.skip()
  }

  /**
   * Run a round from a published payload (server, feed or demo). Ignored while another
   * round is running, if already settled, or if inconsistent. Resolves after payout.
   */
  async function startRound(payload: CrazyRoundPayload, remote?: ServerRound): Promise<boolean> {
    // The server withholds a pick bonus until picks close, so its payload may lack one.
    if (phase.value !== 'betting' || settled.has(payload.roundId) || (!(remote && !payload.bonus) && !isValidPayload(payload))) return false
    let current = resolveRound(payload, angle.value)
    settled.add(current.roundId)
    // Betting is closed: these stakes are what this round settles.
    const stakes = (remote?.bets ?? bets.value).map((bet) => ({ ...bet }))
    if (remote) bets.value = stakes.map((bet) => ({ ...bet }))
    const yourStake = stakes
      .filter((bet) => bet.userId === YOU.id && bet.spot === current.winningSpot)
      .reduce((sum, bet) => sum + bet.amount, 0)

    phase.value = 'spinning'
    round.value = current
    roundId.value = current.roundId
    angle.value = current.targetAngle
    bonusRevealed.value = false
    bonusStep.value = 0
    pick.value = null
    lastResult.value = null
    countdown.value = 0

    await channel.play(
      {
        type: 'spin',
        roundId: current.roundId,
        startedAt: current.startedAt,
        spin: spinOf(current),
        winningSegment: current.winningSegment,
        winningSpot: current.winningSpot,
        topSlot: current.topSlot,
        topSlotStopMs: TIMING.topSlotStopMs,
        bets: stakes,
      },
      { startOffsetMs: Math.max(0, Date.now() - current.startedAt) },
    )

    history.value = [current.winningSpot, ...history.value].slice(0, 12)
    phase.value = 'top-slot'
    await channel.play({
      type: 'top-slot',
      roundId: current.roundId,
      topSlot: current.topSlot,
      winningSpot: current.winningSpot,
      applies: current.topSlotApplies,
      topMultiplier: current.topMultiplier,
    })

    let choice: BonusPick | null = null
    const bonus = isBonusSpot(current.winningSpot) ? current.winningSpot : null
    if (bonus) {
      phase.value = 'bonus-intro'
      await channel.play({
        type: 'bonus-intro',
        roundId: current.roundId,
        bonus,
        topMultiplier: current.topMultiplier,
        yourStake,
        bets: stakes,
      })
      if (bonus === 'CASH_HUNT' || bonus === 'CRAZY_TIME') {
        choice = await runPickWindow(current.roundId, bonus, yourStake > 0, remote?.pickDeadline ?? null)
      }
    }

    let winners: Settlement[]
    if (remote) {
      const outcome = await remote.outcome
      if (!outcome) return abandon()
      current = { ...current, bonus: outcome.bonus }
      round.value = current
      winners = outcome.winners
    } else winners = settleRound(current, stakes, choice === null ? {} : { [YOU.id]: choice })
    if (current.bonus) await revealBonus(current, winners)
    await payOut(current, stakes, winners, yourStake)
    return true
  }

  /** A round that ends without an outcome: back to the felt, with nothing shown or paid here. */
  function abandon() {
    channel.skip()
    round.value = null
    bonusRevealed.value = false
    pick.value = null
    bets.value = []
    countdown.value = 0
    phase.value = 'betting'
    return false
  }

  async function runPickWindow(
    id: string,
    kind: 'CASH_HUNT' | 'CRAZY_TIME',
    canPick: boolean,
    closes: number | null,
  ): Promise<BonusPick | null> {
    const windowMs = closes === null ? TIMING.pickWindowMs : Math.max(0, closes - Date.now())
    const deadline = Date.now() + windowMs
    phase.value = 'bonus-pick'
    pick.value = { kind, deadline, windowMs, canPick, selection: null, open: true }
    // Only a backer holds the round open; the window runs even if nobody is watching.
    const waiting = canPick ? waitForPick(windowMs) : Promise.resolve()
    await Promise.all([channel.play({ type: 'bonus-pick', roundId: id, bonus: kind, windowMs, deadline, canPick }), waiting])
    const selection = pick.value?.selection ?? null
    pick.value = { ...pick.value!, open: false }
    return selection
  }

  async function revealBonus(current: CrazyRound, winners: Settlement[]) {
    const outcome = current.bonus!
    const yours = winners.find((winner) => winner.userId === YOU.id)
    phase.value = 'bonus-reveal'
    bonusRevealed.value = true

    if (outcome.kind === 'COIN_FLIP') {
      bonusStep.value = 1
      await channel.play({
        type: 'coin-flip',
        roundId: current.roundId,
        red: outcome.red,
        blue: outcome.blue,
        winner: outcome.winner,
        topMultiplier: current.topMultiplier,
        ...finalMultiplier(current),
      })
    } else if (outcome.kind === 'CASH_HUNT') {
      bonusStep.value = 1
      await channel.play({
        type: 'cash-hunt-reveal',
        roundId: current.roundId,
        tiles: outcome.tiles,
        topMultiplier: current.topMultiplier,
        picks: winners,
        yourTile: (yours?.pick as number | undefined) ?? null,
      })
    } else if (outcome.kind === 'PACHINKO') {
      for (const drop of outcome.drops) {
        const final = drop.index === outcome.drops.length - 1
        const result = final ? applyTopSlot(outcome.multiplier, current.topMultiplier) : null
        bonusStep.value = drop.index + 1
        await channel.play({
          type: 'pachinko-drop',
          roundId: current.roundId,
          drop,
          topMultiplier: current.topMultiplier,
          final,
          multiplier: result?.multiplier ?? null,
          capped: result?.capped ?? false,
          nextBoard: drop.nextBoard,
        })
      }
    } else {
      for (const spin of outcome.spins) {
        bonusStep.value = spin.index + 1
        await channel.play({
          type: 'crazy-spin',
          roundId: current.roundId,
          spin,
          final: spin.index === outcome.spins.length - 1,
          topMultiplier: current.topMultiplier,
          picks: winners,
          yourFlapper: yours?.pick === undefined ? null : (yours.pick as 'green' | 'blue' | 'yellow'),
        })
      }
    }
  }

  async function payOut(current: CrazyRound, stakes: CrazyBet[], winners: Settlement[], yourStake: number) {
    const yours = winners.find((winner) => winner.userId === YOU.id)
    const won = yours?.amount ?? 0
    const multiplier = yours?.multiplier ?? (needsPick(current) ? null : finalMultiplier(current).multiplier)
    const capped = yours?.capped ?? (needsPick(current) ? false : finalMultiplier(current).capped)

    phase.value = 'payout'
    await channel.play({
      type: 'payout',
      roundId: current.roundId,
      winningSpot: current.winningSpot,
      winningSegment: current.winningSegment,
      multiplier,
      stake: yourStake,
      amount: won,
      tier: won > 0 ? winTier(yours!.multiplier) : 'none',
      capped,
      winners,
      bets: stakes,
    })

    const label = spotConfig(current.winningSpot).label
    // The server has already paid; the chips it holds back may show now.
    if (server) useSessionStore().revealPending('crazy')
    if (won > 0) {
      if (!server) useSessionStore().applyDelta(won, `Crazy Time win · ${label}`)
      const activity = useActivityStore()
      activity.add({
        id: `act-${current.roundId}`,
        kind: won >= 10_000 && activity.bigWinAllowed(YOU.id) ? 'BIG_WIN' : 'CRAZY_WIN',
        userId: YOU.id,
        title: `You hit ${label} at ${yours!.multiplier}×`,
        detail: `Crazy Time · ${won.toLocaleString('en-US')} chips`,
        multiplier: yours!.multiplier,
        createdAt: Date.now(),
      })
    }
    lastResult.value = {
      roundId: current.roundId,
      winningSegment: current.winningSegment,
      winningSpot: current.winningSpot,
      topSlot: current.topSlot,
      topSlotApplies: current.topSlotApplies,
      multiplier,
      stake: yourStake,
      won,
      capped,
      pick: yours?.pick ?? null,
      pickedByDefault: yours?.pickedByDefault ?? false,
      winners,
    }
    bets.value = []
    countdown.value = server ? 0 : TIMING.bettingSeconds
    phase.value = 'betting'
  }

  /** Demo round, built by the same resolver as the feed. */
  function spinNow(): Promise<boolean> {
    if (server || phase.value !== 'betting') return Promise.resolve(false)
    demoRounds += 1
    const startedAt = Date.now()
    return startRound(createRoundPayload(rng, { roundId: `CT-D${demoRounds}-${startedAt.toString(36)}`, startedAt }))
  }

  /** Called once a second by the app shell. */
  function tick() {
    if (server) {
      link.tick()
      if (phase.value === 'betting') countdown.value = link.remaining()
      return
    }
    if (phase.value !== 'betting' || held.value) return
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
    spots,
    bets,
    selectedSpot,
    betAmount,
    phase,
    spinning,
    countdown,
    held,
    roundId,
    angle,
    round: roundView,
    pick,
    bonusStep,
    lastResult,
    history,
    totalBets,
    yourTotalBet,
    spotBets,
    placeBet,
    choosePick,
    lockPick,
    skip,
    startRound,
    spinNow,
    tick,
    setRng,
  }
})
