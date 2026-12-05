import { z } from '@hono/zod-openapi'
import type { ApiClaim, ApiLeaderboard, ApiLedgerPage, ApiMe, ApiMember, ApiRoundRecord, ApiSnapshot, ApiStreamTicket } from '../shared.ts'

export const ErrorBody = z.object({ error: z.string(), message: z.string() }).openapi('Error')

export const Member = z
  .object({
    id: z.string().openapi({ description: 'The Legacy account id (`sub`)' }),
    username: z.string(),
    displayName: z.string(),
    avatarUrl: z.string().nullable(),
  })
  .openapi('Member')

export const Me = Member.extend({
  isAdmin: z.boolean(),
  balance: z.number(),
  netWorth: z.number(),
  tableChips: z.number(),
  streak: z.number().int(),
  dailyAvailable: z.number().int().nullable().openapi({ description: "What today's drop pays, or null once collected" }),
  bailoutAvailable: z.boolean(),
}).openapi('Me')

export const Claim = z
  .object({
    claimed: z.boolean().openapi({ description: 'False when there was nothing to collect' }),
    amount: z.number().int(),
    balance: z.number(),
    streak: z.number().int(),
  })
  .openapi('Claim')

export const LedgerPage = z
  .object({
    entries: z.array(
      z.object({
        id: z.string(),
        type: z.string(),
        amount: z.number(),
        balanceAfter: z.number(),
        referenceType: z.string().nullable(),
        referenceId: z.string().nullable(),
        createdAt: z.iso.datetime(),
      }),
    ),
    next: z.string().nullable().openapi({ description: 'Pass as `before` for older entries' }),
  })
  .openapi('LedgerPage')

export const Leaderboard = z
  .object({ standings: z.array(Member.extend({ rank: z.number().int(), netWorth: z.number() })) })
  .openapi('Leaderboard')

export const Snapshot = z
  .object({
    serverNow: z.number(),
    epoch: z.string().openapi({ description: 'Send with every intent; a new one means the server restarted' }),
    seq: z.number().int().openapi({ description: 'The last intent accepted from this client' }),
    me: Me,
    rounds: z.array(
      z.object({
        id: z.string(),
        game: z.string(),
        seedHash: z.string(),
        startedAt: z.iso.datetime(),
        bets: z.array(z.object({ betKey: z.string(), amount: z.number() })),
      }),
    ),
  })
  .openapi('Snapshot')

export const RoundRecord = z
  .object({
    id: z.string(),
    game: z.string(),
    status: z.string(),
    seedHash: z.string(),
    seed: z.string().nullable().openapi({ description: 'Null until the round has ended' }),
    result: z.unknown(),
    startedAt: z.iso.datetime(),
    settledAt: z.iso.datetime().nullable(),
    bets: z.array(z.object({ betKey: z.string(), amount: z.number(), payout: z.number() })),
  })
  .openapi('RoundRecord')

/** The messages inside follow `src/shared/wheel.ts`. */
const wheelState = {
  serverNow: z.number(),
  nextOpensAt: z.number().nullable(),
  open: z.any().openapi({ description: 'The round taking bets, or null' }),
  spin: z.any().openapi({ description: 'The latest spin until the next round opens, or null' }),
}
export const CrazyState = z.object({ ...wheelState, pick: z.any(), history: z.array(z.string()) }).openapi('CrazyTimeState')
export const RouletteState = z.object({ ...wheelState, history: z.array(z.union([z.number(), z.literal('00')])) }).openapi('RouletteState')

export const StreamTicket = z
  .object({ ticket: z.string(), expiresIn: z.number().int().openapi({ description: 'Seconds' }) })
  .openapi('StreamTicket')

export const Health = z
  .object({ status: z.enum(['ok', 'unavailable']), version: z.string(), uptime: z.number(), activeRounds: z.number().int() })
  .openapi('Health')

/** The web app types its reads with `src/shared/api.ts`: a schema that drifts from it fails the typecheck. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
export const contract: [
  Same<z.infer<typeof Member>, ApiMember>,
  Same<z.infer<typeof Me>, ApiMe>,
  Same<z.infer<typeof Claim>, ApiClaim>,
  Same<z.infer<typeof LedgerPage>, ApiLedgerPage>,
  Same<z.infer<typeof Leaderboard>, ApiLeaderboard>,
  Same<z.infer<typeof StreamTicket>, ApiStreamTicket>,
  Same<z.infer<typeof Snapshot>, ApiSnapshot>,
  Same<z.infer<typeof RoundRecord>, ApiRoundRecord>,
] = [true, true, true, true, true, true, true, true]

const json = <T extends z.ZodType>(schema: T, description: string) => ({ description, content: { 'application/json': { schema } } })

export const answers = <T extends z.ZodType>(schema: T, description: string) => ({
  200: json(schema, description),
  401: json(ErrorBody, 'No acceptable access token'),
  403: json(ErrorBody, 'Missing scope, or the account is deactivated'),
  429: json(ErrorBody, 'Too many requests'),
})

export { json }

/** The messages inside follow `src/shared/blackjack/live.ts`. */
export const BlackjackState = z
  .object({
    version: z.number(),
    serverNow: z.number(),
    steps: z.array(z.any()),
    board: z.any(),
    turn: z.any(),
    closesAt: z.number().nullable(),
    members: z.array(z.any()),
  })
  .openapi('BlackjackState')

/** The markets inside follow `src/shared/markets/live.ts`. */
export const MarketList = z.object({ serverNow: z.number(), markets: z.array(z.any()), members: z.array(z.any()) }).openapi('MarketList')

/** The messages inside follow `src/shared/poker/live.ts`. */
export const PokerState = z.object({ serverNow: z.number(), tables: z.array(z.any()), holes: z.array(z.any()) }).openapi('PokerState')
export const PokerHistory = z.object({ hands: z.array(z.any()), members: z.array(Member) }).openapi('PokerHistory')
