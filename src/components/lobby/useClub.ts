/**
 * Lobby read model: who is in which room, and the house line for the greeting.
 * Everything here is derived from stores; nothing is invented for display.
 */
import { computed } from 'vue'
import { getUser, YOU } from '@/mock/data'
import { useBlackjackStore } from '@/stores/blackjack'
import { useCrazyTimeStore } from '@/stores/crazyTime'
import { usePokerStore } from '@/stores/poker'
import { usePresenceStore } from '@/stores/presence'
import { useRouletteStore } from '@/stores/roulette'
import type { User, UserId } from '@/types'

export type RoomId = 'crazy' | 'roulette' | 'slots' | 'blackjack' | 'poker'

export const ROOMS: Record<RoomId, { name: string; to: string; place: string }> = {
  crazy: { name: 'Crazy Time', to: '/games/crazy-time', place: 'at the wheel' },
  roulette: { name: 'Roulette', to: '/games/roulette', place: 'at the roulette table' },
  slots: { name: 'Esqueleto Explosivo', to: '/games/slots', place: 'at the machines' },
  blackjack: { name: 'Blackjack', to: '/games/blackjack', place: 'at blackjack' },
  poker: { name: 'Poker', to: '/games/poker', place: 'at the poker tables' },
}

/** Presence strings look like "Poker · Table 1"; map the room part to a room id. */
function roomOfActivity(text: string | undefined): RoomId | null {
  if (!text) return null
  const room = text.split('·')[0]!.trim().toLowerCase()
  if (room.startsWith('crazy')) return 'crazy'
  if (room.startsWith('roulette')) return 'roulette'
  if (room.startsWith('blackjack')) return 'blackjack'
  if (room.startsWith('poker') || room.startsWith('hold')) return 'poker'
  if (room.startsWith('esqueleto') || room.startsWith('slot') || room.startsWith('explosivo') || room.startsWith('legacy reels')) return 'slots'
  return null
}

export interface RosterRow {
  user: User
  room: RoomId | null
  /** Presence detail ("Table 1"), when the feed gives one. */
  detail: string
}

export function useClub() {
  const presence = usePresenceStore()
  const crazy = useCrazyTimeStore()
  const roulette = useRouletteStore()
  const blackjack = useBlackjackStore()
  const poker = usePokerStore()

  /** Players per room, from seats, bets and the presence feed. You are never listed. */
  const occupancy = computed<Record<RoomId, UserId[]>>(() => {
    const rooms: Record<RoomId, Set<UserId>> = { crazy: new Set(), roulette: new Set(), slots: new Set(), blackjack: new Set(), poker: new Set() }
    for (const seat of blackjack.seats) if (seat.userId) rooms.blackjack.add(seat.userId)
    for (const table of poker.tables) for (const seat of table.seats) if (seat.userId) rooms.poker.add(seat.userId)
    for (const bet of crazy.bets) rooms.crazy.add(bet.userId)
    for (const bet of roulette.bets) rooms.roulette.add(bet.userId)
    for (const [id, text] of Object.entries(presence.activityByUser)) {
      const room = roomOfActivity(text)
      if (room) rooms[room].add(id)
    }
    const out = {} as Record<RoomId, UserId[]>
    for (const key of Object.keys(rooms) as RoomId[]) out[key] = [...rooms[key]].filter((id) => id !== YOU.id)
    return out
  })

  /** Where each online friend is. The presence feed wins; seats and bets fill the gaps. */
  const roster = computed<RosterRow[]>(() => {
    const rows: RosterRow[] = []
    for (const user of presence.onlineUsers) {
      if (user.id === YOU.id) continue
      const text = presence.activityByUser[user.id]
      let room = roomOfActivity(text)
      let detail = room && text?.includes('·') ? text.split('·').slice(1).join('·').trim() : ''
      if (!room) {
        const order: RoomId[] = ['blackjack', 'poker', 'crazy', 'roulette', 'slots']
        room = order.find((id) => occupancy.value[id].includes(user.id)) ?? null
        if (room === 'poker') detail = poker.tables.find((table) => table.seats.some((seat) => seat.userId === user.id))?.name.split('·')[0]!.trim() ?? ''
      }
      rows.push({ user, room, detail })
    }
    const rank = (row: RosterRow) => (row.room ? 0 : 1)
    return rows.sort((a, b) => rank(a) - rank(b))
  })

  /** "Elia is at the wheel, Marco at the poker tables." — two named friends at most. */
  const houseLine = computed(() => {
    const placed = roster.value.filter((row) => row.room).slice(0, 2)
    if (!placed.length) return ''
    const parts = placed.map((row, index) => `${row.user.displayName} ${index === 0 ? 'is ' : ''}${ROOMS[row.room!].place}`)
    return parts.join(', ')
  })

  return { occupancy, roster, houseLine }
}

/** "Marco, Giulia and 3 more" for a list of ids. */
export function namesOf(ids: UserId[], shown = 2): string {
  const names = ids.map((id) => getUser(id)?.displayName).filter((name): name is string => !!name)
  if (!names.length) return ''
  if (names.length <= shown) return names.join(' and ')
  return `${names.slice(0, shown).join(', ')} and ${names.length - shown} more`
}

/** Greeting by local hour. The club is open late. */
export function greeting(date = new Date()): string {
  const hour = date.getHours()
  if (hour < 5) return 'Still up'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}
