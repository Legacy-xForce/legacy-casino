import type { ApiMember } from '@/shared/api'
import { reactive } from 'vue'
import type { ActivityEvent, PokerTable, Seat, User, UserId } from '@/types'

/** The signed-in member. Reactive: Legacy Auth fills in who it is. */
const you = reactive<User>({ id: 'u-you', username: 'you', displayName: 'You', color: '#10b981', isYou: true })

export const USERS: User[] = [
  you,
  { id: 'u-marco', username: 'marco', displayName: 'Marco', color: '#f59e0b', isAdmin: true },
  { id: 'u-giulia', username: 'giulia', displayName: 'Giulia', color: '#60a5fa' },
  { id: 'u-luca', username: 'luca', displayName: 'Luca', color: '#f472b6' },
  { id: 'u-sara', username: 'sara', displayName: 'Sara', color: '#a78bfa' },
  { id: 'u-davide', username: 'davide', displayName: 'Davide', color: '#22d3ee' },
  { id: 'u-anna', username: 'anna', displayName: 'Anna', color: '#fb923c' },
  { id: 'u-paolo', username: 'paolo', displayName: 'Paolo', color: '#4ade80' },
  { id: 'u-elia', username: 'elia', displayName: 'Elia', color: '#e879f9' },
  { id: 'u-nora', username: 'nora', displayName: 'Nora', color: '#facc15' },
  { id: 'u-tom', username: 'tom', displayName: 'Tom', color: '#94a3b8' },
  { id: 'u-sofia', username: 'sofia', displayName: 'Sofia', color: '#2dd4bf' },
]

export const YOU: User = USERS[0]!
export const ADMIN: User = USERS.find((user) => user.isAdmin)!

/**
 * Puts the Legacy Auth account on the member the mock data calls `u-you`. The id changes
 * only when the casino server names the account (`stores/account.ts`).
 */
export function applyIdentity(identity: Partial<Pick<User, 'id' | 'username' | 'displayName' | 'avatarUrl' | 'isAdmin'>>) {
  // Undefined fields leave the member as it is: the token and the server each know part of it.
  Object.assign(you, Object.fromEntries(Object.entries(identity).filter(([, value]) => value !== undefined)))
}

/** Members the casino server has named, by account id. */
const named = reactive(new Map<UserId, User>())

export function registerMembers(members: readonly ApiMember[]) {
  for (const member of members) {
    // One of the cast's colours, the same for a member every time.
    const index = [...member.id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % USERS.length
    named.set(member.id, { ...member, avatarUrl: member.avatarUrl ?? undefined, color: USERS[index]!.color })
  }
}

export function getUser(id?: UserId): User | undefined {
  return USERS.find((user) => user.id === id) ?? (id === undefined ? undefined : named.get(id))
}

export function displayName(id?: UserId): string {
  return getUser(id)?.displayName ?? 'Someone'
}

const now = Date.now()
const mins = (n: number) => now - n * 60_000

export const ACTIVITY: ActivityEvent[] = [
  {
    id: 'a1',
    kind: 'BIG_WIN',
    userId: 'u-elia',
    title: 'Elia hit Crazy Time 50×',
    detail: 'Crazy Time bonus · 24,000 chips',
    multiplier: 50,
    createdAt: mins(3),
  },
  {
    id: 'a2',
    kind: 'BLACKJACK_WIN',
    userId: 'u-giulia',
    title: 'Giulia won a 7-card 21',
    detail: 'Table 2 · +2,250 chips',
    createdAt: mins(9),
  },
  {
    id: 'a3',
    kind: 'MARKET_CREATED',
    userId: 'u-davide',
    title: 'Davide opened a new market',
    detail: 'Weekly step leader',
    createdAt: mins(24),
  },
  {
    id: 'a4',
    kind: 'SLOT_WIN',
    userId: 'u-sara',
    title: 'Sara hit the jackpot',
    detail: 'Esqueleto Explosivo · 1,840 chips',
    multiplier: 18,
    createdAt: mins(38),
  },
  {
    id: 'a4r',
    kind: 'ROULETTE_WIN',
    userId: 'u-tom',
    title: 'Tom hit a straight up',
    detail: 'Roulette · 17 · +3,500 chips',
    multiplier: 36,
    createdAt: mins(44),
  },
  {
    id: 'a5',
    kind: 'MARKET_RESOLVED',
    userId: 'u-anna',
    title: 'Market resolved',
    detail: 'Anna finished the book → YES',
    createdAt: mins(62),
  },
  {
    id: 'a6',
    kind: 'POKER_WIN',
    userId: 'u-marco',
    title: 'Marco took a 10-player pot',
    detail: 'Poker table 1 · +8,400 chips',
    createdAt: mins(87),
  },
  {
    id: 'a7',
    kind: 'DAILY_CLAIM',
    userId: 'u-nora',
    title: 'Nora claimed the daily drop',
    detail: '1,000 chips · 6 day streak',
    createdAt: mins(140),
  },
  {
    id: 'a8',
    kind: 'BIG_WIN',
    userId: 'u-you',
    title: 'You hit a 22× multiplier',
    detail: 'Crazy Time · 11,000 chips',
    multiplier: 22,
    createdAt: mins(190),
  },
]

export const LOBBY_CHAT = [
  { id: 'ch1', userId: 'u-marco', body: 'who is down for blackjack tonight?', createdAt: mins(14) },
  { id: 'ch2', userId: 'u-giulia', body: 'I can join in 20', createdAt: mins(12) },
  { id: 'ch3', userId: 'u-you', body: 'saving a seat at table 2', createdAt: mins(8) },
  { id: 'ch4', userId: 'u-elia', body: 'crazy time is about to spin 👀', createdAt: mins(2) },
]

function seat(index: number, userId?: UserId, stack = 1000, connected = true): Seat {
  return {
    index,
    userId,
    stack,
    connected,
    status: userId ? 'ACTIVE' : 'EMPTY',
    cards: userId ? [] : undefined,
  }
}

export const BLACKJACK_SEATS: Seat[] = [
  seat(0, undefined),
  seat(1, 'u-marco', 2480),
  seat(2, 'u-you', 1820),
  seat(3, 'u-giulia', 960, false),
  seat(4, 'u-luca', 3140),
]

function pokerSeats(filled: number[], overrides: Record<number, UserId> = {}, stacks: Record<number, number> = {}): Seat[] {
  return Array.from({ length: 10 }, (_, index) =>
    seat(index, filled.includes(index) ? (overrides[index] ?? USERS[(index + 2) % USERS.length]!.id) : undefined, stacks[index] ?? 1000),
  )
}

export const POKER_TABLES: PokerTable[] = [
  {
    id: 'p1',
    name: 'Table 1 · Main game',
    blinds: '5 / 10',
    seats: pokerSeats([0, 2, 3, 5, 7, 9], { 0: 'u-you' }, { 2: 1460, 3: 820, 5: 1210, 7: 990, 9: 640 }),
    pot: 95,
    phase: 'FLOP',
    board: [],
    buttonIndex: 3,
    toActIndex: 7,
  },
  {
    id: 'p2',
    name: 'Table 2 · Casual',
    blinds: '5 / 10',
    seats: pokerSeats([1, 4, 6]),
    pot: 340,
    phase: 'PREFLOP',
    board: [],
    buttonIndex: 1,
    toActIndex: 4,
  },
  { id: 'p3', name: 'Table 3 · Just opened', blinds: '5 / 10', seats: pokerSeats([]), pot: 0, phase: 'WAITING', board: [], buttonIndex: 0 },
]
