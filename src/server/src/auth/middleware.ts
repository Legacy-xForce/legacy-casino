import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import type { Db, User } from '../db.ts'
import { ApiError } from '../errors.ts'
import type { RateLimiter } from '../rateLimit.ts'
import { syncUser } from '../users.ts'
import type { Sessions } from './sessions.ts'
import type { Principal, Scope, VerifyToken } from './verify.ts'

export type AppEnv = { Variables: { requestId: string; user: User; principal: Principal } }

export interface AuthDeps {
  db: Db
  verify: VerifyToken
  issuer: string
  sessions: Sessions
  /** Per member, on every route that changes something. */
  writes: RateLimiter
}

/** Requires a bearer token carrying `scope`, and puts the member on the context. */
export const requireScope = ({ db, verify, issuer, sessions, writes }: AuthDeps, scope: Scope) =>
  createMiddleware<AppEnv>(async (c: Context<AppEnv>, next) => {
    const token = /^Bearer ([^\s]+)$/i.exec(c.req.header('authorization') ?? '')?.[1]
    if (!token) throw new ApiError('unauthorized', 'A bearer access token is required')
    const who = await verify(token)
    if (who.sid && (await sessions.isRevoked(who.sid))) throw new ApiError('unauthorized', 'This session has signed out')
    if (!who.scopes.has(scope)) throw new ApiError('forbidden', `The token lacks the ${scope} scope`)
    const user = await syncUser(db, issuer, who)
    if (!user.active) throw new ApiError('forbidden', 'This account is deactivated')
    if (scope === 'casino.write' && !writes.take(user.id)) throw new ApiError('rate_limited', 'Too many requests; wait a moment')
    c.set('user', user)
    c.set('principal', who)
    await next()
  })
