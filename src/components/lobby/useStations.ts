/**
 * The 3D lobby's read model: one entry per station with the live facts its plate
 * and link show, plus the snapshot the hall scene renders. Derived from the
 * stores; nothing is invented for display.
 */
import { clockText } from '@/lib/clock'
import { computed } from 'vue'
import { BLACKJACK_RULES } from '@/shared/blackjack/rules'
import { EXPLOSIVO_CONFIG } from '@/shared/explosivo/config'
import { useBlackjackStore } from '@/stores/blackjack'
import { useCrazyTimeStore } from '@/stores/crazyTime'
import { usePokerStore } from '@/stores/poker'
import { useRouletteStore } from '@/stores/roulette'
import type { LobbySnapshot } from '@/three/games/lobby/LobbyScene'
import type { StationId } from '@/three/games/lobby/stations'
import { namesOf, ROOMS, useClub } from './useClub'

export type { StationId }
/** Left to right in the hall (mirrors STATION_ORDER without importing three). */
export const STATION_IDS: readonly StationId[] = ['slots', 'blackjack', 'crazy', 'roulette', 'poker']

export interface StationFacts {
  id: StationId
  name: string
  to: string
  /** The live headline: countdown, seats, tables. */
  line: string
  /** Second line: rules or stakes. */
  detail: string
  /** Who is there ("Marco and 2 more"), or an empty-room line. */
  who: string
  players: string[]
  live: boolean
  /** Accessible name for the link. */
  label: string
}

/** The station the member last entered, so the lobby can pull back from it. */
let lastEntered: StationId | null = null
export function rememberEntered(id: StationId | null) {
  lastEntered = id
}
export function takeEntered(): StationId | null {
  const id = lastEntered
  lastEntered = null
  return id
}

export function useStations() {
  const crazy = useCrazyTimeStore()
  const roulette = useRouletteStore()
  const blackjack = useBlackjackStore()
  const poker = usePokerStore()
  const club = useClub()

  const stations = computed<Record<StationId, StationFacts>>(() => {
    const occ = club.occupancy.value
    const live = crazy.spinning
    const seconds = Math.max(0, crazy.countdown)
    const bjTaken = blackjack.seats.filter((seat) => seat.userId).length
    const running = poker.tables.filter((table) => table.seats.some((seat) => seat.userId))
    const seated = poker.tables.reduce((sum, table) => sum + table.seats.filter((seat) => seat.userId).length, 0)
    const blinds = poker.tables[0]?.blinds.replace(/\s/g, '') ?? ''
    const maxWin = EXPLOSIVO_CONFIG.maxWin.toLocaleString('en-US')
    const who = (ids: string[], empty: string) => (ids.length ? namesOf(ids, 2) : empty)

    const entry = (id: StationId, line: string, detail: string, whoLine: string, isLive = false): StationFacts => ({
      id,
      name: ROOMS[id].name,
      to: ROOMS[id].to,
      line,
      detail,
      who: whoLine,
      players: occ[id],
      live: isLive,
      label: `${ROOMS[id].name}. ${line}. ${detail}. ${whoLine}.`.replace(/·/g, ','),
    })

    return {
      crazy: entry(
        'crazy',
        live ? 'The wheel is turning' : crazy.bettingOpen ? `Next spin in ${seconds} s` : `Bets open in ${clockText(seconds)}`,
        `Round ${crazy.roundLabel} · ${crazy.totalBets.toLocaleString('en-US')} chips on the felt`,
        who(occ.crazy, 'Nobody at the wheel yet'),
        true,
      ),
      roulette: entry(
        'roulette',
        roulette.spinning
          ? 'The ball is rolling'
          : roulette.bettingOpen
            ? `Next spin in ${Math.max(0, roulette.countdown)} s`
            : `Bets open in ${clockText(Math.max(0, roulette.countdown))}`,
        `Pocket ${String(roulette.history[0] ?? '—')} last · 38 pockets`,
        who(occ.roulette, 'Nobody at the table yet'),
        true,
      ),
      slots: entry('slots', 'The new machine', `5×5 clusters · up to ${maxWin}×`, who(occ.slots, 'Every machine is free')),
      blackjack: entry(
        'blackjack',
        `${bjTaken} of ${BLACKJACK_RULES.seats} seats taken`,
        `3:2 naturals · ${BLACKJACK_RULES.dealerHitsSoft17 ? 'H17' : 'S17'}`,
        who(occ.blackjack, 'The dealer is waiting'),
      ),
      poker: entry(
        'poker',
        `${running.length} ${running.length === 1 ? 'table' : 'tables'} · ${seated} seated`,
        `Hold'em · blinds ${blinds}`,
        who(occ.poker, 'Seats open'),
      ),
    }
  })

  /** What the hall renders: the live wheel and who is seated. */
  /** The hall's snapshot, less the monitors (see useLobbyScreens). */
  const snapshot = computed<Omit<LobbySnapshot, 'screens'>>(() => {
    const round = crazy.round
    return {
      wheel: {
        angle: crazy.angle,
        startedAt: round?.startedAt ?? null,
        spin: round ? { fromAngle: round.spin.fromAngle, toAngle: round.spin.toAngle, durationMs: round.spin.durationMs } : null,
      },
      blackjack: blackjack.seats.map((seat) => !!seat.userId),
      poker: (poker.tables[0]?.seats ?? []).map((seat) => !!seat.userId),
    }
  })

  return { stations, snapshot, roster: club.roster }
}
