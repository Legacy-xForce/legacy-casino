/**
 * Poker tables (truth). Rules live in src/shared/poker; this store adds
 * tables, seats, buy-in/cash-out, timers, mock opponents and the presenter
 * channel.
 *
 * Only the active table runs. The engine decides synchronously and emits truth
 * events; each is redacted for you (`redactEvent`) and queued with the
 * snapshot as of that event. The pump sets `snapshot`, awaits
 * `channel.play(event)`, and decisions are taken only once the queue drains.
 * Switching tables or leaving the route skips the channel and drops stale timers.
 */
import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef, type Ref } from 'vue'
import { POKER_TABLES, USERS, YOU, getUser } from '@/mock/data'
import { Shoe } from '@/shared/cards'
import { botDecide } from '@/shared/poker/bots'
import { PokerHand, redactEvent, visibleHole } from '@/shared/poker/engine'
import type { PokerActionType, PokerEvent, PokerLegal, PokerPhase, PokerSeatView, PokerSnapshot } from '@/shared/poker/events'
import { playOpening, TABLE_ONE_OPENING } from '@/shared/poker/script'
import { POKER_RULES } from '@/shared/poker/rules'
import type { PokerHistoryMessage } from '@/shared/poker/live'
import { createStageChannel } from '@/shared/stage'
import { useAccountStore } from './account'
import { useActivityStore } from './activity'
import { serverPoker } from './pokerServer'
import { useSessionStore } from './session'

export { POKER_RULES }

const BOT_DELAY_MS = [900, 2200] as const
const NEXT_HAND_MS = 4000

export interface SeatMeta {
  seat: number
  userId?: string
  /** Chips at the table between hands (during a hand the engine holds them). */
  stack: number
  /** Joined mid-hand: plays from the next hand. */
  waiting: boolean
  leaving: boolean
  /** Keeps the seat and stack but is not dealt in. */
  sittingOut: boolean
  /** Consecutive hands in which your clock ran out. */
  missed: number
  /** Your clock ran out in the current hand and you have not acted since. */
  timedOut: boolean
}

export const EMPTY_SEAT = { stack: 0, waiting: false, leaving: false, sittingOut: false, missed: 0, timedOut: false } as const

export interface TableRuntime {
  id: string
  name: string
  blinds: string
  seats: SeatMeta[]
  button: number
  handNo: number
  hand: PokerHand | null
  result: string
}

export type Snap = Omit<PokerSnapshot, 'legal' | 'toAct'>
type Queued = { event: PokerEvent; snap: Snap }

export const usePokerStore = defineStore('poker', () => (useAccountStore().enabled ? serverPoker() : mockPoker()))

export type PokerStore = ReturnType<typeof mockPoker>

/** The mockup's tables, run in the browser against mock regulars. */
function mockPoker() {
  const session = useSessionStore()
  const channel = markRaw(createStageChannel<PokerEvent>())
  const random: () => number = Math.random

  // Engine objects inside are markRaw'd, so the declared type is accurate.
  const tables = ref(
    POKER_TABLES.map((table, index) => ({
      id: table.id,
      name: table.name,
      blinds: table.blinds,
      seats: table.seats.map((seat) => ({ ...EMPTY_SEAT, seat: seat.index, userId: seat.userId, stack: seat.stack })),
      button: table.buttonIndex,
      handNo: 120 + index * 37,
      hand: null,
      result: '',
    })),
  ) as Ref<TableRuntime[]>
  const activeTableId = ref(tables.value[0]!.id)
  const pumping = ref(false)
  /** What your next seat will cost; `buyInFor` keeps it inside the table limits and your balance. */
  const buyIn = ref<number>(POKER_RULES.buyIn)
  const buyInAmount = computed(() => {
    const wanted = Math.min(POKER_RULES.maxBuyIn, Math.max(POKER_RULES.minBuyIn, Math.round(buyIn.value)))
    return Math.min(wanted, session.balance)
  })
  const canBuyIn = computed(() => session.balance >= POKER_RULES.minBuyIn)
  const now = ref(Date.now())
  /** Whose turn it is, published only when nothing is animating. */
  const turn = shallowRef<{ seat: number; deadline: number; timeoutMs: number; legal: PokerLegal } | null>(null)

  let queue: Queued[] = []
  let epoch = 0
  let clock: ReturnType<typeof setInterval> | undefined

  const activeTable = computed(() => tables.value.find((table) => table.id === activeTableId.value))
  const yourSeat = computed(() => activeTable.value?.seats.find((seat) => seat.userId === YOU.id))
  const seatedTables = computed(() => tables.value.filter((table) => table.seats.some((seat) => seat.userId === YOU.id)).length)

  function rawTable(id = activeTableId.value): TableRuntime | undefined {
    // Engine objects are markRaw'd; the table itself is reactive.
    return tables.value.find((table) => table.id === id)
  }

  function viewerSeat(table: TableRuntime): number | undefined {
    return table.seats.find((seat) => seat.userId === YOU.id)?.seat
  }

  // ------------------------------------------------------------ snapshot

  function phaseOf(hand: PokerHand | null): PokerPhase {
    if (!hand) return 'WAITING'
    return ({ preflop: 'PREFLOP', flop: 'FLOP', turn: 'TURN', river: 'RIVER', showdown: 'SHOWDOWN', done: 'SHOWDOWN' } as const)[hand.stage]
  }

  function project(table: TableRuntime): Snap {
    const hand = table.hand
    const viewer = viewerSeat(table)
    const seats: PokerSeatView[] = table.seats.map((meta) => {
      const p = hand?.player(meta.seat)
      const done = hand?.done ?? false
      return {
        seat: meta.seat,
        playerId: meta.userId,
        name: meta.userId ? (getUser(meta.userId)?.displayName ?? 'Player') : `Seat ${meta.seat + 1}`,
        isYou: meta.userId === YOU.id,
        stack: p ? p.stack : meta.stack,
        committed: p?.committed ?? 0,
        inHand: !!p,
        folded: p?.folded ?? false,
        allIn: p?.allIn ?? false,
        cards: p ? visibleHole(p, viewer) : [],
        lastAction: p?.lastAction,
        isButton: (hand ? hand.button : table.button) === meta.seat,
        isWinner: done && (p?.won ?? 0) > 0,
        won: done ? (p?.won ?? 0) : 0,
        shown: p?.shown,
      }
    })
    return {
      tableId: table.id,
      tableName: table.name,
      handId: hand?.handId ?? '',
      handNo: table.handNo,
      phase: phaseOf(hand),
      smallBlind: POKER_RULES.smallBlind,
      bigBlind: POKER_RULES.bigBlind,
      button: hand ? hand.button : table.button,
      board: hand ? hand.board.map((c) => ({ id: c.id, rank: c.rank, suit: c.suit })) : [],
      seats,
      pots: hand ? hand.pots.map((pot) => ({ amount: pot.amount, eligible: [...pot.eligible] })) : [],
      potTotal: hand?.potTotal ?? 0,
      yourSeat: viewer,
      winningIds: hand?.done ? [...hand.winningIds] : [],
      result: table.result,
    }
  }

  const shown = shallowRef<Snap>(project(tables.value[0]!))

  const yourTurn = computed(() => !pumping.value && !!turn.value && turn.value.seat === yourSeat.value?.seat)
  const legal = computed(() => (yourTurn.value ? turn.value!.legal : undefined))
  const countdown = computed(() => (turn.value ? Math.max(0, Math.ceil((turn.value.deadline - now.value) / 1000)) : 0))

  const snapshot = computed<PokerSnapshot>(() => ({
    ...shown.value,
    toAct:
      turn.value && !pumping.value ? { seat: turn.value.seat, deadline: turn.value.deadline, timeoutMs: turn.value.timeoutMs } : undefined,
    legal: legal.value,
  }))

  /** Your hole cards as you see them (empty when not in a hand). */
  const yourHole = computed(() => shown.value.seats.find((seat) => seat.isYou)?.cards ?? [])

  // ------------------------------------------------------------ pipeline

  function sinkFor(table: TableRuntime) {
    return (event: PokerEvent) => {
      if (table.id !== activeTableId.value) return
      queue.push({ event: redactEvent(event, viewerSeat(table)), snap: project(table) })
    }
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
      }
    } finally {
      pumping.value = false
    }
    if (mine === epoch) onIdle()
  }

  function startClock() {
    if (clock) return
    clock = setInterval(() => {
      now.value = Date.now()
    }, 250)
  }

  function stopClock() {
    if (clock) clearInterval(clock)
    clock = undefined
  }

  function onIdle() {
    const table = rawTable()
    const hand = table?.hand
    turn.value = null
    stopClock()
    if (!table) return
    if (!hand) {
      maybeStartHand(table)
      if (table.hand) void pump()
      return
    }
    if (hand.done) {
      scheduleNextHand(table)
      return
    }
    const l = hand.legal()
    if (!l) return
    const meta = table.seats.find((s) => s.seat === l.seat)
    const mine = epoch
    const handId = hand.handId
    const stillCurrent = () =>
      mine === epoch && table.hand?.handId === handId && hand.legal()?.seat === l.seat && !pumping.value && turn.value?.seat === l.seat

    turn.value = { seat: l.seat, deadline: Date.now() + hand.timeoutMs, timeoutMs: hand.timeoutMs, legal: l }
    now.value = Date.now()
    startClock()

    if (meta?.userId === YOU.id) {
      if (meta.leaving) {
        act('FOLD')
        return
      }
      setTimeout(() => {
        if (!stillCurrent()) return
        turn.value = null
        meta.timedOut = true
        hand.timeout()
        table.result = 'Time ran out.'
        void pump()
      }, hand.timeoutMs)
      return
    }
    const delay = BOT_DELAY_MS[0] + random() * (BOT_DELAY_MS[1] - BOT_DELAY_MS[0])
    setTimeout(() => {
      if (!stillCurrent()) return
      turn.value = null
      const p = hand.player(l.seat)!
      const choice = botDecide(
        { hole: p.hole, board: hand.board, legal: l, pot: hand.potTotal, bigBlind: POKER_RULES.bigBlind, opponents: hand.live.length },
        random,
      )
      if (!hand.act(l.seat, choice.action, choice.to ?? 0)) hand.act(l.seat, l.check ? 'check' : 'fold')
      void pump()
    }, delay)
  }

  function eligibleSeats(table: TableRuntime) {
    return table.seats.filter((s) => s.userId && !s.leaving && !s.sittingOut && s.stack > 0)
  }

  function maybeStartHand(table: TableRuntime) {
    for (const s of table.seats) s.waiting = false
    if (eligibleSeats(table).length < 2) return
    startHand(table)
  }

  function scheduleNextHand(table: TableRuntime) {
    const mine = epoch
    const handId = table.hand?.handId
    setTimeout(() => {
      if (mine !== epoch || table.hand?.handId !== handId) return
      endHand(table)
      maybeStartHand(table)
      if (!table.hand) shown.value = project(table)
      void pump()
    }, NEXT_HAND_MS)
  }

  /** Write stacks back, cash out leavers, rebuy busted mock players. */
  function endHand(table: TableRuntime) {
    const hand = table.hand
    if (!hand) return
    for (const p of hand.players) {
      const meta = table.seats.find((s) => s.seat === p.seat)
      if (meta) meta.stack = p.stack
    }
    table.hand = null
    for (const meta of table.seats) {
      if (!meta.userId) continue
      if (meta.userId === YOU.id && (meta.leaving || meta.stack === 0)) {
        if (meta.stack > 0) session.applyDelta(meta.stack, `Poker cash-out · ${table.name}`)
        table.result = meta.stack > 0 ? `You left with ${meta.stack.toLocaleString()} chips.` : 'You are out of chips.'
        clearSeat(meta)
      } else if (meta.userId === YOU.id) {
        meta.missed = meta.timedOut ? meta.missed + 1 : 0
        meta.timedOut = false
        if (meta.missed >= POKER_RULES.missedHands) {
          meta.sittingOut = true
          table.result = 'You are sitting out. Your chips stay at the table.'
        }
      } else if (meta.stack < POKER_RULES.bigBlind) {
        meta.stack = POKER_RULES.buyIn // mock rebuy
      }
    }
  }

  function clearSeat(meta: SeatMeta) {
    meta.userId = undefined
    Object.assign(meta, EMPTY_SEAT)
  }

  function nextButton(table: TableRuntime, players: SeatMeta[]): number {
    const seats = players.map((p) => p.seat)
    for (let step = 1; step <= POKER_RULES.seats; step += 1) {
      const seat = (table.button + step) % POKER_RULES.seats
      if (seats.includes(seat)) return seat
    }
    return seats[0]!
  }

  function startHand(table: TableRuntime) {
    const players = eligibleSeats(table)
    table.button = nextButton(table, players)
    table.handNo += 1
    if (!table.seats.some((s) => s.userId === YOU.id && s.sittingOut)) table.result = ''
    const timeoutMs = players.length === 2 ? POKER_RULES.headsUpActionMs : POKER_RULES.actionMs
    const handId = `${table.id}-${table.handNo}`
    table.hand = markRaw(
      new PokerHand({
        handId,
        handNo: table.handNo,
        seats: players.map((p) => ({ seat: p.seat, stack: p.stack })),
        button: table.button,
        smallBlind: POKER_RULES.smallBlind,
        bigBlind: POKER_RULES.bigBlind,
        shoe: new Shoe({ rng: random, prefix: handId }),
        emit: (event) => {
          sinkFor(table)(event)
          if (event.type === 'hand-end') describeResult(table, event)
        },
        timeoutMs,
      }),
    )
    table.hand.start()
  }

  function describeResult(table: TableRuntime, event: Extract<PokerEvent, { type: 'hand-end' }>) {
    const hand = table.hand
    if (!hand) return
    const youSeat = viewerSeat(table)
    const parts = event.winners.map((seat) => {
      const p = hand.player(seat)!
      const who = seat === youSeat ? 'You' : (getUser(table.seats.find((s) => s.seat === seat)?.userId)?.displayName ?? 'Someone')
      return `${who} won ${p.won.toLocaleString()}${p.shown ? ` with ${p.shown.name.toLowerCase()}` : ''}`
    })
    table.result = parts.join(' · ')
    for (const seat of event.winners) {
      const userId = table.seats.find((s) => s.seat === seat)?.userId
      const won = hand.player(seat)!.won
      if (!userId || won < 200) continue
      useActivityStore().add({
        id: `act-${Date.now()}-${seat}`,
        kind: 'POKER_WIN',
        userId,
        title: `${userId === YOU.id ? 'You' : (getUser(userId)?.displayName ?? 'Someone')} won a ${won.toLocaleString()} pot`,
        detail: `${table.name}${hand.player(seat)!.shown ? ` · ${hand.player(seat)!.shown!.name}` : ''}`,
        createdAt: Date.now(),
      })
    }
    // The pipeline captured this snapshot before `result` changed; refresh the last one.
    const last = queue[queue.length - 1]
    if (last) last.snap = { ...last.snap, result: table.result }
  }

  // ------------------------------------------------------------ opening state

  function openTables() {
    for (const table of tables.value) {
      if (table.id === 'p1') {
        table.handNo += 1
        const handId = `${table.id}-${table.handNo}`
        let live = false
        const hand = playOpening(TABLE_ONE_OPENING, {
          handId,
          handNo: table.handNo,
          seats: table.seats.filter((s) => s.userId).map((s) => ({ seat: s.seat, stack: s.stack })),
          smallBlind: POKER_RULES.smallBlind,
          bigBlind: POKER_RULES.bigBlind,
          rng: random,
          timeoutMs: POKER_RULES.actionMs,
          emit: (event) => {
            if (!live) return
            sinkFor(table)(event)
            if (event.type === 'hand-end') describeResult(table, event)
          },
        })
        live = true
        table.button = hand.button
        table.hand = markRaw(hand)
      } else if (eligibleSeats(table).length >= 2) {
        // A bots-only hand already under way; its events are not presented.
        table.button = (table.button + POKER_RULES.seats - 1) % POKER_RULES.seats
        startHand(table)
      }
    }
    queue = []
    shown.value = project(rawTable()!)
  }

  openTables()

  // ------------------------------------------------------------ actions

  function selectTable(id: string) {
    if (id === activeTableId.value || !rawTable(id)) return
    epoch += 1
    channel.skip()
    queue = []
    turn.value = null
    activeTableId.value = id
    const table = rawTable(id)!
    shown.value = project(table)
    onIdle()
  }

  /** Call when the poker view mounts, to resume timers after a route change. */
  function resume() {
    if (!pumping.value && !turn.value) onIdle()
  }

  /** Call when the view unmounts: animations stop, the hand keeps its state. */
  function pause() {
    channel.skip()
  }

  /**
   * Someone sat down or stood up: put that into what is shown and into the
   * snapshots still queued (taken before it happened), without running the table
   * ahead of the cards.
   */
  function reseat(table: TableRuntime) {
    const fresh = project(table)
    const patch = (snap: Snap): Snap => ({
      ...snap,
      yourSeat: fresh.yourSeat,
      seats: snap.seats.map((seat, i) => (seat.playerId === fresh.seats[i]!.playerId ? seat : fresh.seats[i]!)),
    })
    queue = queue.map((item) => ({ ...item, snap: patch(item.snap) }))
    shown.value = patch(shown.value)
  }

  /** Buy in at `tableId`, in the seat `index` if given (else the first free one). */
  function join(tableId: string, index?: number) {
    const table = rawTable(tableId)
    if (!table || table.seats.some((seat) => seat.userId === YOU.id)) return
    const seat = table.seats.find((item) => !item.userId && (index === undefined || item.seat === index))
    if (!seat || !canBuyIn.value) return
    const chips = buyInAmount.value
    session.applyDelta(-chips, `Poker buy-in · ${table.name}`)
    Object.assign(seat, EMPTY_SEAT)
    seat.userId = YOU.id
    seat.stack = chips
    seat.waiting = !!table.hand
    // An empty table: two regulars sit down so there is a game.
    if (eligibleSeats(table).length < 2) {
      const taken = new Set(table.seats.map((s) => s.userId).filter(Boolean))
      const regulars = USERS.filter((u) => !u.isYou && !taken.has(u.id)).slice(0, 2)
      const free = table.seats.filter((s) => !s.userId)
      regulars.forEach((user, i) => {
        const target = free[i * 3] ?? free[i]
        if (target) Object.assign(target, EMPTY_SEAT, { userId: user.id, stack: POKER_RULES.buyIn })
      })
    }
    if (activeTableId.value !== tableId) selectTable(tableId)
    else {
      reseat(table)
      if (!table.hand && !pumping.value) onIdle()
    }
  }

  function leave() {
    const table = activeTable.value
    const seat = yourSeat.value
    if (!table || !seat) return
    const p = table.hand?.player(seat.seat)
    if (table.hand && !table.hand.done && p && !p.folded) {
      seat.leaving = true
      table.result = 'You will leave after this hand.'
      if (yourTurn.value) act('FOLD')
      shown.value = { ...shown.value, result: table.result }
      return
    }
    if (table.hand && p) {
      // Folded or finished: chips are in the engine until the hand is written back.
      seat.leaving = true
      table.result = 'You will leave after this hand.'
      shown.value = { ...shown.value, result: table.result }
      return
    }
    if (seat.stack > 0) session.applyDelta(seat.stack, `Poker cash-out · ${table.name}`)
    clearSeat(seat)
    reseat(table)
  }

  function createTable() {
    const id = `p${tables.value.length + 1}`
    tables.value.push({
      id,
      name: `Table ${tables.value.length + 1} · New table`,
      blinds: '5 / 10',
      seats: Array.from({ length: POKER_RULES.seats }, (_, seat) => ({ ...EMPTY_SEAT, seat })),
      button: 0,
      handNo: 0,
      hand: null,
      result: '',
    })
    selectTable(id)
  }

  type UiAction = 'FOLD' | 'CHECK' | 'CALL' | 'BET' | 'RAISE' | 'ALL_IN'

  /** Your action. `amount` is the "raise to" street total for BET/RAISE. */
  function act(type: UiAction | PokerActionType, amount = 0): boolean {
    const table = activeTable.value
    const hand = table?.hand
    const l = turn.value?.legal
    if (!table || !hand || !l || pumping.value || l.seat !== yourSeat.value?.seat) return false
    const action = type.toLowerCase().replace('_', '-') as PokerActionType
    let ok: boolean
    if (action === 'bet' || action === 'raise') {
      const to = Math.max(l.minRaiseTo, Math.min(l.maxRaiseTo, Math.round(amount)))
      ok = to >= l.maxRaiseTo && l.allIn ? hand.act(l.seat, 'all-in') : hand.act(l.seat, l.raiseKind, to)
    } else ok = hand.act(l.seat, action)
    if (!ok) return false
    const mine = yourSeat.value!
    mine.timedOut = false
    mine.missed = 0
    if (!mine.leaving) table.result = ''
    turn.value = null
    void pump()
    return true
  }

  /** Return from sitting out; you are dealt in from the next hand. */
  function comeBack() {
    const table = activeTable.value
    const seat = yourSeat.value
    if (!table || !seat?.sittingOut) return
    seat.sittingOut = false
    seat.missed = 0
    seat.waiting = !!table.hand
    table.result = ''
    shown.value = { ...shown.value, result: '' }
    if (!table.hand && !pumping.value) onIdle()
  }

  return {
    channel,
    snapshot,
    tables,
    activeTableId,
    activeTable,
    yourSeat,
    yourHole,
    seatedTables,
    yourTurn,
    legal,
    countdown,
    animating: pumping,
    selectTable,
    resume,
    pause,
    join,
    leave,
    createTable,
    act,
    comeBack,
    buyIn,
    buyInAmount,
    canBuyIn,
    /** What a server adds; the mockup has neither refusals nor a record. */
    server: false as boolean,
    problem: ref<string | null>(null),
    history: shallowRef<PokerHistoryMessage | null>(null),
    loadHistory: async () => {},
    connect: () => {},
    disconnect: () => {},
  }
}
