import { OpenAPIHono } from '@hono/zod-openapi'
import { Scalar } from '@scalar/hono-api-reference'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { secureHeaders } from 'hono/secure-headers'
import type { VerifyLogoutToken } from './auth/logout.ts'
import type { AppEnv } from './auth/middleware.ts'
import type { Sessions } from './auth/sessions.ts'
import type { Tickets } from './auth/tickets.ts'
import type { VerifyToken } from './auth/verify.ts'
import type { Config } from './config.ts'
import type { Db } from './db.ts'
import { ApiError } from './errors.ts'
import type { Intents } from './live/intents.ts'
import type { Markets } from './markets.ts'
import type { Social } from './social.ts'
import { describeError, type Logger } from './log.ts'
import { createRateLimiter, WRITE_LIMIT } from './rateLimit.ts'
import { accountRoutes } from './routes/account.ts'
import { gameRoutes, type Games } from './routes/games.ts'
import { healthRoutes } from './routes/health.ts'
import { marketRoutes } from './routes/markets.ts'
import { roundRoutes } from './routes/rounds.ts'
import { sessionRoutes } from './routes/session.ts'
import { socialRoutes } from './routes/social.ts'
import { stateRoutes } from './routes/state.ts'

export interface Deps {
  db: Db
  verify: VerifyToken
  verifyLogout: VerifyLogoutToken
  sessions: Sessions
  tickets: Tickets
  intents: Intents
  games: Games
  markets: Markets
  social: Social
  config: Pick<Config, 'authIssuer' | 'corsOrigins' | 'version'>
  log: Logger
  now?: () => number
}

export function createApp({
  db,
  verify,
  verifyLogout,
  sessions,
  tickets,
  intents,
  games,
  markets,
  social,
  config,
  log,
  now = Date.now,
}: Deps) {
  sessions.onRevoked((sid) => tickets.dropSession(sid))

  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) return c.json({ error: 'bad_request', message: 'The request is not valid' }, 400)
    },
  })

  app.use(async (c, next) => {
    const started = performance.now()
    c.set('requestId', crypto.randomUUID())
    await next()
    c.header('x-request-id', c.get('requestId'))
    if (c.req.path === '/health') return
    log.info('request', {
      requestId: c.get('requestId'),
      userId: c.get('user')?.id,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms: Math.round(performance.now() - started),
    })
  })
  app.use(secureHeaders({ crossOriginResourcePolicy: 'cross-origin' }))
  app.use('/api/v1/*', cors({ origin: config.corsOrigins, allowHeaders: ['authorization', 'content-type'], maxAge: 600 }))
  app.use(bodyLimit({ maxSize: 64 * 1024 }))

  app.onError((error, c) => {
    if (error instanceof ApiError) {
      if (error.status === 401) c.header('www-authenticate', 'Bearer')
      return c.json({ error: error.code, message: error.message }, error.status)
    }
    log.error('request failed', { requestId: c.get('requestId'), error: describeError(error) })
    return c.json({ error: 'internal', message: 'Something went wrong' }, 500)
  })
  app.notFound((c) => c.json({ error: 'not_found', message: 'No such route' }, 404))

  healthRoutes(app, { db, version: config.version, log })
  const auth = { db, verify, sessions, issuer: config.authIssuer, writes: createRateLimiter(WRITE_LIMIT, now) }
  accountRoutes(app, { ...auth, now })
  stateRoutes(app, { ...auth, intents, now })
  roundRoutes(app, auth)
  gameRoutes(app, auth, games)
  marketRoutes(app, auth, markets)
  socialRoutes(app, auth, social)
  sessionRoutes(app, { ...auth, verifyLogout, tickets, log })

  app.openAPIRegistry.registerComponent('securitySchemes', 'bearer', { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' })
  app.doc31('/api/openapi.json', { openapi: '3.1.0', info: { title: 'Legacy Casino API', version: config.version } })
  app.get('/api', Scalar({ url: '/api/openapi.json' }))

  return app
}
