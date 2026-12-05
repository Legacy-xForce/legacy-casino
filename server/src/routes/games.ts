import { createRoute, type OpenAPIHono } from '@hono/zod-openapi'
import { requireScope, type AppEnv, type AuthDeps } from '../auth/middleware.ts'
import type { CrazyTable } from '../games/crazytime.ts'
import type { RouletteTable } from '../games/roulette.ts'
import { answers, CrazyState, RouletteState } from './schemas.ts'

export interface Games {
  crazy: CrazyTable
  roulette: RouletteTable
}

export function gameRoutes(app: OpenAPIHono<AppEnv>, auth: AuthDeps, { crazy, roulette }: Games) {
  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/games/crazy-time',
      summary: 'Where the Crazy Time wheel is: the open round or the latest spin, and recent results',
      security: [{ bearer: [] }],
      middleware: [requireScope(auth, 'casino.read')] as const,
      responses: answers(CrazyState, 'The state of the wheel'),
    }),
    async (c) => {
      c.header('cache-control', 'no-store')
      return c.json(await crazy.snapshot(c.get('user').id), 200)
    },
  )

  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/games/roulette',
      summary: 'Where the roulette wheel is: the open round or the latest spin, and recent pockets',
      security: [{ bearer: [] }],
      middleware: [requireScope(auth, 'casino.read')] as const,
      responses: answers(RouletteState, 'The state of the wheel'),
    }),
    async (c) => {
      c.header('cache-control', 'no-store')
      return c.json(await roulette.snapshot(c.get('user').id), 200)
    },
  )
}
