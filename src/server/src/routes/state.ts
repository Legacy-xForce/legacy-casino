import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi'
import { requireScope, type AppEnv, type AuthDeps } from '../auth/middleware.ts'
import type { Intents } from '../live/intents.ts'
import { memberState } from './account.ts'
import { answers, Snapshot } from './schemas.ts'

export function stateRoutes(app: OpenAPIHono<AppEnv>, { now, intents, ...auth }: AuthDeps & { now: () => number; intents: Intents }) {
  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/state/snapshot',
      summary: 'Everything a client needs to start again: the member, open rounds and where its intents stand',
      security: [{ bearer: [] }],
      middleware: [requireScope(auth, 'casino.read')] as const,
      request: { query: z.object({ client: z.string().regex(/^[\w-]{8,64}$/) }) },
      responses: answers(Snapshot, 'The snapshot'),
    }),
    async (c) => {
      const user = c.get('user')
      const [me, rounds] = await Promise.all([
        memberState(auth.db, user, now()),
        auth.db.gameRound.findMany({
          where: { status: 'ACTIVE' },
          orderBy: { startedAt: 'asc' },
          // Never `result` or `seed`: an open round has nothing to show yet.
          select: {
            id: true,
            game: true,
            seedHash: true,
            startedAt: true,
            bets: { where: { userId: user.id }, orderBy: { betKey: 'asc' }, select: { betKey: true, amount: true } },
          },
        }),
      ])
      c.header('cache-control', 'no-store')
      return c.json(
        {
          serverNow: now(),
          epoch: intents.epoch,
          seq: intents.lastSeq(user.id, c.req.valid('query').client),
          me,
          rounds: rounds.map((round) => ({
            ...round,
            startedAt: round.startedAt.toISOString(),
            bets: round.bets.map((bet) => ({ betKey: bet.betKey, amount: bet.amount.toNumber() })),
          })),
        },
        200,
      )
    },
  )
}
