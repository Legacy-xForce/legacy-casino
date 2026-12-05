import { createRoute, type OpenAPIHono } from '@hono/zod-openapi'
import type { AppEnv } from '../auth/middleware.ts'
import type { Db } from '../db.ts'
import { describeError, type Logger } from '../log.ts'
import { Health, json } from './schemas.ts'

export function healthRoutes(app: OpenAPIHono<AppEnv>, { db, version, log }: { db: Db; version: string; log: Logger }) {
  app.openapi(
    createRoute({
      method: 'get',
      path: '/health',
      summary: 'Liveness, with a database check',
      responses: { 200: json(Health, 'Healthy'), 503: json(Health, 'The database does not answer') },
    }),
    async (c) => {
      const base = { version, uptime: Math.round(process.uptime()) }
      try {
        const activeRounds = await db.gameRound.count({ where: { status: 'ACTIVE' } })
        return c.json({ status: 'ok' as const, ...base, activeRounds }, 200)
      } catch (error) {
        log.error('health check failed', { error: describeError(error) })
        return c.json({ status: 'unavailable' as const, ...base, activeRounds: 0 }, 503)
      }
    },
  )
}
