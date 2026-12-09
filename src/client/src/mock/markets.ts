import { buy, emptyBook, sell } from '@/shared/markets/book'
import type { Market, MarketComment } from '@/types'

const now = Date.now()
const HOUR = 3_600_000
const ago = (hours: number) => now - hours * HOUR

/** [user, option index, chips (negative: sell that fraction of the holding), hours ago] */
type SeedTrade = [user: string, option: number, amount: number, hoursAgo: number]

type Seed = Omit<
  Market,
  'options' | 'trades' | 'volume' | 'priceHistory' | 'disputedBy' | 'votes' | 'comments' | 'excludedIds' | 'createdAt'
> & {
  createdHoursAgo: number
  options: { id: string; label: string; color: string }[]
  excludedIds?: string[]
  comments?: MarketComment[]
  trades: SeedTrade[]
}

/** Prices, holdings and history come from replaying the trades through the market maker. */
function seed({ createdHoursAgo, options, trades, ...rest }: Seed): Market {
  const book = emptyBook(options.map((option) => option.id))
  for (const [userId, index, amount, hoursAgo] of trades) {
    const optionId = options[index]!.id
    if (amount > 0) buy(book, userId, optionId, amount, ago(hoursAgo))
    else sell(book, userId, optionId, -amount, ago(hoursAgo))
  }
  return {
    excludedIds: [],
    comments: [],
    ...rest,
    createdAt: ago(createdHoursAgo),
    options: options.map((option, index) => ({ ...option, ...book.options[index]! })),
    trades: book.trades,
    volume: book.volume,
    priceHistory: book.priceHistory,
    disputedBy: [],
    votes: {},
  }
}

export const MOCK_MARKETS: Market[] = [
  seed({
    id: 'm1',
    question: 'Will Marco actually show up on time to the Sunday aperitivo?',
    category: 'Inside jokes',
    status: 'OPEN',
    creatorId: 'u-giulia',
    resolverId: 'u-sara',
    excludedIds: ['u-marco'],
    createdHoursAgo: 52,
    locksAt: now + 48 * HOUR,
    options: [
      { id: 'm1a', label: 'Yes, before 19:00', color: '#10b981' },
      { id: 'm1b', label: 'No, 19:00–19:30', color: '#f59e0b' },
      { id: 'm1c', label: 'No, 30+ min late', color: '#ef4444' },
    ],
    trades: [
      ['u-luca', 1, 150, 50],
      ['u-giulia', 2, 100, 47],
      ['u-you', 1, 180, 44],
      ['u-davide', 0, 120, 41],
      ['u-elia', 1, 250, 33],
      ['u-nora', 2, 140, 28],
      ['u-luca', 1, 300, 20],
      ['u-anna', 0, 80, 14],
      ['u-davide', 0, -0.5, 9],
      ['u-paolo', 1, 220, 3],
    ],
    comments: [
      { id: 'c1', userId: 'u-luca', body: 'He said "9 minutes" last week. That was 40.', createdAt: now - 52 * 60_000 },
      { id: 'c2', userId: 'u-marco', body: 'I resent that. I was only 22 minutes late.', createdAt: now - 41 * 60_000 },
    ],
  }),
  seed({
    id: 'm2',
    question: 'Legacy Tracker weekly step leader: Giulia or Davide?',
    category: 'Group stats',
    status: 'OPEN',
    creatorId: 'u-davide',
    resolverId: 'u-anna',
    excludedIds: ['u-giulia', 'u-davide'],
    createdHoursAgo: 30,
    locksAt: now + 96 * HOUR,
    options: [
      { id: 'm2a', label: 'Giulia', color: '#60a5fa' },
      { id: 'm2b', label: 'Davide', color: '#22d3ee' },
    ],
    trades: [
      ['u-marco', 1, 120, 28],
      ['u-sara', 0, 90, 24],
      ['u-tom', 1, 100, 19],
      ['u-elia', 0, 150, 12],
      ['u-luca', 1, 200, 5],
    ],
  }),
  seed({
    id: 'm3',
    question: 'Will it rain during the August mountain trip?',
    category: 'Real world',
    status: 'OPEN',
    creatorId: 'u-sara',
    resolverId: 'u-paolo',
    createdHoursAgo: 120,
    locksAt: now + 144 * HOUR,
    options: [
      { id: 'm3a', label: 'Yes, at least one day', color: '#60a5fa' },
      { id: 'm3b', label: 'No, fully sunny', color: '#f59e0b' },
    ],
    trades: [
      ['u-nora', 0, 250, 118],
      ['u-you', 0, 100, 96],
      ['u-tom', 1, 180, 80],
      ['u-marco', 0, 320, 54],
      ['u-sofia', 1, 120, 30],
      ['u-nora', 0, 260, 11],
    ],
    comments: [{ id: 'c3', userId: 'u-nora', body: 'It always rains. Bring the good jacket.', createdAt: now - 3 * HOUR }],
  }),
  seed({
    id: 'm4',
    question: 'Who wins the group Crazy Time night leaderboard?',
    category: 'Casino',
    status: 'LOCKED',
    creatorId: 'u-you',
    resolverId: 'u-marco',
    excludedIds: ['u-elia', 'u-sofia'],
    createdHoursAgo: 72,
    locksAt: ago(1),
    options: [
      { id: 'm4a', label: 'Elia', color: '#e879f9' },
      { id: 'm4b', label: 'Sofia', color: '#2dd4bf' },
      { id: 'm4c', label: 'Someone else', color: '#94a3b8' },
    ],
    trades: [
      ['u-you', 0, 110, 70],
      ['u-giulia', 1, 200, 62],
      ['u-luca', 0, 160, 48],
      ['u-davide', 2, 130, 33],
      ['u-anna', 1, 90, 20],
      ['u-paolo', 0, 140, 8],
    ],
  }),
  seed({
    id: 'm5',
    question: 'Does Anna finish the book before the next meetup?',
    category: 'Inside jokes',
    status: 'PENDING_SETTLEMENT',
    creatorId: 'u-anna',
    resolverId: 'u-giulia',
    excludedIds: ['u-anna'],
    createdHoursAgo: 140,
    locksAt: ago(24),
    settlesAt: now + 8 * HOUR,
    winningOptionId: 'm5a',
    resolutionNote: 'Finished it on the train. She sent a photo of the last page.',
    options: [
      { id: 'm5a', label: 'Yes', color: '#10b981' },
      { id: 'm5b', label: 'No', color: '#ef4444' },
    ],
    trades: [
      ['u-you', 1, 60, 130],
      ['u-sara', 0, 230, 110],
      ['u-luca', 0, 400, 80],
      ['u-davide', 1, 90, 66],
      ['u-elia', 0, 500, 36],
    ],
  }),
  seed({
    id: 'm6',
    question: 'Will we actually agree on a restaurant without a 40-message thread?',
    category: 'Inside jokes',
    status: 'RESOLVED',
    creatorId: 'u-luca',
    resolverId: 'u-davide',
    createdHoursAgo: 216,
    locksAt: ago(120),
    resolvesAt: ago(100),
    winningOptionId: 'm6b',
    resolutionNote: '57 messages. Counted twice.',
    options: [
      { id: 'm6a', label: 'Yes, easy', color: '#10b981' },
      { id: 'm6b', label: 'No, 40+ messages', color: '#ef4444' },
    ],
    trades: [
      ['u-you', 1, 240, 200],
      ['u-marco', 0, 90, 190],
      ['u-giulia', 1, 380, 170],
      ['u-nora', 1, 420, 150],
      ['u-tom', 0, 60, 130],
    ],
  }),
]
