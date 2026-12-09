import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi'
import { requireScope, type AppEnv, type AuthDeps } from '../auth/middleware.ts'
import { CHAT_ROOM } from '../shared.ts'
import type { Social } from '../social.ts'
import { answers, Member } from './schemas.ts'

const ChatMessage = z.object({
  id: z.string(),
  roomId: z.string(),
  userId: z.string(),
  member: Member,
  body: z.string(),
  createdAt: z.number(),
})

const ChatPage = z.object({ roomId: z.string(), messages: z.array(ChatMessage) }).openapi('ChatPage')

const ActivityList = z
  .object({
    events: z.array(
      z.object({
        id: z.string(),
        kind: z.string(),
        userId: z.string(),
        member: Member,
        title: z.string(),
        detail: z.string(),
        multiplier: z.number().optional(),
        createdAt: z.number(),
      }),
    ),
  })
  .openapi('ActivityList')

const Presence = z.object({ online: z.array(Member), where: z.record(z.string(), z.string()) }).openapi('Presence')

export function socialRoutes(app: OpenAPIHono<AppEnv>, auth: AuthDeps, social: Social) {
  const security = [{ bearer: [] }]
  const read = requireScope(auth, 'casino.read')

  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/chat/{room}',
      summary: 'The latest messages of a room, oldest first',
      security,
      middleware: [read] as const,
      request: { params: z.object({ room: z.string().regex(CHAT_ROOM) }) },
      responses: answers(ChatPage, 'The messages'),
    }),
    async (c) => {
      const roomId = c.req.valid('param').room
      c.header('cache-control', 'no-store')
      return c.json({ roomId, messages: await social.history(roomId) }, 200)
    },
  )

  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/activity',
      summary: 'Recent group activity, newest first',
      security,
      middleware: [read] as const,
      responses: answers(ActivityList, 'The events'),
    }),
    async (c) => {
      c.header('cache-control', 'no-store')
      return c.json({ events: await social.feed() }, 200)
    },
  )

  app.openapi(
    createRoute({
      method: 'get',
      path: '/api/v1/presence',
      summary: 'Who is online and where',
      security,
      middleware: [read] as const,
      responses: answers(Presence, 'The members online'),
    }),
    async (c) => {
      c.header('cache-control', 'no-store')
      return c.json(await social.presence(), 200)
    },
  )
}
