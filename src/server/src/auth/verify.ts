/** Legacy Auth access tokens (PLAN.md §2.2). */
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey, type JWTVerifyOptions } from 'jose'
import { ApiError } from '../errors.ts'

export const AUDIENCE = 'casino'
export type Scope = 'casino.read' | 'casino.write'

export interface Principal {
  /** Stable account id (`sub`). */
  sub: string
  username: string
  displayName: string
  isAdmin: boolean
  scopes: ReadonlySet<string>
  /** The Legacy Auth session the token came from; back-channel logout names it. */
  sid: string | null
  /** When the token lapses, epoch ms. */
  expiresAt: number
}

export type VerifyToken = (token: string) => Promise<Principal>

export const remoteKeys = (issuer: string): JWTVerifyGetKey => createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))

/** Signature and claims against the issuer's keys. `refuse` is the answer to a bad token. */
export async function checkJwt(
  token: string,
  keys: JWTVerifyGetKey,
  options: JWTVerifyOptions,
  refuse: () => ApiError,
): Promise<JWTPayload> {
  try {
    return (await jwtVerify(token, keys, { algorithms: ['ES256'], ...options })).payload
  } catch (error) {
    // A bad token is the caller's fault; keys we cannot fetch are not.
    if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout) && error.code !== 'ERR_JOSE_GENERIC') throw refuse()
    throw new ApiError('auth_unavailable', 'Sign-in keys are unavailable')
  }
}

const refused = () => new ApiError('unauthorized', 'The access token was not accepted')

export function createVerifier(issuer: string, keys: JWTVerifyGetKey): VerifyToken {
  return async (token) => {
    const payload = await checkJwt(
      token,
      keys,
      // RFC 9068: what the OIDC provider issues. ID, logout and legacy password tokens are not this.
      { issuer, audience: AUDIENCE, typ: 'at+jwt', requiredClaims: ['sub', 'exp'] },
      refused,
    )
    const { sub, username, display_name: displayName, role, scope, sid, exp } = payload as Record<string, unknown>
    if (typeof sub !== 'string' || !sub || typeof username !== 'string' || !username || typeof scope !== 'string') throw refused()
    return {
      sub,
      username,
      displayName: typeof displayName === 'string' && displayName ? displayName : username,
      isAdmin: role === 'admin',
      scopes: new Set(scope.split(' ').filter(Boolean)),
      sid: typeof sid === 'string' && sid ? sid : null,
      expiresAt: (exp as number) * 1000,
    }
  }
}
