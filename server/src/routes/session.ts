import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi'
import type { VerifyLogoutToken } from '../auth/logout.ts'
import { requireScope, type AppEnv, type AuthDeps } from '../auth/middleware.ts'
import type { Tickets } from '../auth/tickets.ts'
import type { Logger } from '../log.ts'
import { answers, ErrorBody, json, StreamTicket } from './schemas.ts'

export function sessionRoutes(
  app: OpenAPIHono<AppEnv>,
  { verifyLogout, tickets, log, ...auth }: AuthDeps & { verifyLogout: VerifyLogoutToken; tickets: Tickets; log: Logger },
) {
  app.openapi(
    createRoute({
      method: 'post',
      path: '/auth/backchannel-logout',
      summary: 'Called by Legacy Auth when a session ends; the signed logout token is the credential',
      request: {
        body: {
          required: true,
          content: { 'application/x-www-form-urlencoded': { schema: z.object({ logout_token: z.string().min(1) }) } },
        },
      },
      responses: {
        200: { description: 'The session is refused from now on' },
        400: json(ErrorBody, 'The token was not accepted'),
        503: json(ErrorBody, 'Sign-in keys are unavailable; try again'),
      },
    }),
    async (c) => {
      c.header('cache-control', 'no-store')
      const logout = await verifyLogout(c.req.valid('form').logout_token)
      await auth.sessions.revoke(logout)
      log.info('session signed out', { requestId: c.get('requestId') })
      return c.body(null, 200)
    },
  )

  app.openapi(
    createRoute({
      method: 'post',
      path: '/api/v1/streams/ticket',
      summary: 'A single-use ticket for opening a live connection',
      security: [{ bearer: [] }],
      middleware: [requireScope(auth, 'casino.read')] as const,
      responses: answers(StreamTicket, 'The ticket'),
    }),
    async (c) => {
      c.header('cache-control', 'no-store')
      return c.json(tickets.issue(c.get('user').id, c.get('principal')), 200)
    },
  )
}
