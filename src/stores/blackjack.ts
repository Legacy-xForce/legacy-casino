/**
 * Blackjack table (truth). Rules live in src/shared/blackjack; this store adds
 * seats, money, timers, mock players and the presenter channel.
 *
 * Flow: the engine decides synchronously and emits events; each event is
 * queued with the snapshot as of that event. The pump sets `snapshot` to that
 * state, awaits `channel.play(event)`, and only after `round-end` has played
 * credits winnings to the visible balance. Decisions (yours or a mock
 * player's) are only taken once the queue has drained.
 */
import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef } from 'vue'
import { BLACKJACK_SEATS, YOU, getUser } from '@/mock/data'
import { Shoe } from '@/shared/cards'
import { BlackjackRound, type Decision } from '@/shared/blackjack/engine'
import type { BlackjackEvent, BlackjackMove, BlackjackPhase, BlackjackSeatView, BlackjackSnapshot } from '@/shared/blackjack/events'
import { BLACKJACK_RULES, handValue, visibleValue } from '@/shared/blackjack/rules'
import { basicStrategy } from '@/shared/blackjack/strategy'
import { createStageChannel } from '@/shared/stage'
import { useActivityStore } from './activity'
import { useSessionStore } from './session'

interface SeatMeta {
  seat: number
  userId?: string
  /** Mock players' chips (yours come from the session balance). */
  stack: number
  connected: boolean
  baseBet: number
}

type Queued = { event: BlackjackEvent; snap: Omit<BlackjackSnapshot, 'legal' | 'result'> }

const BOT_DELAY_MS = [700, 1400] as const
const CLEAR_DELAY_MS = 3200

export const useBlackjackStore = defineStore('blackjack', () => {
  const session = useSessionStore()
  const channel = markRaw(createStageChannel<BlackjackEvent>())
  const random: () => number = Math.random
  const shoe = markRaw(new Shoe({ decks: BLACKJACK_RULES.decks, penetration: BLACKJACK_RULES.penetration, rng: random, prefix: 'bj' }))

  const seats = ref<SeatMeta[]>(
    BLACKJACK_SEATS.map((seat) => ({
      seat: seat.index,
      userId: seat.userId,
      stack: seat.stack,
      connected: seat.connected,
      baseBet: 50 + 50 * (seat.index % 2),
    })),
  )
  /** Your base bet (chip tray). Doubles and splits never change it. */
  const bet = ref(100)
  const handNo = ref(41)
  const result = ref('')
  const log = ref<string[]>(['Place a bet and deal to start the hand.'])
  const countdown = ref<number>(BLACKJACK_RULES.turnMs / 1000)
  const pumping = ref(false)
  const decision = shallowRef<Decision | null>(null)

  let round: BlackjackRound | null = null
  let queue: Queued[] = []
  let epoch = 0
  let pendingCredits: { seat: number; paid: number }[] = []

  const yourSeat = computed(() => seats.value.find((seat) => seat.userId === YOU.id))
  const occupied = computed(() => seats.value.filter((seat) => seat.userId).length)

  // ------------------------------------------------------------ snapshot

  function seatViews(): BlackjackSeatView[] {
    return seats.value.map((meta) => {
      const inRound = round?.seatRound(meta.seat)
      return {
        seat: meta.seat,
        playerId: meta.userId,
        name: getUser(meta.userId)?.displayName ?? 'Empty seat',
        isYou: meta.userId === YOU.id,
        connected: meta.connected,
        playing: !!inRound,
        stack: meta.stack,
        hands: round ? round.handViews(meta.seat) : [],
        insurance: inRound?.insurance ?? 0,
        insuranceDecided: inRound?.insuranceDecided ?? false,
        baseBet: meta.userId === YOU.id ? bet.value : meta.baseBet,
      }
    })
  }

  function project(phase?: BlackjackPhase): Queued['snap'] {
    const dealer = round ? round.dealerView() : []
    const shown = visibleValue(dealer)
    return {
      roundId: round?.roundId ?? '',
      handNo: handNo.value,
      phase: phase ?? (round ? round.phase : 'WAITING_FOR_BETS'),
      seats: seatViews(),
      dealer: {
        cards: dealer,
        holeRevealed: round?.holeRevealed ?? false,
        visibleTotal: shown.total,
        soft: shown.soft,
        bust: shown.total > 21,
      },
      shoe: { remaining: shoe.remaining, size: shoe.size, cutCard: Math.floor(shoe.size * (1 - shoe.penetration)) },
    }
  }

  const shown = shallowRef<Queued['snap']>(project())

  const phase = computed<BlackjackPhase>(() => shown.value.phase)
  const canAct = computed(() => !pumping.value && decision.value?.kind === 'play' && decision.value.seat === yourSeat.value?.seat)
  const insuranceOffer = computed(() =>
    !pumping.value && decision.value?.kind === 'insurance' && decision.value.seat === yourSeat.value?.seat ? decision.value : null,
  )
  const legal = computed<BlackjackMove[]>(() => (canAct.value && decision.value?.kind === 'play' ? decision.value.legal : []))

  const snapshot = computed<BlackjackSnapshot>(() => {
    const snap = shown.value
    const d = decision.value
    return {
      ...snap,
      seats: snap.seats.map((seat) => (seat.isYou ? { ...seat, stack: session.balance, baseBet: bet.value } : seat)),
      turn:
        d && !pumping.value
          ? {
              seat: d.seat,
              handId: d.kind === 'play' ? d.handId : undefined,
              handIndex: d.kind === 'play' ? d.handIndex : undefined,
              kind: d.kind,
              deadline: Date.now() + countdown.value * 1000,
            }
          : undefined,
      legal: legal.value,
      result: result.value,
    }
  })

  // ------------------------------------------------------------ money

  function debit(seat: number, amount: number, label: string) {
    if (amount <= 0) return
    const meta = seats.value.find((s) => s.seat === seat)
    if (!meta) return
    if (meta.userId === YOU.id) session.applyDelta(-amount, `Blackjack · ${label}`)
    else meta.stack -= amount
  }

  function canAfford(seat: number, amount: number) {
    const meta = seats.value.find((s) => s.seat === seat)
    if (!meta) return false
    return meta.userId === YOU.id ? session.balance >= amount : meta.stack >= amount
  }

  // ------------------------------------------------------------ pipeline

  function onEmit(event: BlackjackEvent) {
    // Stakes leave the stack immediately (ledger); winnings wait for the animation.
    if (event.type === 'bet-placed') debit(event.seat, event.amount, 'bet')
    if (event.type === 'double') debit(event.seat, event.amount, 'double')
    if (event.type === 'split') debit(event.seat, event.bet, 'split')
    if (event.type === 'insurance' && event.taken && !event.evenMoney) debit(event.seat, event.amount, 'insurance')
    if (event.type === 'round-end') pendingCredits = event.results.map((r) => ({ seat: r.seat, paid: r.paid }))
    queue.push({ event, snap: project() })
  }

  function enqueue(event: BlackjackEvent, phaseOverride?: BlackjackPhase) {
    queue.push({ event, snap: project(phaseOverride) })
  }

  async function pump() {
    if (pumping.value) return
    pumping.value = true
    const mine = epoch
    try {
      while (queue.length && mine === epoch) {
        const item = queue.shift()!
        shown.value = item.snap
        await channel.play(item.event)
        afterPlay(item.event)
      }
    } finally {
      pumping.value = false
    }
    if (mine === epoch) onIdle()
  }

  function afterPlay(event: BlackjackEvent) {
    if (event.type === 'round-end') applyCredits(event)
  }

  function applyCredits(event: Extract<BlackjackEvent, { type: 'round-end' }>) {
    for (const credit of pendingCredits) {
      const meta = seats.value.find((s) => s.seat === credit.seat)
      if (!meta || credit.paid <= 0) continue
      if (meta.userId === YOU.id) session.applyDelta(credit.paid, 'Blackjack · payout')
      else meta.stack += credit.paid
    }
    pendingCredits = []
    shown.value = { ...shown.value, seats: seatViews() }
    const mine = yourSeat.value && event.results.find((r) => r.seat === yourSeat.value!.seat)
    if (!mine || !round) return
    const hands = round.handViews(mine.seat)
    const words = hands.map(
      (hand) =>
        ({ blackjack: 'Blackjack 3:2', win: 'Win', push: 'Push', lose: 'Lose', bust: 'Bust', 'even-money': 'Even money' })[
          hand.outcome ?? 'lose'
        ],
    )
    const net = mine.net
    result.value = `${words.join(' · ')} — ${net > 0 ? `+${net.toLocaleString()}` : net < 0 ? `−${(-net).toLocaleString()}` : 'even'} chips`
    log.value.unshift(`Hand #${handNo.value}: ${result.value}`)
    if (net > 0) {
      useActivityStore().add({
        id: `act-${Date.now()}`,
        kind: 'BLACKJACK_WIN',
        userId: YOU.id,
        title: hands.some((h) => h.outcome === 'blackjack') ? 'You hit a blackjack' : 'You won a blackjack hand',
        detail: `Table 2 · hand #${handNo.value} · +${net.toLocaleString()} chips`,
        createdAt: Date.now(),
      })
    }
  }

  function onIdle() {
    if (!round) return
    const d = round.pending()
    decision.value = d
    if (!d) {
      if (round.phase === 'PAYOUT') scheduleClear()
      return
    }
    countdown.value = BLACKJACK_RULES.turnMs / 1000
    const meta = seats.value.find((s) => s.seat === d.seat)
    if (meta?.userId === YOU.id) return
    const mine = epoch
    const roundId = round.roundId
    const delay = BOT_DELAY_MS[0] + random() * (BOT_DELAY_MS[1] - BOT_DELAY_MS[0])
    setTimeout(() => {
      if (mine !== epoch || round?.roundId !== roundId || pumping.value) return
      botAct()
    }, delay)
  }

  function botAct() {
    const d = round?.pending()
    if (!round || !d) return
    decision.value = null
    if (d.kind === 'insurance') round.insurance(d.seat, false)
    else {
      const hand = round.seatRound(d.seat)!.hands[d.handIndex]!
      const move = basicStrategy(hand.cards, round.upCard!, { canDouble: d.legal.includes('double'), canSplit: d.legal.includes('split') })
      round.act(d.seat, d.legal.includes(move) ? move : 'stand')
    }
    void pump()
  }

  function scheduleClear() {
    const mine = epoch
    const roundId = round?.roundId
    setTimeout(() => {
      if (mine !== epoch || round?.roundId !== roundId) return
      round = null
      decision.value = null
      enqueue({ type: 'table-cleared' }, 'WAITING_FOR_BETS')
      void pump()
    }, CLEAR_DELAY_MS)
  }

  // ------------------------------------------------------------ actions

  function sit(index: number) {
    const seat = seats.value.find((s) => s.seat === index)
    if (!seat || seat.userId || yourSeat.value) return
    seat.userId = YOU.id
    seat.connected = true
    shown.value = project(phase.value)
    log.value.unshift(`You took seat ${index + 1}.`)
  }

  function leave() {
    if (!yourSeat.value || round) return
    yourSeat.value.userId = undefined
    shown.value = project()
    log.value.unshift('You left the table.')
  }

  /** Place your base bet and deal. Mock players bet alongside. */
  function start() {
    const you = yourSeat.value
    if (!you || round || pumping.value) return
    const amount = Math.round(bet.value)
    if (amount < BLACKJACK_RULES.minBet || amount > BLACKJACK_RULES.maxBet || amount > session.balance) return
    epoch += 1
    result.value = ''
    handNo.value += 1
    const inputs = [{ seat: you.seat, bet: amount }]
    for (const meta of seats.value) {
      if (!meta.userId || meta.userId === YOU.id || !meta.connected) continue
      if (meta.stack < BLACKJACK_RULES.minBet) meta.stack += 1000 // mock rebuy
      const choices = [50, 100, 100, 200].filter((value) => value <= meta.stack)
      meta.baseBet = choices[Math.floor(random() * choices.length)] ?? BLACKJACK_RULES.minBet
      inputs.push({ seat: meta.seat, bet: meta.baseBet })
    }
    if (shoe.needsShuffle) {
      shoe.shuffle()
      enqueue({ type: 'shuffle', cards: shoe.size }, 'DEALING')
      log.value.unshift('Shoe reshuffled.')
    }
    round = markRaw(
      new BlackjackRound({ roundId: `bj-${handNo.value}`, handNo: handNo.value, shoe, seats: inputs, emit: onEmit, canAfford }),
    )
    log.value.unshift(`Hand #${handNo.value} dealt · bet ${amount.toLocaleString()}`)
    round.start()
    void pump()
  }

  function yourMove(move: BlackjackMove) {
    const d = decision.value
    if (!round || !canAct.value || !d || d.kind !== 'play' || !d.legal.includes(move)) return
    decision.value = null
    round.act(d.seat, move)
    void pump()
  }

  const hit = () => yourMove('hit')
  const stand = () => yourMove('stand')
  const double = () => yourMove('double')
  const split = () => yourMove('split')

  /** Answer an insurance / even-money offer. */
  function insure(take: boolean) {
    const offer = insuranceOffer.value
    if (!round || !offer) return
    decision.value = null
    round.insurance(offer.seat, take)
    void pump()
  }

  /** Called every second by App.vue. Your decision times out to stand / no insurance. */
  function tick() {
    const d = decision.value
    if (!round || !d || pumping.value || d.seat !== yourSeat.value?.seat) return
    countdown.value -= 1
    if (countdown.value > 0) return
    decision.value = null
    round.timeout()
    log.value.unshift(d.kind === 'insurance' ? 'Time out: insurance declined.' : 'Time out: you stand.')
    void pump()
  }

  function nameOf(id?: string) {
    return getUser(id)?.displayName ?? 'Empty seat'
  }

  /** Current hand totals helper for views. */
  function totalOf(cards: Parameters<typeof handValue>[0]) {
    return handValue(cards)
  }

  return {
    channel,
    snapshot,
    seats,
    phase,
    countdown,
    bet,
    result,
    handNo,
    log,
    yourSeat,
    occupied,
    canAct,
    legal,
    insuranceOffer,
    animating: pumping,
    sit,
    leave,
    start,
    hit,
    stand,
    double,
    split,
    insure,
    tick,
    nameOf,
    totalOf,
  }
})
