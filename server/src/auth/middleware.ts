import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import type { Db, User } from '../db.ts'
import { ApiError } from '../errors.ts'
import { syncUser } from '../users.ts'
import type { Scope, VerifyToken } from './verify.ts'

export type AppEnv = { Variables: { requestId: string; user: User } }

export interface AuthDeps {
  db: Db
  verify: VerifyToken
  issuer: string
}

/** Requires a bearer token carrying `scope`, and puts the member on the context. */
export const requireScope = ({ db, verify, issuer }: AuthDeps, scope: Scope) =>
  createMiddleware<AppEnv>(async (c: Context<AppEnv>, next) => {
    const token = /^Bearer ([^\s]+)$/i.exec(c.req.header('authorization') ?? '')?.[1]
    if (!token) throw new ApiError('unauthorized', 'A bearer access token is required')
    const who = await verify(token)
    if (!who.scopes.has(scope)) throw new ApiError('forbidden', `The token lacks the ${scope} scope`)
    const user = await syncUser(db, issuer, who)
    if (!user.active) throw new ApiError('forbidden', 'This account is deactivated')
    c.set('user', user)
    await next()
  })
