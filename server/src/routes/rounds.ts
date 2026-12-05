import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi'
import { requireScope, type AppEnv, type AuthDeps } from '../auth/middleware.ts'
import { ApiError } from '../errors.ts'
import { answers, ErrorBody, json, RoundRecord } from './schemas.ts'

/** Games everyone watches together; a member's own slot or card round is theirs alone. */
const SHARED_GAMES: readonly string[] = ['CRAZY_TIME', 'ROULETTE']

export function roundRoutes(app: OpenAPIHono<AppEnv>, auth: AuthDeps) {
  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/rounds/{id}',
      summary: 'One round, with what is needed to check it once it has ended',
      security: [{ bearer: [] }],
      middleware: [requireScope(auth, 'casino.read')] as const,
      request: { params: z.object({ id: z.string().max(64) }) },
      responses: { ...answers(RoundRecord, 'The round'), 404: json(ErrorBody, 'No such round, or not one to be seen') },
    }),
    async (c) => {
      const round = await auth.db.gameRound.findUnique({
        where: { id: c.req.valid('param').id },
        include: { bets: { where: { userId: c.get('user').id }, orderBy: { betKey: 'asc' } } },
      })
      if (!round || (!round.bets.length && !SHARED_GAMES.includes(round.game))) throw new ApiError('not_found', 'No such round')
      const over = round.status === 'SETTLED' || round.status === 'VOID'
      return c.json(
        {
          id: round.id,
          game: round.game,
          status: round.status,
          seedHash: round.seedHash,
          seed: over ? round.seed : null,
          result: over ? (round.result ?? null) : null,
          startedAt: round.startedAt.toISOString(),
          settledAt: round.settledAt?.toISOString() ?? null,
          bets: round.bets.map((bet) => ({ betKey: bet.betKey, amount: bet.amount.toNumber(), payout: bet.payout.toNumber() })),
        },
        200,
      )
    },
  )
}
