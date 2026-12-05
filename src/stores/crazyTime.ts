import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef } from 'vue'
import { YOU } from '@/mock/data'
import { createCryptoRng, type Rng } from '@/shared/rng'
import { isValidPick, type BonusPick } from '@/shared/crazytime/bonus'
import { CRAZY_SPOTS, spotConfig, TIMING, type CrazyBet, type CrazySpot } from '@/shared/crazytime/config'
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
import { useActivityStore } from './activity'
import { useSessionStore } from './session'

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

export const useCrazyTimeStore = defineStore('crazyTime', () => {
  const channel = markRaw(createStageChannel<CrazyEvent>())
  let rng: Rng = createCryptoRng()
  let demoRounds = 0
  const settled = new Set<string>()
  let closeWindow: (() => void) | null = null

  const spots = CRAZY_SPOTS
  const bets = ref<CrazyBet[]>(openingBets())
  const selectedSpot = ref<CrazySpot>('TEN')
  const betAmount = ref(100)

  const phase = ref<CrazyPhase>('betting')
  const countdown = ref<number>(18)
  /** Stops the countdown and the feed from starting rounds (debug panel). */
  const held = ref(false)
  const roundId = ref('CT-1042')
  /** Resting angle of the wheel; the target angle once a spin is decided. */
  const angle = ref(0)
  /** The current or last round (truth, includes the bonus outcome). */
  const round = shallowRef<CrazyRound | null>(null)
  const bonusRevealed = ref(false)
  const bonusStep = ref(0)
  const pick = ref<CrazyPickState | null>(null)
  /** Set once a round has been presented and paid. */
  const lastResult = shallowRef<CrazyResult | null>(null)
  const history = ref<CrazySpot[]>(['TWO', 'FIVE', 'ONE', 'PACHINKO', 'TEN', 'COIN_FLIP'])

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

  function placeBet(spot: CrazySpot = selectedSpot.value, amount: number = betAmount.value): boolean {
    const session = useSessionStore()
    if (phase.value !== 'betting' || !Number.isInteger(amount) || amount <= 0 || amount > session.balance) return false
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
   * Run a round from a published payload (feed or demo). Ignored while another round
   * is running, if already settled, or if inconsistent. Resolves after payout.
   */
  async function startRound(payload: CrazyRoundPayload): Promise<boolean> {
    if (phase.value !== 'betting' || !isValidPayload(payload) || settled.has(payload.roundId)) return false
    const current = resolveRound(payload, angle.value)
    settled.add(current.roundId)
    // Betting is closed: these stakes are what this round settles.
    const stakes = bets.value.map((bet) => ({ ...bet }))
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
    if (current.bonus) {
      phase.value = 'bonus-intro'
      await channel.play({
        type: 'bonus-intro',
        roundId: current.roundId,
        bonus: current.bonus.kind,
        topMultiplier: current.topMultiplier,
        yourStake,
        bets: stakes,
      })
      if (needsPick(current)) choice = await runPickWindow(current, yourStake > 0)
    }

    const winners = settleRound(current, stakes, choice === null ? {} : { [YOU.id]: choice })
    if (current.bonus) await revealBonus(current, winners)
    await payOut(current, stakes, winners, yourStake)
    return true
  }

  async function runPickWindow(current: CrazyRound, canPick: boolean): Promise<BonusPick | null> {
    const kind = current.bonus!.kind as 'CASH_HUNT' | 'CRAZY_TIME'
    const windowMs = TIMING.pickWindowMs
    const deadline = Date.now() + windowMs
    phase.value = 'bonus-pick'
    pick.value = { kind, deadline, windowMs, canPick, selection: null, open: true }
    // Only a backer holds the round open; the window runs even if nobody is watching.
    const waiting = canPick ? waitForPick(windowMs) : Promise.resolve()
    await Promise.all([channel.play({ type: 'bonus-pick', roundId: current.roundId, bonus: kind, windowMs, deadline, canPick }), waiting])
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
    if (won > 0) {
      useSessionStore().applyDelta(won, `Crazy Time win · ${label}`)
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
    countdown.value = TIMING.bettingSeconds
    phase.value = 'betting'
  }

  /** Demo round, built by the same resolver as the feed. */
  function spinNow(): Promise<boolean> {
    if (phase.value !== 'betting') return Promise.resolve(false)
    demoRounds += 1
    const startedAt = Date.now()
    return startRound(createRoundPayload(rng, { roundId: `CT-D${demoRounds}-${startedAt.toString(36)}`, startedAt }))
  }

  /** Called once a second by the app shell. */
  function tick() {
    if (phase.value !== 'betting' || held.value) return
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
