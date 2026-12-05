import { z } from '@hono/zod-openapi'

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

export const Health = z
  .object({ status: z.enum(['ok', 'unavailable']), version: z.string(), uptime: z.number(), activeRounds: z.number().int() })
  .openapi('Health')

const json = <T extends z.ZodType>(schema: T, description: string) => ({ description, content: { 'application/json': { schema } } })

export const answers = <T extends z.ZodType>(schema: T, description: string) => ({
  200: json(schema, description),
  401: json(ErrorBody, 'No acceptable access token'),
  403: json(ErrorBody, 'Missing scope, or the account is deactivated'),
})

export { json }
