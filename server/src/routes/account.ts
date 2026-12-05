import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi'
import { requireScope, type AppEnv, type AuthDeps } from '../auth/middleware.ts'
import type { Db, User } from '../db.ts'
import { claimBailout, claimDaily, faucetState, type ClaimResult } from '../ledger/faucets.ts'
import { marketValues, tableChips } from '../networth.ts'
import { answers, Claim, Leaderboard, LedgerPage, Me } from './schemas.ts'

const security = [{ bearer: [] }]

const member = (user: User) => ({ id: user.oidcSub, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl })

const claimBody = (result: ClaimResult) => ({ ...result, balance: result.balance.toNumber() })

async function standings(db: Db) {
  const [users, values, seated] = await Promise.all([db.user.findMany({ where: { active: true } }), marketValues(db), tableChips(db)])
  return users
    .map((user) => ({ ...member(user), netWorth: user.balance.toNumber() + (values.get(user.id) ?? 0) + (seated.get(user.id) ?? 0) }))
    .sort((a, b) => b.netWorth - a.netWorth || a.username.localeCompare(b.username))
    .map((row, index) => ({ rank: index + 1, ...row }))
}

export async function memberState(db: Db, user: User, now: number) {
  const [values, seated, faucets] = await Promise.all([marketValues(db, user.id), tableChips(db, user.id), faucetState(db, user, now)])
  const balance = user.balance.toNumber()
  const atTables = seated.get(user.id) ?? 0
  const worth = balance + atTables + (values.get(user.id) ?? 0)
  return { ...member(user), isAdmin: user.role === 'ADMIN', balance, netWorth: worth, tableChips: atTables, ...faucets }
}

export function accountRoutes(app: OpenAPIHono<AppEnv>, { now, ...auth }: AuthDeps & { now: () => number }) {
  const { db } = auth
  const read = requireScope(auth, 'casino.read')
  const write = requireScope(auth, 'casino.write')

  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/me',
      summary: 'The signed-in member: chips, net worth and what can be claimed',
      security,
      middleware: [read] as const,
      responses: answers(Me, 'The member'),
    }),
    async (c) => c.json(await memberState(db, c.get('user'), now()), 200),
  )

  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/me/ledger',
      summary: "The member's own ledger entries, newest first",
      security,
      middleware: [read] as const,
      request: {
        query: z.object({
          limit: z.coerce.number().int().min(1).max(100).default(50),
          before: z
            .string()
            .regex(/^\d{1,18}$/)
            .optional(),
        }),
      },
      responses: answers(LedgerPage, 'A page of entries'),
    }),
    async (c) => {
      const { limit, before } = c.req.valid('query')
      const rows = await db.ledgerTransaction.findMany({
        where: { userId: c.get('user').id, ...(before ? { seq: { lt: BigInt(before) } } : {}) },
        orderBy: { seq: 'desc' },
        take: limit + 1,
      })
      const page = rows.slice(0, limit)
      return c.json(
        {
          entries: page.map((row) => ({
            id: row.id,
            type: row.type,
            amount: row.amount.toNumber(),
            balanceAfter: row.balanceAfter.toNumber(),
            referenceType: row.referenceType,
            referenceId: row.referenceId,
            createdAt: row.createdAt.toISOString(),
          })),
          next: rows.length > limit ? String(page.at(-1)!.seq) : null,
        },
        200,
      )
    },
  )

  app.openapi(
    createRoute({
      method: 'post',
      path: '/api/v1/claims/daily',
      summary: "Collect today's drop (Europe/Rome day); repeating it changes nothing",
      security,
      middleware: [write] as const,
      responses: answers(Claim, 'The outcome'),
    }),
    async (c) => c.json(claimBody(await claimDaily(db, c.get('user').id, now())), 200),
  )

  app.openapi(
    createRoute({
      method: 'post',
      path: '/api/v1/claims/bailout',
      summary: 'Collect the bailout, once a day and only with no chips',
      security,
      middleware: [write] as const,
      responses: answers(Claim, 'The outcome'),
    }),
    async (c) => c.json(claimBody(await claimBailout(db, c.get('user').id, now())), 200),
  )

  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/leaderboard',
      summary: 'Members by net worth',
      security,
      middleware: [read] as const,
      responses: answers(Leaderboard, 'The standings'),
    }),
    async (c) => c.json({ standings: await standings(db) }, 200),
  )
}
