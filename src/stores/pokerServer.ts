/**
 * Poker when the casino server runs it: its tables, dealt and decided there. This
 * keeps what it sends, plays the table on screen through the presenter channel at
 * its own pace, and sends moves back. Wire shape: `src/shared/poker/live.ts`.
 * Same face as the mockup's store, which `poker.ts` builds.
 */
import { computed, markRaw, ref, shallowRef } from 'vue'
import { getUser, registerMembers, YOU } from '@/mock/data'
import { isHidden, type CardData, type SeenCard } from '@/shared/cards'
import type { PokerActionType, PokerEvent, PokerLegal, PokerSnapshot } from '@/shared/poker/events'
import type {
  PokerBoard,
  PokerChipsMessage,
  PokerClosedMessage,
  PokerHistoryMessage,
  PokerHoleMessage,
  PokerJoinResult,
  PokerStateMessage,
  PokerTurn,
  PokerUpdate,
} from '@/shared/poker/live'
import { POKER_RULES } from '@/shared/poker/rules'
import { createStageChannel } from '@/shared/stage'
import { useAccountStore } from './account'
import { useActivityStore } from './activity'
import { EMPTY_SEAT, type PokerStore, type Snap } from './poker'
import { useSessionStore } from './session'

/** Past this many unplayed events the table jumps to the present. */
const BACKLOG = 60

interface Held {
  version: number
  board: PokerBoard
  turn: PokerTurn | null
  /** Server time + shift = local time. */
  shift: number
}

type Queued = { event: PokerEvent; snap: Snap }

const blinds = `${POKER_RULES.smallBlind} / ${POKER_RULES.bigBlind}`

/** What stands in before the server has answered. */
const nowhere: PokerBoard = {
  tableId: '',
  tableName: 'Poker',
  handId: '',
  handNo: 0,
  phase: 'WAITING',
  button: 0,
  board: [],
  seats: Array.from({ length: POKER_RULES.seats }, (_, seat) => ({
    seat,
    userId: null,
    stack: 0,
    committed: 0,
    inHand: false,
    folded: false,
    allIn: false,
    cards: [],
    won: 0,
    sittingOut: false,
    leaving: false,
    connected: false,
  })),
  pots: [],
  potTotal: 0,
  winningIds: [],
}

export function serverPoker(): PokerStore {
  const account = useAccountStore()
  const session = useSessionStore()
  const channel = markRaw(createStageChannel<PokerEvent>())

  const held = new Map<string, Held>()
  /** Your hole cards, by hand. */
  const holes = new Map<string, Map<string, CardData>>()
  const results = new Map<string, string>()
  const tables = ref([]) as unknown as PokerStore['tables']
  const activeTableId = ref('')
  const pumping = ref(false)
  const problem = ref<string | null>(null)
  const history = shallowRef<PokerHistoryMessage | null>(null)
  const sending = ref(false)
  const buyIn = ref<number>(POKER_RULES.buyIn)
  const now = ref(Date.now())
  const turn = shallowRef<{ seat: number; deadline: number; timeoutMs: number; legal: PokerLegal } | null>(null)

  let queue: Queued[] = []
  let epoch = 0
  let clock: ReturnType<typeof setInterval> | undefined
  let stop: (() => void) | null = null
  /** A hand of yours has ended: read your chips again once it has been shown. */
  let stale = false

  const local = (userId: string) => (userId === account.me?.id ? YOU.id : userId)
  const spendable = () => Math.floor(session.spendable)
  const buyInAmount = computed(() => {
    const wanted = Math.min(POKER_RULES.maxBuyIn, Math.max(POKER_RULES.minBuyIn, Math.round(buyIn.value)))
    return Math.min(wanted, spendable())
  })
  const canBuyIn = computed(() => !sending.value && spendable() >= POKER_RULES.minBuyIn)

  // ------------------------------------------------------------ what is shown

  function project(board: PokerBoard): Snap {
    const mine = holes.get(board.handId)
    const reveal = (card: SeenCard): SeenCard => (isHidden(card) ? (mine?.get(card.id) ?? card) : card)
    const seats = board.seats.map((seat) => {
      const playerId = seat.userId ? local(seat.userId) : undefined
      const isYou = playerId === YOU.id
      return {
        seat: seat.seat,
        playerId,
        name: playerId ? (getUser(playerId)?.displayName ?? 'Player') : `Seat ${seat.seat + 1}`,
        isYou,
        stack: seat.stack,
        committed: seat.committed,
        inHand: seat.inHand,
        folded: seat.folded,
        allIn: seat.allIn,
        cards: isYou ? seat.cards.map(reveal) : seat.cards,
        lastAction: seat.lastAction,
        isButton: board.button === seat.seat && (!!board.handId || !!playerId),
        isWinner: seat.won > 0,
        won: seat.won,
        shown: seat.shown,
      }
    })
    return {
      tableId: board.tableId,
      tableName: board.tableName,
      handId: board.handId,
      handNo: board.handNo,
      phase: board.phase,
      smallBlind: POKER_RULES.smallBlind,
      bigBlind: POKER_RULES.bigBlind,
      button: board.button,
      board: board.board,
      seats,
      pots: board.pots,
      potTotal: board.potTotal,
      yourSeat: seats.find((seat) => seat.isYou)?.seat,
      winningIds: board.winningIds,
      result: results.get(board.tableId) ?? '',
    }
  }

  const shown = shallowRef<Snap>(project(nowhere))

  const activeTable: PokerStore['activeTable'] = computed(() => tables.value.find((table) => table.id === activeTableId.value))
  const yourSeat = computed(() => activeTable.value?.seats.find((seat) => seat.userId === YOU.id))
  const seatedTables = computed(() => tables.value.filter((table) => table.seats.some((seat) => seat.userId === YOU.id)).length)
  const yourTurn = computed(() => !pumping.value && !!turn.value && turn.value.seat === yourSeat.value?.seat)
  const legal = computed(() => (yourTurn.value ? turn.value!.legal : undefined))
  const countdown = computed(() =>
    turn.value ? Math.max(0, Math.min(turn.value.timeoutMs / 1000, Math.ceil((turn.value.deadline - now.value) / 1000))) : 0,
  )
  const snapshot = computed<PokerSnapshot>(() => ({
    ...shown.value,
    toAct:
      turn.value && !pumping.value ? { seat: turn.value.seat, deadline: turn.value.deadline, timeoutMs: turn.value.timeoutMs } : undefined,
    legal: legal.value,
  }))
  const yourHole = computed(() => shown.value.seats.find((seat) => seat.isYou)?.cards ?? [])

  /** The list the lobby and the table drawer read. */
  function list() {
    tables.value = [...held.values()].map(({ board }) => ({
      id: board.tableId,
      name: board.tableName,
      blinds,
      seats: board.seats.map((seat) => ({
        ...EMPTY_SEAT,
        seat: seat.seat,
        userId: seat.userId ? local(seat.userId) : undefined,
        stack: seat.stack,
        sittingOut: seat.sittingOut,
        leaving: seat.leaving,
      })),
      button: board.button,
      handNo: board.handNo,
      hand: null,
      result: results.get(board.tableId) ?? '',
    }))
  }

  function refreshShown() {
    const table = held.get(activeTableId.value)
    shown.value = project(table?.board ?? nowhere)
  }

  function note(tableId: string, text: string) {
    results.set(tableId, text)
    if (tableId === activeTableId.value && !pumping.value) shown.value = { ...shown.value, result: text }
  }

  // ------------------------------------------------------------ pipeline

  function stopClock() {
    clearInterval(clock)
    clock = undefined
  }

  /** Nothing left to animate: the table is as the server last said, and clocks show. */
  function onIdle() {
    stopClock()
    const table = held.get(activeTableId.value)
    refreshShown()
    const next = table?.turn
    turn.value = next ? { seat: next.seat, deadline: next.deadline + table.shift, timeoutMs: next.timeoutMs, legal: next.legal } : null
    if (turn.value) {
      now.value = Date.now()
      clock = setInterval(() => (now.value = Date.now()), 250)
    }
    if (stale) {
      stale = false
      void account.refresh()
    }
  }

  async function pump() {
    if (pumping.value) return
    pumping.value = true
    turn.value = null
    const mine = epoch
    try {
      while (queue.length && mine === epoch) {
        const { event, snap } = queue.shift()!
        shown.value = snap
        if (event.type === 'hand-end') describeResult(event, snap)
        await channel.play(event)
      }
    } finally {
      pumping.value = false
    }
    if (mine === epoch) onIdle()
    else if (queue.length) void pump()
  }

  /** Drops what is waiting to be shown and shows the table as it is. */
  function jump() {
    epoch += 1
    channel.skip()
    queue = []
    if (!pumping.value) onIdle()
    else {
      turn.value = null
      refreshShown()
    }
  }

  function describeResult(event: Extract<PokerEvent, { type: 'hand-end' }>, snap: Snap) {
    const winners = event.winners.map((index) => snap.seats[index]!)
    const text = winners
      .map(
        (seat) =>
          `${seat.isYou ? 'You' : seat.name} won ${seat.won.toLocaleString()}${seat.shown ? ` with ${seat.shown.name.toLowerCase()}` : ''}`,
      )
      .join(' · ')
    results.set(snap.tableId, text)
    shown.value = { ...snap, result: text }
    if (snap.yourSeat !== undefined) stale = true
    for (const seat of winners) {
      if (!seat.playerId || seat.won < 200) continue
      useActivityStore().add({
        id: `act-${snap.handId}-${seat.seat}`,
        kind: 'POKER_WIN',
        userId: seat.playerId,
        title: `${seat.isYou ? 'You' : seat.name} won a ${seat.won.toLocaleString()} pot`,
        detail: `${snap.tableName}${seat.shown ? ` · ${seat.shown.name}` : ''}`,
        createdAt: Date.now(),
      })
    }
  }

  // ------------------------------------------------------------ the server

  function keep(update: PokerUpdate) {
    registerMembers(update.members.filter((member) => local(member.id) === member.id))
    held.set(update.tableId, { version: update.version, board: update.board, turn: update.turn, shift: Date.now() - update.serverNow })
  }

  function onUpdate(update: PokerUpdate) {
    const known = held.get(update.tableId)
    if (known && update.version <= known.version && known.version >= 0) return
    const gap = !known || (known.version >= 0 && update.version !== known.version + 1)
    keep(update)
    const mine = update.board.seats.find((seat) => seat.userId === account.me?.id)
    for (const { event, board } of update.steps) {
      if (event.type !== 'hand-start') continue
      // What was said about the last hand goes, unless it still holds.
      if (!board.seats.some((seat) => seat.userId === account.me?.id && seat.sittingOut)) results.delete(update.tableId)
    }
    if (update.voided) results.set(update.tableId, 'That hand was voided. Stacks are as they were before it.')
    else if (mine?.leaving) results.set(update.tableId, 'You will leave after this hand.')
    else if (mine?.sittingOut) results.set(update.tableId, 'You are sitting out. Your chips stay at the table.')
    list()
    if (!activeTableId.value) activeTableId.value = update.tableId
    if (update.tableId !== activeTableId.value) return
    if (gap || update.voided || queue.length + update.steps.length > BACKLOG) return jump()
    queue.push(
      ...update.steps.map(({ event, board }) => {
        const card = event.type === 'hole-dealt' && isHidden(event.card) ? holes.get(board.handId)?.get(event.card.id) : undefined
        return { event: card ? ({ ...event, card } as PokerEvent) : event, snap: project(board) }
      }),
    )
    if (queue.length) void pump()
    else if (!pumping.value) onIdle()
  }

  function onHole({ handId, cards }: PokerHoleMessage) {
    holes.set(handId, new Map(cards.map((card) => [card.id, card])))
    for (const old of [...holes.keys()].slice(0, -20)) holes.delete(old)
  }

  function onChips({ tableId, balance }: PokerChipsMessage) {
    if (balance !== null) account.settle(balance)
    note(tableId, balance === null ? 'You are out of chips.' : 'You left the table; your chips are back in your balance.')
    void account.refresh()
  }

  function onClosed({ tableId }: PokerClosedMessage) {
    held.delete(tableId)
    list()
    if (activeTableId.value === tableId) {
      activeTableId.value = tables.value[0]?.id ?? ''
      jump()
    }
  }

  async function sync() {
    let state: PokerStateMessage
    try {
      state = await account.read<PokerStateMessage>('/api/v1/games/poker')
    } catch (failure) {
      problem.value = failure instanceof Error ? failure.message : 'The casino server isn’t answering.'
      return
    }
    state.holes.forEach(onHole)
    for (const id of [...held.keys()]) if (!state.tables.some((table) => table.tableId === id)) held.delete(id)
    for (const table of state.tables) {
      const known = held.get(table.tableId)
      if (!known || table.version >= known.version) keep(table)
    }
    list()
    if (!held.has(activeTableId.value)) {
      const mine = tables.value.find((table) => table.seats.some((seat) => seat.userId === YOU.id))
      activeTableId.value = (mine ?? tables.value[0])?.id ?? ''
    }
    jump()
  }

  function connect() {
    if (stop) return
    const on = <M>(handler: (message: M) => void) => handler as (payload: unknown) => void
    stop = account.watch({
      events: {
        'poker:update': on(onUpdate),
        'poker:hole': on(onHole),
        'poker:chips': on(onChips),
        'poker:closed': on(onClosed),
      },
      connected() {
        // A restarted server counts its versions from the beginning.
        for (const table of held.values()) table.version = -1
        void sync().then(() => account.refresh())
      },
    })
  }

  function disconnect() {
    stop?.()
    stop = null
    held.clear()
    holes.clear()
    results.clear()
    list()
    activeTableId.value = ''
    history.value = null
    jump()
  }

  // ------------------------------------------------------------ actions

  async function send<R>(type: string, data: unknown, handId?: string): Promise<R | null> {
    problem.value = null
    sending.value = true
    try {
      return await account.intent<R>(type, data, handId)
    } catch (failure) {
      problem.value = failure instanceof Error ? failure.message : 'That did not go through.'
      await sync()
      await account.refresh()
      return null
    } finally {
      sending.value = false
    }
  }

  function selectTable(id: string) {
    if (id === activeTableId.value || !held.has(id)) return
    activeTableId.value = id
    jump()
  }

  async function sitDown(where: { tableId?: string; seat?: number; fresh?: boolean }) {
    if (!canBuyIn.value) return
    const result = await send<PokerJoinResult>('POKER_JOIN', { buyIn: buyInAmount.value, ...where })
    if (!result) return
    account.settle(result.balance)
    // The table's own update usually arrives first; read it all if it has not.
    if (!held.has(result.tableId)) await sync()
    selectTable(result.tableId)
    await account.refresh()
  }

  return {
    server: true,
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
    connect,
    disconnect,
    resume() {
      if (!pumping.value) onIdle()
    },
    pause() {
      channel.skip()
    },
    join(tableId: string, index?: number) {
      void sitDown({ tableId: tableId || undefined, seat: index })
    },
    leave() {
      if (yourSeat.value) void send('POKER_LEAVE', { tableId: activeTableId.value })
    },
    createTable() {
      void sitDown({ fresh: true })
    },
    act(type, amount = 0) {
      const l = legal.value
      if (!l || sending.value) return false
      const action = type.toLowerCase().replace('_', '-') as PokerActionType
      let move: { action: PokerActionType; to?: number } = { action }
      if (action === 'bet' || action === 'raise') {
        const to = Math.max(l.minRaiseTo, Math.min(l.maxRaiseTo, Math.round(amount)))
        move = to >= l.maxRaiseTo && l.allIn ? { action: 'all-in' } : { action: l.raiseKind, to }
      }
      const handId = shown.value.handId
      turn.value = null
      stopClock()
      void send('POKER_ACT', { tableId: activeTableId.value, ...move }, handId)
      return true
    },
    comeBack() {
      const tableId = activeTableId.value
      void send('POKER_BACK', { tableId }).then((done) => done && note(tableId, ''))
    },
    buyIn,
    buyInAmount,
    canBuyIn,
    problem,
    history,
    async loadHistory() {
      try {
        const next = await account.read<PokerHistoryMessage>('/api/v1/games/poker/hands')
        registerMembers(next.members.filter((member) => local(member.id) === member.id))
        history.value = {
          members: next.members,
          hands: next.hands.map((hand) => ({ ...hand, seats: hand.seats.map((seat) => ({ ...seat, userId: local(seat.userId) })) })),
        }
      } catch (failure) {
        problem.value = failure instanceof Error ? failure.message : 'The casino server isn’t answering.'
      }
    },
  }
}
