/**
 * Esqueleto Explosivo — store (truth). Replaces Legacy Reels; the store id stays
 * `slots` so route meta and saved state keep working.
 *
 * spin(): decide the whole round with `spin()` from src/shared/explosivo, settle the
 * ledger at once (bet debit visible, win credit deferred), set the snapshot to the
 * final state, then queue every event on `channel` and follow along in `shown`.
 * When the last event resolves (or is skipped: route change, skip button) the
 * session reveals the win and `announcement` gets the result sentence.
 *
 * With a casino server the round is not decided here: a `SPIN` intent returns it
 * already settled, and only the presentation is the browser's.
 */
import { defineStore } from 'pinia'
import { computed, markRaw, reactive, ref, shallowRef } from 'vue'
import { YOU } from '@/mock/data'
import { createStageChannel } from '@/shared/stage'
import {
  EXPLOSIVO_CONFIG,
  bonusCost,
  buyBonus as decideBonus,
  createCryptoRng,
  roundEvents,
  spin as decideRound,
  spinCost,
  type ExplosivoSnapshot,
  type Grid,
  type Rng,
  type RoundOutcome,
  type SpinEvent,
  type WinTier,
} from '@/shared/explosivo'
import type { SpinIntentData, SpinIntentResult } from '@/shared/live'
import { useAccountStore } from './account'
import { useActivityStore } from './activity'
import { useSessionStore } from './session'

const HOLD = 'explosivo'
const GAME = 'Esqueleto Explosivo'

/** A calm, win-free opening grid (no cluster of five). */
const OPENING: Grid = [
  ['calavera', 'tequila', 'candle', 'guitar', 'marigold'],
  ['marigold', 'trumpet', 'calavera', 'candle', 'tequila'],
  ['guitar', 'candle', 'scatter', 'trumpet', 'calavera'],
  ['tequila', 'calavera', 'marigold', 'guitar', 'candle'],
  ['candle', 'guitar', 'tequila', 'marigold', 'trumpet'],
]

export const useExplosivoStore = defineStore('slots', () => {
  const config = EXPLOSIVO_CONFIG
  const channel = markRaw(createStageChannel<SpinEvent>())
  let rng: Rng = createCryptoRng()

  const bet = ref(100)
  const ante = ref(false)
  /** Last decided round (already final while it is being presented). */
  const outcome = shallowRef<RoundOutcome | null>(null)
  const grid = shallowRef<Grid>(OPENING)
  const presenting = ref(false)
  /** Waiting for the server to answer a spin. */
  const sending = ref(false)
  /** Why the last spin did not happen, or could not be confirmed. */
  const problem = ref<string | null>(null)
  const server = useAccountStore().enabled
  const spins = ref(0)
  const lastWin = ref(0)
  const lastTier = ref<WinTier>('none')
  /** Final sentence for aria-live, set only after the presentation. */
  const announcement = ref('')

  /** What the HUD shows: follows the presentation event by event. */
  const shown = reactive({
    grid: OPENING as Grid,
    multiplier: config.ladder[0]!,
    ladderIndex: 0,
    free: false,
    freeSpinsLeft: 0,
    spinIndex: 0,
    /** Free spins: the wild meter's level and the wilds collected so far. */
    level: 0,
    meterWilds: 0,
    /** The meter filling right now: set only while that moment is presented. */
    upgrade: null as null | { level: number; top: number; awarded: number },
    roundWin: 0,
    /** Free spins being awarded right now: set only while that moment is presented. */
    award: null as null | { awarded: number; retrigger: boolean; left: number },
    /** Set when the round's RESULT has been presented. */
    result: null as null | { win: number; multiplier: number; tier: WinTier; freeSpins: number; capped: boolean },
  })

  const cost = computed(() => spinCost(bet.value, ante.value, config))
  const bonusCostChips = computed(() => bonusCost(bet.value, config))
  const busy = computed(() => presenting.value || sending.value)
  const canSpin = computed(() => !busy.value && useSessionStore().spendable >= cost.value)
  const canBuyBonus = computed(() => !busy.value && useSessionStore().spendable >= bonusCostChips.value)

  const snapshot = computed<ExplosivoSnapshot>(() => ({
    roundId: outcome.value?.roundId ?? null,
    bet: bet.value,
    ante: ante.value,
    grid: grid.value,
    ladder: config.ladder,
    ladderIndex: 0,
    multiplier: config.ladder[0]!,
    freeSpinsLeft: 0,
    lastWin: lastWin.value,
    lastTier: lastTier.value,
    presenting: presenting.value,
  }))

  /** Called as an event starts; `follow` is called once it has been presented. */
  function announce(event: SpinEvent) {
    shown.award = event.type === 'FREE_SPINS' ? { awarded: event.awarded, retrigger: event.retrigger, left: event.freeSpinsLeft } : null
    shown.upgrade = event.type === 'UPGRADE' ? { level: event.level, top: event.ladder.at(-1)!, awarded: event.awarded } : null
  }

  function follow(event: SpinEvent) {
    switch (event.type) {
      case 'SPIN_START':
        shown.grid = event.grid
        shown.free = event.free
        shown.spinIndex = event.spinIndex
        shown.ladderIndex = event.ladderIndex
        shown.multiplier = event.multiplier
        shown.freeSpinsLeft = event.freeSpinsLeft
        shown.roundWin = event.roundWin
        shown.level = event.level
        shown.meterWilds = event.meterWilds
        break
      case 'CASCADE':
        shown.roundWin = event.roundWin
        break
      case 'DROP':
        shown.grid = event.grid
        shown.ladderIndex = event.ladderIndex
        shown.multiplier = event.multiplier
        break
      case 'BLAST':
        shown.meterWilds = event.meterWilds
        break
      case 'UPGRADE':
        shown.level = event.level
        shown.freeSpinsLeft = event.freeSpinsLeft
        break
      case 'FREE_SPINS':
        shown.freeSpinsLeft = event.freeSpinsLeft
        break
      case 'RESULT':
        shown.grid = event.final
        shown.roundWin = event.roundWin
        shown.freeSpinsLeft = event.freeSpinsLeft
        break
      case 'WILD':
        break
    }
  }

  function settleShown(round: RoundOutcome) {
    const last = round.spins.at(-1)!
    shown.grid = last.final
    shown.free = false
    shown.freeSpinsLeft = 0
    shown.spinIndex = 0
    shown.ladderIndex = 0
    shown.multiplier = config.ladder[0]!
    shown.level = 0
    shown.meterWilds = 0
    shown.roundWin = round.win
    shown.award = null
    shown.upgrade = null
    shown.result = { win: round.win, multiplier: round.multiplier, tier: round.tier, freeSpins: round.freeSpins, capped: round.capped }
  }

  function describe(round: RoundOutcome): string {
    const parts: string[] = []
    parts.push(round.win > 0 ? `You won ${round.win.toLocaleString('en-US')} chips, ${round.multiplier}× your stake` : 'No win')
    if (round.freeSpins) parts.push(`${round.freeSpins} free spins played`)
    if (round.capped) parts.push('Maximum win reached')
    return `${parts.join('. ')}.`
  }

  function record(round: RoundOutcome) {
    if (round.win <= 0 || round.multiplier < 10) return
    const activity = useActivityStore()
    const big = round.multiplier >= 100 && activity.bigWinAllowed(YOU.id)
    activity.add({
      id: `act-${round.roundId}`,
      kind: big ? 'BIG_WIN' : 'SLOT_WIN',
      userId: YOU.id,
      title: `You won ${round.win.toLocaleString('en-US')} chips on ${GAME}`,
      detail: round.freeSpins ? `${round.freeSpins} free spins` : 'Avalanche win',
      multiplier: round.multiplier,
      createdAt: Date.now(),
    })
  }

  /** Settle and present an already-decided round. Resolves after its presentation. */
  async function runRound(round: RoundOutcome): Promise<RoundOutcome> {
    const session = useSessionStore()
    const startedAt = Date.now()

    outcome.value = round
    grid.value = round.spins.at(-1)!.final
    lastWin.value = round.win
    lastTier.value = round.tier
    spins.value += 1
    presenting.value = true
    announcement.value = ''
    shown.result = null

    const events = roundEvents(round, startedAt, config)
    // Queue the whole round at once so one skip() drops all of it.
    const played = events.map((event) => channel.play(event))
    try {
      for (let i = 0; i < events.length; i += 1) {
        announce(events[i]!)
        await played[i]
        follow(events[i]!)
      }
    } finally {
      settleShown(round)
      session.revealPending(HOLD)
      presenting.value = false
      announcement.value = describe(round)
      record(round)
    }
    return round
  }

  /** Practice and mock data: decided here, settled on the local balance. */
  function playLocally(round: RoundOutcome, label: string) {
    const session = useSessionStore()
    session.applyDelta(-round.cost, label)
    if (round.win > 0) session.applyDelta(round.win, `${GAME} win`, { defer: HOLD })
    return runRound(round)
  }

  async function playOnServer(mode: SpinIntentData['mode']): Promise<RoundOutcome | null> {
    const account = useAccountStore()
    const session = useSessionStore()
    const wager: SpinIntentData = { bet: bet.value, mode }
    sending.value = true
    problem.value = null
    let result: SpinIntentResult
    try {
      result = await account.intent<SpinIntentResult>('SPIN', wager)
    } catch (failure) {
      problem.value = failure instanceof Error ? failure.message : 'That spin did not go through.'
      await account.refresh()
      sending.value = false
      return null
    }
    // Held before the balance moves, so the win never shows ahead of the reels.
    if (result.outcome.win > 0) session.holdWin(HOLD, result.outcome.roundId, result.outcome.win)
    account.settle(result.balance)
    sending.value = false
    return runRound(result.outcome)
  }

  /** Decide, settle and present one paid spin. */
  async function spin(): Promise<RoundOutcome | null> {
    if (!canSpin.value || !config.betLevels.includes(bet.value)) return null
    if (server) return playOnServer(ante.value ? 'ante' : 'base')
    const round = decideRound(rng, { bet: bet.value, ante: ante.value })
    return playLocally(round, `${GAME} bet${round.ante ? ' · ante' : ''}`)
  }

  /** Buy the free-spin feature: a spin that lands the scatters, then the bonus. */
  async function buyFeature(): Promise<RoundOutcome | null> {
    if (!canBuyBonus.value || !config.betLevels.includes(bet.value)) return null
    if (server) return playOnServer('buy')
    return playLocally(decideBonus(rng, { bet: bet.value }), `${GAME} · bonus buy`)
  }

  /** Finish the current presentation now (skip button, route change). */
  function skip() {
    channel.skip()
  }

  function setBet(next: number) {
    if (busy.value || !config.betLevels.includes(next)) return
    bet.value = next
  }

  function setAnte(next: boolean) {
    if (busy.value) return
    ante.value = next
  }

  /** Tests and the lab only: decide outcomes from a seeded stream. */
  function setRng(next: Rng) {
    rng = next
  }

  return {
    config,
    channel,
    snapshot,
    bet,
    ante,
    cost,
    bonusCost: bonusCostChips,
    canSpin,
    canBuyBonus,
    outcome,
    grid,
    presenting,
    sending,
    busy,
    problem,
    spins,
    lastWin,
    lastTier,
    announcement,
    shown,
    spin,
    buyFeature,
    skip,
    setBet,
    setAnte,
    setRng,
  }
})
