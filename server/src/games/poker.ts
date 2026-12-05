/**
 * The poker tables (PLAN.md §7.4). Each hand is the engine of `src/shared/poker/`
 * on a deck shuffled from its round's committed seed. This holds the tables, the
 * seats, the clocks and the chips; everything that changes them runs one at a time.
 *
 * Chips: a buy-in leaves the member's balance for the seat, a cash-out brings the
 * seat back. Stacks are saved when a hand ends, in one transaction with its record,
 * so a restart mid-hand leaves every stack as it was before that hand.
 *
 * Secrecy: what is published holds no unshown card. Own hole cards go to their
 * owner alone. The seed is never published, since it would give up folded hands.
 */
import { randomUUID } from 'node:crypto'
import { z } from '@hono/zod-openapi'
import type { Db, Prisma } from '../db.ts'
import { ApiError } from '../errors.ts'
import { applyEntry } from '../ledger/ledger.ts'
import { openRound, settleRound, voidRound, type OpenedRound } from '../ledger/rounds.ts'
import type { Intents } from '../live/intents.ts'
import { describeError, type Logger } from '../log.ts'
import { roundRng } from '../rng.ts'
import {
  POKER_RULES,
  PokerHand,
  Shoe,
  redactEvent,
  show,
  visibleHole,
  type ApiMember,
  type CardData,
  type PokerActData,
  type PokerActionType,
  type PokerBoard,
  type PokerChipsMessage,
  type PokerEvent,
  type PokerHandRecord,
  type PokerHistoryMessage,
  type PokerJoinData,
  type PokerJoinResult,
  type PokerStateMessage,
  type PokerTableData,
  type PokerTurn,
  type PokerUpdate,
  type Street,
} from '../shared.ts'
import type { Broadcast } from './wheel.ts'

const ROOM = 'lobby'
/** After a second player is ready, so others may join the first hand. */
export const START_MS = 3_000
/** How long a finished hand stays on the felt, after the time it takes to watch it. */
export const NEXT_HAND_MS = 4_000
const TICK_MS = 250
const HISTORY = 20

/** Roughly what the table takes to show an event; decisions wait this much longer. */
const watchMs = (steps: { event: PokerEvent }[]) =>
  Math.min(
    12_000,
    steps.reduce((sum, { event }) => {
      if (event.type === 'showdown') return sum + 1_500
      if (event.type === 'street' || event.type === 'pot-awarded') return sum + 800
      return sum + (event.type === 'hole-dealt' ? 150 : 250)
    }, 0),
  )

export type DeckShoe = (seed: string, roundId: string) => Shoe

export const deckShoe: DeckShoe = (seed, roundId) => {
  const rng = roundRng(seed, roundId)
  return new Shoe({ rng: () => rng.next(), prefix: roundId.slice(0, 8) })
}

interface Seat {
  id: string
  userId: string
  member: ApiMember
  /** Between hands; during one the engine holds it. */
  stack: number
  sittingOut: boolean
  leaving: boolean
  connected: boolean
  /** Hands in a row in which this seat's clock ran out. */
  missed: number
  timedOut: boolean
}

interface Dealt {
  round: OpenedRound
  engine: PokerHand
  /** Who was dealt in, by seat, as the hand began. */
  players: Map<number, { seatId: string; userId: string; sub: string; start: number; hole: CardData[] }>
  actions: (PokerHandRecord['actions'][number] & { userId: string })[]
  street: Street
  turn: PokerTurn | null
  /** Set once the hand is over: when the felt is cleared. */
  clearAt: number | null
}

interface Table {
  id: string
  name: string
  seats: (Seat | null)[]
  button: number
  handNo: number
  hand: Dealt | null
  startAt: number | null
  version: number
  steps: PokerUpdate['steps']
}

export interface PokerDeps {
  db: Db
  log: Logger
  live: Broadcast & { online(userId: string): boolean }
  now?: () => number
  shoe?: DeckShoe
}

const member = (user: { oidcSub: string; username: string; displayName: string; avatarUrl: string | null }): ApiMember => ({
  id: user.oidcSub,
  username: user.username,
  displayName: user.displayName,
  avatarUrl: user.avatarUrl,
})

const emptyTable = (id: string, name: string, handNo = 0): Table => ({
  id,
  name,
  seats: Array.from({ length: POKER_RULES.seats }, () => null),
  button: 0,
  handNo,
  hand: null,
  startAt: null,
  version: 0,
  steps: [],
})

export function createPokerRoom({ db, log, live, now = Date.now, shoe = deckShoe }: PokerDeps) {
  const tables = new Map<string, Table>()
  let queue: Promise<unknown> = Promise.resolve()
  let loaded = false
  let timer: ReturnType<typeof setInterval> | undefined

  async function load() {
    const saved = await db.gameTable.findMany({
      where: { kind: 'POKER', status: 'OPEN' },
      orderBy: [{ createdAt: 'asc' }, { name: 'asc' }],
      include: { seats: { include: { user: true } }, _count: { select: { rounds: true } } },
    })
    for (const row of saved) {
      const table = emptyTable(row.id, row.name, row._count.rounds)
      for (const seat of row.seats) {
        table.seats[seat.seatIndex] = {
          id: seat.id,
          userId: seat.userId,
          member: member(seat.user),
          stack: seat.stack.toNumber(),
          sittingOut: seat.status === 'SIT_OUT',
          leaving: false,
          connected: false,
          missed: 0,
          timedOut: false,
        }
      }
      tables.set(table.id, table)
    }
    if (!tables.size) {
      const table = await db.$transaction((tx) => createTable(tx))
      tables.set(table.id, table)
    }
    loaded = true
  }

  function inTurn<T>(run: () => Promise<T>): Promise<T> {
    const step = async () => {
      if (!loaded) await load()
      return run()
    }
    const next = queue.then(step, step)
    queue = next.catch(() => {})
    return next
  }

  async function createTable(tx: Prisma.TransactionClient) {
    const number = (await tx.gameTable.count({ where: { kind: 'POKER' } })) + 1
    const config = { smallBlind: POKER_RULES.smallBlind, bigBlind: POKER_RULES.bigBlind, seatCount: POKER_RULES.seats }
    const row = await tx.gameTable.create({ data: { kind: 'POKER', name: `Table ${number}`, config } })
    return emptyTable(row.id, row.name)
  }

  // ------------------------------------------------------------ what is shown

  function board(table: Table): PokerBoard {
    const engine = table.hand?.engine ?? null
    return {
      tableId: table.id,
      tableName: table.name,
      handId: table.hand?.round.id ?? '',
      handNo: table.handNo,
      phase: engine
        ? ({ preflop: 'PREFLOP', flop: 'FLOP', turn: 'TURN', river: 'RIVER', showdown: 'SHOWDOWN', done: 'SHOWDOWN' } as const)[
            engine.stage
          ]
        : 'WAITING',
      button: engine ? engine.button : table.button,
      board: engine ? engine.board.map(show) : [],
      seats: table.seats.map((seat, index) => {
        const dealt = table.hand?.players.get(index)
        // Whoever sat down since the deal is not the player the engine has there.
        const player = dealt && (!seat || dealt.seatId === seat.id) ? engine!.player(index) : undefined
        return {
          seat: index,
          userId: seat?.member.id ?? null,
          stack: player ? player.stack : (seat?.stack ?? 0),
          committed: player?.committed ?? 0,
          inHand: !!player,
          folded: player?.folded ?? false,
          allIn: player?.allIn ?? false,
          cards: player ? visibleHole(player, undefined) : [],
          lastAction: player?.lastAction,
          won: engine?.done ? (player?.won ?? 0) : 0,
          shown: player?.shown,
          sittingOut: seat?.sittingOut ?? false,
          leaving: seat?.leaving ?? false,
          connected: seat?.connected ?? false,
        }
      }),
      pots: engine ? engine.pots.map((pot) => ({ amount: pot.amount, eligible: [...pot.eligible] })) : [],
      potTotal: engine?.potTotal ?? 0,
      winningIds: engine?.done ? [...engine.winningIds] : [],
    }
  }

  const update = (table: Table, steps: PokerUpdate['steps'], voided = false): PokerUpdate => ({
    tableId: table.id,
    version: table.version,
    serverNow: now(),
    steps,
    board: board(table),
    turn: table.hand?.turn ?? null,
    members: table.seats.flatMap((seat) => (seat ? [seat.member] : [])),
    ...(voided ? { voided } : {}),
  })

  function publish(table: Table, voided = false) {
    table.version += 1
    live.publish(ROOM, 'poker:update', update(table, table.steps.splice(0), voided))
  }

  // ------------------------------------------------------------ hands

  const ready = (table: Table) => table.seats.filter((seat) => seat && !seat.sittingOut && !seat.leaving && seat.stack > 0)

  /** Starts the countdown to a hand once two can play, and stops it when they cannot. */
  function schedule(table: Table) {
    if (table.hand) return
    if (ready(table).length < 2) table.startAt = null
    else table.startAt ??= now() + START_MS
  }

  function emit(table: Table, event: PokerEvent) {
    const hand = table.hand!
    if (event.type === 'hole-dealt') hand.players.get(event.seat)!.hole.push(event.card as CardData)
    if (event.type === 'street') hand.street = event.street
    if (event.type === 'action') {
      const { seat, action, amount, auto } = event
      hand.actions.push({ seat, action, amount, auto, street: hand.street, userId: hand.players.get(seat)!.userId })
    }
    table.steps.push({ event: redactEvent(event, undefined), board: board(table) })
  }

  async function startHand(table: Table) {
    table.startAt = null
    const seated = table.seats.flatMap((seat, index) => (seat && !seat.sittingOut && !seat.leaving && seat.stack > 0 ? [index] : []))
    if (seated.length < 2) return
    for (let step = 1; step <= POKER_RULES.seats; step += 1) {
      const next = (table.button + step) % POKER_RULES.seats
      if (seated.includes(next)) {
        table.button = next
        break
      }
    }
    const round = await db.$transaction((tx) => openRound(tx, { game: 'POKER', tableId: table.id }))
    table.handNo += 1
    try {
      const engine = new PokerHand({
        handId: round.id,
        handNo: table.handNo,
        seats: seated.map((index) => ({ seat: index, stack: table.seats[index]!.stack })),
        button: table.button,
        smallBlind: POKER_RULES.smallBlind,
        bigBlind: POKER_RULES.bigBlind,
        shoe: shoe(round.seed, round.id),
        timeoutMs: seated.length === 2 ? POKER_RULES.headsUpActionMs : POKER_RULES.actionMs,
        emit: (event) => emit(table, event),
      })
      table.hand = {
        round,
        engine,
        players: new Map(
          seated.map((index) => {
            const seat = table.seats[index]!
            return [index, { seatId: seat.id, userId: seat.userId, sub: seat.member.id, start: seat.stack, hole: [] }]
          }),
        ),
        actions: [],
        street: 'preflop',
        turn: null,
        clearAt: null,
      }
      engine.start()
      for (const player of table.hand.players.values()) {
        live.tell(player.userId, 'poker:hole', { tableId: table.id, handId: round.id, cards: player.hole })
      }
      await proceed(table)
    } catch (error) {
      await abandon(table, round.id, error)
    }
  }

  async function abandon(table: Table, roundId: string, error: unknown) {
    log.error('poker hand voided', { roundId, error: describeError(error) })
    table.hand = null
    table.steps = []
    // If this fails too, the next start voids the round.
    await db
      .$transaction((tx) => voidRound(tx, roundId))
      .catch((failure: unknown) => log.error('voiding failed', { roundId, error: describeError(failure) }))
    schedule(table)
    publish(table, true)
  }

  /** After the engine has moved: folds for those leaving, then sets the next clock or ends the hand. */
  async function proceed(table: Table) {
    const hand = table.hand!
    const { engine } = hand
    for (let legal = engine.legal(); legal && table.seats[legal.seat]?.leaving; legal = engine.legal()) {
      engine.act(legal.seat, 'fold', 0, true)
    }
    const legal = engine.legal()
    if (legal) {
      hand.turn = { seat: legal.seat, deadline: now() + watchMs(table.steps) + engine.timeoutMs, timeoutMs: engine.timeoutMs, legal }
      return publish(table)
    }
    hand.turn = null
    hand.clearAt = now() + watchMs(table.steps) + NEXT_HAND_MS
    await finish(table)
    publish(table)
  }

  /** Saves the stacks and the record of a finished hand together. */
  async function finish(table: Table) {
    const hand = table.hand!
    const players = [...hand.players].map(([index, dealt]) => ({ index, dealt, player: hand.engine.player(index)! }))
    const record = {
      tableName: table.name,
      handNo: table.handNo,
      board: hand.engine.board.map(show),
      seats: players.map(({ index, dealt, player }) => ({
        seat: index,
        userId: dealt.sub,
        start: dealt.start,
        end: player.stack,
        won: player.won,
        folded: player.folded,
        cards: dealt.hole,
        shown: !!player.shown,
        handName: player.shown?.name,
      })),
      actions: hand.actions.map(({ userId: _, ...action }) => action),
    }
    // What each seat becomes; held back until it is saved.
    const next = players.flatMap(({ index, dealt, player }) => {
      const seat = table.seats[index]
      if (!seat || seat.id !== dealt.seatId) return []
      const missed = seat.timedOut ? seat.missed + 1 : 0
      return [{ seat, stack: player.stack, missed, sittingOut: seat.sittingOut || missed >= POKER_RULES.missedHands }]
    })
    await db.$transaction(async (tx) => {
      await tx.gameAction.createMany({
        data: [
          ...players.map(({ index, dealt }) => ({ userId: dealt.userId, type: 'DEALT', data: { seat: index } })),
          ...hand.actions.map(({ userId, action, ...data }) => ({ userId, type: action.toUpperCase(), data })),
        ].map((row, seq) => ({ ...row, roundId: hand.round.id, seq })),
      })
      for (const { seat, stack, sittingOut } of next) {
        await tx.gameSeat.update({ where: { id: seat.id }, data: { stack, status: sittingOut ? 'SIT_OUT' : 'ACTIVE' } })
      }
      await settleRound(tx, {
        roundId: hand.round.id,
        seed: hand.round.seed,
        result: JSON.parse(JSON.stringify(record)) as Prisma.InputJsonObject,
        payouts: [],
      })
    })
    for (const { seat, ...after } of next) Object.assign(seat, after, { timedOut: false })
  }

  /** Brings a seat's chips home and gives the seat up. */
  async function cashOut(table: Table, index: number) {
    const seat = table.seats[index]!
    const balance = await db.$transaction(async (tx) => {
      await tx.gameSeat.delete({ where: { id: seat.id } })
      if (!seat.stack) return null
      const posted = await applyEntry(tx, {
        userId: seat.userId,
        amount: seat.stack,
        type: 'POKER_CASH_OUT',
        idempotencyKey: `poker-out:${seat.id}`,
        reference: { type: 'GAME_TABLE', id: table.id },
      })
      return posted.balance.toNumber()
    })
    table.seats[index] = null
    live.tell(seat.userId, 'poker:chips', { tableId: table.id, balance } satisfies PokerChipsMessage)
  }

  /** Removes a table left empty, as long as another stands. */
  async function tidy(table: Table) {
    if (table.hand || table.seats.some(Boolean) || tables.size < 2) return false
    await db.gameTable.update({ where: { id: table.id }, data: { status: 'CLOSED' } })
    tables.delete(table.id)
    live.publish(ROOM, 'poker:closed', { tableId: table.id })
    return true
  }

  async function clear(table: Table) {
    table.hand = null
    for (const [index, seat] of table.seats.entries()) {
      if (seat && (seat.leaving || seat.stack === 0)) await cashOut(table, index)
    }
    if (await tidy(table)) return
    schedule(table)
    publish(table)
  }

  function advance() {
    return inTurn(async () => {
      for (const table of [...tables.values()]) {
        try {
          let changed = false
          for (const seat of table.seats) {
            if (!seat) continue
            const online = live.online(seat.userId)
            changed ||= online !== seat.connected
            seat.connected = online
          }
          const hand = table.hand
          if (hand?.turn && now() >= hand.turn.deadline) {
            const seat = table.seats[hand.turn.seat]
            if (seat) seat.timedOut = true
            try {
              if (!hand.engine.timeout()) throw new Error('the engine refused a timeout')
              await proceed(table)
            } catch (error) {
              await abandon(table, hand.round.id, error)
            }
          } else if (hand?.clearAt && now() >= hand.clearAt) await clear(table)
          else if (!hand && table.startAt !== null && now() >= table.startAt) await startHand(table)
          else if (changed) {
            schedule(table)
            publish(table)
          } else schedule(table)
        } catch (error) {
          log.error('poker table failed to move on', { tableId: table.id, error: describeError(error) })
        }
      }
    })
  }

  // ------------------------------------------------------------ members

  function seatOf(tableId: string, userId: string) {
    const table = tables.get(tableId)
    if (!table) throw new ApiError('not_found', 'No such table')
    const index = table.seats.findIndex((seat) => seat?.userId === userId)
    if (index < 0) throw new ApiError('forbidden', 'You have no seat at that table')
    return { table, index, seat: table.seats[index]! }
  }

  function join(userId: string, { buyIn, tableId, seat: wanted, fresh }: PokerJoinData): Promise<PokerJoinResult> {
    return inTurn(async () => {
      const mine = (table: Table) => table.seats.some((seat) => seat?.userId === userId)
      let table = fresh ? undefined : tableId ? tables.get(tableId) : undefined
      if (!fresh && tableId) {
        if (!table) throw new ApiError('not_found', 'No such table')
        if (mine(table)) throw new ApiError('bad_request', 'You already sit at that table')
        if (table.seats.every(Boolean)) throw new ApiError('bad_request', 'That table is full')
      } else if (!fresh) {
        table = [...tables.values()].find((candidate) => !mine(candidate) && candidate.seats.some((seat) => !seat))
      }
      if (table && wanted !== undefined && table.seats[wanted]) throw new ApiError('bad_request', 'That seat is taken')
      const user = await db.user.findUniqueOrThrow({ where: { id: userId } })
      const seatId = randomUUID()
      const joined = await db.$transaction(async (tx) => {
        const target = table ?? (await createTable(tx))
        const index = wanted ?? target.seats.findIndex((seat) => !seat)
        const posted = await applyEntry(tx, {
          userId,
          amount: -buyIn,
          type: 'POKER_BUY_IN',
          idempotencyKey: `poker-in:${seatId}`,
          reference: { type: 'GAME_TABLE', id: target.id },
        })
        await tx.gameSeat.create({ data: { id: seatId, tableId: target.id, userId, seatIndex: index, stack: buyIn } })
        return { target, index, balance: posted.balance.toNumber() }
      })
      const { target, index, balance } = joined
      tables.set(target.id, target)
      target.seats[index] = {
        id: seatId,
        userId,
        member: member(user),
        stack: buyIn,
        sittingOut: false,
        leaving: false,
        connected: true,
        missed: 0,
        timedOut: false,
      }
      schedule(target)
      publish(target)
      return { tableId: target.id, balance }
    })
  }

  function leave(userId: string, { tableId }: PokerTableData) {
    return inTurn(async () => {
      const { table, index, seat } = seatOf(tableId, userId)
      const hand = table.hand
      if (hand && hand.players.get(index)?.seatId === seat.id) {
        seat.leaving = true
        if (hand.turn?.seat === index) await proceed(table)
        else publish(table)
        return {}
      }
      await cashOut(table, index)
      if (!(await tidy(table))) {
        schedule(table)
        publish(table)
      }
      return {}
    })
  }

  function back(userId: string, { tableId }: PokerTableData) {
    return inTurn(async () => {
      const { table, seat } = seatOf(tableId, userId)
      seat.sittingOut = false
      seat.missed = 0
      await db.gameSeat.update({ where: { id: seat.id }, data: { status: 'ACTIVE' } })
      schedule(table)
      publish(table)
      return {}
    })
  }

  function act(userId: string, roundId: string, { tableId, action, to }: PokerActData) {
    return inTurn(async () => {
      const { table, index, seat } = seatOf(tableId, userId)
      const hand = table.hand
      if (!hand?.turn || hand.round.id !== roundId || hand.turn.seat !== index || now() >= hand.turn.deadline) {
        throw new ApiError('round_closed', 'It is not your turn')
      }
      try {
        // The engine changes nothing when it refuses.
        if (!hand.engine.act(index, action, to ?? 0)) throw new ApiError('bad_request', 'That move is not open to you')
        seat.timedOut = false
        seat.missed = 0
        await proceed(table)
      } catch (error) {
        if (error instanceof ApiError) throw error
        await abandon(table, hand.round.id, error)
        throw new ApiError('round_voided', 'That hand was voided')
      }
      return {}
    })
  }

  /** Every table as it stands, with `userId`'s own hole cards. */
  function snapshot(userId: string): Promise<PokerStateMessage> {
    return inTurn(async () => ({
      serverNow: now(),
      tables: [...tables.values()].map((table) => update(table, [])),
      holes: [...tables.values()].flatMap((table) => {
        const mine = table.hand && [...table.hand.players.values()].find((player) => player.userId === userId)
        return mine ? [{ tableId: table.id, handId: table.hand!.round.id, cards: mine.hole }] : []
      }),
    }))
  }

  /** The last hands `viewer` was dealt into. Others' cards only if they were shown. */
  async function history(viewer: { id: string; oidcSub: string }): Promise<PokerHistoryMessage> {
    const rounds = await db.gameRound.findMany({
      where: { game: 'POKER', status: 'SETTLED', actions: { some: { userId: viewer.id, type: 'DEALT' } } },
      orderBy: { startedAt: 'desc' },
      take: HISTORY,
    })
    type Saved = Omit<PokerHandRecord, 'handId' | 'playedAt' | 'seats'> & {
      seats: (PokerHandRecord['seats'][number] & { shown: boolean })[]
    }
    const hands = rounds.map((round) => {
      const saved = round.result as unknown as Saved
      return {
        ...saved,
        handId: round.id,
        playedAt: round.startedAt.getTime(),
        seats: saved.seats.map(({ shown, cards, ...seat }) => ({ ...seat, cards: shown || seat.userId === viewer.oidcSub ? cards : [] })),
      }
    })
    const subs = [...new Set(hands.flatMap((hand) => hand.seats.map((seat) => seat.userId)))]
    const users = await db.user.findMany({ where: { oidcSub: { in: subs } } })
    return { hands, members: users.map(member) }
  }

  return {
    join,
    leave,
    back,
    act,
    advance,
    snapshot,
    history,
    start() {
      const run = () => void advance().catch((error) => log.error('poker clock failed', { error: describeError(error) }))
      run()
      timer ??= setInterval(run, TICK_MS)
    },
    stop() {
      clearInterval(timer)
      timer = undefined
    },
  }
}

export type PokerRoom = ReturnType<typeof createPokerRoom>

const tableId = z.string().min(1).max(64)
const Join = z.object({
  buyIn: z.int().min(POKER_RULES.minBuyIn).max(POKER_RULES.maxBuyIn),
  tableId: tableId.optional(),
  seat: z
    .int()
    .min(0)
    .max(POKER_RULES.seats - 1)
    .optional(),
  fresh: z.boolean().optional(),
}) satisfies z.ZodType<PokerJoinData>
const AtTable = z.object({ tableId }) satisfies z.ZodType<PokerTableData>
const ACTIONS = ['fold', 'check', 'call', 'bet', 'raise', 'all-in'] as const satisfies readonly PokerActionType[]
const Act = z.object({ tableId, action: z.enum(ACTIONS), to: z.int().min(0).optional() }) satisfies z.ZodType<PokerActData>

export function registerPoker(intents: Intents, room: PokerRoom) {
  intents.register<PokerJoinData>('POKER_JOIN', { data: Join, handle: ({ userId, data }) => room.join(userId, data) })
  intents.register<PokerTableData>('POKER_LEAVE', { data: AtTable, handle: ({ userId, data }) => room.leave(userId, data) })
  intents.register<PokerTableData>('POKER_BACK', { data: AtTable, handle: ({ userId, data }) => room.back(userId, data) })
  intents.register<PokerActData>('POKER_ACT', {
    data: Act,
    inRound: true,
    handle: ({ userId, roundId, data }) => room.act(userId, roundId!, data),
  })
}
