import type {
  ActivityEvent,
  Market,
  PokerTable,
  Seat,
  User,
  UserId,
} from '@/types'

export const USERS: User[] = [
  { id: 'u-you', username: 'you', displayName: 'You', color: '#10b981', isYou: true },
  { id: 'u-marco', username: 'marco', displayName: 'Marco', color: '#f59e0b' },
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

export function getUser(id?: UserId): User | undefined {
  return USERS.find((user) => user.id === id)
}

export function displayName(id?: UserId): string {
  return getUser(id)?.displayName ?? 'Someone'
}

const now = Date.now()
const mins = (n: number) => now - n * 60_000

function series(base: number, seed: number, points = 24): number[] {
  let value = base
  return Array.from({ length: points }, (_, i) => {
    value = Math.min(0.97, Math.max(0.03, value + Math.sin(i * 1.7 + seed) * 0.035 + Math.cos(i * 0.7 + seed) * 0.012))
    return Number(value.toFixed(3))
  })
}

export const MOCK_MARKETS: Market[] = [
  {
    id: 'm1',
    question: 'Will Marco actually show up on time to the Sunday aperitivo?',
    category: 'Inside jokes',
    status: 'OPEN',
    creatorId: 'u-giulia',
    resolverId: 'u-sara',
    options: [
      { id: 'm1a', label: 'Yes, before 19:00', price: 0.18, shares: 4120, color: '#10b981' },
      { id: 'm1b', label: 'No, 19:00–19:30', price: 0.61, shares: 9870, color: '#f59e0b' },
      { id: 'm1c', label: 'No, 30+ min late', price: 0.21, shares: 3510, color: '#ef4444' },
    ],
    locksAt: now + 2 * 86_400_000,
    volume: 17500,
    disputeCount: 0,
    yourShares: { m1b: { shares: 320, avgPrice: 0.54 } },
    priceHistory: { m1a: series(0.22, 1), m1b: series(0.58, 2), m1c: series(0.2, 3) },
    comments: [
      { id: 'c1', userId: 'u-luca', body: 'He said "9 minutes" last week. That was 40.', createdAt: mins(52) },
      { id: 'c2', userId: 'u-marco', body: 'I resent that. I was only 22 minutes late.', createdAt: mins(41) },
    ],
  },
  {
    id: 'm2',
    question: 'Legacy Tracker weekly step leader: Giulia or Davide?',
    category: 'Group stats',
    status: 'OPEN',
    creatorId: 'u-davide',
    resolverId: 'u-anna',
    options: [
      { id: 'm2a', label: 'Giulia', price: 0.44, shares: 6600, color: '#60a5fa' },
      { id: 'm2b', label: 'Davide', price: 0.56, shares: 8200, color: '#22d3ee' },
    ],
    locksAt: now + 4 * 86_400_000,
    volume: 14800,
    disputeCount: 0,
    yourShares: {},
    priceHistory: { m2a: series(0.48, 4), m2b: series(0.52, 5) },
    comments: [],
  },
  {
    id: 'm3',
    question: 'Will it rain during the August mountain trip?',
    category: 'Real world',
    status: 'OPEN',
    creatorId: 'u-sara',
    resolverId: 'u-paolo',
    options: [
      { id: 'm3a', label: 'Yes, at least one day', price: 0.73, shares: 12100, color: '#60a5fa' },
      { id: 'm3b', label: 'No, fully sunny', price: 0.27, shares: 4400, color: '#f59e0b' },
    ],
    locksAt: now + 6 * 86_400_000,
    volume: 16500,
    disputeCount: 1,
    yourShares: { m3a: { shares: 140, avgPrice: 0.69 } },
    priceHistory: { m3a: series(0.7, 6), m3b: series(0.3, 7) },
    comments: [{ id: 'c3', userId: 'u-nora', body: 'It always rains. Bring the good jacket.', createdAt: mins(180) }],
  },
  {
    id: 'm4',
    question: 'Who wins the group Crazy Time night leaderboard?',
    category: 'Casino',
    status: 'LOCKED',
    creatorId: 'u-you',
    resolverId: 'u-marco',
    options: [
      { id: 'm4a', label: 'Elia', price: 0.39, shares: 7100, color: '#e879f9' },
      { id: 'm4b', label: 'Sofia', price: 0.34, shares: 6200, color: '#2dd4bf' },
      { id: 'm4c', label: 'Someone else', price: 0.27, shares: 4900, color: '#94a3b8' },
    ],
    locksAt: now - 3_600_000,
    volume: 18200,
    disputeCount: 0,
    yourShares: { m4a: { shares: 260, avgPrice: 0.31 } },
    priceHistory: { m4a: series(0.36, 8), m4b: series(0.35, 9), m4c: series(0.29, 10) },
    comments: [],
  },
  {
    id: 'm5',
    question: 'Does Anna finish the book before the next meetup?',
    category: 'Inside jokes',
    status: 'PENDING_SETTLEMENT',
    creatorId: 'u-anna',
    resolverId: 'u-giulia',
    options: [
      { id: 'm5a', label: 'Yes', price: 0.88, shares: 9300, color: '#10b981' },
      { id: 'm5b', label: 'No', price: 0.12, shares: 1300, color: '#ef4444' },
    ],
    locksAt: now - 86_400_000,
    volume: 10600,
    disputeCount: 0,
    winningOptionId: 'm5a',
    yourShares: { m5b: { shares: 90, avgPrice: 0.21 } },
    priceHistory: { m5a: series(0.86, 11), m5b: series(0.14, 12) },
    comments: [],
  },
  {
    id: 'm6',
    question: 'Will we actually agree on a restaurant without a 40-message thread?',
    category: 'Inside jokes',
    status: 'RESOLVED',
    creatorId: 'u-luca',
    resolverId: 'u-davide',
    options: [
      { id: 'm6a', label: 'Yes, easy', price: 0.09, shares: 1400, color: '#10b981' },
      { id: 'm6b', label: 'No, 40+ messages', price: 0.91, shares: 15200, color: '#ef4444' },
    ],
    locksAt: now - 5 * 86_400_000,
    volume: 16600,
    disputeCount: 2,
    winningOptionId: 'm6b',
    yourShares: { m6b: { shares: 410, avgPrice: 0.78 } },
    priceHistory: { m6a: series(0.12, 13), m6b: series(0.88, 14) },
    comments: [],
  },
]

export const ACTIVITY: ActivityEvent[] = [
  { id: 'a1', kind: 'BIG_WIN', userId: 'u-elia', title: 'Elia hit Crazy Time 50×', detail: 'Crazy Time bonus · 24,000 chips', multiplier: 50, createdAt: mins(3) },
  { id: 'a2', kind: 'BLACKJACK_WIN', userId: 'u-giulia', title: 'Giulia won a 7-card 21', detail: 'Table 2 · +2,250 chips', createdAt: mins(9) },
  { id: 'a3', kind: 'MARKET_CREATED', userId: 'u-davide', title: 'Davide opened a new market', detail: 'Weekly step leader', createdAt: mins(24) },
  { id: 'a4', kind: 'SLOT_WIN', userId: 'u-sara', title: 'Sara hit the jackpot', detail: 'Esqueleto Explosivo · 1,840 chips', multiplier: 18, createdAt: mins(38) },
  { id: 'a4r', kind: 'ROULETTE_WIN', userId: 'u-tom', title: 'Tom hit a straight up', detail: 'Roulette · 17 · +3,500 chips', multiplier: 36, createdAt: mins(44) },
  { id: 'a5', kind: 'MARKET_RESOLVED', userId: 'u-anna', title: 'Market resolved', detail: 'Anna finished the book → YES', createdAt: mins(62) },
  { id: 'a6', kind: 'POKER_WIN', userId: 'u-marco', title: 'Marco took a 10-player pot', detail: 'Poker table 1 · +8,400 chips', createdAt: mins(87) },
  { id: 'a7', kind: 'DAILY_CLAIM', userId: 'u-nora', title: 'Nora claimed the daily drop', detail: '1,000 chips · 6 day streak', createdAt: mins(140) },
  { id: 'a8', kind: 'BIG_WIN', userId: 'u-you', title: 'You hit a 22× multiplier', detail: 'Crazy Time · 11,000 chips', multiplier: 22, createdAt: mins(190) },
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
  { id: 'p1', name: 'Table 1 · Main game', blinds: '5 / 10', seats: pokerSeats([0, 2, 3, 5, 7, 9], { 0: 'u-you' }, { 2: 1460, 3: 820, 5: 1210, 7: 990, 9: 640 }), pot: 95, phase: 'FLOP', board: [], buttonIndex: 3, toActIndex: 7 },
  { id: 'p2', name: 'Table 2 · Casual', blinds: '5 / 10', seats: pokerSeats([1, 4, 6]), pot: 340, phase: 'PREFLOP', board: [], buttonIndex: 1, toActIndex: 4 },
  { id: 'p3', name: 'Table 3 · Just opened', blinds: '5 / 10', seats: pokerSeats([]), pot: 0, phase: 'WAITING', board: [], buttonIndex: 0 },
]
