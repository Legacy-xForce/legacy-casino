/**
 * A wheel the casino server runs for everyone (Crazy Time, roulette): bets while a
 * round is open, a spin decided by the server, winners told of their chips. This
 * follows it on the server's clock and hands each spin to the game's store to show.
 * Wire shape: `src/shared/wheel.ts`.
 */
import { ref } from 'vue'
import { registerMembers, YOU } from '@/mock/data'
import type { WheelFelt, WheelOpenMessage, WheelPaidMessage, WheelSpinMessage, WheelStateMessage } from '@/shared/wheel'
import { useAccountStore } from './account'
import { useSessionStore } from './session'

type Spin<B, O> = WheelSpinMessage<B, unknown, O>
type State<B, S> = WheelStateMessage<B, S, unknown>

export interface WheelGame<B extends { userId: string }, S extends Spin<B, O>, O extends { roundId: string }, T extends State<B, S>> {
  /** Names its events (`<name>:open`) and keys the held win. */
  name: string
  path: string
  /** Whether nothing is being presented. */
  idle(): boolean
  /** A new round takes bets: clear the felt. */
  opened(roundId: string): void
  felt(bets: B[]): void
  /** Ids of members, in an outcome, rewritten for this browser. */
  localOutcome(outcome: O, local: (userId: string) => string): O
  localSpin(spin: S, local: (userId: string) => string): S
  /** This browser's chips in a local outcome. */
  winnings(outcome: O): number
  /** What the server holds, read on connecting. `shown` is the spin this browser has presented. */
  restore(state: T, shown: string | null): void
  /** Whether a spin found on connecting is still worth showing. `now` is the server's. */
  running(spin: S, now: number): boolean
  /** Resolves when the stage can show a spin, or soon after if no stage is coming. */
  ready(): Promise<void>
  /** Presents a spin; `shift` turns server times into local ones. Resolves when paid. */
  present(spin: S, shift: number, outcome: Promise<O | null>): Promise<unknown>
  skip(): void
}

export function createWheelLink<B extends { userId: string }, S extends Spin<B, O>, O extends { roundId: string }, T extends State<B, S>>(
  game: WheelGame<B, S, O, T>,
) {
  /** The server is taking bets on `roundId`. */
  const taking = ref(false)
  const roundId = ref<string | null>(null)
  /** Local clock: when bets close, or when they next open. */
  let until = 0
  let shift = 0
  let shown: string | null = null
  let presenting: Promise<unknown> = Promise.resolve()
  let waiting: { roundId: string; done(outcome: O | null): void } | null = null
  let queued: WheelOpenMessage<B> | null = null
  let stop: (() => void) | null = null

  const session = () => useSessionStore()
  const local = (userId: string) => (userId === useAccountStore().me?.id ? YOU.id : userId)
  const bets = (felt: WheelFelt<B>) => {
    registerMembers(felt.members.filter((member) => local(member.id) === member.id))
    return felt.bets.map((bet) => ({ ...bet, userId: local(bet.userId) }))
  }
  const clock = (serverNow: number) => (shift = Date.now() - serverNow)
  const busy = () => waiting !== null || !game.idle()

  function answer(outcome: O | null) {
    const asked = waiting
    waiting = null
    if (!asked) return
    // `paid` is not repeated to a browser that reconnects: the outcome says what to hold.
    const won = outcome ? game.winnings(outcome) : 0
    if (won > 0) session().holdWin(game.name, asked.roundId, won)
    asked.done(outcome)
  }

  function opened(message: WheelOpenMessage<B>) {
    clock(message.serverNow)
    // The last spin is still on screen: the felt is cleared when it is done.
    if (busy()) return void (queued = message)
    queued = null
    if (roundId.value !== message.roundId) game.opened(message.roundId)
    roundId.value = message.roundId
    until = message.closesAt + shift
    taking.value = until > Date.now()
    game.felt(bets(message))
  }

  function onFelt(message: WheelFelt<B> & { roundId: string }) {
    if (queued?.roundId === message.roundId) queued = { ...queued, bets: message.bets, members: message.members }
    else if (roundId.value === message.roundId && taking.value) game.felt(bets(message))
  }

  /** `late`: found on connecting, perhaps before the page has its stage. */
  function spun(message: S, late = false) {
    if (shown === message.roundId) return
    clock(message.serverNow)
    if (busy()) {
      answer(null)
      game.skip()
    }
    presenting = presenting.then(async () => {
      shown = message.roundId
      roundId.value = message.roundId
      taking.value = false
      until = 0
      const outcome = new Promise<O | null>((done) => (waiting = { roundId: message.roundId, done }))
      if (message.outcome) answer(game.localOutcome(message.outcome, local))
      try {
        if (late) await game.ready()
        await game.present(game.localSpin({ ...message, bets: bets(message) }, local), shift, outcome)
      } finally {
        if (waiting?.roundId === message.roundId) waiting = null
        session().revealPending(game.name)
        if (queued) opened(queued)
        else void sync()
      }
    })
  }

  function outcome(message: O) {
    if (waiting?.roundId === message.roundId) answer(game.localOutcome(message, local))
  }

  /** Our own win, sent just before the message that shows it. */
  function paid(message: WheelPaidMessage) {
    // Held first, so the chips never show ahead of the wheel.
    if (roundId.value === message.roundId) session().holdWin(game.name, message.roundId, message.amount)
    useAccountStore().settle(message.balance)
  }

  function voided(message: { roundId: string }) {
    if (roundId.value !== message.roundId) return
    taking.value = false
    problem.value = 'That round was voided. Any stake on it was returned.'
    answer(null)
    game.skip()
    void useAccountStore().refresh()
  }

  async function sync() {
    const account = useAccountStore()
    let state: T
    try {
      state = await account.read<T>(game.path)
    } catch {
      return
    }
    clock(state.serverNow)
    const { open, spin } = state
    // A round we were showing that the server no longer has will never be settled for us.
    if (waiting && waiting.roundId !== spin?.roundId) {
      problem.value = 'That round was voided. Any stake on it was returned.'
      answer(null)
      await account.refresh()
    }
    game.restore(state, shown)
    if (open) return opened(open)
    taking.value = false
    until = state.nextOpensAt === null ? 0 : state.nextOpensAt + shift
    if (!spin) return
    if (waiting && spin.outcome) return outcome(spin.outcome)
    if (spin.roundId !== shown && game.running(spin, state.serverNow)) spun(spin, true)
  }

  const problem = ref<string | null>(null)

  return {
    taking,
    problem,
    /** Seconds until bets close, or until they open again. */
    remaining: () => Math.max(0, Math.ceil((until - Date.now()) / 1000)),
    /** Called once a second. */
    tick() {
      if (taking.value && Date.now() >= until) {
        taking.value = false
        until = 0
      }
    },
    connect() {
      if (stop) return
      const account = useAccountStore()
      const on = <M>(handler: (message: M) => void) => handler as (payload: unknown) => void
      stop = account.watch({
        events: {
          [`${game.name}:open`]: on(opened),
          [`${game.name}:bets`]: on(onFelt),
          [`${game.name}:spin`]: on((message: S) => spun(message)),
          [`${game.name}:outcome`]: on(outcome),
          [`${game.name}:paid`]: on(paid),
          [`${game.name}:void`]: on(voided),
        },
        // The wheel is read first, so a win on screen is held before the new balance arrives.
        connected: () => void sync().then(() => account.refresh()),
      })
    },
    disconnect() {
      stop?.()
      stop = null
      taking.value = false
      answer(null)
    },
    /** Sends a bet or a choice for the round on screen. */
    async send<R>(type: string, data: unknown): Promise<R | null> {
      problem.value = null
      try {
        return await useAccountStore().intent<R>(type, data, roundId.value ?? undefined)
      } catch (failure) {
        problem.value = failure instanceof Error ? failure.message : 'That did not go through.'
        await useAccountStore().refresh()
        return null
      }
    },
  }
}
