import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi'
import { requireScope, type AppEnv, type AuthDeps } from '../auth/middleware.ts'
import type { Markets } from '../markets.ts'
import { answers, MarketList } from './schemas.ts'

export function marketRoutes(app: OpenAPIHono<AppEnv>, auth: AuthDeps, markets: Markets) {
  const security = [{ bearer: [] }]
  const read = requireScope(auth, 'casino.read')

  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/markets',
      summary: 'Open markets and recently settled ones, with your own trades',
      security,
      middleware: [read] as const,
      responses: answers(MarketList, 'The markets'),
    }),
    async (c) => {
      c.header('cache-control', 'no-store')
      return c.json(await markets.view(c.get('user')), 200)
    },
  )

  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/markets/{id}',
      summary: 'One market',
      security,
      middleware: [read] as const,
      request: { params: z.object({ id: z.string().min(1).max(64) }) },
      responses: answers(MarketList, 'The market'),
    }),
    async (c) => {
      c.header('cache-control', 'no-store')
      return c.json(await markets.view(c.get('user'), c.req.valid('param').id), 200)
    },
  )
}
